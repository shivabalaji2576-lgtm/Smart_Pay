const {
  createSchema,
  fail,
  ok,
  checkString,
  checkEnum,
} = require('../middleware/validate');

/**
 * Module 3 & 4: Clean Plain-JS Auth Request Validators
 * Zero third-party schema library required; every check is explicit and easy to read.
 */
const MOBILE_ERR_MSG = 'Mobile number must be 10 numbers only (no more than 10 numbers).';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MOBILE_REGEX = /^\d{10}$/;
const PIN_REGEX = /^(?:\d{4}|\d{6})$/;
const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const ACCOUNT_REGEX = /^\d{6,18}$/;

function validatePasswordStrength(password, fieldName = 'password') {
  if (typeof password !== 'string' || password.length < 8) {
    return fail(fieldName, 'Password must be at least 8 characters long');
  }
  if (password.length > 128) {
    return fail(fieldName, 'Password too long');
  }
  if (!/[A-Z]/.test(password)) {
    return fail(fieldName, 'Password must include at least one uppercase letter');
  }
  if (!/[a-z]/.test(password)) {
    return fail(fieldName, 'Password must include at least one lowercase letter');
  }
  if (!/[0-9]/.test(password)) {
    return fail(fieldName, 'Password must include at least one number');
  }
  return null;
}

const registerSchema = createSchema((body) => {
  const fullName = checkString(body.fullName, { label: 'Full name', min: 2, max: 100 });
  if (fullName.error) return fail('fullName', 'Full name is required');

  const email = checkString(body.email, { label: 'Email', lowercase: true, pattern: EMAIL_REGEX, patternMessage: 'Valid email is required' });
  if (email.error) return fail('email', email.error);

  const mobile = checkString(body.mobile, { label: 'Mobile number', pattern: MOBILE_REGEX, patternMessage: 'Mobile number must be 10 numbers only (no more than 10 numbers).' });
  if (mobile.error) return fail('mobile', mobile.error);

  const pwErr = validatePasswordStrength(body.password, 'password');
  if (pwErr) return pwErr;

  const pin = checkString(body.transactionPin, { label: 'Transaction PIN', required: false, pattern: PIN_REGEX, patternMessage: 'Simulated SmartPay transaction PIN must be 4 or 6 digits' });
  if (pin.error) return fail('transactionPin', pin.error);

  const accountType = checkEnum(body.accountType, ['CUSTOMER', 'MERCHANT'], { label: 'Account type', defaultValue: 'CUSTOMER' });
  if (accountType.error) return fail('accountType', accountType.error);

  const businessName = checkString(body.businessName, { label: 'Business name', required: false, max: 120 });
  if (businessName.error) return fail('businessName', businessName.error);

  const businessCategory = checkString(body.businessCategory, { label: 'Business category', required: false, max: 60 });
  const deviceName = checkString(body.deviceName, { label: 'Device name', required: false, max: 100 });
  const deviceFingerprint = checkString(body.deviceFingerprint, { label: 'Device fingerprint', required: false, max: 120 });

  return ok({
    fullName: fullName.value,
    email: email.value,
    mobile: mobile.value,
    password: body.password,
    transactionPin: pin.value,
    accountType: accountType.value,
    businessName: businessName.value,
    businessCategory: businessCategory.value,
    deviceName: deviceName.value,
    deviceFingerprint: deviceFingerprint.value,
  });
});

const loginSchema = createSchema((body) => {
  const identifier = checkString(body.identifier, { label: 'Email or mobile number', min: 3 });
  if (identifier.error) return fail('identifier', 'Email or mobile number is required');
  if (!identifier.value.includes('@') && /^[+\d\s()-]+$/.test(identifier.value) && !MOBILE_REGEX.test(identifier.value)) {
    return fail('identifier', 'Mobile number must be 10 numbers only (no more than 10 numbers).');
  }
  if (typeof body.password !== 'string' || body.password.length < 1) {
    return fail('password', 'Password is required');
  }
  const deviceName = checkString(body.deviceName, { required: false, max: 100 });
  const deviceFingerprint = checkString(body.deviceFingerprint, { required: false, max: 120 });
  return ok({
    identifier: identifier.value,
    password: body.password,
    deviceName: deviceName.value,
    deviceFingerprint: deviceFingerprint.value,
  });
});

