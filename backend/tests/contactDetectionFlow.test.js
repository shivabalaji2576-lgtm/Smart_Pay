const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const Wallet = require('../src/models/Wallet');
const PaymentIntent = require('../src/models/PaymentIntent');
const { KnownRiskIdentifier } = require('../src/models/FraudAndQr');
const { setupTestDb, teardownTestDb } = require('./testSetup');

describe('Mobile Contact-Based Recipient Detection & Trust Decision Rules', () => {
  let aaravToken;
  let aaravUser;
  let rahulUser;
  let priyaUser;

  beforeAll(async () => {
    await setupTestDb();
    const aLogin = await request(app).post('/api/auth/login').send({
      identifier: 'aarav@smartpay.demo',
      password: 'SmartPay@2026!',
    });
    aaravToken = aLogin.body.data.accessToken;
    aaravUser = await User.findOne({ email: 'aarav@smartpay.demo' });
    rahulUser = await User.findOne({ email: 'rahul@smartpay.demo' });
    priyaUser = await User.findOne({ email: 'priya@smartpay.demo' });

    await request(app)
      .post('/api/users/transaction-pin')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ pin: '1234' });

    await Wallet.updateOne({ userId: aaravUser._id }, { $set: { balance: 20000 } });
  });

  afterAll(async () => {
    await teardownTestDb();
  });

  test('Case 1 & 8 & 10: Mobile user selects matching saved contact -> Trust skipped -> single payment executes', async () => {
    const startAarav = (await Wallet.findOne({ userId: aaravUser._id })).balance;
    const startRahul = (await Wallet.findOne({ userId: rahulUser._id })).balance;

    // Step 1: Recipient lookup helper resolves Rahul from normalized contact phone
    const lookupRes = await request(app)
      .get('/api/wallet/resolve-recipient')
      .query({ identifier: `+91 ${rahulUser.mobile}` })
      .set('Authorization', `Bearer ${aaravToken}`);
    expect(lookupRes.status).toBe(200);
    expect(lookupRes.body.data.identifier).toBe(rahulUser.smartPayId);
    expect(lookupRes.body.data.isExternal).toBe(false);

    // Step 2: Create intent from mobile contact selection
    const formattedContactPhone = `+91 ${rahulUser.mobile.slice(0, 5)}-${rahulUser.mobile.slice(5)}`;
    const createRes = await request(app)
      .post('/api/payments/intents')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        recipientIdentifier: rahulUser.mobile,
        amount: 250,
        description: 'Dinner split via phone contact',
        deviceType: 'MOBILE',
        selectedFromContacts: true,
        selectedContactPhone: formattedContactPhone,
      });
    expect(createRes.status).toBe(201);
    const intentId = createRes.body.data.intent.id;
    expect(createRes.body.data.intent.contactMatchVerified).toBe(true);

    // Privacy check: raw contact phone number is NOT stored plaintext on PaymentIntent DB record
    const dbIntent = await PaymentIntent.findById(intentId).lean();
    expect(JSON.stringify(dbIntent)).not.toContain(formattedContactPhone);

    // Step 3: Review -> PIN
    const revRes = await request(app)
      .post(`/api/payments/intents/${intentId}/review`)
      .set('Authorization', `Bearer ${aaravToken}`);
    expect(revRes.status).toBe(200);
    expect(revRes.body.data.intent.nextStep).toBe('PIN');

    // Step 4: Verify PIN -> Trust screen is SKIPPED (READY_TO_PAY / CONFIRM)
    const pinRes = await request(app)
      .post('/api/payments/verify-transaction-pin')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ intentId, pin: '1234' });
    expect(pinRes.status).toBe(200);
    expect(pinRes.body.data.intent.workflowStatus).toBe('READY_TO_PAY');
    expect(pinRes.body.data.intent.nextStep).toBe('CONFIRM');
    expect(pinRes.body.data.intent.requiresTrustVerification).toBe(false);

    // Step 5: Final Confirm & Pay (concurrent double-submit executes ONLY one payment)
    const challenge = pinRes.body.data.authorizationChallenge;
    const [c1, c2] = await Promise.all([
      request(app)
        .post(`/api/payments/intents/${intentId}/confirm`)
        .set('Authorization', `Bearer ${aaravToken}`)
        .set('Idempotency-Key', createRes.body.data.intent.intentRef)
        .send({ authorizationChallenge: challenge }),
      request(app)
        .post(`/api/payments/intents/${intentId}/confirm`)
        .set('Authorization', `Bearer ${aaravToken}`)
        .set('Idempotency-Key', createRes.body.data.intent.intentRef)
        .send({ authorizationChallenge: challenge }),
    ]);
    const okConfirm = c1.status === 201 ? c1 : c2;
    expect(okConfirm.status).toBe(201);
    expect(okConfirm.body.data.intent.workflowStatus).toBe('SUCCESS');
    expect((await Wallet.findOne({ userId: aaravUser._id })).balance).toBe(startAarav - 250);
    expect((await Wallet.findOne({ userId: rahulUser._id })).balance).toBe(startRahul + 250);
  });

  test('Case 2 & 3 & 4 & 5: Mobile manual entry or mismatched contact number requires Trust Review', async () => {
    // Manual entry on Mobile (even for Priya, a saved beneficiary) must still treat contact as unverified
    const manualCreate = await request(app)
      .post('/api/payments/intents')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        recipientIdentifier: priyaUser.mobile,
        amount: 100,
        deviceType: 'MOBILE',
        selectedFromContacts: false,
      });
    expect(manualCreate.status).toBe(201);
    expect(manualCreate.body.data.intent.contactMatchVerified).toBe(false);
    const manualId = manualCreate.body.data.intent.id;

    await request(app)
      .post(`/api/payments/intents/${manualId}/review`)
      .set('Authorization', `Bearer ${aaravToken}`);

    const manualPin = await request(app)
      .post('/api/payments/verify-transaction-pin')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ intentId: manualId, pin: '1234' });
    expect(manualPin.status).toBe(200);
    expect(manualPin.body.data.intent.requiresTrustVerification).toBe(true);
    expect(manualPin.body.data.intent.nextStep).toBe('TRUST');

    // Selecting contact Rahul (+91 98765 43212) while entering a DIFFERENT number triggers Trust screen
    const mismatchCreate = await request(app)
      .post('/api/payments/intents')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        recipientIdentifier: '9999988888',
        amount: 100,
        deviceType: 'MOBILE',
        selectedFromContacts: true,
        selectedContactPhone: `+91 ${rahulUser.mobile}`,
      });
    expect(mismatchCreate.status).toBe(201);
    expect(mismatchCreate.body.data.intent.contactMatchVerified).toBe(false);
    const mismatchId = mismatchCreate.body.data.intent.id;

    await request(app)
      .post(`/api/payments/intents/${mismatchId}/review`)
      .set('Authorization', `Bearer ${aaravToken}`);

    const mismatchPin = await request(app)
      .post('/api/payments/verify-transaction-pin')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ intentId: mismatchId, pin: '1234' });
    expect(mismatchPin.status).toBe(200);
    expect(mismatchPin.body.data.intent.requiresTrustVerification).toBe(true);
    expect(mismatchPin.body.data.intent.nextStep).toBe('TRUST');
  });

  test('Case 6 & 9: Desktop user entering a saved contact number ALWAYS sees Trust screen; incorrect PIN blocks progress', async () => {
    const startBal = (await Wallet.findOne({ userId: aaravUser._id })).balance;

    // Even if client claims selectedFromContacts on DESKTOP, backend refuses contact bypass
    const deskCreate = await request(app)
      .post('/api/payments/intents')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        recipientIdentifier: priyaUser.mobile,
        amount: 120,
        deviceType: 'DESKTOP',
        selectedFromContacts: true,
        selectedContactPhone: priyaUser.mobile,
      });
    expect(deskCreate.status).toBe(201);
    expect(deskCreate.body.data.intent.contactMatchVerified).toBe(false);
    const deskId = deskCreate.body.data.intent.id;

    await request(app)
      .post(`/api/payments/intents/${deskId}/review`)
      .set('Authorization', `Bearer ${aaravToken}`);

    // Wrong PIN blocks progress
    const wrongPin = await request(app)
      .post('/api/payments/verify-transaction-pin')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ intentId: deskId, pin: '9999' });
    expect(wrongPin.status).toBe(401);
    expect((await Wallet.findOne({ userId: aaravUser._id })).balance).toBe(startBal);

    // Correct PIN -> Trust screen STILL appears on Desktop
    const deskPin = await request(app)
      .post('/api/payments/verify-transaction-pin')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ intentId: deskId, pin: '1234' });
    expect(deskPin.status).toBe(200);
    expect(deskPin.body.data.intent.requiresTrustVerification).toBe(true);
    expect(deskPin.body.data.intent.nextStep).toBe('TRUST');
    expect(deskPin.body.data.intent.workflowStatus).toBe('PIN_VERIFIED');
  });

  test('Case 7: Saved mobile phone contact flagged high risk retains mandatory security block and cannot skip Trust', async () => {
    const startBal = (await Wallet.findOne({ userId: aaravUser._id })).balance;
    const riskyPhone = '9811122233';

    await KnownRiskIdentifier.findOneAndUpdate(
      { identifier: riskyPhone },
      {
        identifier: riskyPhone,
        identifierType: 'MOBILE',
        riskLevel: 'HIGH_RISK',
        isBlocked: true,
        reason: 'Flagged SIM-swap phishing contact in test scenario',
      },
      { upsert: true, returnDocument: 'after' }
    );

    const createRisky = await request(app)
      .post('/api/payments/intents')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        recipientIdentifier: riskyPhone,
        amount: 200,
        deviceType: 'MOBILE',
        selectedFromContacts: true,
        selectedContactPhone: `+91 ${riskyPhone}`,
      });
    expect(createRisky.status).toBe(201);
    const riskyId = createRisky.body.data.intent.id;
    expect(createRisky.body.data.intent.contactMatchVerified).toBe(true);

    await request(app)
      .post(`/api/payments/intents/${riskyId}/review`)
      .set('Authorization', `Bearer ${aaravToken}`);

    const pinRes = await request(app)
      .post('/api/payments/verify-transaction-pin')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ intentId: riskyId, pin: '1234' });
    expect(pinRes.status).toBe(200);
    expect(pinRes.body.data.intent.mandatoryBlocked).toBe(true);
    expect(pinRes.body.data.intent.requiresTrustVerification).toBe(true);
    expect(pinRes.body.data.intent.nextStep).toBe('TRUST');

    const trustBypass = await request(app)
      .post(`/api/payments/intents/${riskyId}/trust`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        trustSelection: 'I_TRUST',
        authorizationChallenge: pinRes.body.data.authorizationChallenge,
      });
    expect(trustBypass.status).toBe(403);
    expect(trustBypass.body.code).toBe('MANDATORY_HIGH_RISK_BLOCKED');

    const confirmBypass = await request(app)
      .post(`/api/payments/intents/${riskyId}/confirm`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ authorizationChallenge: pinRes.body.data.authorizationChallenge });
    expect(confirmBypass.status).toBe(403);
    expect(confirmBypass.body.code).toBe('MANDATORY_HIGH_RISK_BLOCKED');
    expect((await Wallet.findOne({ userId: aaravUser._id })).balance).toBe(startBal);
  });

  test('Mobile user selects non-SmartPay external phone contact -> Trust skipped cleanly without fraud report', async () => {
    const startBal = (await Wallet.findOne({ userId: aaravUser._id })).balance;
    const extPhone = '9988776655';

    const createExt = await request(app)
      .post('/api/payments/intents')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        recipientIdentifier: extPhone,
        amount: 90,
        deviceType: 'MOBILE',
        selectedFromContacts: true,
        selectedContactPhone: `+91 ${extPhone}`,
      });
    expect(createExt.status).toBe(201);
    expect(createExt.body.data.intent.contactMatchVerified).toBe(true);
    expect(createExt.body.data.intent.isExternalRecipient).toBe(true);

    const extId = createExt.body.data.intent.id;
    await request(app)
      .post(`/api/payments/intents/${extId}/review`)
      .set('Authorization', `Bearer ${aaravToken}`);

    const pinExt = await request(app)
      .post('/api/payments/verify-transaction-pin')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ intentId: extId, pin: '1234' });
    expect(pinExt.status).toBe(200);
    expect(pinExt.body.data.intent.requiresTrustVerification).toBe(false);
    expect(pinExt.body.data.intent.nextStep).toBe('CONFIRM');

    const confirmExt = await request(app)
      .post(`/api/payments/intents/${extId}/confirm`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ authorizationChallenge: pinExt.body.data.authorizationChallenge });
    expect(confirmExt.status).toBe(201);
    expect(confirmExt.body.data.transaction.paymentMethod).toBe('EXTERNAL_TRANSFER_SIMULATED');
    expect((await Wallet.findOne({ userId: aaravUser._id })).balance).toBe(startBal - 90);
  });

  test('Mobile user sends to synced unflagged new user -> skips Trust even before email OTP verification and debits on confirm', async () => {
    const newReg = await request(app).post('/api/auth/register').send({
      fullName: 'Synced Friend',
      email: 'syncedfriend@example.com',
      mobile: '9777666555',
      password: 'Password@123!',
    });
    expect(newReg.status).toBe(201);

    const startBal = (await Wallet.findOne({ userId: aaravUser._id })).balance;
    const createRes = await request(app)
      .post('/api/payments/intents')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        recipientIdentifier: '9777666555',
        amount: 75,
        deviceType: 'MOBILE',
        selectedFromContacts: true,
        selectedContactPhone: '+91 97776 66555',
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body.data.intent.contactMatchVerified).toBe(true);

    const intentId = createRes.body.data.intent.id;
    await request(app)
      .post(`/api/payments/intents/${intentId}/review`)
      .set('Authorization', `Bearer ${aaravToken}`);

    const pinRes = await request(app)
      .post('/api/payments/verify-transaction-pin')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ intentId, pin: '1234' });
    expect(pinRes.status).toBe(200);
    expect(pinRes.body.data.intent.requiresTrustVerification).toBe(false);
    expect(pinRes.body.data.intent.workflowStatus).toBe('READY_TO_PAY');
    expect(pinRes.body.data.intent.nextStep).toBe('CONFIRM');

    const confirmRes = await request(app)
      .post(`/api/payments/intents/${intentId}/confirm`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        authorizationChallenge: pinRes.body.data.authorizationChallenge,
        idempotencyKey: createRes.body.data.intent.intentRef,
      });
    expect(confirmRes.status).toBe(201);
    expect(confirmRes.body.data.intent.workflowStatus).toBe('SUCCESS');
    expect((await Wallet.findOne({ userId: aaravUser._id })).balance).toBe(startBal - 75);

    // Ensure /api/users/beneficiaries?includeRecent=true succeeds with HTTP 200 and includes recent paid contacts
    const recRes = await request(app)
      .get('/api/users/beneficiaries')
      .query({ includeRecent: 'true' })
      .set('Authorization', `Bearer ${aaravToken}`);
    expect(recRes.status).toBe(200);
    expect(Array.isArray(recRes.body.data.beneficiaries)).toBe(true);
    expect(Array.isArray(recRes.body.data.recentContacts)).toBe(true);
    expect(recRes.body.data.recentContacts.some((c) => c.mobile === '9777666555')).toBe(true);
  });
});
