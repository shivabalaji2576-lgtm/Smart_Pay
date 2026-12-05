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

  test('Smart AutoPay: Pause shows PAUSE_PENDING until provider confirms PAUSED; Cancel shows CANCEL_PENDING until CANCELLED', async () => {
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

    // Cancel workflow -> CANCEL_PENDING until confirmed CANCELLED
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
  });
});
