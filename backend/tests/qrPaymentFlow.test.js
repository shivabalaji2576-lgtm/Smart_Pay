const request = require('supertest');
const QRCode = require('qrcode');
const app = require('../src/app');
const User = require('../src/models/User');
const Wallet = require('../src/models/Wallet');
const { Transaction } = require('../src/models/Transaction');
const { setupTestDb, teardownTestDb } = require('./testSetup');

describe('QR Scanner Decoding, Standard UPI Parsing & End-to-End QR Payment Flow', () => {
  let aaravToken;
  let priyaToken;
  let aaravUser;
  let priyaUser;

  beforeAll(async () => {
    await setupTestDb();
    const [aLogin, pLogin] = await Promise.all([
      request(app).post('/api/auth/login').send({
        identifier: 'aarav@smartpay.demo',
        password: 'SmartPay@2026!',
      }),
      request(app).post('/api/auth/login').send({
        identifier: 'priya@smartpay.demo',
        password: 'SmartPay@2026!',
      }),
    ]);
    aaravToken = aLogin.body.data.accessToken;
    priyaToken = pLogin.body.data.accessToken;
    aaravUser = await User.findOne({ email: 'aarav@smartpay.demo' });
    priyaUser = await User.findOne({ email: 'priya@smartpay.demo' });

    // Configure 6-digit PIN for Priya for full 6-digit PIN tests
    const pinSetup = await request(app)
      .post('/api/users/transaction-pin')
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ pin: '654321' });
    expect(pinSetup.status).toBe(200);
    expect(pinSetup.body.data.user.transactionPinLength).toBe(6);

    // Ensure healthy balances for test scenarios
    await Wallet.updateOne({ userId: aaravUser._id }, { $set: { balance: 15000 } });
    await Wallet.updateOne({ userId: priyaUser._id }, { $set: { balance: 10000 } });
  });

  afterAll(async () => {
    await teardownTestDb();
  });

  test('Decodes generated PhonePe/GPay UPI PNG QR image end-to-end via image upload', async () => {
    const upiUri =
      'upi://pay?pa=teacorner@ybl&pn=Tea%20Corner&cu=INR&tn=Morning%20Tea&tr=ORD9901&mc=5814';
    const dataUrl = await QRCode.toDataURL(upiUri, { width: 320, margin: 2 });

    const scanRes = await request(app)
      .post('/api/qr/scan')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ imageBase64: dataUrl });

    expect(scanRes.status).toBe(200);
    const decoded = scanRes.body.data.decoded;
    expect(decoded.destination).toBe('teacorner@ybl');
    expect(decoded.claimedMerchantName).toBe('Tea Corner');
    expect(decoded.currency).toBe('INR');
    expect(decoded.transactionNote).toBe('Morning Tea');
    expect(decoded.transactionReference).toBe('ORD9901');
    expect(decoded.merchantCategory).toBe('5814');
    expect(decoded.isFixedAmount).toBe(false);
    expect(decoded.amount).toBeNull();
  });

  test('Supports PhonePe, GPay (tez), Paytm (paytmmp), BHIM deep-link schemes and rejects unsupported/malformed QRs with exact copy', async () => {
    const schemes = [
      'phonepe://pay?pa=merchant@ybl&pn=PhonePe%20Shop&am=45.50&cu=INR',
      'tez://upi/pay?pa=coffee@okaxis&pn=GPay%20Cafe&cu=INR',
      'paytmmp://pay?pa=bakery@paytm&pn=Paytm%20Bake&am=120&cu=INR',
      'bhim://pay?pa=store@upi&pn=BHIM%20Mart&cu=INR',
    ];
    for (const payload of schemes) {
      const res = await request(app)
        .post('/api/qr/verify')
        .set('Authorization', `Bearer ${aaravToken}`)
        .send({ rawPayload: payload });
      expect(res.status).toBe(200);
      expect(res.body.data.status).not.toBe('INVALID_QR');
      expect(res.body.data.decoded).toBeTruthy();
    }

    // Rejects unverified, self-created, unsigned, plain-ID, mobile, URL, and fake-handle QRs
    const rejectedPayloads = [
      '9876543211',
      'tel:9876543211',
      'user@gmail.com',
      'https://example.com/pay?pa=shop@ybl',
      JSON.stringify({ destination: 'priya3211@smartpay', name: 'Self Crafted' }),
      JSON.stringify({ protocol: 'SMARTPAY_QR_V1', destination: 'priya3211@smartpay', name: 'Forged' }),
      'upi://pay?pa=scammer@fakehandle&pn=Fake%20Merchant',
      'upi://pay?pa=barefake@ybl',
      'upi://pay?pa=nonexistent999@smartpay&pn=Ghost',
    ];
    for (const rawPayload of rejectedPayloads) {
      const blocked = await request(app)
        .post('/api/payments/qr-intents')
        .set('Authorization', `Bearer ${aaravToken}`)
        .send({ rawPayload, scanMethod: 'CAMERA' });
      expect(blocked.status).toBe(400);
    }

    // Swapped and suspicious QRs are strictly blocked even if allowRiskyProceed is passed
    const swappedBlocked = await request(app)
      .post('/api/payments/qr-intents')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        rawPayload: JSON.stringify({
          protocol: 'SMARTPAY_QR_V1',
          destination: 'priya3211@smartpay',
          merchantName: 'FreshMart Organics Pvt Ltd',
          qrDestinationId: 'QR-DEST-FRESHMART-001',
        }),
        allowRiskyProceed: true,
      });
    expect(swappedBlocked.status).toBe(403);
    expect(swappedBlocked.body.code).toBe('QR_DESTINATION_MISMATCH');

    const suspiciousBlocked = await request(app)
      .post('/api/payments/qr-intents')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        rawPayload: 'upi://pay?pa=scamalert0001@smartpay&pn=Lucky%20Claim',
        allowRiskyProceed: true,
      });
    expect(suspiciousBlocked.status).toBe(403);
    expect(suspiciousBlocked.body.code).toBe('QR_REPORTED_SUSPICIOUS');

    // Authorized bank-account IFSC & BharatQR payment QRs succeed cleanly
    const bankIfscQr = await request(app)
      .post('/api/payments/qr-intents')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        rawPayload: 'upi://pay?pa=1234567890@SBIN0001234.ifsc.npci&pn=Bank%20Account%20Merchant',
        scanMethod: 'CAMERA',
      });
    expect(bankIfscQr.status).toBe(201);
    expect(bankIfscQr.body.data.verification.status).toBe('VERIFIED_PAYMENT_QR');
    expect(bankIfscQr.body.data.verification.isVerifiedPaymentQr).toBe(true);

    // Unsupported valid non-payment QR (plain website URL, Wi-Fi QR)
    const unsupportedWeb = await request(app)
      .post('/api/payments/qr-intents')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ rawPayload: 'https://example.com/menu', scanMethod: 'CAMERA' });
    expect(unsupportedWeb.status).toBe(400);
    expect(unsupportedWeb.body.message).toBe('This QR code is not a supported payment QR.');

    const unsupportedWifi = await request(app)
      .post('/api/payments/qr-intents')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ rawPayload: 'WIFI:S:CafeNet;T:WPA;P:pass123;;', scanMethod: 'CAMERA' });
    expect(unsupportedWifi.status).toBe(400);
    expect(unsupportedWifi.body.message).toBe('This QR code is not a supported payment QR.');

    // Malformed UPI / JSON / EMV QR
    const malformedUpi = await request(app)
      .post('/api/payments/qr-intents')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ rawPayload: 'upi://pay?pn=MissingPayee', scanMethod: 'CAMERA' });
    expect(malformedUpi.status).toBe(400);
    expect(malformedUpi.body.message).toBe('Invalid QR code. Please scan again.');

    const malformedAmt = await request(app)
      .post('/api/payments/qr-intents')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ rawPayload: 'upi://pay?pa=shop@upi&am=-50', scanMethod: 'CAMERA' });
    expect(malformedAmt.status).toBe(400);
    expect(malformedAmt.body.message).toBe('Invalid QR code. Please scan again.');
  });

  test('Full SmartPay internal QR flow: Scan -> Details (Send Money saves without debit) -> 6-digit PIN -> Confirm & Pay -> Shared transferId -> PDF receipt', async () => {
    const startPriya = (await Wallet.findOne({ userId: priyaUser._id })).balance;
    const startAarav = (await Wallet.findOne({ userId: aaravUser._id })).balance;

    // 1. Generate Aarav's real server-issued single-use SmartPay QR and scan it as Priya
    const aaravQrRes = await request(app)
      .post('/api/qr/generate')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({});
    expect(aaravQrRes.status).toBe(200);

    const createRes = await request(app)
      .post('/api/payments/qr-intents')
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({
        rawPayload: aaravQrRes.body.data.payloadString,
        scanMethod: 'CAMERA',
      });
    expect(createRes.status).toBe(201);
    const intent = createRes.body.data.intent;
    expect(intent.workflowStatus).toBe('PAYMENT_INTENT_CREATED');
    expect(intent.flowType).toBe('QR_PAYMENT');

    // Step-skip guard: cannot verify PIN before Send Money on details
    const skipToPin = await request(app)
      .post('/api/payments/verify-transaction-pin')
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ intentId: intent.id, pin: '654321' });
    expect(skipToPin.status).toBe(403);

    // 2. Click "Send Money" on Details -> saves details ONLY, ZERO wallet deduction
    const detailsRes = await request(app)
      .post(`/api/payments/intents/${intent.id}/qr-details`)
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ amount: 350, note: 'Book Share' });
    expect(detailsRes.status).toBe(200);
    expect(detailsRes.body.data.intent.workflowStatus).toBe('PAYMENT_DETAILS_REVIEWED');
    expect((await Wallet.findOne({ userId: priyaUser._id })).balance).toBe(startPriya);

    // Step-skip guard: cannot confirm before PIN verification
    const skipConfirm = await request(app)
      .post(`/api/payments/intents/${intent.id}/confirm`)
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ authorizationChallenge: 'fake-challenge-string-0000' });
    expect(skipConfirm.status).toBe(403);

    // Wrong 6-digit PIN fails cleanly
    const wrongPin = await request(app)
      .post('/api/payments/verify-transaction-pin')
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ intentId: intent.id, pin: '111111' });
    expect(wrongPin.status).toBe(401);

    // 3. Correct 6-digit PIN advances to READY_TO_CONFIRM without deducting balance
    const pinRes = await request(app)
      .post('/api/payments/verify-transaction-pin')
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ intentId: intent.id, pin: '654321' });
    expect(pinRes.status).toBe(200);
    expect(pinRes.body.data.intent.workflowStatus).toBe('READY_TO_CONFIRM');
    const challenge = pinRes.body.data.authorizationChallenge;
    expect(challenge).toBeTruthy();
    expect((await Wallet.findOne({ userId: priyaUser._id })).balance).toBe(startPriya);

    // Reload recovery check (GET intent recovers state intact)
    const reloadRes = await request(app)
      .get(`/api/payments/intents/${intent.id}`)
      .set('Authorization', `Bearer ${priyaToken}`);
    expect(reloadRes.status).toBe(200);
    expect(reloadRes.body.data.intent.workflowStatus).toBe('READY_TO_CONFIRM');
    expect(reloadRes.body.data.intent.amount).toBe(350);

    // 4. Confirm & Pay settles atomically & links sender+receiver records via shared transferId
    const confirmRes = await request(app)
      .post(`/api/payments/intents/${intent.id}/confirm`)
      .set('Authorization', `Bearer ${priyaToken}`)
      .set('Idempotency-Key', intent.intentRef)
      .send({ authorizationChallenge: challenge, idempotencyKey: intent.intentRef });
    expect(confirmRes.status).toBe(201);
    expect(confirmRes.body.data.intent.workflowStatus).toBe('SUCCESS');
    const txn = confirmRes.body.data.transaction;
    expect(txn.transferId).toMatch(/^TRF/);

    const endPriya = (await Wallet.findOne({ userId: priyaUser._id })).balance;
    const endAarav = (await Wallet.findOne({ userId: aaravUser._id })).balance;
    expect(endPriya).toBe(startPriya - 350);
    expect(endAarav).toBe(startAarav + 350);

    const pairedTxns = await Transaction.find({ transferId: txn.transferId });
    expect(pairedTxns.length).toBe(2);
    expect(pairedTxns.map((t) => t.direction).sort()).toEqual(['CREDIT', 'DEBIT']);

    // Duplicate Confirm & Pay with same idempotencyKey must NOT debit twice
    const dupConfirm = await request(app)
      .post(`/api/payments/intents/${intent.id}/confirm`)
      .set('Authorization', `Bearer ${priyaToken}`)
      .set('Idempotency-Key', intent.intentRef)
      .send({ authorizationChallenge: challenge, idempotencyKey: intent.intentRef });
    expect(dupConfirm.status).toBe(201);
    expect(dupConfirm.body.data.deduplicated).toBe(true);
    expect((await Wallet.findOne({ userId: priyaUser._id })).balance).toBe(startPriya - 350);

    // 5. Receipt PDF endpoint generates downloadable PDF
    const receiptRes = await request(app)
      .get(`/api/transactions/${txn._id}/receipt`)
      .set('Authorization', `Bearer ${priyaToken}`);
    expect(receiptRes.status).toBe(200);
    expect(receiptRes.headers['content-type']).toContain('application/pdf');
  });

  test('Fixed-amount external UPI QR locks amount and marks unknown external recipient accurately', async () => {
    const startPriya = (await Wallet.findOne({ userId: priyaUser._id })).balance;

    const createExt = await request(app)
      .post('/api/payments/qr-intents')
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({
        rawPayload: 'upi://pay?pa=artisan@okhdfcbank&am=199&cu=INR&tr=REF888',
        scanMethod: 'IMAGE_UPLOAD',
      });
    expect(createExt.status).toBe(201);
    const intent = createExt.body.data.intent;
    // Honest fallback: no pn in QR -> keeps UPI ID rather than inventing a merchant name, not verified
    expect(intent.recipientName).toBe('artisan@okhdfcbank');
    expect(intent.isVerifiedMerchant).toBe(false);
    expect(intent.isExternalRecipient).toBe(true);
    expect(intent.qrMetadata.isFixedAmount).toBe(true);
    expect(intent.qrMetadata.am).toBe(199);

    // Reject tampering with fixed QR amount
    const tamperRes = await request(app)
      .post(`/api/payments/intents/${intent.id}/qr-details`)
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ amount: 50 });
    expect(tamperRes.status).toBe(400);
    expect(tamperRes.body.code).toBe('FIXED_AMOUNT_LOCKED');

    // Submit with fixed amount, verify PIN, Confirm & Pay
    const okDetails = await request(app)
      .post(`/api/payments/intents/${intent.id}/qr-details`)
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ amount: 199, note: 'Craft order' });
    expect(okDetails.status).toBe(200);

    const pinRes = await request(app)
      .post('/api/payments/verify-transaction-pin')
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ intentId: intent.id, pin: '654321' });
    expect(pinRes.status).toBe(200);

    const payRes = await request(app)
      .post(`/api/payments/intents/${intent.id}/confirm`)
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ authorizationChallenge: pinRes.body.data.authorizationChallenge });
    expect(payRes.status).toBe(201);
    expect(payRes.body.data.transaction.paymentMethod).toBe('EXTERNAL_TRANSFER_SIMULATED');
    expect((await Wallet.findOne({ userId: priyaUser._id })).balance).toBe(startPriya - 199);
  });

  test('Rejects self-QR payment, insufficient balance, and enforces 5-attempt PIN lockout', async () => {
    const selfQr = await request(app)
      .post('/api/payments/qr-intents')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ rawPayload: `upi://pay?pa=${aaravUser.smartPayId}&pn=Self` });
    expect(selfQr.status).toBe(400);
    expect(selfQr.body.code).toBe('SELF_TRANSFER_DISALLOWED');

    // Low balance test for Priya
    const currentBal = (await Wallet.findOne({ userId: priyaUser._id })).balance;
    const scanHigh = await request(app)
      .post('/api/payments/qr-intents')
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ rawPayload: `upi://pay?pa=${aaravUser.smartPayId}&pn=Aarav` });
    expect(scanHigh.status).toBe(201);
    const highId = scanHigh.body.data.intent.id;

    const overBal = await request(app)
      .post(`/api/payments/intents/${highId}/qr-details`)
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ amount: Math.min(99000, currentBal + 5000) });
    expect(overBal.status).toBe(400);
    expect(overBal.body.code).toBe('INSUFFICIENT_BALANCE');

    // Advance valid amount to test 5 failed PIN attempts lockout
    const validDetails = await request(app)
      .post(`/api/payments/intents/${highId}/qr-details`)
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ amount: 10 });
    expect(validDetails.status).toBe(200);

    for (let i = 0; i < 5; i++) {
      const failPin = await request(app)
        .post('/api/payments/verify-transaction-pin')
        .set('Authorization', `Bearer ${priyaToken}`)
        .send({ intentId: highId, pin: '000000' });
      expect(failPin.status).toBe(401);
    }

    const lockedRes = await request(app)
      .post('/api/payments/verify-transaction-pin')
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ intentId: highId, pin: '654321' });
    expect(lockedRes.status).toBe(423);
    expect(lockedRes.body.code).toBe('PIN_LOCKED');
    expect((await Wallet.findOne({ userId: priyaUser._id })).balance).toBe(currentBal);
  });
});
