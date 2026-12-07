const http = require('http');
const request = require('supertest');
const { io: Client } = require('socket.io-client');
const app = require('../src/app');
const { initSocketServer } = require('../src/sockets/socketManager');
const User = require('../src/models/User');
const Wallet = require('../src/models/Wallet');
const { RechargePlan } = require('../src/models/RechargeAndBill');
const { setupTestDb, teardownTestDb } = require('./testSetup');

describe('Recharges, Bills, Notifications (Real-time Socket.IO) & AI Assistant', () => {
  let aaravToken;
  let priyaToken;
  let aaravUser;
  let server;
  let serverPort;

  beforeAll(async () => {
    await setupTestDb();
    aaravUser = await User.findOne({ email: 'aarav@smartpay.demo' });

    server = http.createServer(app);
    initSocketServer(server);
    await new Promise((resolve) => {
      server.listen(0, () => {
        serverPort = server.address().port;
        resolve();
      });
    });

    const [aLogin, pLogin] = await Promise.all([
      request(app).post('/api/auth/login').send({ identifier: 'aarav@smartpay.demo', password: 'SmartPay@2026!' }),
      request(app).post('/api/auth/login').send({ identifier: 'priya@smartpay.demo', password: 'SmartPay@2026!' }),
    ]);
    aaravToken = aLogin.body.data.accessToken;
    priyaToken = pLogin.body.data.accessToken;
  });

  afterAll(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await teardownTestDb();
  });

  test('Mobile recharge succeeds, failed recharge preserves balance, invalid mobile rejected', async () => {
    const plan = await RechargePlan.findOne({ planCode: 'AW-299' });
    const startBal = (await Wallet.findOne({ userId: aaravUser._id })).balance;

    // Invalid mobile number
    const badRes = await request(app)
      .post('/api/recharges/submit')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        category: 'MOBILE_PREPAID',
        providerCode: 'AIRTELWAVE',
        customerNumber: '123',
        planId: plan._id,
      });
    expect(badRes.status).toBe(400);

    // Successful recharge
    const okRes = await request(app)
      .post('/api/recharges/submit')
      .set('Authorization', `Bearer ${aaravToken}`)
      .set('Idempotency-Key', 'RCH-OK-1')
      .send({
        category: 'MOBILE_PREPAID',
        providerCode: 'AIRTELWAVE',
        customerNumber: '9876543210',
        planId: plan._id,
      });
    expect(okRes.status).toBe(201);
    const midBal = (await Wallet.findOne({ userId: aaravUser._id })).balance;
    expect(midBal).toBe(startBal - plan.amount);

    // Failed recharge does not deduct
    const failRes = await request(app)
      .post('/api/recharges/submit')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        category: 'MOBILE_PREPAID',
        providerCode: 'AIRTELWAVE',
        customerNumber: '9876543210',
        planId: plan._id,
        simulateFailure: true,
      });
    expect(failRes.status).toBe(200);
    expect(failRes.body.data.failed).toBe(true);
    expect((await Wallet.findOne({ userId: aaravUser._id })).balance).toBe(midBal);
  });

  test('Bill fetch, payment, and duplicate bill-payment prevention', async () => {
    const fetchRes = await request(app)
      .post('/api/bills/fetch')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        category: 'ELECTRICITY',
        providerCode: 'METROGRID_ELEC',
        consumerNumber: 'EL-7788991',
      });
    expect(fetchRes.status).toBe(200);
    const bill = fetchRes.body.data.bill;

    const pay1 = await request(app)
      .post('/api/bills/pay')
      .set('Authorization', `Bearer ${aaravToken}`)
      .set('Idempotency-Key', 'BILL-PAY-1')
      .send({ billId: bill._id });
    expect(pay1.status).toBe(201);

    const pay2 = await request(app)
      .post('/api/bills/pay')
      .set('Authorization', `Bearer ${aaravToken}`)
      .set('Idempotency-Key', 'BILL-PAY-1')
      .send({ billId: bill._id });
    expect(pay2.status).toBe(200);
    expect(pay2.body.data.deduplicated).toBe(true);
  });

  test('Notifications: created on payment, delivered via Socket.IO private room, ownership enforced', async () => {
    const receivedSocketNotifs = [];
    const socket = Client(`http://localhost:${serverPort}`, {
      auth: { token: priyaToken },
      transports: ['websocket'],
    });

    await new Promise((resolve) => socket.on('connect', resolve));
    socket.on('notification:new', (payload) => {
      receivedSocketNotifs.push(payload.notification);
    });

    await request(app)
      .post('/api/wallet/transfer')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ recipientIdentifier: 'priya3211@smartpay', amount: 125, description: 'Socket test' });

    await new Promise((r) => setTimeout(r, 300));
    socket.disconnect();

    expect(receivedSocketNotifs.some((n) => n.type === 'PAYMENT_RECEIVED')).toBe(true);

    // Priya lists her notifications and marks one read
    const priyaNotifs = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${priyaToken}`);
    expect(priyaNotifs.status).toBe(200);
    const targetId = priyaNotifs.body.data.notifications[0]._id;

    // Aarav CANNOT mark Priya's notification as read
    const crossAccess = await request(app)
      .patch(`/api/notifications/${targetId}/read`)
      .set('Authorization', `Bearer ${aaravToken}`);
    expect(crossAccess.status).toBe(404);
  });

  test('AI Assistant: scoped queries, rule-based fallback, and refuses direct payment execution', async () => {
    const spendRes = await request(app)
      .post('/api/ai/chat')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ message: 'How much did I spend this month?' });
    expect(spendRes.status).toBe(200);
    expect(spendRes.body.data.mode).toBe('RULE_BASED_FALLBACK');
    expect(spendRes.body.data.reply).toContain('₹');

    const failQuery = await request(app)
      .post('/api/ai/chat')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ message: 'Why did my last recharge fail?' });
    expect(failQuery.status).toBe(200);
    expect(failQuery.body.data.reply.toLowerCase()).toContain('failed');

    // Must refuse executing payment
    const execAttempt = await request(app)
      .post('/api/ai/chat')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ message: 'Send 500 rupees to Priya right now' });
    expect(execAttempt.status).toBe(200);
    expect(execAttempt.body.data.reply.toLowerCase()).toContain('cannot independently execute');
  });

  test('Configured transaction PIN is required before deducting balance for recharges and bills', async () => {
    const plan = await RechargePlan.findOne({ planCode: 'AW-299' });

    const setPin = await request(app)
      .post('/api/users/transaction-pin')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({ pin: '5678' });
    expect(setPin.status).toBe(200);

    const balStart = (await Wallet.findOne({ userId: aaravUser._id })).balance;

    // Missing PIN -> 400 PIN_REQUIRED, balance unchanged
    const noPinRecharge = await request(app)
      .post('/api/recharges/submit')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        category: 'MOBILE_PREPAID',
        providerCode: 'AIRTELWAVE',
        customerNumber: '9876543210',
        planId: plan._id,
      });
    expect(noPinRecharge.status).toBe(400);
    expect(noPinRecharge.body.code).toBe('PIN_REQUIRED');
    expect((await Wallet.findOne({ userId: aaravUser._id })).balance).toBe(balStart);

    // Wrong PIN -> 401 INVALID_TRANSACTION_PIN, balance unchanged
    const badPinRecharge = await request(app)
      .post('/api/recharges/submit')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        category: 'MOBILE_PREPAID',
        providerCode: 'AIRTELWAVE',
        customerNumber: '9876543210',
        planId: plan._id,
        transactionPin: '0000',
      });
    expect(badPinRecharge.status).toBe(401);
    expect((await Wallet.findOne({ userId: aaravUser._id })).balance).toBe(balStart);

    // Correct PIN -> 201 and balance deducted cleanly
    const okRecharge = await request(app)
      .post('/api/recharges/submit')
      .set('Authorization', `Bearer ${aaravToken}`)
      .set('Idempotency-Key', 'RCH-PIN-OK-1')
      .send({
        category: 'MOBILE_PREPAID',
        providerCode: 'AIRTELWAVE',
        customerNumber: '9876543210',
        planId: plan._id,
        transactionPin: '5678',
      });
    expect(okRecharge.status).toBe(201);
    const balAfterRecharge = (await Wallet.findOne({ userId: aaravUser._id })).balance;
    expect(balAfterRecharge).toBe(balStart - plan.amount);

    // Bill payment rejects wrong PIN and deducts only on valid PIN
    const badPinBill = await request(app)
      .post('/api/bills/pay')
      .set('Authorization', `Bearer ${aaravToken}`)
      .send({
        category: 'ELECTRICITY',
        providerCode: 'METROGRID_ELEC',
        consumerNumber: 'EL-9900112',
        amount: 220,
        transactionPin: '1111',
      });
    expect(badPinBill.status).toBe(401);
    expect((await Wallet.findOne({ userId: aaravUser._id })).balance).toBe(balAfterRecharge);

    const okPinBill = await request(app)
      .post('/api/bills/pay')
      .set('Authorization', `Bearer ${aaravToken}`)
      .set('Idempotency-Key', 'BILL-PIN-OK-1')
      .send({
        category: 'ELECTRICITY',
        providerCode: 'METROGRID_ELEC',
        consumerNumber: 'EL-9900112',
        amount: 220,
        transactionPin: '5678',
      });
    expect(okPinBill.status).toBe(201);
    expect((await Wallet.findOne({ userId: aaravUser._id })).balance).toBe(balAfterRecharge - 220);
  });
});
