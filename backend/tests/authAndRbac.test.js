const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../src/app');
const env = require('../src/config/env');
const User = require('../src/models/User');
const Session = require('../src/models/Session');
const { Merchant } = require('../src/models/Merchant');
const { setupTestDb, teardownTestDb } = require('./testSetup');

describe('Authentication, Refresh Token Rotation & RBAC', () => {
  beforeAll(async () => {
    await setupTestDb();
  });

  afterAll(async () => {
    await teardownTestDb();
  });

  test('Registers a new customer and blocks self-assigning ADMIN role', async () => {
    const res = await request(app).post('/api/auth/register').send({
      fullName: 'Test User One',
      email: 'testone@smartpay.demo',
      mobile: '9876540001',
      password: 'Password@123',
      role: 'ADMIN', // Attempted privilege escalation must be ignored
    });

    expect(res.status).toBe(201);
    expect(res.body.data.user.role).toBe('CUSTOMER');
    expect(res.body.data.accessToken).toBeDefined();
    expect(res.body.data.devSimulatedOtp).toHaveLength(6);

    // Verify OTP
    const verifyRes = await request(app).post('/api/auth/verify').send({
      identifier: 'testone@smartpay.demo',
      otp: res.body.data.devSimulatedOtp,
    });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.user.isVerified).toBe(true);
  });

  test('Mobile-only 3-step signup generates unique OTP, verifies it, and links masked simulated bank balance', async () => {
    const start1 = await request(app).post('/api/auth/signup/start').send({ mobile: '9876548881' });
    expect(start1.status).toBe(200);
    expect(start1.body.data.devSimulatedOtp).toHaveLength(6);

    const start2 = await request(app).post('/api/auth/signup/start').send({ mobile: '9876548882' });
    expect(start2.status).toBe(200);
    expect(start2.body.data.devSimulatedOtp).toHaveLength(6);

    // Wrong OTP must fail
    const badOtp = await request(app).post('/api/auth/signup/verify-otp').send({
      mobile: '9876548881',
      otp: '000000',
    });
    if (start1.body.data.devSimulatedOtp !== '000000') {
      expect(badOtp.status).toBe(400);
    }

    // Valid OTP returns onboardingToken
    const verifyRes = await request(app).post('/api/auth/signup/verify-otp').send({
      mobile: '9876548881',
      otp: start1.body.data.devSimulatedOtp,
    });
    expect(verifyRes.status).toBe(200);
    const onboardingToken = verifyRes.body.data.onboardingToken;
    expect(onboardingToken).toBeDefined();

    // Complete signup omitting accountNumber -> backend automatically generates unique 12-digit simulated account number
    const completeRes = await request(app).post('/api/auth/signup/complete-bank').send({
      onboardingToken,
      fullName: 'Kiran Rao',
      password: 'Password@123',
      bankName: 'State Bank of India',
      ifscCode: 'SBIN0001024',
    });
    expect(completeRes.status).toBe(201);
    expect(completeRes.body.data.user.mobile).toBe('9876548881');
    expect(completeRes.body.data.user.isVerified).toBe(true);
    expect(completeRes.body.data.linkedBank.bankName).toBe('State Bank of India');
    expect(completeRes.body.data.linkedBank.simulatedAccountNumber).toMatch(/^\d{12}$/);
    expect(completeRes.body.data.linkedBank.accountLast4).toBe(
      completeRes.body.data.linkedBank.simulatedAccountNumber.slice(-4)
    );
    expect(completeRes.body.data.linkedBank.isSimulated).toBe(true);
    expect(completeRes.body.data.linkedBank.simulatedBankBalance).toBe(1000);
    expect(completeRes.body.data.linkedBank.syncWithWallet).toBe(true);

    // Link an additional custom bank account after login without accountNumber or IFSC -> both auto-generated
    const secondBank = await request(app)
      .post('/api/wallet/banks')
      .set('Authorization', `Bearer ${completeRes.body.data.accessToken}`)
      .send({
        bankName: 'HDFC Bank',
      });
    expect(secondBank.status).toBe(201);
    expect(secondBank.body.data.bank.bankName).toBe('HDFC Bank');
    expect(secondBank.body.data.bank.simulatedAccountNumber).toMatch(/^\d{12}$/);
    expect(secondBank.body.data.bank.ifscCode).toMatch(/^[A-Z]{4}0[A-Z0-9]{6}$/);

    // Wallet endpoint returns linked simulated bank accounts
    const walletRes = await request(app)
      .get('/api/wallet')
      .set('Authorization', `Bearer ${completeRes.body.data.accessToken}`);
    expect(walletRes.status).toBe(200);
    expect(walletRes.body.data.linkedBanks).toHaveLength(2);
    expect(walletRes.body.data.linkedBanks[0].simulatedAccountNumber).toBe(
      completeRes.body.data.linkedBank.simulatedAccountNumber
    );

    // Registered mobile number can also sign in using unique OTP
    const otpStart = await request(app).post('/api/auth/login-otp/start').send({ mobile: '9876548881' });
    expect(otpStart.status).toBe(200);
    expect(otpStart.body.data.devSimulatedOtp).toHaveLength(6);

    const otpLogin = await request(app).post('/api/auth/login-otp/verify').send({
      mobile: '9876548881',
      otp: otpStart.body.data.devSimulatedOtp,
    });
    expect(otpLogin.status).toBe(200);
    expect(otpLogin.body.data.accessToken).toBeDefined();
  });

  test('Logs in with email and mobile, rejects invalid password', async () => {
    const badRes = await request(app).post('/api/auth/login').send({
      identifier: 'aarav@smartpay.demo',
      password: 'WrongPassword1',
    });
    expect(badRes.status).toBe(401);

    const emailLogin = await request(app).post('/api/auth/login').send({
      identifier: 'aarav@smartpay.demo',
      password: 'SmartPay@2026!',
    });
    expect(emailLogin.status).toBe(200);
    expect(emailLogin.body.data.user.email).toBe('aarav@smartpay.demo');

    const mobileLogin = await request(app).post('/api/auth/login').send({
      identifier: '9876543210',
      password: 'SmartPay@2026!',
    });
    expect(mobileLogin.status).toBe(200);
  });

  test('Rejects login/signup mobile numbers shorter or longer than 10 digits', async () => {
    for (const invalidMobile of ['987654321', '98765432101', '987654321012345']) {
      const otpLoginRes = await request(app).post('/api/auth/login-otp/start').send({ mobile: invalidMobile });
      expect(otpLoginRes.status).toBe(400);

      const unifiedRes = await request(app).post('/api/auth/mobile/otp/start').send({ mobile: invalidMobile });
      expect(unifiedRes.status).toBe(400);

      const signupRes = await request(app).post('/api/auth/signup/start').send({ mobile: invalidMobile });
      expect(signupRes.status).toBe(400);

      const statusRes = await request(app).get('/api/auth/signup/status').query({ mobile: invalidMobile });
      expect(statusRes.status).toBe(400);

      const pwLoginRes = await request(app).post('/api/auth/login').send({
        identifier: invalidMobile,
        password: 'SmartPay@2026!',
      });
      expect(pwLoginRes.status).toBe(400);
    }
  });

  test('Rejects expired access tokens', async () => {
    const aarav = await User.findOne({ email: 'aarav@smartpay.demo' });
    const expiredToken = jwt.sign(
      { sub: String(aarav._id), role: aarav.role },
      env.jwtAccessSecret,
      { expiresIn: '-10s' }
    );

    const res = await request(app)
      .get('/api/wallet')
      .set('Authorization', `Bearer ${expiredToken}`);
    expect(res.status).toBe(401);
  });

  test('Performs refresh-token rotation and detects token reuse; logout revokes session', async () => {
    const loginRes = await request(app).post('/api/auth/login').send({
      identifier: 'priya@smartpay.demo',
      password: 'SmartPay@2026!',
    });
    const firstRefresh = loginRes.body.data.refreshToken;

    const rotateRes = await request(app).post('/api/auth/refresh').send({
      refreshToken: firstRefresh,
    });
    expect(rotateRes.status).toBe(200);
    const secondRefresh = rotateRes.body.data.refreshToken;
    expect(secondRefresh).not.toBe(firstRefresh);

    // Reusing old refresh token must fail with token reuse detection
    const reuseRes = await request(app).post('/api/auth/refresh').send({
      refreshToken: firstRefresh,
    });
    expect(reuseRes.status).toBe(401);

    // Family was revoked, so secondRefresh is now also invalidated
    const afterReuse = await request(app).post('/api/auth/refresh').send({
      refreshToken: secondRefresh,
    });
    expect(afterReuse.status).toBe(401);

    // Fresh login & logout
    const login2 = await request(app).post('/api/auth/login').send({
      identifier: 'priya@smartpay.demo',
      password: 'SmartPay@2026!',
    });
    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${login2.body.data.accessToken}`)
      .send({ refreshToken: login2.body.data.refreshToken });
    expect(logoutRes.status).toBe(200);
  });

  test('Enforces authorization: Customer cannot access Admin or another user transactions; Merchant isolated', async () => {
    const aaravLogin = await request(app).post('/api/auth/login').send({
      identifier: 'aarav@smartpay.demo',
      password: 'SmartPay@2026!',
    });
    const priyaLogin = await request(app).post('/api/auth/login').send({
      identifier: 'priya@smartpay.demo',
      password: 'SmartPay@2026!',
    });

    const aaravToken = aaravLogin.body.data.accessToken;
    const priyaToken = priyaLogin.body.data.accessToken;

    // Customer cannot access admin dashboard or users
    const adminRes = await request(app)
      .get('/api/admin/users')
      .set('Authorization', `Bearer ${aaravToken}`);
    expect(adminRes.status).toBe(403);

    // Priya cannot access Aarav's transaction record
    const aaravTxns = await request(app)
      .get('/api/transactions')
      .set('Authorization', `Bearer ${aaravToken}`);
    const aaravTxnId = aaravTxns.body.data.transactions[0]._id;

    const priyaStealRes = await request(app)
      .get(`/api/transactions/${aaravTxnId}`)
      .set('Authorization', `Bearer ${priyaToken}`);
    expect(priyaStealRes.status).toBe(404);

    // Merchant isolation: register a second merchant and try to read FreshMart records
    const m2Reg = await request(app).post('/api/auth/register').send({
      fullName: 'Second Merchant',
      email: 'merchant2@smartpay.demo',
      mobile: '9876540099',
      password: 'Password@123',
      accountType: 'MERCHANT',
      businessName: 'Second Store',
    });
    const freshMart = await Merchant.findOne({ smartPayId: 'freshmart@smartpay' });
    const crossMerchantRes = await request(app)
      .get(`/api/merchant/${freshMart._id}/records`)
      .set('Authorization', `Bearer ${m2Reg.body.data.accessToken}`);
    expect(crossMerchantRes.status).toBe(403);
  });

  test('Unified Mobile Number + OTP auto-registers new number and logs existing number directly in after OTP', async () => {
    // 1. New mobile number -> Start OTP -> Verify OTP logs straight in
    const newStart = await request(app).post('/api/auth/mobile/otp/start').send({ mobile: '9876547771' });
    expect(newStart.status).toBe(200);
    expect(newStart.body.data.isExistingUser).toBe(false);
    expect(newStart.body.data.devSimulatedOtp).toHaveLength(6);

    const newVerify = await request(app).post('/api/auth/mobile/otp/verify').send({
      mobile: '9876547771',
      otp: newStart.body.data.devSimulatedOtp,
    });
    expect(newVerify.status).toBe(201);
    expect(newVerify.body.data.isNewUser).toBe(true);
    expect(newVerify.body.data.user.mobile).toBe('9876547771');
    expect(newVerify.body.data.accessToken).toBeDefined();
    expect(newVerify.body.data.linkedBank.isSimulated).toBe(true);

    // 2. Same number logs in again using only Mobile + OTP
    const existingStart = await request(app).post('/api/auth/mobile/otp/start').send({ mobile: '9876547771' });
    expect(existingStart.status).toBe(200);
    expect(existingStart.body.data.isExistingUser).toBe(true);

    const existingVerify = await request(app).post('/api/auth/mobile/otp/verify').send({
      mobile: '9876547771',
      otp: existingStart.body.data.devSimulatedOtp,
    });
    expect(existingVerify.status).toBe(200);
    expect(existingVerify.body.data.isNewUser).toBe(false);
    expect(existingVerify.body.data.accessToken).toBeDefined();
  });

  test('Sequential onboarding enforces Unregistered -> Create Account -> Select/Create Bank -> Show Own Account Number -> Create PIN -> Home & Login', async () => {
    const mobile = '9876599901';

    // 1. Unregistered number on login-otp/start must return 404 USER_NOT_FOUND
    const unregisteredLogin = await request(app).post('/api/auth/login-otp/start').send({ mobile });
    expect(unregisteredLogin.status).toBe(404);
    expect(unregisteredLogin.body.code).toBe('USER_NOT_FOUND');

    // 2. Start mobile signup & verify OTP
    const startRes = await request(app).post('/api/auth/signup/start').send({ mobile });
    expect(startRes.status).toBe(200);
    expect(startRes.body.data.devSimulatedOtp).toHaveLength(6);

    const verifyRes = await request(app).post('/api/auth/signup/verify-otp').send({
      mobile,
      otp: startRes.body.data.devSimulatedOtp,
    });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.step).toBe('OTP_VERIFIED');
    const { onboardingToken } = verifyRes.body.data;

    // Attempting to skip Create Account step must be rejected
    const skipToBank = await request(app).post('/api/auth/signup/bank').send({
      onboardingToken,
      bankName: 'HDFC Bank',
    });
    expect(skipToBank.status).toBe(400);
    expect(skipToBank.body.code).toBe('ACCOUNT_STEP_REQUIRED');

    // 3. Create Account step
    const accountRes = await request(app).post('/api/auth/signup/account').send({
      onboardingToken,
      fullName: 'Rohan Verma',
      accountType: 'CUSTOMER',
      email: 'rohan.verma@example.com',
    });
    expect(accountRes.status).toBe(200);
    expect(accountRes.body.data.step).toBe('ACCOUNT_CREATED');

    // Attempting to skip Create Bank Account step must be rejected
    const skipToPin = await request(app).post('/api/auth/signup/complete').send({
      onboardingToken,
      transactionPin: '4829',
    });
    expect(skipToPin.status).toBe(400);
    expect(skipToPin.body.code).toBe('BANK_STEP_REQUIRED');

    // 4. Create Bank Account step -> must generate and return their own bank account number (and hide simulated balance)
    const bankRes = await request(app).post('/api/auth/signup/bank').send({
      onboardingToken,
      bankName: 'HDFC Bank',
    });
    expect(bankRes.status).toBe(200);
    expect(bankRes.body.data.step).toBe('BANK_CREATED');
    expect(bankRes.body.data.bankName).toBe('HDFC Bank');
    expect(bankRes.body.data.simulatedAccountNumber).toMatch(/^\d{12}$/);
    expect(bankRes.body.data.simulatedBankBalance).toBeUndefined();

    // 5. Create 4-digit SmartPay PIN -> finishes account & logs straight into Home
    const completeRes = await request(app).post('/api/auth/signup/complete').send({
      onboardingToken,
      transactionPin: '4829',
    });
    expect(completeRes.status).toBe(201);
    expect(completeRes.body.data.user.mobile).toBe(mobile);
    expect(completeRes.body.data.user.fullName).toBe('Rohan Verma');
    expect(completeRes.body.data.user.hasTransactionPin).toBe(true);
    expect(completeRes.body.data.linkedBank.simulatedAccountNumber).toBe(bankRes.body.data.simulatedAccountNumber);
    expect(completeRes.body.data.accessToken).toBeDefined();
    expect(completeRes.body.data.refreshToken).toBeDefined();

    // 6. Check signup/status shows AVAILABLE before creation -> ALREADY_CREATED after creation & blocks duplicate signup
    const availStatus = await request(app).get('/api/auth/signup/status').query({ mobile: '9876599902' });
    expect(availStatus.status).toBe(200);
    expect(availStatus.body.data.alreadyCreated).toBe(false);
    expect(availStatus.body.data.status).toBe('AVAILABLE');

    const createdStatus = await request(app).get('/api/auth/signup/status').query({ mobile });
    expect(createdStatus.status).toBe(200);
    expect(createdStatus.body.data.alreadyCreated).toBe(true);
    expect(createdStatus.body.data.status).toBe('ALREADY_CREATED');
    expect(createdStatus.body.data.account.fullName).toBe('Rohan Verma');
    expect(createdStatus.body.data.account.smartPayId).toBe(completeRes.body.data.user.smartPayId);

    const dupSignup = await request(app).post('/api/auth/signup/start').send({ mobile });
    expect(dupSignup.status).toBe(409);
    expect(dupSignup.body.code).toBe('MOBILE_EXISTS');
    expect(dupSignup.body.message).toMatch(/already created/i);
    expect(dupSignup.body.details.alreadyCreated).toBe(true);

    // 7. Now registered: login-otp/start + verify logs directly in and retains a 30-day sliding session
    const regLoginStart = await request(app).post('/api/auth/login-otp/start').send({ mobile });
    expect(regLoginStart.status).toBe(200);
    expect(regLoginStart.body.data.alreadyCreated).toBe(true);
    const regLoginVerify = await request(app).post('/api/auth/login-otp/verify').send({
      mobile,
      otp: regLoginStart.body.data.devSimulatedOtp,
      deviceName: 'Android Phone Browser',
      deviceFingerprint: 'sp-web-test-phone-fp',
    });
    expect(regLoginVerify.status).toBe(200);
    expect(regLoginVerify.body.data.user.mobile).toBe(mobile);

    const decodedRefresh = jwt.decode(regLoginVerify.body.data.refreshToken);
    const storedSession = await Session.findById(decodedRefresh.sid);
    expect(storedSession).toBeTruthy();
    const minExpectedExpiry = Date.now() + env.sessionTtlMs - 60 * 1000;
    expect(storedSession.expiresAt.getTime()).toBeGreaterThanOrEqual(minExpectedExpiry);

    // Refreshing extends sliding session expiry and continues to authorize /api/auth/me without re-login
    await new Promise((r) => setTimeout(r, 15));
    const refreshed = await request(app).post('/api/auth/refresh').send({
      refreshToken: regLoginVerify.body.data.refreshToken,
    });
    expect(refreshed.status).toBe(200);
    const updatedSession = await Session.findById(decodedRefresh.sid);
    expect(updatedSession.expiresAt.getTime()).toBeGreaterThan(storedSession.expiresAt.getTime());

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${refreshed.body.data.accessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.mobile).toBe(mobile);
  });

  test('Blocks same user after 5 login attempts or 5 create-user attempts with Try after 10 minutes', async () => {
    const signupMobile = '9876577701';
    for (let i = 0; i < 5; i += 1) {
      const res = await request(app).post('/api/auth/signup/start').send({ mobile: signupMobile });
      expect(res.status).toBe(200);
    }
    const sixthSignup = await request(app).post('/api/auth/signup/start').send({ mobile: signupMobile });
    expect(sixthSignup.status).toBe(429);
    expect(sixthSignup.body.code).toBe('AUTH_TRY_AFTER_10_MIN');
    expect(sixthSignup.body.message).toMatch(/try after 10 minutes/i);

    const loginMobile = '9876577702';
    const regRes = await request(app).post('/api/auth/register').send({
      fullName: 'Limit Test User',
      email: 'limituser@smartpay.demo',
      mobile: loginMobile,
      password: 'Password123',
    });
    expect(regRes.status).toBe(201);

    for (let i = 0; i < 5; i += 1) {
      const loginRes = await request(app).post('/api/auth/login').send({
        identifier: loginMobile,
        password: 'Password123',
      });
      expect(loginRes.status).toBe(200);
    }
    const sixthLogin = await request(app).post('/api/auth/login').send({
      identifier: loginMobile,
      password: 'Password123',
    });
    expect(sixthLogin.status).toBe(429);
    expect(sixthLogin.body.code).toBe('AUTH_TRY_AFTER_10_MIN');
    expect(sixthLogin.body.message).toMatch(/try after 10 minutes/i);
  });
});
