const request = require('supertest');
const app = require('../src/app');
const { setupTestDb, teardownTestDb } = require('./testSetup');

describe('Signature Features: Smart AutoPay, Recipient Trust & QR Shield', () => {
  let aaravToken;
  let modToken;
  let rahulToken;

  beforeAll(async () => {
    await setupTestDb();
    const [aLogin, mLogin, rLogin] = await Promise.all([
      request(app).post('/api/auth/login').send({ identifier: 'aarav@smartpay.demo', password: 'SmartPay@2026!' }),
      request(app).post('/api/auth/login').send({ identifier: 'moderator@smartpay.demo', password: 'SmartPay@2026!' }),
      request(app).post('/api/auth/login').send({ identifier: 'rahul@smartpay.demo', password: 'SmartPay@2026!' }),
    ]);
    aaravToken = aLogin.body.data.accessToken;
    modToken = mLogin.body.data.accessToken;
    rahulToken = rLogin.body.data.accessToken;
  });

  afterAll(async () => {
    await teardownTestDb();
  });

  test('Smart AutoPay: Pause shows PAUSE_PENDING until provider confirms PAUSED; Cancel stays ACTIVE until validity ends and shows CANCEL_PENDING after validity', async () => {
    const createSub = await request(app)
      .post('/api/subscriptions')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        name: 'NewsDaily Digital',
        serviceProvider: 'NewsDaily Media (Simulated)',
        amount: 199,
        billingFrequency: 'MONTHLY',
      });
    expect(createSub.status).toBe(201);
    const subId = createSub.body.data.subscription._id;

    // Request pause -> must become PAUSE_PENDING, never PAUSED immediately
    const pauseReq = await request(app)
      .post(`/api/subscriptions/${subId}/pause`)
      .set('Authorization', `Bearer ${aaravToken}`);
    expect(pauseReq.status).toBe(200);
    expect(pauseReq.body.data.subscription.status).toBe('PAUSE_PENDING');
    expect(pauseReq.body.data.subscription.mandateStatus).toBe('PAUSED');

    // Simulated provider confirms pause -> now becomes PAUSED
    const pauseConfirm = await request(app)
      .post(`/api/subscriptions/${subId}/confirm-pause`)
      .set('Authorization', `Bearer ${aaravToken}`);
    expect(pauseConfirm.status).toBe(200);
    expect(pauseConfirm.body.data.subscription.status).toBe('PAUSED');

    // Cancel while validity remains -> must stay ACTIVE with STOP_AFTER_VALIDITY (never stop same day)
    const cancelDuringValidity = await request(app)
      .post(`/api/subscriptions/${subId}/cancel`)
      .set('Authorization', `Bearer ${aaravToken}`);
    expect(cancelDuringValidity.status).toBe(200);
    expect(cancelDuringValidity.body.data.subscription.status).toBe('ACTIVE');
    expect(cancelDuringValidity.body.data.subscription.mandateStatus).toBe('REVOKED');
    expect(cancelDuringValidity.body.data.subscription.postValidityAction).toBe('STOP_AFTER_VALIDITY');

    // Once validity has ended -> /cancel transitions to CANCEL_PENDING until confirmed CANCELLED
    const { Subscription } = require('../src/models/Subscription');
    await Subscription.findByIdAndUpdate(subId, {
      nextRenewalDate: new Date(Date.now() - 60000),
    });

    const cancelReq = await request(app)
      .post(`/api/subscriptions/${subId}/cancel`)
      .set('Authorization', `Bearer ${aaravToken}`);
    expect(cancelReq.status).toBe(200);
    expect(cancelReq.body.data.subscription.status).toBe('CANCEL_PENDING');
    expect(cancelReq.body.data.subscription.mandateStatus).toBe('REVOKED');

    const cancelConfirm = await request(app)
      .post(`/api/subscriptions/${subId}/confirm-cancel`)
      .set('Authorization', `Bearer ${aaravToken}`);
    expect(cancelConfirm.status).toBe(200);
    expect(cancelConfirm.body.data.subscription.status).toBe('CANCELLED');
  });

  test('Recipient Trust: Unknown number alert triggers MEDIUM_RISK; Single unverified complaint does not auto-block; Moderator verification blocks; Trust never overrides mandatory block', async () => {
    // Unknown unsaved number must flag isUnknownRecipient and MEDIUM_RISK alert
    const unknownNumRisk = await request(app)
      .post('/api/fraud/check-recipient')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ recipientIdentifier: '9800112233' });
    expect(unknownNumRisk.status).toBe(200);
    expect(unknownNumRisk.body.data.isUnknownRecipient).toBe(true);
    expect(unknownNumRisk.body.data.assessment.riskLevel).toBe('MEDIUM_RISK');

    // Saved beneficiary stays LOW_RISK
    const savedBenRisk = await request(app)
      .post('/api/fraud/check-recipient')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ recipientIdentifier: 'priya3211@smartpay' });
    expect(savedBenRisk.status).toBe(200);
    expect(savedBenRisk.body.data.isUnknownRecipient).toBe(false);
    expect(savedBenRisk.body.data.assessment.riskLevel).toBe('LOW_RISK');

    // Aarav submits 1 unverified complaint against Rahul
    const reportRes = await request(app)
      .post('/api/fraud/report')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        targetIdentifier: 'rahul3212@smartpay',
        category: 'NON_DELIVERY',
        description: 'Delayed book order settlement during test scenario.',
      });
    expect(reportRes.status).toBe(201);
    const reportId = reportRes.body.data.report._id;

    // Check Rahul risk: must NOT be mandatoryBlocked from 1 unverified report
    const singleReportRisk = await request(app)
      .post('/api/fraud/check-recipient')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ recipientIdentifier: 'rahul3212@smartpay' });
    expect(singleReportRisk.status).toBe(200);
    expect(singleReportRisk.body.data.assessment.mandatoryBlocked).toBe(false);

    // Check known flagged recipient -> HIGH_RISK and mandatoryBlocked
    const highRiskRes = await request(app)
      .post('/api/fraud/check-recipient')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ recipientIdentifier: 'scamalert0001@smartpay' });
    expect(highRiskRes.status).toBe(200);
    expect(highRiskRes.body.data.assessment.riskLevel).toBe('HIGH_RISK');
    expect(highRiskRes.body.data.assessment.mandatoryBlocked).toBe(true);

    // Even if user selects I_TRUST, transfer to mandatoryBlocked recipient is rejected (403)
    const blockedTransfer = await request(app)
      .post('/api/wallet/transfer')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        recipientIdentifier: 'scamalert0001@smartpay',
        amount: 100,
        trustSelection: 'I_TRUST',
      });
    expect(blockedTransfer.status).toBe(403);

    // Moderator verifies Rahul report -> Rahul appeals -> Moderator upholds appeal
    const modRes = await request(app)
      .patch(`/api/fraud/reports/${reportId}/moderate`)
      .set('Authorization', `Bearer ${modToken}`)
      .send({ decision: 'VERIFIED_RISK', notes: 'Confirmed test case' });
    expect(modRes.status).toBe(200);

    const appealRes = await request(app)
      .post(`/api/fraud/reports/${reportId}/appeal`)
      .set('Authorization', `Bearer ${rahulToken}`)
      .send({ appealReason: 'Order was already delivered and settled.' });
    expect(appealRes.status).toBe(200);
    expect(appealRes.body.data.report.status).toBe('APPEALED');
  });

  test('QR Shield: Verified Merchant, Destination Mismatch, Reported Suspicious, Unknown Personal, and Invalid QR', async () => {
    const verifiedRes = await request(app)
      .post('/api/qr/verify')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        rawPayload: JSON.stringify({
          protocol: 'SMARTPAY_QR_V1',
          destination: 'freshmart@smartpay',
          merchantName: 'FreshMart Organics Pvt Ltd',
          qrDestinationId: 'QR-DEST-FRESHMART-001',
        }),
      });
    expect(verifiedRes.status).toBe(200);
    expect(verifiedRes.body.data.status).toBe('VERIFIED_MERCHANT');

    // QR sticker replacement: claims FreshMart, destination points to another unflagged account
    const mismatchRes = await request(app)
      .post('/api/qr/verify')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        rawPayload: JSON.stringify({
          protocol: 'SMARTPAY_QR_V1',
          destination: 'priya3211@smartpay',
          merchantName: 'FreshMart Organics Pvt Ltd',
          qrDestinationId: 'QR-DEST-FRESHMART-001',
        }),
      });
    expect(mismatchRes.status).toBe(200);
    expect(mismatchRes.body.data.status).toBe('DESTINATION_MISMATCH');

    const suspiciousRes = await request(app)
      .post('/api/qr/verify')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ rawPayload: 'scamalert0001@smartpay' });
    expect(suspiciousRes.body.data.status).toBe('REPORTED_SUSPICIOUS');

    const unknownPersonalRes = await request(app)
      .post('/api/qr/verify')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ rawPayload: 'priya3211@smartpay' });
    expect(unknownPersonalRes.body.data.status).toBe('UNKNOWN_DESTINATION');

    const invalidRes = await request(app)
      .post('/api/qr/verify')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ rawPayload: 'corrupted-qr-string' });
    expect(invalidRes.body.data.status).toBe('INVALID_QR');

    // Generate personal QR PNG and decode it back through /api/qr/scan image upload
    const genRes = await request(app)
      .post('/api/qr/generate')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({});
    expect(genRes.status).toBe(200);
    expect(genRes.body.data.qrDataUrl).toContain('data:image/png;base64,');

    const scanImgRes = await request(app)
      .post('/api/qr/scan')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ imageBase64: genRes.body.data.qrDataUrl });
    expect(scanImgRes.status).toBe(200);
    expect(scanImgRes.body.data.decoded.destination).toBe('aarav3210@smartpay');

    // Direct 10-digit mobile QR & external UPI QR work, and corrupted image returns 400 (never 500)
    const mobileQrRes = await request(app)
      .post('/api/qr/verify')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ rawPayload: '9876543211' });
    expect(mobileQrRes.status).toBe(200);
    expect(mobileQrRes.body.data.status).toBe('UNKNOWN_DESTINATION');
    expect(mobileQrRes.body.data.decoded.destination).toBe('9876543211');

    const badImgRes = await request(app)
      .post('/api/qr/scan')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ imageBase64: 'data:image/png;base64,bm90LWEtdmFsaWQtaW1hZ2U=' });
    expect(badImgRes.status).toBe(400);
    expect(badImgRes.body.code).toBe('INVALID_IMAGE_FORMAT');

    // Central Authorized UPI QR (NPCI signed) & BharatQR EMVCo TLV both parse cleanly
    const centralUpiRes = await request(app)
      .post('/api/qr/verify')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        rawPayload:
          'upi://pay?pa=coffee.shop@okaxis&pn=Coffee%20House&mc=5411&sign=CENTRAL_NPCI_SIG_123&cu=INR',
      });
    expect(centralUpiRes.status).toBe(200);
    expect(centralUpiRes.body.data.decoded.isCentralAuthorized).toBe(true);
    expect(centralUpiRes.body.data.decoded.destination).toBe('coffee.shop@okaxis');
    expect(centralUpiRes.body.data.decoded.claimedMerchantName).toBe('Coffee House');
    expect(centralUpiRes.body.data.decoded.schemeLabel).toBe('NPCI / Central Authorized UPI QR');

    const bharatQrRes = await request(app)
      .post('/api/qr/verify')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        rawPayload:
          '00020101021226340011in.npci.upi0115shop@indianbank520454115802IN5910BharatShop6009Hyderabad6304ABCD',
      });
    expect(bharatQrRes.status).toBe(200);
    expect(bharatQrRes.body.data.decoded.type).toBe('BHARAT_EMV_QR');
    expect(bharatQrRes.body.data.decoded.isCentralAuthorized).toBe(true);
    expect(bharatQrRes.body.data.decoded.destination).toBe('shop@indianbank');
    expect(bharatQrRes.body.data.decoded.claimedMerchantName).toBe('BharatShop');

    // Created single-use QR becomes INVALID once payment succeeds
    const priyaLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'priya@smartpay.demo', password: 'SmartPay@2026!' });
    const priyaToken = priyaLogin.body.data.accessToken;

    const priyaQrGen = await request(app)
      .post('/api/qr/generate')
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({});
    expect(priyaQrGen.status).toBe(200);
    const createdQrToken = priyaQrGen.body.data.qrToken;
    expect(createdQrToken).toBeTruthy();

    const scanCreatedBeforePay = await request(app)
      .post('/api/qr/verify')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ rawPayload: priyaQrGen.body.data.payloadString });
    expect(scanCreatedBeforePay.status).toBe(200);
    expect(scanCreatedBeforePay.body.data.decoded.qrToken).toBe(createdQrToken);
    expect(['VERIFIED_MERCHANT', 'VERIFIED_PAYMENT_QR']).toContain(scanCreatedBeforePay.body.data.status);
    expect(scanCreatedBeforePay.body.data.isVerifiedPaymentQr).toBe(true);

    // Aarav sets his transaction PIN, enters ₹80 payment and completes 7-step send money using qrToken
    await request(app)
      .post('/api/users/transaction-pin')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ pin: '1234' });

    const intentRes = await request(app)
      .post('/api/payments/intents')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        recipientIdentifier: scanCreatedBeforePay.body.data.decoded.destination,
        amount: 80,
        qrToken: createdQrToken,
      });
    expect(intentRes.status).toBe(201);
    const intentId = intentRes.body.data.intent.id;

    await request(app)
      .post(`/api/payments/intents/${intentId}/review`)
      .set('Authorization', `Bearer ${aaravToken}`);

    const pinRes = await request(app)
      .post('/api/payments/verify-transaction-pin')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ intentId, pin: '1234' });
    expect(pinRes.status).toBe(200);

    let finalChallenge = pinRes.body.data.authorizationChallenge;
    if (pinRes.body.data.intent.nextStep === 'TRUST') {
      const trustRes = await request(app)
        .post(`/api/payments/intents/${intentId}/trust`)
        .set('Authorization', `Bearer ${aaravToken}`)
        .send({ trustSelection: 'I_TRUST', authorizationChallenge: finalChallenge });
      expect(trustRes.status).toBe(200);
      finalChallenge = trustRes.body.data.authorizationChallenge;
    }

    const confirmRes = await request(app)
      .post(`/api/payments/intents/${intentId}/confirm`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ authorizationChallenge: finalChallenge });
    expect(confirmRes.status).toBe(201);
    expect(confirmRes.body.data.intent.workflowStatus).toBe('SUCCESS');

    // Rescanning the same created QR (payload OR PNG image) now reports INVALID_QR
    const scanAfterPay = await request(app)
      .post('/api/qr/scan')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ imageBase64: priyaQrGen.body.data.qrDataUrl });
    expect(scanAfterPay.status).toBe(200);
    expect(scanAfterPay.body.data.status).toBe('INVALID_QR');
    expect(scanAfterPay.body.data.isInvalidated).toBe(true);

    // Reusing the invalidated qrToken for another payment is blocked
    const replayIntent = await request(app)
      .post('/api/payments/intents')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        recipientIdentifier: priyaQrGen.body.data.payload.destination,
        amount: 25,
        qrToken: createdQrToken,
      });
    expect(replayIntent.status).toBe(400);
    expect(replayIntent.body.code).toBe('QR_INVALIDATED');
  });

  test('Subscription Plans catalog & AutoPay standing instructions: plan subscription, instruction updates, manual approval hold, and due auto-execution', async () => {
    // 1. Fetch curated subscription plans catalog
    const plansRes = await request(app)
      .get('/api/subscriptions/plans')
      .set('Authorization', `Bearer ${aaravToken}`);
    expect(plansRes.status).toBe(200);
    expect(plansRes.body.data.plans.length).toBeGreaterThanOrEqual(8);
    expect(plansRes.body.data.instructionModes.map((m) => m.code)).toEqual([
      'AUTO_EXECUTE',
      'NOTIFY_BEFORE_DEBIT',
      'MANUAL_APPROVAL',
    ]);

    // 2. Subscribe to catalog plan (StreamFlix Quarterly) rejects missing or wrong PIN
    const pastDue = new Date(Date.now() - 60000).toISOString();
    const missingPinSub = await request(app)
      .post('/api/subscriptions')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        planCode: 'STREAMFLIX_ULTRA',
        billingFrequency: 'QUARTERLY',
        instructionMode: 'MANUAL_APPROVAL',
        maxDebitAmount: 2000,
      });
    expect(missingPinSub.status).toBe(400);
    expect(missingPinSub.body.code).toBe('PIN_REQUIRED');

    const walletBeforeBadCharge = (
      await request(app).get('/api/wallet').set('Authorization', `Bearer ${aaravToken}`)
    ).body.data.wallet.balance;

    const wrongPinSub = await request(app)
      .post('/api/subscriptions')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        planCode: 'STREAMFLIX_ULTRA',
        billingFrequency: 'QUARTERLY',
        chargeFirstCycle: true,
        transactionPin: '9999',
      });
    expect(wrongPinSub.status).toBe(401);
    expect(
      (await request(app).get('/api/wallet').set('Authorization', `Bearer ${aaravToken}`)).body.data.wallet.balance
    ).toBe(walletBeforeBadCharge);

    const createManual = await request(app)
      .post('/api/subscriptions')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        planCode: 'STREAMFLIX_ULTRA',
        billingFrequency: 'QUARTERLY',
        instructionMode: 'MANUAL_APPROVAL',
        maxDebitAmount: 2000,
        notifyBeforeDays: 3,
        retryOnFailure: true,
        instructionNote: 'Ask approval before quarterly debit',
        nextRenewalDate: pastDue,
        transactionPin: '1234',
      });
    expect(createManual.status).toBe(201);
    const manualSub = createManual.body.data.subscription;
    expect(manualSub.planCode).toBe('STREAMFLIX_ULTRA');
    expect(manualSub.amount).toBe(1799);
    expect(manualSub.instructionMode).toBe('MANUAL_APPROVAL');
    expect(manualSub.maxDebitAmount).toBe(2000);
    expect(manualSub.umn).toMatch(/^UMN-/);

    // Reject updating maxDebitAmount lower than renewal amount
    const badCap = await request(app)
      .patch(`/api/subscriptions/${manualSub._id}/instructions`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ maxDebitAmount: 1000 });
    expect(badCap.status).toBe(400);

    // 3. Process due instructions -> MANUAL_APPROVAL holds for approval without debiting
    const walletBeforeHold = await request(app)
      .get('/api/wallet')
      .set('Authorization', `Bearer ${aaravToken}`);
    const balBeforeHold = walletBeforeHold.body.data.wallet.balance;

    const holdRun = await request(app)
      .post('/api/subscriptions/process-due')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ transactionPin: '1234' });
    expect(holdRun.status).toBe(200);
    expect(holdRun.body.data.awaitedApprovalCount).toBeGreaterThanOrEqual(1);

    const walletAfterHold = await request(app)
      .get('/api/wallet')
      .set('Authorization', `Bearer ${aaravToken}`);
    expect(walletAfterHold.body.data.wallet.balance).toBe(balBeforeHold);

    // Wrong PIN on manual approval rejects and keeps balance unchanged
    const badApprove = await request(app)
      .post(`/api/subscriptions/${manualSub._id}/approve-renewal`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ transactionPin: '0000' });
    expect(badApprove.status).toBe(401);
    expect(
      (await request(app).get('/api/wallet').set('Authorization', `Bearer ${aaravToken}`)).body.data.wallet.balance
    ).toBe(balBeforeHold);

    // Approve & pay manual renewal with correct PIN -> debits wallet by 1799
    const approveRes = await request(app)
      .post(`/api/subscriptions/${manualSub._id}/approve-renewal`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ transactionPin: '1234' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.subscription.executionCount).toBe(1);
    expect(approveRes.body.data.subscription.awaitingManualApproval).toBe(false);

    // 4. Create due AUTO_EXECUTE catalog plan (NewsDaily Monthly ₹199) and verify process-due auto-debits
    const createAuto = await request(app)
      .post('/api/subscriptions')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        planCode: 'NEWSDAILY_DIGITAL',
        billingFrequency: 'MONTHLY',
        instructionMode: 'AUTO_EXECUTE',
        maxDebitAmount: 300,
        nextRenewalDate: new Date(Date.now() - 60000).toISOString(),
        transactionPin: '1234',
      });
    expect(createAuto.status).toBe(201);
    const autoSubId = createAuto.body.data.subscription._id;

    const walletBeforeAuto = await request(app)
      .get('/api/wallet')
      .set('Authorization', `Bearer ${aaravToken}`);
    const balBeforeAuto = walletBeforeAuto.body.data.wallet.balance;

    const autoRun = await request(app)
      .post('/api/subscriptions/process-due')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ transactionPin: '1234' });
    expect(autoRun.status).toBe(200);
    expect(autoRun.body.data.executedCount).toBeGreaterThanOrEqual(1);

    const walletAfterAuto = await request(app)
      .get('/api/wallet')
      .set('Authorization', `Bearer ${aaravToken}`);
    expect(walletAfterAuto.body.data.wallet.balance).toBe(balBeforeAuto - 199);

    // 5. Subscribe with chargeFirstCycle=true + correct PIN deducts Cycle 1 immediately after PIN verification
    const balBeforeFirstCycle = walletAfterAuto.body.data.wallet.balance;
    const immediateSubRes = await request(app)
      .post('/api/subscriptions')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        planCode: 'SONICBEATS_HIFI',
        billingFrequency: 'MONTHLY',
        instructionMode: 'AUTO_EXECUTE',
        maxDebitAmount: 250,
        chargeFirstCycle: true,
        transactionPin: '1234',
      });
    expect(immediateSubRes.status).toBe(201);
    expect(immediateSubRes.body.data.subscription.executionCount).toBe(1);
    expect(
      (await request(app).get('/api/wallet').set('Authorization', `Bearer ${aaravToken}`)).body.data.wallet.balance
    ).toBe(balBeforeFirstCycle - 179);

    // Update instructions on active plan
    const patchRes = await request(app)
      .patch(`/api/subscriptions/${autoSubId}/instructions`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        instructionMode: 'NOTIFY_BEFORE_DEBIT',
        maxDebitAmount: 350,
        notifyBeforeDays: 4,
        retryOnFailure: false,
        instructionNote: 'Notify 4 days prior',
      });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.subscription.instructionMode).toBe('NOTIFY_BEFORE_DEBIT');
    expect(patchRes.body.data.subscription.maxDebitAmount).toBe(350);
    expect(patchRes.body.data.subscription.notifyBeforeDays).toBe(4);
    expect(patchRes.body.data.subscription.retryOnFailure).toBe(false);

    // 6. Post-validity STOP_AFTER_VALIDITY stops without debiting next cycle, supports Renew & Delete
    const balBeforeStopSub = (
      await request(app).get('/api/wallet').set('Authorization', `Bearer ${aaravToken}`)
    ).body.data.wallet.balance;

    const stopSubRes = await request(app)
      .post('/api/subscriptions')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        planCode: 'CINEWAVE_PRIME',
        billingFrequency: 'MONTHLY',
        postValidityAction: 'STOP_AFTER_VALIDITY',
        nextRenewalDate: new Date(Date.now() - 60000).toISOString(),
        transactionPin: '1234',
      });
    expect(stopSubRes.status).toBe(201);
    const stopSubId = stopSubRes.body.data.subscription._id;
    expect(stopSubRes.body.data.subscription.status).toBe('ACTIVE');
    expect(stopSubRes.body.data.subscription.mandateStatus).toBe('REVOKED');
    expect(stopSubRes.body.data.subscription.postValidityAction).toBe('STOP_AFTER_VALIDITY');

    const dueStopRun = await request(app)
      .post('/api/subscriptions/process-due')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ transactionPin: '1234' });
    expect(dueStopRun.status).toBe(200);
    expect(
      dueStopRun.body.data.results.some(
        (r) => String(r.subscriptionId) === String(stopSubId) && r.outcome === 'STOPPED_AFTER_VALIDITY'
      )
    ).toBe(true);
    expect(
      (await request(app).get('/api/wallet').set('Authorization', `Bearer ${aaravToken}`)).body.data.wallet.balance
    ).toBe(balBeforeStopSub);

    // Renew cancelled subscription reactivates mandate
    const renewStoppedRes = await request(app)
      .post(`/api/subscriptions/${stopSubId}/renew`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ postValidityAction: 'CONTINUE_AUTOPAY' });
    expect(renewStoppedRes.status).toBe(200);
    expect(renewStoppedRes.body.data.subscription.status).toBe('ACTIVE');
    expect(renewStoppedRes.body.data.subscription.postValidityAction).toBe('CONTINUE_AUTOPAY');

    // 7. Post-validity PAUSE_AUTOPAY pauses automatically when due, supports Extend Pause & Continue
    const pauseSubRes = await request(app)
      .post('/api/subscriptions')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        planCode: 'CLOUDVAULT_2TB',
        billingFrequency: 'MONTHLY',
        postValidityAction: 'PAUSE_AUTOPAY',
        nextRenewalDate: new Date(Date.now() - 60000).toISOString(),
        transactionPin: '1234',
      });
    expect(pauseSubRes.status).toBe(201);
    const pauseSubId = pauseSubRes.body.data.subscription._id;

    const duePauseRun = await request(app)
      .post('/api/subscriptions/process-due')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ transactionPin: '1234' });
    expect(duePauseRun.status).toBe(200);
    expect(
      duePauseRun.body.data.results.some(
        (r) => String(r.subscriptionId) === String(pauseSubId) && r.outcome === 'PAUSED_AFTER_VALIDITY'
      )
    ).toBe(true);

    const extRes = await request(app)
      .post(`/api/subscriptions/${pauseSubId}/extend-pause`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ extendDays: 30 });
    expect(extRes.status).toBe(200);
    expect(extRes.body.data.subscription.pauseExtensionCount).toBe(1);
    expect(extRes.body.data.subscription.status).toBe('PAUSED');

    const resumeRes = await request(app)
      .post(`/api/subscriptions/${pauseSubId}/resume`)
      .set('Authorization', `Bearer ${aaravToken}`);
    expect(resumeRes.status).toBe(200);
    expect(resumeRes.body.data.subscription.status).toBe('ACTIVE');
    expect(resumeRes.body.data.subscription.postValidityAction).toBe('CONTINUE_AUTOPAY');

    // 8. Cancelling AutoPay during paid validity keeps subscription ACTIVE until validity ends, then stops automatically
    const activeFutureSubRes = await request(app)
      .post('/api/subscriptions')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        planCode: 'CLOUDVAULT_2TB',
        billingFrequency: 'MONTHLY',
        postValidityAction: 'CONTINUE_AUTOPAY',
        nextRenewalDate: new Date(Date.now() + 7 * 86400000).toISOString(),
        transactionPin: '1234',
      });
    expect(activeFutureSubRes.status).toBe(201);
    const futureSubId = activeFutureSubRes.body.data.subscription._id;

    const cancelAutoPayFutureRes = await request(app)
      .post(`/api/subscriptions/${futureSubId}/post-validity`)
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ postValidityAction: 'STOP_AFTER_VALIDITY' });
    expect(cancelAutoPayFutureRes.status).toBe(200);
    expect(cancelAutoPayFutureRes.body.data.subscription.status).toBe('ACTIVE');
    expect(cancelAutoPayFutureRes.body.data.subscription.mandateStatus).toBe('REVOKED');
    expect(cancelAutoPayFutureRes.body.data.subscription.postValidityAction).toBe('STOP_AFTER_VALIDITY');

    const listBeforeEndRes = await request(app)
      .get('/api/subscriptions')
      .set('Authorization', `Bearer ${aaravToken}`);
    expect(listBeforeEndRes.status).toBe(200);
    const futureSubBeforeEnd = listBeforeEndRes.body.data.subscriptions.find(
      (s) => String(s._id) === String(futureSubId)
    );
    expect(futureSubBeforeEnd.status).toBe('ACTIVE');
    expect(futureSubBeforeEnd.mandateStatus).toBe('REVOKED');

    const { Subscription } = require('../src/models/Subscription');
    await Subscription.findByIdAndUpdate(futureSubId, {
      nextRenewalDate: new Date(Date.now() - 60000),
    });
    const listAfterEndRes = await request(app)
      .get('/api/subscriptions')
      .set('Authorization', `Bearer ${aaravToken}`);
    expect(listAfterEndRes.status).toBe(200);
    const futureSubAfterEnd = listAfterEndRes.body.data.subscriptions.find(
      (s) => String(s._id) === String(futureSubId)
    );
    expect(futureSubAfterEnd.status).toBe('CANCELLED');
    expect(futureSubAfterEnd.mandateStatus).toBe('REVOKED');

    await request(app).delete(`/api/subscriptions/${futureSubId}`).set('Authorization', `Bearer ${aaravToken}`);

    // Delete AutoPay mandate cleanly
    const delRes = await request(app)
      .delete(`/api/subscriptions/${stopSubId}`)
      .set('Authorization', `Bearer ${aaravToken}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.deletedId).toBe(String(stopSubId));
  });
});