const verifyOtpSchema = createSchema((body) => {
  const identifier = checkString(body.identifier, { min: 3 });
  if (identifier.error) return fail('identifier', identifier.error);
  const otp = checkString(body.otp, { min: 6, max: 6 });
  if (otp.error) return fail('otp', 'OTP must be 6 digits');
  return ok({ identifier: identifier.value, otp: otp.value });
});

const identifierOnlySchema = createSchema((body) => {
  const identifier = checkString(body.identifier, { label: 'Email or mobile number', min: 3 });
  if (identifier.error) return fail('identifier', 'Email or mobile number is required');
  return ok({ identifier: identifier.value });
});

const resetPasswordSchema = createSchema((body) => {
  const token = checkString(body.token, { min: 10, patternMessage: 'Valid reset token is required' });
  if (token.error) return fail('token', 'Valid reset token is required');
  const pwErr = validatePasswordStrength(body.newPassword, 'newPassword');
  if (pwErr) return pwErr;
  return ok({ token: token.value, newPassword: body.newPassword });
});

const changePasswordSchema = createSchema((body) => {
  if (typeof body.currentPassword !== 'string' || !body.currentPassword) {
    return fail('currentPassword', 'Current password is required');
  }
  const pwErr = validatePasswordStrength(body.newPassword, 'newPassword');
  if (pwErr) return pwErr;
  return ok({ currentPassword: body.currentPassword, newPassword: body.newPassword });
});

const mobileOnlySchema = createSchema((body) => {
  const mobile = checkString(body.mobile, { pattern: MOBILE_REGEX, patternMessage: 'Mobile number must be 10 numbers only (no more than 10 numbers).' });
  if (mobile.error) return fail('mobile', mobile.error);
  return ok({ mobile: mobile.value });
});

const mobileOtpVerifySchema = createSchema((body) => {
  const mobile = checkString(body.mobile, { pattern: MOBILE_REGEX, patternMessage: 'Mobile number must be 10 numbers only (no more than 10 numbers).' });
  if (mobile.error) return fail('mobile', mobile.error);
  const otp = checkString(body.otp, { min: 6, max: 6 });
  if (otp.error) return fail('otp', 'OTP must be 6 digits');
  const deviceName = checkString(body.deviceName, { required: false, max: 100 });
  const deviceFingerprint = checkString(body.deviceFingerprint, { required: false, max: 120 });
  return ok({
    mobile: mobile.value,
    otp: otp.value,
    deviceName: deviceName.value,
    deviceFingerprint: deviceFingerprint.value,
  });
});

const mobileSignupCompleteBankSchema = createSchema((body) => {
  const onboardingToken = checkString(body.onboardingToken, { min: 20 });
  if (onboardingToken.error) return fail('onboardingToken', 'Valid verified OTP token is required');
  const fullName = checkString(body.fullName, { min: 2, max: 100 });
  if (fullName.error) return fail('fullName', 'Full name is required');
  const email = checkString(body.email, { required: false, lowercase: true, allowEmpty: true, pattern: EMAIL_REGEX, patternMessage: 'Valid email is required' });
  if (email.error) return fail('email', email.error);
  const pwErr = validatePasswordStrength(body.password, 'password');
  if (pwErr) return pwErr;
  const pin = checkString(body.transactionPin, { required: false, pattern: PIN_REGEX, patternMessage: 'Simulated SmartPay transaction PIN must be 4 or 6 digits' });
  if (pin.error) return fail('transactionPin', pin.error);
  const accountType = checkEnum(body.accountType, ['CUSTOMER', 'MERCHANT'], { defaultValue: 'CUSTOMER' });
  if (accountType.error) return fail('accountType', accountType.error);
  const businessName = checkString(body.businessName, { required: false, max: 120 });
  const bankName = checkString(body.bankName, { min: 2, max: 100 });
  if (bankName.error) return fail('bankName', 'Bank name is required');
  const ifscCode = checkString(body.ifscCode, { required: false, uppercase: true, allowEmpty: true, pattern: IFSC_REGEX, patternMessage: 'Valid IFSC format required (e.g. SBIN0001024)' });
  if (ifscCode.error) return fail('ifscCode', ifscCode.error);
  const accountNumber = checkString(body.accountNumber, { required: false, allowEmpty: true, pattern: ACCOUNT_REGEX, patternMessage: 'Simulated test account number must be 6-18 digits' });
  if (accountNumber.error) return fail('accountNumber', accountNumber.error);

  return ok({
    onboardingToken: onboardingToken.value,
    fullName: fullName.value,
    email: email.value,
    password: body.password,
    transactionPin: pin.value,
    accountType: accountType.value,
    businessName: businessName.value,
    bankName: bankName.value,
    ifscCode: ifscCode.value,
    accountNumber: accountNumber.value,
  });
});

