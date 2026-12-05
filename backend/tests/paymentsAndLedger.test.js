const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const Wallet = require('../src/models/Wallet');
const { LedgerEntry } = require('../src/models/Transaction');
const { KnownRiskIdentifier } = require('../src/models/FraudAndQr');
const { setupTestDb, teardownTestDb } = require('./testSetup');

beforeAll(async () => {
  await setupTestDb();
});

afterAll(async () => {
  await teardownTestDb();
});

describe('Wallet, Double-Entry Ledger, Idempotency & Reversals', () => {
  let aaravToken;
  let priyaToken;
  let adminToken;
  let aaravUser;
  let priyaUser;

  beforeAll(async () => {
    aaravUser = await User.findOne({ email: 'aarav@smartpay.demo' });
    priyaUser = await User.findOne({ email: 'priya@smartpay.demo' });

    const [aLogin, pLogin, adLogin] = await Promise.all([
      request(app).post('/api/auth/login').send({ identifier: 'aarav@smartpay.demo', password: 'SmartPay@2026!' }),
      request(app).post('/api/auth/login').send({ identifier: 'priya@smartpay.demo', password: 'SmartPay@2026!' }),
      request(app).post('/api/auth/login').send({ identifier: 'admin@smartpay.demo', password: 'SmartPay@2026!' }),
    ]);
    aaravToken = aLogin.body.data.accessToken;
    priyaToken = pLogin.body.data.accessToken;
    adminToken = adLogin.body.data.accessToken;
  });

  test('Transfers ₹500 with atomic balance update and double-entry ledger entries', async () => {
    const beforeSender = (await Wallet.findOne({ userId: aaravUser._id })).balance;
    const beforeRecipient = (await Wallet.findOne({ userId: priyaUser._id })).balance;

    const res = await request(app)
      .post('/api/wallet/transfer')
      .set('Authorization', `Bearer ${aaravToken}`)
      .set('Idempotency-Key', 'TEST-TXN-500-A')
      .send({
        recipientIdentifier: priyaUser.smartPayId,
        amount: 500,
        description: 'Unit test transfer',
      });

    expect(res.status).toBe(201);
    const afterSender = (await Wallet.findOne({ userId: aaravUser._id })).balance;
    const afterRecipient = (await Wallet.findOne({ userId: priyaUser._id })).balance;

    expect(afterSender).toBe(beforeSender - 500);
    expect(afterRecipient).toBe(beforeRecipient + 500);

    const debitLedger = await LedgerEntry.findOne({
      transactionId: res.body.data.transaction._id,
      entryType: 'DEBIT',
    });
    const creditLedger = await LedgerEntry.findOne({
      transactionId: res.body.data.recipientTransaction._id,
      entryType: 'CREDIT',
    });
    expect(debitLedger.balanceAfter).toBe(afterSender);
    expect(creditLedger.balanceAfter).toBe(afterRecipient);
  });

  test('Prevents duplicate deduction when identical Idempotency-Key is submitted twice', async () => {
    const beforeSender = (await Wallet.findOne({ userId: aaravUser._id })).balance;

    const first = await request(app)
      .post('/api/wallet/transfer')
      .set('Authorization', `Bearer ${aaravToken}`)
      .set('Idempotency-Key', 'DUP-KEY-999')
      .send({ recipientIdentifier: priyaUser.smartPayId, amount: 200 });
    expect(first.status).toBe(201);

    const second = await request(app)
      .post('/api/wallet/transfer')
      .set('Authorization', `Bearer ${aaravToken}`)
      .set('Idempotency-Key', 'DUP-KEY-999')
      .send({ recipientIdentifier: priyaUser.smartPayId, amount: 200 });
    expect(second.status).toBe(200);
    expect(second.body.data.deduplicated).toBe(true);

    const afterSender = (await Wallet.findOne({ userId: aaravUser._id })).balance;
    expect(afterSender).toBe(beforeSender - 200);
  });

  test('Rejects transfer when wallet balance is insufficient', async () => {
    const res = await request(app)
      .post('/api/wallet/transfer')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ recipientIdentifier: priyaUser.smartPayId, amount: 99999 });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INSUFFICIENT_BALANCE');
  });

  test('Protects balance under concurrent transfer requests', async () => {
    // Priya has ~18,900. Send two concurrent transfers of 12,000 each -> only one can succeed!
    const currentBal = (await Wallet.findOne({ userId: priyaUser._id })).balance;
    const eachAmount = Math.floor(currentBal * 0.65);

    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/wallet/transfer')
        .set('Authorization', `Bearer ${priyaToken}`)
        .set('Idempotency-Key', 'CONC-1')
        .send({ recipientIdentifier: aaravUser.smartPayId, amount: eachAmount }),
      request(app)
        .post('/api/wallet/transfer')
        .set('Authorization', `Bearer ${priyaToken}`)
        .set('Idempotency-Key', 'CONC-2')
        .send({ recipientIdentifier: aaravUser.smartPayId, amount: eachAmount }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 400]);

    const finalBal = (await Wallet.findOne({ userId: priyaUser._id })).balance;
    expect(finalBal).toBe(currentBal - eachAmount);
  });

  test('Records simulated failed payment without changing wallet balances', async () => {
    const beforeBal = (await Wallet.findOne({ userId: aaravUser._id })).balance;
    const res = await request(app)
      .post('/api/wallet/transfer')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        recipientIdentifier: priyaUser.smartPayId,
        amount: 300,
        simulateFailure: true,
      });

    expect(res.status).toBe(200);
    expect(res.body.data.transaction.status).toBe('FAILED');
    const afterBal = (await Wallet.findOne({ userId: aaravUser._id })).balance;
    expect(afterBal).toBe(beforeBal);
  });

  test('Processes refund decision and credits wallet with consistent ledger', async () => {
    const transferRes = await request(app)
      .post('/api/wallet/transfer')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ recipientIdentifier: priyaUser.smartPayId, amount: 250 });
    const txnId = transferRes.body.data.transaction._id;
    const balAfterTransfer = (await Wallet.findOne({ userId: aaravUser._id })).balance;

    const reqRefund = await request(app)
      .post('/api/refunds')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ transactionId: txnId, reason: 'Duplicate simulated charge' });
    expect(reqRefund.status).toBe(201);

    const approveRefund = await request(app)
      .patch(`/api/refunds/${reqRefund.body.data.refund._id}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'COMPLETED', reviewNotes: 'Verified' });
    expect(approveRefund.status).toBe(200);

    const balAfterRefund = (await Wallet.findOne({ userId: aaravUser._id })).balance;
    expect(balAfterRefund).toBe(balAfterTransfer + 250);

    // Download PDF receipt for transaction
    const receiptRes = await request(app)
      .get(`/api/transactions/${txnId}/receipt`)
      .set('Authorization', `Bearer ${aaravToken}`);
    expect(receiptRes.status).toBe(200);
    expect(receiptRes.headers['content-type']).toContain('application/pdf');
  });
});

describe('7-Step Send Money Payment Workflow & Scenarios A-G (/api/payments)', () => {
  let aaravToken;
  let priyaToken;
  let aaravUser;
  let priyaUser;
  let supportUser;

  beforeAll(async () => {
    aaravUser = await User.findOne({ email: 'aarav@smartpay.demo' });
    priyaUser = await User.findOne({ email: 'priya@smartpay.demo' });
    supportUser = await User.findOne({ email: 'support@smartpay.demo' });

    const [aLogin, pLogin] = await Promise.all([
      request(app).post('/api/auth/login').send({ identifier: 'aarav@smartpay.demo', password: 'SmartPay@2026!' }),
      request(app).post('/api/auth/login').send({ identifier: 'priya@smartpay.demo', password: 'SmartPay@2026!' }),
    ]);
    aaravToken = aLogin.body.data.accessToken;
    priyaToken = pLogin.body.data.accessToken;

    // Seeded users start without any pre-set PIN so every user creates their own
    expect(aLogin.body.data.user.hasTransactionPin).toBe(false);
    expect(pLogin.body.data.user.hasTransactionPin).toBe(false);

    // Aarav creates his own 4-digit SmartPay PIN
    const createAaravPin = await request(app)
      .post('/api/users/transaction-pin')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ pin: '1234' });
    expect(createAaravPin.status).toBe(200);
    expect(createAaravPin.body.data.user.hasTransactionPin).toBe(true);
  });

  test('Scenario A & G: Saved recipient 7-step flow, step-skip guards, Back-to-Edit, and duplicate confirm prevention', async () => {
    const balBefore = (await Wallet.findOne({ userId: aaravUser._id })).balance;

    // Step 1: Enter recipient & amount -> DRAFT (no deduction, risk hidden)
    const createRes = await request(app)
      .post('/api/payments/intents')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        recipientIdentifier: priyaUser.smartPayId,
        amount: 200,
        description: 'Initial amount',
      });
    expect(createRes.status).toBe(201);
    const intentId = createRes.body.data.intent.id;
    expect(createRes.body.data.intent.workflowStatus).toBe('DRAFT');
    expect(createRes.body.data.intent.nextStep).toBe('REVIEW');
    expect(createRes.body.data.intent.riskLevel).toBeUndefined();

    // Skipping Step 2 Review (calling PIN or Confirm directly) must fail with REVIEW_REQUIRED
    const skipReviewPin = await request(app)
      .post('/api/payments/verify-transaction-pin')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ intentId, pin: '1234' });
    expect(skipReviewPin.status).toBe(403);
    expect(skipReviewPin.body.code).toBe('REVIEW_REQUIRED');

    const skipReviewConfirm = await request(app)
      .post(`/api/payments/intents/${intentId}/confirm`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ authorizationChallenge: 'fake-challenge-skip-attempt' });
    expect(skipReviewConfirm.status).toBe(403);
    expect(skipReviewConfirm.body.code).toBe('REVIEW_REQUIRED');

    // Back-to-Edit while DRAFT allows updating amount & description cleanly
    const editRes = await request(app)
      .put(`/api/payments/intents/${intentId}`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        recipientIdentifier: priyaUser.smartPayId,
        amount: 150,
        description: '7-step lunch split',
      });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.intent.amount).toBe(150);

    // Step 2: Review details -> REVIEWED
    const reviewRes = await request(app)
      .post(`/api/payments/intents/${intentId}/review`)
      .set('Authorization', `Bearer ${aaravToken}`);
    expect(reviewRes.status).toBe(200);
    expect(reviewRes.body.data.intent.workflowStatus).toBe('REVIEWED');
    expect(reviewRes.body.data.intent.nextStep).toBe('PIN');
    expect(reviewRes.body.data.intent.estimatedBalanceAfter).toBe(balBefore - 150);
    expect((await Wallet.findOne({ userId: aaravUser._id })).balance).toBe(balBefore);

    // Skipping PIN verification must fail
    const skipPinTrust = await request(app)
      .post(`/api/payments/intents/${intentId}/trust`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ trustSelection: 'I_TRUST', authorizationChallenge: 'fake-challenge-skip-attempt' });
    expect(skipPinTrust.status).toBe(403);
    expect(skipPinTrust.body.code).toBe('PIN_VERIFICATION_REQUIRED');

    // Step 3: Correct SmartPay PIN via POST /api/payments/verify-transaction-pin skips Trust -> READY_TO_PAY
    const goodPinRes = await request(app)
      .post('/api/payments/verify-transaction-pin')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ intentId, pin: '1234' });
    expect(goodPinRes.status).toBe(200);
    expect(goodPinRes.body.data.intent.workflowStatus).toBe('READY_TO_PAY');
    expect(goodPinRes.body.data.intent.nextStep).toBe('CONFIRM');
    expect(goodPinRes.body.data.intent.requiresTrustVerification).toBe(false);
    const challenge = goodPinRes.body.data.authorizationChallenge;
    expect(challenge).toBeTruthy();
    expect((await Wallet.findOne({ userId: aaravUser._id })).balance).toBe(balBefore);

    // Step 5 & 6 + Scenario G: Submitting confirm concurrently/twice only executes ONCE
    const [confirm1, confirm2] = await Promise.all([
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
    const statuses = [confirm1.status, confirm2.status].sort((a, b) => a - b);
    expect(statuses[0]).toBe(201);
    expect([403, 409]).toContain(statuses[1]);

    const successConfirm = confirm1.status === 201 ? confirm1 : confirm2;
    expect(successConfirm.body.data.intent.workflowStatus).toBe('SUCCESS');
    expect(successConfirm.body.data.intent.nextStep).toBe('RESULT');
    expect(successConfirm.body.data.transaction.amount).toBe(150);
    expect((await Wallet.findOne({ userId: aaravUser._id })).balance).toBe(balBefore - 150);
  });

  test('Scenario B & D: Unknown recipient trust check, explicit caution for I_DO_NOT_KNOW, I_DO_NOT_TRUST cancellation & I_TRUST completion', async () => {
    const balBefore = (await Wallet.findOne({ userId: aaravUser._id })).balance;

    // Scenario D: Untrusted recipient cancelled cleanly without deduction
    const createCancel = await request(app)
      .post('/api/payments/intents')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ recipientIdentifier: supportUser.smartPayId, amount: 100, description: 'Untrusted test' });
    const cancelId = createCancel.body.data.intent.id;

    await request(app)
      .post(`/api/payments/intents/${cancelId}/review`)
      .set('Authorization', `Bearer ${aaravToken}`);

    const pinCancel = await request(app)
      .post('/api/payments/verify-transaction-pin')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ intentId: cancelId, pin: '1234' });
    expect(pinCancel.body.data.intent.workflowStatus).toBe('PIN_VERIFIED');
    expect(pinCancel.body.data.intent.nextStep).toBe('TRUST');

    // Skipping Step 4 Trust fails with TRUST_VERIFICATION_REQUIRED
    const skipTrustConfirm = await request(app)
      .post(`/api/payments/intents/${cancelId}/confirm`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ authorizationChallenge: pinCancel.body.data.authorizationChallenge });
    expect(skipTrustConfirm.status).toBe(403);
    expect(skipTrustConfirm.body.code).toBe('TRUST_VERIFICATION_REQUIRED');

    // I_DO_NOT_KNOW without explicit awareness checkbox must fail
    const noCautionAck = await request(app)
      .post(`/api/payments/intents/${cancelId}/trust`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        trustSelection: 'I_DO_NOT_KNOW',
        cautionAcknowledged: false,
        authorizationChallenge: pinCancel.body.data.authorizationChallenge,
      });
    expect(noCautionAck.status).toBe(400);
    expect(noCautionAck.body.code).toBe('CAUTION_CONFIRMATION_REQUIRED');

    // Select I_DO_NOT_TRUST -> stops workflow & zero balance deduction
    const doNotTrustRes = await request(app)
      .post(`/api/payments/intents/${cancelId}/trust`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        trustSelection: 'I_DO_NOT_TRUST',
        authorizationChallenge: pinCancel.body.data.authorizationChallenge,
      });
    expect(doNotTrustRes.status).toBe(200);
    expect(doNotTrustRes.body.data.cancelled).toBe(true);
    expect(doNotTrustRes.body.data.intent.workflowStatus).toBe('CANCELLED');
    expect((await Wallet.findOne({ userId: aaravUser._id })).balance).toBe(balBefore);

    // Scenario B: Unknown recipient approved via I_TRUST completes payment with rotated challenge
    const createOk = await request(app)
      .post('/api/payments/intents')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ recipientIdentifier: supportUser.smartPayId, amount: 120, description: 'Trusted unknown recipient' });
    const okId = createOk.body.data.intent.id;

    await request(app)
      .post(`/api/payments/intents/${okId}/review`)
      .set('Authorization', `Bearer ${aaravToken}`);

    const pinOk = await request(app)
      .post('/api/payments/verify-transaction-pin')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ intentId: okId, pin: '1234' });
    const preTrustChallenge = pinOk.body.data.authorizationChallenge;

    const trustOk = await request(app)
      .post(`/api/payments/intents/${okId}/trust`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ trustSelection: 'I_TRUST', authorizationChallenge: preTrustChallenge });
    expect(trustOk.status).toBe(200);
    expect(trustOk.body.data.intent.workflowStatus).toBe('READY_TO_PAY');
    const finalChallenge = trustOk.body.data.authorizationChallenge;
    expect(finalChallenge).toBeTruthy();
    expect(finalChallenge).not.toBe(preTrustChallenge);

    // Stale pre-trust challenge cannot execute confirm
    const staleConfirm = await request(app)
      .post(`/api/payments/intents/${okId}/confirm`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ authorizationChallenge: preTrustChallenge });
    expect(staleConfirm.status).toBe(403);
    expect(staleConfirm.body.code).toBe('INVALID_AUTH_CHALLENGE');

    const confirmOk = await request(app)
      .post(`/api/payments/intents/${okId}/confirm`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ authorizationChallenge: finalChallenge });
    expect(confirmOk.status).toBe(201);
    expect(confirmOk.body.data.intent.workflowStatus).toBe('SUCCESS');
    expect(confirmOk.body.data.walletBalance).toBe(balBefore - 120);
  });

  test('Scenario C: Incorrect PIN blocks progression and preserves balance', async () => {
    const balBefore = (await Wallet.findOne({ userId: aaravUser._id })).balance;
    const createRes = await request(app)
      .post('/api/payments/intents')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ recipientIdentifier: priyaUser.smartPayId, amount: 75 });
    const intentId = createRes.body.data.intent.id;

    await request(app)
      .post(`/api/payments/intents/${intentId}/review`)
      .set('Authorization', `Bearer ${aaravToken}`);

    const badPin = await request(app)
      .post('/api/payments/verify-transaction-pin')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ intentId, pin: '9999' });
    expect(badPin.status).toBe(401);
    expect(badPin.body.code).toBe('INVALID_TRANSACTION_PIN');

    const intentState = await request(app)
      .get(`/api/payments/intents/${intentId}`)
      .set('Authorization', `Bearer ${aaravToken}`);
    expect(intentState.body.data.intent.workflowStatus).toBe('REVIEWED');
    expect((await Wallet.findOne({ userId: aaravUser._id })).balance).toBe(balBefore);
  });

  test('Scenario E & F: Mandatory high-risk block cannot be bypassed & insufficient balance is rejected', async () => {
    const balBefore = (await Wallet.findOne({ userId: aaravUser._id })).balance;

    // Scenario F: Insufficient balance (> available wallet balance) rejected cleanly at Step 1
    const overBal = await request(app)
      .post('/api/payments/intents')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ recipientIdentifier: priyaUser.smartPayId, amount: 99000 });
    expect(overBal.status).toBe(400);
    expect(overBal.body.code).toBe('INSUFFICIENT_BALANCE');

    // Scenario E: High-risk recipient enforced after PIN verification
    const createRisk = await request(app)
      .post('/api/payments/intents')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ recipientIdentifier: 'scamalert0001@smartpay', amount: 100, description: 'Suspicious check' });
    const riskId = createRisk.body.data.intent.id;

    await request(app)
      .post(`/api/payments/intents/${riskId}/review`)
      .set('Authorization', `Bearer ${aaravToken}`);

    const pinRisk = await request(app)
      .post('/api/payments/verify-transaction-pin')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ intentId: riskId, pin: '1234' });
    expect(pinRisk.status).toBe(200);
    expect(pinRisk.body.data.intent.mandatoryBlocked).toBe(true);
    expect(pinRisk.body.data.intent.nextStep).toBe('TRUST');

    const bypassAttempt = await request(app)
      .post(`/api/payments/intents/${riskId}/trust`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ trustSelection: 'I_TRUST', authorizationChallenge: pinRisk.body.data.authorizationChallenge });
    expect(bypassAttempt.status).toBe(403);
    expect(bypassAttempt.body.code).toBe('MANDATORY_HIGH_RISK_BLOCKED');

    const confirmBlocked = await request(app)
      .post(`/api/payments/intents/${riskId}/confirm`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ authorizationChallenge: pinRisk.body.data.authorizationChallenge });
    expect(confirmBlocked.status).toBe(403);
    expect(confirmBlocked.body.code).toBe('MANDATORY_HIGH_RISK_BLOCKED');
    expect((await Wallet.findOne({ userId: aaravUser._id })).balance).toBe(balBefore);
  });

  test('Allows user to create their own simulated PIN and update it with currentPin or password reauth', async () => {
    // Priya sets her own initial 4-digit PIN (no prior password needed for first-time setup)
    const firstPin = await request(app)
      .post('/api/users/transaction-pin')
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ pin: '1357' });
    expect(firstPin.status).toBe(200);
    expect(firstPin.body.data.user.hasTransactionPin).toBe(true);

    // Updating an existing PIN requires valid currentPin or currentPassword
    const badReauth = await request(app)
      .post('/api/users/transaction-pin')
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ pin: '5678', currentPin: '9999' });
    expect(badReauth.status).toBe(401);

    const updatePin = await request(app)
      .post('/api/users/transaction-pin')
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ pin: '5678', currentPin: '1357' });
    expect(updatePin.status).toBe(200);
    expect(updatePin.body.data.user.hasTransactionPin).toBe(true);

    const intentRes = await request(app)
      .post('/api/payments/intents')
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ recipientIdentifier: aaravUser.smartPayId, amount: 50 });
    const intentId = intentRes.body.data.intent.id;

    await request(app)
      .post(`/api/payments/intents/${intentId}/review`)
      .set('Authorization', `Bearer ${priyaToken}`);

    const oldPinFail = await request(app)
      .post('/api/payments/verify-transaction-pin')
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ intentId, pin: '1357' });
    expect(oldPinFail.status).toBe(401);

    const newPinPass = await request(app)
      .post('/api/payments/verify-transaction-pin')
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ intentId, pin: '5678' });
    expect(newPinPass.status).toBe(200);
  });

  test('Allows sending money to any external customer (UPI ID / unregistered mobile) and enforces risk checks', async () => {
    const startBal = (await Wallet.findOne({ userId: aaravUser._id })).balance;

    // 1. 7-step flow to external UPI customer (not in SmartPay User directory)
    const createExt = await request(app)
      .post('/api/payments/intents')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        recipientIdentifier: 'ramesh.store@okaxis',
        amount: 150,
        description: 'Kirana external UPI payment',
      });
    expect(createExt.status).toBe(201);
    const extIntent = createExt.body.data.intent;
    expect(extIntent.recipientType).toBe('EXTERNAL_CUSTOMER');
    expect(extIntent.isExternalRecipient).toBe(true);
    expect(extIntent.recipientName).toBe('Ramesh Store');
    expect(extIntent.recipientIdentifier).toBe('ramesh.store@okaxis');

    const revExt = await request(app)
      .post(`/api/payments/intents/${extIntent.id}/review`)
      .set('Authorization', `Bearer ${aaravToken}`);
    expect(revExt.status).toBe(200);

    const pinExt = await request(app)
      .post('/api/payments/verify-transaction-pin')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ intentId: extIntent.id, pin: '1234' });
    expect(pinExt.status).toBe(200);
    expect(pinExt.body.data.intent.isUnknownRecipient).toBe(true);
    expect(pinExt.body.data.intent.requiresTrustVerification).toBe(true);
    expect(pinExt.body.data.intent.nextStep).toBe('TRUST');

    const trustExt = await request(app)
      .post(`/api/payments/intents/${extIntent.id}/trust`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        trustSelection: 'I_TRUST',
        authorizationChallenge: pinExt.body.data.authorizationChallenge,
      });
    expect(trustExt.status).toBe(200);
    expect(trustExt.body.data.intent.nextStep).toBe('CONFIRM');

    const confirmExt = await request(app)
      .post(`/api/payments/intents/${extIntent.id}/confirm`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ authorizationChallenge: trustExt.body.data.authorizationChallenge });
    expect(confirmExt.status).toBe(201);
    expect(confirmExt.body.data.intent.workflowStatus).toBe('SUCCESS');
    expect(confirmExt.body.data.transaction.paymentMethod).toBe('EXTERNAL_TRANSFER_SIMULATED');
    expect(confirmExt.body.data.transaction.counterpartyUserId).toBeNull();
    expect(confirmExt.body.data.walletBalance).toBe(startBal - 150);

    const extLedger = await LedgerEntry.findOne({ transactionId: confirmExt.body.data.transaction._id });
    expect(extLedger).toBeTruthy();
    expect(extLedger.entryType).toBe('DEBIT');
    expect(extLedger.amount).toBe(150);

    // 2. Direct /api/wallet/transfer to an unregistered external mobile number
    const directExt = await request(app)
      .post('/api/wallet/transfer')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        recipientIdentifier: '9876500099',
        amount: 75,
        description: 'External mobile transfer',
        trustSelection: 'I_TRUST',
      });
    expect(directExt.status).toBe(201);
    expect(directExt.body.data.recipientTransaction).toBeNull();
    expect(directExt.body.data.transaction.paymentMethod).toBe('EXTERNAL_TRANSFER_SIMULATED');
    expect(directExt.body.data.transaction.recipientName).toBe('Customer (9876500099)');
    expect((await Wallet.findOne({ userId: aaravUser._id })).balance).toBe(startBal - 225);

    // 3. Phone with +91 formatting matching a registered SmartPay user still resolves internally
    const normalizedInternal = await request(app)
      .post('/api/payments/intents')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ recipientIdentifier: `+91 ${priyaUser.mobile}`, amount: 10 });
    expect(normalizedInternal.status).toBe(201);
    expect(normalizedInternal.body.data.intent.recipientType).toBe('SMARTPAY_USER');
    expect(normalizedInternal.body.data.intent.isExternalRecipient).toBe(false);
    expect(normalizedInternal.body.data.intent.recipientIdentifier).toBe(priyaUser.smartPayId);

    // 4. Blocked high-risk external identifier is still rejected cleanly
    await KnownRiskIdentifier.create({
      identifier: 'fraud.external@fakeupi',
      riskLevel: 'HIGH_RISK',
      reason: 'Reported scam external handle',
      isBlocked: true,
    });
    const blockedDirect = await request(app)
      .post('/api/wallet/transfer')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        recipientIdentifier: 'fraud.external@fakeupi',
        amount: 50,
        trustSelection: 'I_TRUST',
      });
    expect(blockedDirect.status).toBe(403);
    expect(blockedDirect.body.code).toBe('HIGH_RISK_BLOCKED');
    expect((await Wallet.findOne({ userId: aaravUser._id })).balance).toBe(startBal - 225);
  });
});
