const mongoose = require('mongoose');
const { ALL_ROLES, ROLES } = require('../constants');

const userSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    mobile: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    smartPayId: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    upiStyleId: {
      type: String,
      lowercase: true,
      trim: true,
      index: true,
    },
    role: {
      type: String,
      enum: ALL_ROLES,
      default: ROLES.CUSTOMER,
      index: true,
    },
    passwordHash: { type: String, required: true, select: false },
    // Simulated SmartPay transaction PIN (4 or 6 digits, Argon2id hashed; never an actual bank UPI PIN)
    transactionPinHash: { type: String, select: false, default: null },
    hasTransactionPin: { type: Boolean, default: false },
    transactionPinLength: { type: Number, enum: [4, 6], default: 6 },
    pinFailedAttempts: { type: Number, default: 0 },
    pinLockUntil: { type: Date, default: null },
    profileImage: { type: String, default: '' },
    isVerified: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ['ACTIVE', 'SUSPENDED', 'RESTRICTED', 'DELETED'],
      default: 'ACTIVE',
      index: true,
    },
    themePreference: {
      type: String,
      enum: ['light', 'dark', 'system'],
      default: 'light',
    },
    failedLoginAttempts: { type: Number, default: 0 },
    lockUntil: { type: Date, default: null },
    otpHash: { type: String, select: false, default: null },
    otpExpiresAt: { type: Date, select: false, default: null },
    passwordResetTokenHash: { type: String, select: false, default: null },
    passwordResetExpiresAt: { type: Date, select: false, default: null },
    isHighRiskFlagged: { type: Boolean, default: false },
    riskNotes: { type: String, default: '' },
    deletionRequestedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

userSchema.index({ fullName: 'text', email: 'text', smartPayId: 'text' });

module.exports = mongoose.model('User', userSchema);
