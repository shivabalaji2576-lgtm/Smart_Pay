const express = require('express');
const authController = require('../controllers/authController');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { authRateLimiter } = require('../middleware/security');
const {
  registerSchema,
  loginSchema,
  verifyOtpSchema,
  resendOtpSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
  mobileSignupStartSchema,
  mobileSignupVerifySchema,
  mobileSignupCompleteBankSchema,
  signupAccountSchema,
  signupBankSchema,
  signupCompletePinSchema,
  otpLoginStartSchema,
  otpLoginVerifySchema,
} = require('../validators/authValidators');

const router = express.Router();

router.get('/signup/status', authController.signupStatus);
router.post('/signup/start', authRateLimiter, validate(mobileSignupStartSchema), authController.signupStart);
router.post('/signup/verify-otp', authRateLimiter, validate(mobileSignupVerifySchema), authController.signupVerifyOtp);
router.post('/signup/account', authRateLimiter, validate(signupAccountSchema), authController.signupCreateAccount);
router.post('/signup/bank', authRateLimiter, validate(signupBankSchema), authController.signupCreateBank);
router.post('/signup/complete', authRateLimiter, validate(signupCompletePinSchema), authController.signupCompleteWithPin);
router.post('/signup/complete-bank', authRateLimiter, validate(mobileSignupCompleteBankSchema), authController.signupCompleteBank);
router.post('/login-otp/start', authRateLimiter, validate(otpLoginStartSchema), authController.loginOtpStart);
router.post('/login-otp/verify', authRateLimiter, validate(otpLoginVerifySchema), authController.loginOtpVerify);
router.post('/mobile/otp/start', authRateLimiter, validate(otpLoginStartSchema), authController.unifiedMobileOtpStart);
router.post('/mobile/otp/verify', authRateLimiter, validate(otpLoginVerifySchema), authController.unifiedMobileOtpVerify);

router.post('/register', authRateLimiter, validate(registerSchema), authController.register);
router.post('/login', authRateLimiter, validate(loginSchema), authController.login);
router.post('/refresh', authController.refresh);
router.post('/logout', authController.logout);
router.post('/logout-all', authenticate, authController.logoutAll);
router.post('/verify', authRateLimiter, validate(verifyOtpSchema), authController.verify);
router.post('/resend-otp', authRateLimiter, validate(resendOtpSchema), authController.resendOtp);
router.post('/forgot-password', authRateLimiter, validate(forgotPasswordSchema), authController.forgotPassword);
router.post('/reset-password', authRateLimiter, validate(resetPasswordSchema), authController.resetPassword);
router.post('/change-password', authenticate, validate(changePasswordSchema), authController.changePassword);
router.get('/me', authenticate, authController.me);

module.exports = router;
