const request = require('supertest');
const app = require('../src/app');
const { Advertisement } = require('../src/models/Advertisement');
const { setupTestDb, teardownTestDb } = require('./testSetup');

describe('Promotional Advertisement System, Analytics, Security & Admin RBAC', () => {
  let customerToken;
  let priyaToken;
  let merchantToken;
  let moderatorToken;
  let adminToken;

  beforeAll(async () => {
    await setupTestDb();

    const [cRes, pRes, mRes, modRes, adRes] = await Promise.all([
      request(app).post('/api/auth/login').send({ identifier: 'aarav@smartpay.demo', password: 'SmartPay@2026!' }),
      request(app).post('/api/auth/login').send({ identifier: 'priya@smartpay.demo', password: 'SmartPay@2026!' }),
      request(app).post('/api/auth/login').send({ identifier: 'merchant@smartpay.demo', password: 'SmartPay@2026!' }),
      request(app).post('/api/auth/login').send({ identifier: 'moderator@smartpay.demo', password: 'SmartPay@2026!' }),
      request(app).post('/api/auth/login').send({ identifier: 'admin@smartpay.demo', password: 'SmartPay@2026!' }),
    ]);

    customerToken = cRes.body.data.accessToken;
    priyaToken = pRes.body.data.accessToken;
    merchantToken = mRes.body.data.accessToken;
    moderatorToken = modRes.body.data.accessToken;
    adminToken = adRes.body.data.accessToken;
  });

  afterAll(async () => {
    await teardownTestDb();
  });

  test('Serves max 5 active non-expired ads and filters accurately by placement', async () => {
    const activeRes = await request(app)
      .get('/api/ads/active?carousel=true')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(activeRes.status).toBe(200);
    expect(activeRes.body.data.ads.length).toBe(5);
    expect(activeRes.body.data.ads[0].placement).toBe('HOMEPAGE_BANNER');
    expect(activeRes.body.data.ads.every((a) => !a.title.includes('Expired'))).toBe(true);
    // Public ad payload should never leak internal user/transaction fields
    expect(activeRes.body.data.ads[0].createdBy).toBeUndefined();

    const rechargeAds = await request(app)
      .get('/api/ads/placement/RECHARGE_BILL_OFFERS')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(rechargeAds.status).toBe(200);
    expect(rechargeAds.body.data.ads.length).toBe(1);
    expect(rechargeAds.body.data.ads[0].placement).toBe('RECHARGE_BILL_OFFERS');

    const badPlacement = await request(app)
      .get('/api/ads/placement/NON_EXISTENT')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(badPlacement.status).toBe(400);
  });

  test('Deduplicates repeated impressions per user while recording clicks atomically', async () => {
    const ad = await Advertisement.findOne({ placement: 'HOMEPAGE_BANNER', status: 'ACTIVE' });
    const startImpressions = ad.impressionCount;
    const startClicks = ad.clickCount;

    // First impression for Aarav counts +1
    const imp1 = await request(app)
      .post(`/api/ads/${ad._id}/impression`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ viewSessionKey: 'home-session-1' });
    expect(imp1.status).toBe(200);
    expect(imp1.body.data.recorded).toBe(true);
    expect(imp1.body.data.duplicate).toBe(false);
    expect(imp1.body.data.impressionCount).toBe(startImpressions + 1);

    // Repeated mount / render by same user in same window does NOT double-count
    const imp2 = await request(app)
      .post(`/api/ads/${ad._id}/impression`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ viewSessionKey: 'home-session-1' });
    expect(imp2.status).toBe(200);
    expect(imp2.body.data.recorded).toBe(false);
    expect(imp2.body.data.duplicate).toBe(true);
    expect(imp2.body.data.impressionCount).toBe(startImpressions + 1);

    // Distinct user viewing same ad counts +1
    const impPriya = await request(app)
      .post(`/api/ads/${ad._id}/impression`)
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ viewSessionKey: 'home-session-priya' });
    expect(impPriya.status).toBe(200);
    expect(impPriya.body.data.recorded).toBe(true);
    expect(impPriya.body.data.impressionCount).toBe(startImpressions + 2);

    // Click increments clickCount
    const clickRes = await request(app)
      .post(`/api/ads/${ad._id}/click`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(clickRes.status).toBe(200);
    expect(clickRes.body.data.clickCount).toBe(startClicks + 1);
  });

  test('Enforces strict Admin-only RBAC on advertisement management endpoints', async () => {
    const payload = {
      title: 'Unauthorized Promo',
      description: 'Should be rejected for non-admin roles',
      advertiserName: 'Unauth Co',
      placement: 'PARTNER_SERVICES',
      callToActionText: 'Try Now',
      destinationUrl: '/autopay',
      startDate: new Date().toISOString(),
      endDate: new Date(Date.now() + 86400000).toISOString(),
    };

    for (const token of [customerToken, merchantToken, moderatorToken]) {
      const listAttempt = await request(app)
        .get('/api/admin/ads')
        .set('Authorization', `Bearer ${token}`);
      expect(listAttempt.status).toBe(403);

      const createAttempt = await request(app)
        .post('/api/admin/ads')
        .set('Authorization', `Bearer ${token}`)
        .send(payload);
      expect(createAttempt.status).toBe(403);
    }
  });

  test('Admin validates URLs, sanitizes HTML, uploads banner image, toggles status, computes CTR & deletes ads', async () => {
    // Reject dangerous javascript: destination URL
    const badUrl = await request(app)
      .post('/api/admin/ads')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'XSS URL Attempt',
        description: 'Testing destination URL validation strictly',
        advertiserName: 'Security QA',
        placement: 'PARTNER_SERVICES',
        callToActionText: 'Open',
        destinationUrl: 'javascript:alert(1)',
        startDate: new Date().toISOString(),
        endDate: new Date(Date.now() + 86400000).toISOString(),
      });
    expect(badUrl.status).toBe(400);

    // Upload valid tiny 1x1 PNG banner image via Admin endpoint
    const tinyPngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const uploadRes = await request(app)
      .post('/api/admin/ads/upload-image')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ mimeType: 'image/png', dataBase64: tinyPngBase64 });
    expect(uploadRes.status).toBe(201);
    expect(uploadRes.body.data.imageUrl).toMatch(/^\/uploads\/ads\/ad-.*\.png$/);

    // Reject spoofed non-PNG payload claiming image/png
    const spoofRes = await request(app)
      .post('/api/admin/ads/upload-image')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ mimeType: 'image/png', dataBase64: Buffer.from('<script>alert(1)</script>').toString('base64') });
    expect(spoofRes.status).toBe(400);

    // Create sanitized ad with uploaded image & highest priority (100)
    const createRes = await request(app)
      .post('/api/admin/ads')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: '<b>SmartPay Merchant Boost</b>',
        description: 'Sample campaign showcasing safe HTML stripping and priority ordering.',
        advertiserName: '<i>Merchant Partner</i>',
        placement: 'MERCHANT_OFFERS',
        callToActionText: 'Explore Store',
        destinationUrl: 'https://smartpay.example.com/offers',
        imageUrl: uploadRes.body.data.imageUrl,
        startDate: new Date(Date.now() - 60000).toISOString(),
        endDate: new Date(Date.now() + 86400000 * 7).toISOString(),
        priority: 100,
      });
    expect(createRes.status).toBe(201);
    const createdAd = createRes.body.data.ad;
    expect(createdAd.title).toBe('SmartPay Merchant Boost');
    expect(createdAd.advertiserName).toBe('Merchant Partner');

    // Still caps active public display at max 5
    const activeAfterCreate = await request(app)
      .get('/api/ads/active')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(activeAfterCreate.status).toBe(200);
    expect(activeAfterCreate.body.data.ads.length).toBe(5);
    expect(activeAfterCreate.body.data.ads.some((a) => a.id === createdAd.id)).toBe(true);

    // Pause ad -> excluded from public active results
    const pauseRes = await request(app)
      .patch(`/api/admin/ads/${createdAd.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'PAUSED' });
    expect(pauseRes.status).toBe(200);
    expect(pauseRes.body.data.ad.status).toBe('PAUSED');

    const activeAfterPause = await request(app)
      .get('/api/ads/placement/MERCHANT_OFFERS')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(activeAfterPause.body.data.ads.some((a) => a.id === createdAd.id)).toBe(false);

    // Admin list returns summary + CTR + expired ads
    const listRes = await request(app)
      .get('/api/admin/ads')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.summary.expiredCount).toBeGreaterThanOrEqual(1);
    expect(typeof listRes.body.data.summary.averageCtr).toBe('number');

    // Cannot reactivate already-expired ad without extending endDate
    const expiredAd = listRes.body.data.ads.find((a) => a.status === 'EXPIRED');
    const reactivateExpired = await request(app)
      .patch(`/api/admin/ads/${expiredAd.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'ACTIVE' });
    expect(reactivateExpired.status).toBe(400);

    // Delete created test ad cleanly
    const delRes = await request(app)
      .delete(`/api/admin/ads/${createdAd.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delRes.status).toBe(200);
  });
});
