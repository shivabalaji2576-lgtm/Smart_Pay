const argon2 = require('argon2');
const User = require('../models/User');
const { NOTIFICATION_CATEGORIES } = require('../constants');
const ApiError = require('../utils/ApiError');
const { createAndDispatchNotification } = require('./notificationService');
const { logAudit } = require('./auditService');

const MAX_PIN_ATTEMPTS = 5;
const PIN_LOCK_MS = 15 * 60 * 1000;

/**
 * Verifies a user's SmartPay transaction PIN (4 or 6 digits) with persistent brute-force lockout.
 * When `required` is false, PIN verification runs strictly whenever the user has configured
 * a transaction PIN or explicitly passed `pin` in the request.
 */
async function verifyUserTransactionPin({
  userId,
  pin,
  required = true,
  actionType = 'PAYMENT_PIN_FAILED',
  targetType = 'Payment',
  targetId = null,
}) {
  const user = await User.findById(userId).select('+transactionPinHash');
  if (!user) {
    throw new ApiError(404, 'User account not found.', 'USER_NOT_FOUND');
  }

  const hasConfiguredPin = Boolean(user.hasTransactionPin && user.transactionPinHash);
  const rawPin = pin === undefined || pin === null ? '' : String(pin).trim();
  const expectedDigits = hasConfiguredPin ? (user.transactionPinLength || 4) : 6;

  if (!required && !hasConfiguredPin && !rawPin) {
    return { verified: false, skippedUnconfigured: true, user };
  }

  if (!hasConfiguredPin) {
    throw new ApiError(
      400,
      'SmartPay transaction PIN is not configured. Please create a 6-digit PIN first.',
      'TRANSACTION_PIN_NOT_SET'
    );
  }

  if (!rawPin) {
    throw new ApiError(
      400,
      `Enter your ${expectedDigits}-digit SmartPay PIN to authorize this action.`,
      'PIN_REQUIRED'
    );
  }

  if (!/^(?:\d{4}|\d{6})$/.test(rawPin)) {
    throw new ApiError(
      400,
      `Enter a valid ${expectedDigits}-digit SmartPay transaction PIN.`,
      'INVALID_PIN_FORMAT'
    );
  }

  if (user.pinLockUntil && user.pinLockUntil > new Date()) {
    throw new ApiError(
      423,
      'Transaction PIN verification is temporarily locked due to repeated incorrect attempts. Please try again later.',
      'PIN_LOCKED'
    );
  }

  const validPin = await argon2.verify(user.transactionPinHash, rawPin);
  if (!validPin) {
    user.pinFailedAttempts += 1;
    if (user.pinFailedAttempts >= MAX_PIN_ATTEMPTS) {
      user.pinLockUntil = new Date(Date.now() + PIN_LOCK_MS);
      await createAndDispatchNotification({
        userId: user._id,
        type: 'PIN_LOCKED_ALERT',
        category: NOTIFICATION_CATEGORIES.SECURITY,
        title: 'Transaction PIN Temporarily Locked',
        message: 'Multiple incorrect SmartPay transaction PIN attempts occurred. PIN verification was locked for 15 minutes.',
        relatedEntityType: 'SECURITY',
        actionUrl: '/profile',
        isCriticalSecurity: true,
      });
    }
    await user.save();

    await logAudit({
      actorId: user._id,
      actorRole: user.role,
      action: actionType,
      targetType,
      targetId,
      status: 'FAILURE',
    });

    throw new ApiError(401, 'Incorrect SmartPay transaction PIN. Please try again.', 'INVALID_TRANSACTION_PIN');
  }

  if (user.pinFailedAttempts !== 0 || user.pinLockUntil) {
    user.pinFailedAttempts = 0;
    user.pinLockUntil = null;
    await user.save();
  }

  return { verified: true, user };
}

module.exports = {
  verifyUserTransactionPin,
  MAX_PIN_ATTEMPTS,
  PIN_LOCK_MS,
};