const signupAccountSchema = createSchema((body) => {
  const onboardingToken = checkString(body.onboardingToken, { min: 20 });
  if (onboardingToken.error) return fail('onboardingToken', 'Invalid onboarding session');
  const fullName = checkString(body.fullName, { min: 2, max: 100 });
  if (fullName.error) return fail('fullName', 'Full name must be at least 2 characters');
  const email = checkString(body.email, { required: false, lowercase: true, allowEmpty: true, pattern: EMAIL_REGEX, patternMessage: 'Valid email address is required' });
  if (email.error) return fail('email', email.error);
  const accountType = checkEnum(body.accountType, ['CUSTOMER', 'MERCHANT'], { defaultValue: 'CUSTOMER' });
  if (accountType.error) return fail('accountType', accountType.error);
  const businessName = checkString(body.businessName, { required: false, max: 120, defaultValue: '' });

  return ok({
    onboardingToken: onboardingToken.value,
    fullName: fullName.value,
    email: email.value,
    accountType: accountType.value,
    businessName: businessName.value,
  });
});

const signupBankSchema = createSchema((body) => {
  const onboardingToken = checkString(body.onboardingToken, { min: 20 });
  if (onboardingToken.error) return fail('onboardingToken', 'Invalid onboarding session');
  const bankName = checkString(body.bankName, { min: 2, max: 100 });
  if (bankName.error) return fail('bankName', 'Bank name is required');
  const ifscCode = checkString(body.ifscCode, { required: false, uppercase: true, allowEmpty: true, pattern: IFSC_REGEX, patternMessage: 'IFSC code must match format e.g. SBIN0001024' });
  if (ifscCode.error) return fail('ifscCode', ifscCode.error);
  const simulatedAccountNumber = checkString(body.simulatedAccountNumber, { required: false, allowEmpty: true, pattern: ACCOUNT_REGEX, patternMessage: 'Simulated test account number must be 6-18 digits' });
  if (simulatedAccountNumber.error) return fail('simulatedAccountNumber', simulatedAccountNumber.error);

  return ok({
    onboardingToken: onboardingToken.value,
    bankName: bankName.value,
    ifscCode: ifscCode.value,
    simulatedAccountNumber: simulatedAccountNumber.value,
  });
});

const signupCompletePinSchema = createSchema((body) => {
  const onboardingToken = checkString(body.onboardingToken, { min: 20 });
  if (onboardingToken.error) return fail('onboardingToken', 'Invalid onboarding session');
  const transactionPin = checkString(body.transactionPin, { pattern: PIN_REGEX, patternMessage: 'Simulated SmartPay PIN must be 4 or 6 digits' });
  if (transactionPin.error) return fail('transactionPin', transactionPin.error);
  const deviceName = checkString(body.deviceName, { required: false, max: 100 });
  const deviceFingerprint = checkString(body.deviceFingerprint, { required: false, max: 120 });

  return ok({
    onboardingToken: onboardingToken.value,
    transactionPin: transactionPin.value,
    deviceName: deviceName.value,
    deviceFingerprint: deviceFingerprint.value,
  });
});

module.exports = {
  registerSchema,
  loginSchema,
  verifyOtpSchema,
  resendOtpSchema: identifierOnlySchema,
  forgotPasswordSchema: identifierOnlySchema,
  resetPasswordSchema,
  changePasswordSchema,
  mobileSignupStartSchema: mobileOnlySchema,
  mobileSignupVerifySchema: mobileOtpVerifySchema,
  mobileSignupCompleteBankSchema,
  signupAccountSchema,
  signupBankSchema,
  signupCompletePinSchema,
  otpLoginStartSchema: mobileOnlySchema,
  otpLoginVerifySchema: mobileOtpVerifySchema,
};
