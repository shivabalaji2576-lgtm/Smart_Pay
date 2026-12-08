const env = require('../config/env');
const authService = require('../services/authService');

function getClientMeta(req) {
  return {
    ipAddress: req.ip || req.headers['x-forwarded-for'] || '',
    userAgent: req.headers['user-agent'] || '',
    deviceName: req.body?.deviceName,
    deviceFingerprint: req.body?.deviceFingerprint,
  };
}

function setRefreshCookie(res, refreshToken) {
  res.cookie('refreshToken', refreshToken, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    maxAge: env.sessionTtlMs || 30 * 24 * 60 * 60 * 1000,
    path: '/api/auth',
  });
}

function clearRefreshCookie(res) {
  res.clearCookie('refreshToken', {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: '/api/auth',
  });
}

async function register(req, res) {
  const result = await authService.registerUser(req.body, getClientMeta(req));
  setRefreshCookie(res, result.refreshToken);
  res.status(201).json({
    success: true,
    message: 'Registration successful.',
    data: result,
  });
}

async function login(req, res) {
  const result = await authService.loginUser(req.body, getClientMeta(req));
  setRefreshCookie(res, result.refreshToken);
  res.status(200).json({
    success: true,
    message: 'Login successful.',
    data: result,
  });
}

async function refresh(req, res) {
  const token = req.body?.refreshToken || req.cookies?.refreshToken;
  const result = await authService.rotateRefreshToken(token, getClientMeta(req));
  setRefreshCookie(res, result.refreshToken);
  res.status(200).json({
    success: true,
    message: 'Token refreshed.',
    data: result,
  });
}

async function logout(req, res) {
  const token = req.body?.refreshToken || req.cookies?.refreshToken;
  await authService.logoutSession(token, req.user?._id);
  if (!req.body?.refreshToken || req.body.refreshToken === req.cookies?.refreshToken) {
    clearRefreshCookie(res);
  }
  res.status(200).json({ success: true, message: 'Logged out successfully.' });
}

async function logoutAll(req, res) {
  await authService.logoutAllSessions(req.user._id);
  clearRefreshCookie(res);
  res.status(200).json({ success: true, message: 'Logged out from all devices.' });
}

async function verify(req, res) {
  const user = await authService.verifyOtp(req.body.identifier, req.body.otp);
  res.status(200).json({ success: true, message: 'Account verified successfully.', data: { user } });
}

async function resendOtp(req, res) {
  const result = await authService.resendOtp(req.body.identifier);
  res.status(200).json({ success: true, data: result });
}

async function forgotPassword(req, res) {
  const result = await authService.forgotPassword(req.body.identifier);
  res.status(200).json({ success: true, data: result });
}

async function resetPassword(req, res) {
  const result = await authService.resetPassword(req.body.token, req.body.newPassword);
  res.status(200).json({ success: true, message: result.message });
}

async function changePassword(req, res) {
  const result = await authService.changePassword(
    req.user._id,
    req.body.currentPassword,
    req.body.newPassword
  );
  res.status(200).json({ success: true, message: result.message });
}

async function me(req, res) {
  res.status(200).json({
    success: true,
    data: { user: authService.sanitizeUser(req.user) },
  });
}

async function signupStatus(req, res) {
  const result = await authService.checkSignupMobileStatus(req.query.mobile);
  res.status(200).json({
    success: true,
    data: result,
  });
}

async function signupStart(req, res) {
  const result = await authService.startMobileSignup(req.body.mobile);
  res.status(200).json({
    success: true,
    message: result.smsDelivered
      ? 'Unique OTP dispatched via configured SMS provider.'
      : 'Unique OTP generated (simulated dev mode — no SMS gateway configured).',
    data: result,
  });
}

async function signupVerifyOtp(req, res) {
  const result = await authService.verifyMobileSignupOtp(req.body.mobile, req.body.otp);
  res.status(200).json({
    success: true,
    message: 'Mobile number verified. Create your SmartPay account profile next.',
    data: result,
  });
}

async function signupCreateAccount(req, res) {
  const result = await authService.saveSignupAccountProfile(req.body);
  res.status(200).json({
    success: true,
    message: 'SmartPay account created! Next, select a bank to generate your simulated bank account number.',
    data: result,
  });
}

async function signupCreateBank(req, res) {
  const result = await authService.createSignupBankAccount(req.body);
  res.status(200).json({
    success: true,
    message: 'Simulated bank account created! Next, create your 4-digit SmartPay PIN.',
    data: result,
  });
}

async function signupCompleteWithPin(req, res) {
  const result = await authService.completeSignupWithPin(req.body, getClientMeta(req));
  setRefreshCookie(res, result.refreshToken);
  res.status(201).json({
    success: true,
    message: 'SmartPay PIN created! Welcome to your SmartPay home page.',
    data: result,
  });
}

async function signupCompleteBank(req, res) {
  const result = await authService.completeMobileSignupWithBank(req.body, getClientMeta(req));
  setRefreshCookie(res, result.refreshToken);
  res.status(201).json({
    success: true,
    message: 'Account created and simulated bank account linked successfully.',
    data: result,
  });
}

async function loginOtpStart(req, res) {
  const result = await authService.startOtpLogin(req.body.mobile);
  res.status(200).json({
    success: true,
    message: result.smsDelivered
      ? 'Login OTP sent to your registered mobile number.'
      : 'Unique login OTP generated (simulated dev mode — no SMS gateway configured).',
    data: result,
  });
}

async function loginOtpVerify(req, res) {
  const result = await authService.verifyOtpLogin(req.body.mobile, req.body.otp, getClientMeta(req));
  setRefreshCookie(res, result.refreshToken);
  res.status(200).json({
    success: true,
    message: 'Signed in via mobile OTP.',
    data: result,
  });
}

async function unifiedMobileOtpStart(req, res) {
  const result = await authService.startUnifiedMobileOtp(req.body.mobile);
  res.status(200).json({
    success: true,
    message: result.smsDelivered
      ? 'Verification OTP sent to your mobile number.'
      : 'Unique OTP generated (simulated dev mode — no SMS gateway configured).',
    data: result,
  });
}

async function unifiedMobileOtpVerify(req, res) {
  const result = await authService.verifyUnifiedMobileOtp(
    req.body.mobile,
    req.body.otp,
    getClientMeta(req)
  );
  setRefreshCookie(res, result.refreshToken);
  res.status(result.isNewUser ? 201 : 200).json({
    success: true,
    message: result.isNewUser
      ? 'Account created via mobile OTP and signed in!'
      : 'Signed in via mobile OTP!',
    data: result,
  });
}

module.exports = {
  register,
  login,
  refresh,
  logout,
  logoutAll,
  verify,
  resendOtp,
  forgotPassword,
  resetPassword,
  changePassword,
  me,
  signupStatus,
  signupStart,
  signupVerifyOtp,
  signupCreateAccount,
  signupCreateBank,
  signupCompleteWithPin,
  signupCompleteBank,
  loginOtpStart,
  loginOtpVerify,
  unifiedMobileOtpStart,
  unifiedMobileOtpVerify,
};
