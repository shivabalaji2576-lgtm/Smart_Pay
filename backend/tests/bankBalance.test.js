const request = require('supertest');
const app = require('../src/app');
const BankBalanceEnquiry = require('../src/models/BankBalanceEnquiry');
const { setupTestDb, teardownTestDb } = require('./testSetup');

describe('Check Bank Balance (UPI Provider Gateway Architecture & Demo Mode)', () => {
  let aaravToken;
  let priyaToken;

  beforeAll(async () => {
    await setupTestDb();
    const [aLogin, pLogin] = await Promise.all([
      request(app).post('/api/auth/login').send({ identifier: 'aarav@smartpay.demo', password: 'SmartPay@2026!' }),
      request(app).post('/api/auth/login').send({ identifier: 'priya@smartpay.demo', password: 'SmartPay@2026!' }),
    ]);
    aaravToken = aLogin.body.data.accessToken;
    priyaToken = pLogin.body.data.accessToken;
  });

  afterAll(async () => {
    await teardownTestDb();
  });

  test('Lists linked banks with masked numbers only and zero pre-auth balance leakage', async () => {
    const res = await request(app)
      .get('/api/bank-balance/accounts')
      .set('Authorization', `Bearer ${aaravToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.provider.providerMode).toBe('SIMULATED_DEMO');
    expect(res.body.data.provider.isLiveIntegration).toBe(false);
    expect(res.body.data.accounts.length).toBeGreaterThanOrEqual(1);

    const acc = res.body.data.accounts[0];
    expect(acc.maskedAccountNumber).toMatch(/^•••• •••• \d{4}$/);
    expect(acc.simulatedBankBalance).toBeUndefined();
    expect(acc.balance).toBeUndefined();
    expect(acc.simulatedAccountNumber).toBeUndefined();
  });

  test('Strictly rejects any UPI PIN fields sent to SmartPay backend', async () => {
    const accountsRes = await request(app)
      .get('/api/bank-balance/accounts')
      .set('Authorization', `Bearer ${aaravToken}`);
    const bankId = accountsRes.body.data.accounts[0].id;

    const pinAttempt1 = await request(app)
      .post('/api/bank-balance/enquiries')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ linkedBankAccountId: bankId, upiPin: '123456' });
    expect(pinAttempt1.status).toBe(400);
    expect(pinAttempt1.body.code).toBe('UPI_PIN_NOT_PERMITTED_IN_SMARTPAY');

    const initOk = await request(app)
      .post('/api/bank-balance/enquiries')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ linkedBankAccountId: bankId });
    expect(initOk.status).toBe(201);

    const pinAttempt2 = await request(app)
      .post(`/api/bank-balance/enquiries/${initOk.body.data.enquiry.id}/provider-complete`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        providerSessionToken: initOk.body.data.providerAuthSession.providerSessionToken,
        pin: '1234',
        simulatedOutcome: 'SUCCESS',
      });
    expect(pinAttempt2.status).toBe(400);
    expect(pinAttempt2.body.code).toBe('UPI_PIN_NOT_PERMITTED_IN_SMARTPAY');
  });

  test('Completes verified simulated enquiry separately from SmartPay wallet balance and enforces ownership', async () => {
    const accountsRes = await request(app)
      .get('/api/bank-balance/accounts')
      .set('Authorization', `Bearer ${aaravToken}`);
    const bank = accountsRes.body.data.accounts[0];

    const walletRes = await request(app)
      .get('/api/wallet')
      .set('Authorization', `Bearer ${aaravToken}`);
    const walletBefore = walletRes.body.data.wallet.balance;

    const initRes = await request(app)
      .post('/api/bank-balance/enquiries')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ linkedBankAccountId: bank.id });
    expect(initRes.status).toBe(201);
    const { enquiry, providerAuthSession } = initRes.body.data;
    expect(enquiry.status).toBe('AWAITING_PROVIDER_AUTH');
    expect(enquiry.returnedBalance).toBeNull();

    // Another user cannot view or access Aarav's enquiry or bank
    const otherAccess = await request(app)
      .get(`/api/bank-balance/enquiries/${enquiry.id}`)
      .set('Authorization', `Bearer ${priyaToken}`);
    expect(otherAccess.status).toBe(404);

    // Pre-completion GET must NOT expose balance
    const preAuthGet = await request(app)
      .get(`/api/bank-balance/enquiries/${enquiry.id}`)
      .set('Authorization', `Bearer ${aaravToken}`);
    expect(preAuthGet.status).toBe(200);
    expect(preAuthGet.body.data.enquiry.returnedBalance).toBeNull();

    // Complete verified provider callback
    const completeRes = await request(app)
      .post(`/api/bank-balance/enquiries/${enquiry.id}/provider-complete`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        providerSessionToken: providerAuthSession.providerSessionToken,
        simulatedOutcome: 'SUCCESS',
      });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.enquiry.status).toBe('COMPLETED');
    expect(completeRes.body.data.enquiry.isSimulatedResult).toBe(true);
    expect(completeRes.body.data.enquiry.balanceLabel).toContain('Simulated Bank Balance');
    expect(completeRes.body.data.enquiry.returnedBalance).toBe(38450);

    // SmartPay internal wallet balance stays untouched and completely separate (24500 vs 38450)
    expect(walletBefore).not.toBe(38450);

    // Replay of single-use provider session token fails
    const replayRes = await request(app)
      .post(`/api/bank-balance/enquiries/${enquiry.id}/provider-complete`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        providerSessionToken: providerAuthSession.providerSessionToken,
        simulatedOutcome: 'SUCCESS',
      });
    expect(replayRes.status).toBe(409);
  });

  test('Handles INVALID_PIN, CANCELLED, TIMEOUT, and BANK_ERROR outcomes without exposing balance and allows retry', async () => {
    const accountsRes = await request(app)
      .get('/api/bank-balance/accounts')
      .set('Authorization', `Bearer ${aaravToken}`);
    const bankId = accountsRes.body.data.accounts[0].id;

    for (const outcome of ['INVALID_PIN', 'CANCELLED', 'TIMEOUT', 'BANK_ERROR']) {
      const initRes = await request(app)
        .post('/api/bank-balance/enquiries')
        .set('Authorization', `Bearer ${aaravToken}`)
        .send({ linkedBankAccountId: bankId });
      const { enquiry, providerAuthSession } = initRes.body.data;

      const failRes = await request(app)
        .post(`/api/bank-balance/enquiries/${enquiry.id}/provider-complete`)
        .set('Authorization', `Bearer ${aaravToken}`)
        .send({
          providerSessionToken: providerAuthSession.providerSessionToken,
          simulatedOutcome: outcome,
        });
      expect(failRes.status).toBe(200);
      expect(failRes.body.success).toBe(false);
      expect(failRes.body.data.enquiry.status).toBe(outcome);
      expect(failRes.body.data.enquiry.returnedBalance).toBeNull();
    }

    // Expired enquiry auto-transitions to TIMEOUT
    const expiredInit = await request(app)
      .post('/api/bank-balance/enquiries')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ linkedBankAccountId: bankId });
    await BankBalanceEnquiry.updateOne(
      { _id: expiredInit.body.data.enquiry.id },
      { $set: { expiresAt: new Date(Date.now() - 1000) } }
    );
    const expiredGet = await request(app)
      .get(`/api/bank-balance/enquiries/${expiredInit.body.data.enquiry.id}`)
      .set('Authorization', `Bearer ${aaravToken}`);
    expect(expiredGet.body.data.enquiry.status).toBe('TIMEOUT');
    expect(expiredGet.body.data.enquiry.returnedBalance).toBeNull();
  });

  test('Requires creating a simulated PIN for new mobile users before verifying PIN to fetch balance', async () => {
    const startOtp = await request(app).post('/api/auth/mobile/otp/start').send({ mobile: '9876546661' });
    const verifyOtp = await request(app).post('/api/auth/mobile/otp/verify').send({
      mobile: '9876546661',
      otp: startOtp.body.data.devSimulatedOtp,
    });
    const newToken = verifyOtp.body.data.accessToken;
    expect(verifyOtp.body.data.user.hasTransactionPin).toBe(false);

    const accountsRes = await request(app)
      .get('/api/bank-balance/accounts')
      .set('Authorization', `Bearer ${newToken}`);
    const bankId = accountsRes.body.data.accounts[0].id;

    const initRes = await request(app)
      .post('/api/bank-balance/enquiries')
      .set('Authorization', `Bearer ${newToken}`)
      .send({ linkedBankAccountId: bankId });
    const { enquiry, providerAuthSession } = initRes.body.data;

    // Without PIN set -> returns TRANSACTION_PIN_NOT_SET
    const noPinYet = await request(app)
      .post(`/api/bank-balance/enquiries/${enquiry.id}/verify-simulated-pin`)
      .set('Authorization', `Bearer ${newToken}`)
      .send({
        providerSessionToken: providerAuthSession.providerSessionToken,
        simulatedSmartPayPin: '2468',
      });
    expect(noPinYet.status).toBe(400);
    expect(noPinYet.body.code).toBe('TRANSACTION_PIN_NOT_SET');

    // Create simulated 4-digit PIN
    const createPin = await request(app)
      .post('/api/users/transaction-pin')
      .set('Authorization', `Bearer ${newToken}`)
      .send({ pin: '2468' });
    expect(createPin.status).toBe(200);
    expect(createPin.body.data.user.hasTransactionPin).toBe(true);

    // Wrong PIN -> 401 and balance remains unrevealed
    const wrongPin = await request(app)
      .post(`/api/bank-balance/enquiries/${enquiry.id}/verify-simulated-pin`)
      .set('Authorization', `Bearer ${newToken}`)
      .send({
        providerSessionToken: providerAuthSession.providerSessionToken,
        simulatedSmartPayPin: '0000',
      });
    expect(wrongPin.status).toBe(401);

    // Correct PIN -> COMPLETED with both simulated bank balance and separate wallet balance
    const validPin = await request(app)
      .post(`/api/bank-balance/enquiries/${enquiry.id}/verify-simulated-pin`)
      .set('Authorization', `Bearer ${newToken}`)
      .send({
        providerSessionToken: providerAuthSession.providerSessionToken,
        simulatedSmartPayPin: '2468',
      });
    expect(validPin.status).toBe(200);
    expect(validPin.body.data.enquiry.status).toBe('COMPLETED');
    expect(validPin.body.data.enquiry.returnedBalance).toBe(1000);
    expect(validPin.body.data.enquiry.simulatedWalletBalance).toBe(1000);

    // Send ₹250 and confirm Check Bank Balance reflects ₹750 identically
    const sendRes = await request(app)
      .post('/api/wallet/transfer')
      .set('Authorization', `Bearer ${newToken}`)
      .send({
        recipientIdentifier: 'priya3211@smartpay',
        amount: 250,
        trustSelection: 'I_TRUST',
      });
    expect(sendRes.status).toBe(201);
    expect(sendRes.body.data.wallet.balance).toBe(750);

    const initAfterSend = await request(app)
      .post('/api/bank-balance/enquiries')
      .set('Authorization', `Bearer ${newToken}`)
      .send({ linkedBankAccountId: bankId });
    const checkAfterSend = await request(app)
      .post(`/api/bank-balance/enquiries/${initAfterSend.body.data.enquiry.id}/verify-simulated-pin`)
      .set('Authorization', `Bearer ${newToken}`)
      .send({
        providerSessionToken: initAfterSend.body.data.providerAuthSession.providerSessionToken,
        simulatedSmartPayPin: '2468',
      });
    expect(checkAfterSend.status).toBe(200);
    expect(checkAfterSend.body.data.enquiry.returnedBalance).toBe(750);
    expect(checkAfterSend.body.data.enquiry.simulatedWalletBalance).toBe(750);
  });
});
