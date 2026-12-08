const { z } = require('zod');

const passwordRule = z
  .string()
  .min(8, 'Password must be at least 8 characters long')
  .max(128, 'Password too long')
  .regex(/[A-Z]/, 'Password must include at least one uppercase letter')
  .regex(/[a-z]/, 'Password must include at least one lowercase letter')
  .regex(/[0-9]/, 'Password must include at least one number');

const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(100),
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  mobile: z
    .string()
    .trim()
    .regex(/^[6-9]\d{9}$|^\d{10,15}$/, 'Valid mobile number (10-15 digits) is required'),
  password: passwordRule,
  transactionPin: z
    .string()
    .trim()
    .regex(/^(?:\d{4}|\d{6})$/, 'Simulated SmartPay transaction PIN must be 4 or 6 digits')
    .optional(),
  accountType: z.enum(['CUSTOMER', 'MERCHANT']).optional().default('CUSTOMER'),
  businessName: z.string().trim().max(120).optional(),
  businessCategory: z.string().trim().max(60).optional(),
  deviceName: z.string().trim().max(100).optional(),
  deviceFingerprint: z.string().trim().max(120).optional(),
});

const loginSchema = z.object({
  identifier: z.string().trim().min(3, 'Email or mobile number is required'),
  password: z.string().min(1, 'Password is required'),
  deviceName: z.string().trim().max(100).optional(),
  deviceFingerprint: z.string().trim().max(120).optional(),
});

const verifyOtpSchema = z.object({
  identifier: z.string().trim().min(3),
  otp: z.string().trim().length(6, 'OTP must be 6 digits'),
});

const resendOtpSchema = z.object({
  identifier: z.string().trim().min(3),
});

const forgotPasswordSchema = z.object({
  identifier: z.string().trim().min(3, 'Email or mobile number is required'),
});

const resetPasswordSchema = z.object({
  token: z.string().trim().min(10, 'Valid reset token is required'),
  newPassword: passwordRule,
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: passwordRule,
});

const mobileSignupStartSchema = z.object({
  mobile: z
    .string()
    .trim()
    .regex(/^[6-9]\d{9}$|^\d{10,15}$/, 'Valid 10-digit mobile number is required'),
});

const mobileSignupVerifySchema = z.object({
  mobile: z
    .string()
    .trim()
    .regex(/^[6-9]\d{9}$|^\d{10,15}$/, 'Valid mobile number is required'),
  otp: z.string().trim().length(6, 'OTP must be 6 digits'),
  deviceName: z.string().trim().max(100).optional(),
  deviceFingerprint: z.string().trim().max(120).optional(),
});

const mobileSignupCompleteBankSchema = z.object({
  onboardingToken: z.string().trim().min(20, 'Valid verified OTP token is required'),
  fullName: z.string().trim().min(2, 'Full name is required').max(100),
  email: z.string().trim().email('Valid email is required').toLowerCase().optional().or(z.literal('')),
  password: passwordRule,
  transactionPin: z
    .string()
    .trim()
    .regex(/^(?:\d{4}|\d{6})$/, 'Simulated SmartPay transaction PIN must be 4 or 6 digits')
    .optional(),
  accountType: z.enum(['CUSTOMER', 'MERCHANT']).optional().default('CUSTOMER'),
  businessName: z.string().trim().max(120).optional(),
  bankName: z.string().trim().min(2, 'Bank name is required').max(100),
  ifscCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Valid IFSC format required (e.g. SBIN0001024)')
    .optional()
    .or(z.literal('')),
  accountNumber: z
    .string()
    .trim()
    .regex(/^\d{6,18}$/, 'Simulated test account number must be 6-18 digits')
    .optional()
    .or(z.literal('')),
});

const signupAccountSchema = z.object({
  onboardingToken: z.string().trim().min(20, 'Invalid onboarding session'),
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(100),
  email: z.string().trim().email('Valid email address is required').toLowerCase().optional().or(z.literal('')),
  accountType: z.enum(['CUSTOMER', 'MERCHANT']).optional().default('CUSTOMER'),
  businessName: z.string().trim().max(120).optional().default(''),
});

const signupBankSchema = z.object({
  onboardingToken: z.string().trim().min(20, 'Invalid onboarding session'),
  bankName: z.string().trim().min(2, 'Bank name is required').max(100),
  ifscCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'IFSC code must match format e.g. SBIN0001024')
    .optional()
    .or(z.literal('')),
  simulatedAccountNumber: z
    .string()
    .trim()
    .regex(/^\d{6,18}$/, 'Simulated test account number must be 6-18 digits')
    .optional()
    .or(z.literal('')),
});

const signupCompletePinSchema = z.object({
  onboardingToken: z.string().trim().min(20, 'Invalid onboarding session'),
  transactionPin: z
    .string()
    .trim()
    .regex(/^(?:\d{4}|\d{6})$/, 'Simulated SmartPay PIN must be 4 or 6 digits'),
  deviceName: z.string().trim().max(100).optional(),
  deviceFingerprint: z.string().trim().max(120).optional(),
});

module.exports = {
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
  otpLoginStartSchema: mobileSignupStartSchema,
  otpLoginVerifySchema: mobileSignupVerifySchema,
};
