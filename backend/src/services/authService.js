const crypto = require('crypto');
const argon2 = require('argon2');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');
const Wallet = require('../models/Wallet');
const Session = require('../models/Session');
const { LoginHistory, RegisteredDevice } = require('../models/SecurityActivity');
const { Merchant } = require('../models/Merchant');
const { NotificationPreference } = require('../models/Notification');
const { PendingOnboarding, LinkedBankAccount } = require('../models/OnboardingAndBank');
const { sendSms } = require('../integrations/smsService');
const { ROLES, NOTIFICATION_CATEGORIES, MERCHANT_VERIFICATION_STATUSES } = require('../constants');
const ApiError = require('../utils/ApiError');
const { generateSmartPayId, generateOtp, hashToken, generateReference } = require('../utils/helpers');
const { syncUserAndWalletToSqlite } = require('../config/sqliteDb');
const { logAudit } = require('./auditService');
const { createAndDispatchNotification } = require('./notificationService');

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 10 * 60 * 1000;
const USER_AUTH_WINDOW_MS = 10 * 60 * 1000;
const MAX_USER_AUTH_ATTEMPTS = 5;
const userAuthAttemptTracker = new Map();

function enforceUserAuthAttemptLimit(scope, rawKey) {
  const cleanKey = String(rawKey || '').trim().toLowerCase();
  if (!cleanKey) return;
  const mapKey = `${scope}:${cleanKey}`;
  const now = Date.now();
  const record = userAuthAttemptTracker.get(mapKey);

  if (!record || record.resetAt <= now) {
    userAuthAttemptTracker.set(mapKey, { count: 1, resetAt: now + USER_AUTH_WINDOW_MS });
    if (userAuthAttemptTracker.size > 5000) {
      for (const [k, v] of userAuthAttemptTracker.entries()) {
        if (v.resetAt <= now) userAuthAttemptTracker.delete(k);
      }
    }
    return;
  }

  record.count += 1;
  if (record.count > MAX_USER_AUTH_ATTEMPTS) {
    throw new ApiError(
      429,
      'Too many attempts. Try after 10 minutes.',
      'AUTH_TRY_AFTER_10_MIN'
    );
  }
}

function signAccessToken(user, sessionId) {
  return jwt.sign(
    {
      sub: String(user._id),
      role: user.role,
      smartPayId: user.smartPayId,
      sid: String(sessionId),
    },
    env.jwtAccessSecret,
    { expiresIn: env.jwtAccessExpiresIn }
  );
}

function signRefreshToken(user, sessionId, familyId) {
  return jwt.sign(
    {
      sub: String(user._id),
      sid: String(sessionId),
      fid: familyId,
      jti: crypto.randomBytes(16).toString('hex'),
    },
    env.jwtRefreshSecret,
    { expiresIn: env.jwtRefreshExpiresIn }
  );
}

function sanitizeUser(user) {
  return {
    id: user._id,
    _id: user._id,
    fullName: user.fullName,
    email: user.email,
    mobile: user.mobile,
    smartPayId: user.smartPayId,
    upiStyleId: user.upiStyleId,
    role: user.role,
    profileImage: user.profileImage,
    isVerified: user.isVerified,
    hasTransactionPin: Boolean(user.hasTransactionPin),
    transactionPinLength: user.hasTransactionPin
      ? user.transactionPinLength || 4
      : user.transactionPinLength || 6,
    status: user.status,
    themePreference: user.themePreference,
    createdAt: user.createdAt,
  };
}

async function createSessionAndTokens(user, meta = {}) {
  const familyId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + (env.sessionTtlMs || 30 * 24 * 60 * 60 * 1000));

  const session = await Session.create({
    userId: user._id,
    refreshTokenHash: 'pending',
    familyId,
    deviceId: meta.deviceFingerprint || 'web-browser',
    deviceName: meta.deviceName || 'Web Browser',
    userAgent: meta.userAgent || '',
    ipAddress: meta.ipAddress || '',
    expiresAt,
  });

  const accessToken = signAccessToken(user, session._id);
  const refreshToken = signRefreshToken(user, session._id, familyId);
  session.refreshTokenHash = hashToken(refreshToken);
  await session.save();

  return { accessToken, refreshToken, session };
}

async function registerUser(payload, meta = {}) {
  enforceUserAuthAttemptLimit('signup', payload.mobile || payload.email);
  const existing = await User.findOne({
    $or: [{ email: payload.email.toLowerCase() }, { mobile: payload.mobile }],
    status: { $ne: 'DELETED' },
  });
  if (existing) {
    throw new ApiError(
      409,
      'Account already created with this email or mobile number. Please sign in.',
      'ACCOUNT_EXISTS',
      {
        alreadyCreated: true,
        fullName: existing.fullName,
        smartPayId: existing.smartPayId,
      }
    );
  }

  // Strictly enforce allowed public self-registration roles (never allow ADMIN/MODERATOR/SUPPORT_AGENT)
  const role = payload.accountType === 'MERCHANT' ? ROLES.MERCHANT : ROLES.CUSTOMER;

  let smartPayId = generateSmartPayId(payload.fullName, payload.mobile);
  const idTaken = await User.findOne({ smartPayId });
  if (idTaken) {
    smartPayId = `${smartPayId.split('@')[0]}${crypto.randomInt(10, 99)}@smartpay`;
  }

  const passwordHash = await argon2.hash(payload.password, { type: argon2.argon2id });
  const transactionPinHash = payload.transactionPin
    ? await argon2.hash(String(payload.transactionPin).trim(), { type: argon2.argon2id })
    : null;
  const transactionPinLength = payload.transactionPin
    ? String(payload.transactionPin).trim().length
    : 6;
  const otp = generateOtp();
  const otpHash = hashToken(otp);

  const user = await User.create({
    fullName: payload.fullName,
    email: payload.email.toLowerCase(),
    mobile: payload.mobile,
    smartPayId,
    upiStyleId: smartPayId.replace('@smartpay', '@spay'),
    role,
    passwordHash,
    transactionPinHash,
    hasTransactionPin: Boolean(transactionPinHash),
    transactionPinLength,
    isVerified: false,
    otpHash,
    otpExpiresAt: new Date(Date.now() + 10 * 60 * 1000),
  });

  await Wallet.create({
    userId: user._id,
    balance: 1000, // Simulated welcome wallet balance for educational testing
    currency: 'INR',
  });

  syncUserAndWalletToSqlite({
    mongoId: user._id,
    fullName: user.fullName,
    email: user.email,
    mobile: user.mobile,
    smartPayId: user.smartPayId,
    role: user.role,
    balance: 1000,
    currency: 'INR',
  });

  await NotificationPreference.create({ userId: user._id });

  if (role === ROLES.MERCHANT) {
    const businessName = payload.businessName || `${payload.fullName} Enterprises`;
    await Merchant.create({
      userId: user._id,
      businessName,
      category: payload.businessCategory || 'RETAIL',
      merchantCode: generateReference('MRC'),
      smartPayId: user.smartPayId,
      qrDestinationId: generateReference('QR-DEST'),
      verificationStatus: MERCHANT_VERIFICATION_STATUSES.PENDING,
    });
  }

  const deviceFingerprint = meta.deviceFingerprint || hashToken(`${meta.userAgent || 'browser'}`);
  await RegisteredDevice.create({
    userId: user._id,
    deviceFingerprint,
    deviceName: meta.deviceName || 'Primary Browser',
    userAgent: meta.userAgent || '',
    ipAddress: meta.ipAddress || '',
    isTrusted: true,
  });

  const { accessToken, refreshToken } = await createSessionAndTokens(user, {
    ...meta,
    deviceFingerprint,
  });

  await logAudit({
    actorId: user._id,
    actorRole: user.role,
    action: 'USER_REGISTERED',
    targetType: 'User',
    targetId: user._id,
    ipAddress: meta.ipAddress,
  });

  await createAndDispatchNotification({
    userId: user._id,
    type: 'WELCOME_ACCOUNT',
    category: NOTIFICATION_CATEGORIES.SYSTEM,
    title: 'Welcome to SmartPay',
    message: `Your simulated SmartPay account (${user.smartPayId}) is ready. Verify your account with the development OTP provider.`,
    actionUrl: '/profile',
  });

  return {
    user: sanitizeUser(user),
    accessToken,
    refreshToken,
    // Mock/simulated OTP hint when explicit dev/mock OTP display is enabled
    ...(env.exposeSimulatedOtp ? { devSimulatedOtp: otp } : {}),
  };
}

async function loginUser({ identifier, password, deviceName, deviceFingerprint }, meta = {}) {
  const cleanId = identifier.trim().toLowerCase();
  const user = await User.findOne({
    $or: [{ email: cleanId }, { mobile: identifier.trim() }, { smartPayId: cleanId }],
  }).select('+passwordHash');

  enforceUserAuthAttemptLimit('login', user ? String(user._id) : cleanId);

  if (!user || user.status === 'DELETED') {
    await LoginHistory.create({
      identifier: cleanId,
      success: false,
      ipAddress: meta.ipAddress || '',
      userAgent: meta.userAgent || '',
      deviceName: deviceName || 'Web Browser',
      failureReason: 'Account not found',
    });
    throw new ApiError(401, 'Invalid credentials.', 'INVALID_CREDENTIALS');
  }

  if (user.status === 'SUSPENDED') {
    throw new ApiError(403, 'This account is suspended. Please contact SmartPay support.', 'ACCOUNT_SUSPENDED');
  }

  if (user.lockUntil && user.lockUntil > new Date()) {
    throw new ApiError(
      423,
      'Account temporarily locked due to multiple failed login attempts. Try after 10 minutes.',
      'ACCOUNT_LOCKED'
    );
  }

  const valid = await argon2.verify(user.passwordHash, password);
  if (!valid) {
    user.failedLoginAttempts += 1;
    if (user.failedLoginAttempts >= MAX_FAILED_ATTEMPTS) {
      user.lockUntil = new Date(Date.now() + LOCK_DURATION_MS);
      await createAndDispatchNotification({
        userId: user._id,
        type: 'FAILED_LOGIN_LOCKOUT',
        category: NOTIFICATION_CATEGORIES.SECURITY,
        title: 'Multiple Failed Login Attempts',
        message: 'Your SmartPay account was temporarily locked after multiple failed login attempts.',
        relatedEntityType: 'SECURITY',
        actionUrl: '/security',
        isCriticalSecurity: true,
        sendEmailAlert: true,
      });
    } else if (user.failedLoginAttempts >= 3) {
      await createAndDispatchNotification({
        userId: user._id,
        type: 'FAILED_LOGIN_ALERT',
        category: NOTIFICATION_CATEGORIES.SECURITY,
        title: 'Unusual Failed Login Attempts',
        message: `${user.failedLoginAttempts} failed login attempts were detected on your account.`,
        relatedEntityType: 'SECURITY',
        actionUrl: '/security',
        isCriticalSecurity: true,
      });
    }
    await user.save();

    await LoginHistory.create({
      userId: user._id,
      identifier: cleanId,
      success: false,
      ipAddress: meta.ipAddress || '',
      userAgent: meta.userAgent || '',
      deviceName: deviceName || 'Web Browser',
      failureReason: 'Invalid password',
    });

    await logAudit({
      actorId: user._id,
      actorRole: user.role,
      action: 'LOGIN_FAILED',
      targetType: 'User',
      targetId: user._id,
      ipAddress: meta.ipAddress,
      status: 'FAILURE',
    });

    throw new ApiError(401, 'Invalid credentials.', 'INVALID_CREDENTIALS');
  }

  // Successful login resets lock counters
  user.failedLoginAttempts = 0;
  user.lockUntil = null;
  await user.save();

  const fingerprint = deviceFingerprint || hashToken(`${meta.userAgent || 'browser'}`);
  const existingDevice = await RegisteredDevice.findOne({
    userId: user._id,
    deviceFingerprint: fingerprint,
  });

  let isUnfamiliarDevice = false;
  if (!existingDevice) {
    isUnfamiliarDevice = true;
    await RegisteredDevice.create({
      userId: user._id,
      deviceFingerprint: fingerprint,
      deviceName: deviceName || 'New Web Device',
      userAgent: meta.userAgent || '',
      ipAddress: meta.ipAddress || '',
      isTrusted: false,
    });

    await createAndDispatchNotification({
      userId: user._id,
      type: 'NEW_DEVICE_LOGIN',
      category: NOTIFICATION_CATEGORIES.SECURITY,
      title: 'New Device Login Detected',
      message: `A login occurred from an unfamiliar device (${deviceName || 'Web Browser'}). Review your active sessions if this wasn't you.`,
      relatedEntityType: 'SECURITY',
      actionUrl: '/profile',
      isCriticalSecurity: true,
      sendEmailAlert: true,
    });
  } else {
    existingDevice.lastActiveAt = new Date();
    existingDevice.ipAddress = meta.ipAddress || existingDevice.ipAddress;
    await existingDevice.save();
  }

  await LoginHistory.create({
    userId: user._id,
    identifier: cleanId,
    success: true,
    ipAddress: meta.ipAddress || '',
    userAgent: meta.userAgent || '',
    deviceName: deviceName || 'Web Browser',
    isUnfamiliarDevice,
  });

  const { accessToken, refreshToken } = await createSessionAndTokens(user, {
    ...meta,
    deviceName,
    deviceFingerprint: fingerprint,
  });

  await logAudit({
    actorId: user._id,
    actorRole: user.role,
    action: 'LOGIN_SUCCESS',
    targetType: 'User',
    targetId: user._id,
    ipAddress: meta.ipAddress,
    metadata: { isUnfamiliarDevice },
  });

  return {
    user: sanitizeUser(user),
    accessToken,
    refreshToken,
    isUnfamiliarDevice,
  };
}

async function rotateRefreshToken(rawRefreshToken, meta = {}) {
  if (!rawRefreshToken) {
    throw new ApiError(401, 'Refresh token is required.', 'REFRESH_REQUIRED');
  }

  let decoded;
  try {
    decoded = jwt.verify(rawRefreshToken, env.jwtRefreshSecret);
  } catch {
    throw new ApiError(401, 'Invalid or expired refresh token.', 'REFRESH_INVALID');
  }

  const tokenHash = hashToken(rawRefreshToken);
  const session = await Session.findById(decoded.sid);

  if (!session) {
    throw new ApiError(401, 'Session not found.', 'SESSION_NOT_FOUND');
  }

  // Token reuse detection: if already revoked or hash mismatch, revoke entire token family!
  if (session.isRevoked || session.refreshTokenHash !== tokenHash) {
    await Session.updateMany(
      { userId: session.userId, familyId: session.familyId },
      { isRevoked: true, revokedReason: 'Refresh token reuse detected' }
    );
    await createAndDispatchNotification({
      userId: session.userId,
      type: 'SESSION_REUSE_ALERT',
      category: NOTIFICATION_CATEGORIES.SECURITY,
      title: 'Suspicious Session Activity Detected',
      message: 'A reused session token was detected and your active session family was revoked for safety.',
      relatedEntityType: 'SECURITY',
      actionUrl: '/profile',
      isCriticalSecurity: true,
    });
    throw new ApiError(401, 'Session invalidated due to token reuse detection.', 'TOKEN_REUSE_DETECTED');
  }

  if (session.expiresAt < new Date()) {
    throw new ApiError(401, 'Session expired. Please log in again.', 'SESSION_EXPIRED');
  }

  const user = await User.findById(session.userId);
  if (!user || user.status !== 'ACTIVE') {
    throw new ApiError(401, 'User account is unavailable.', 'ACCOUNT_UNAVAILABLE');
  }

  const newAccessToken = signAccessToken(user, session._id);
  const newRefreshToken = signRefreshToken(user, session._id, session.familyId);

  session.refreshTokenHash = hashToken(newRefreshToken);
  session.lastUsedAt = new Date();
  session.expiresAt = new Date(Date.now() + (env.sessionTtlMs || 30 * 24 * 60 * 60 * 1000));
  if (meta.ipAddress) session.ipAddress = meta.ipAddress;
  await session.save();

  return {
    user: sanitizeUser(user),
    accessToken: newAccessToken,
    refreshToken: newRefreshToken,
  };
}

async function logoutSession(rawRefreshToken, userId) {
  if (rawRefreshToken) {
    const tokenHash = hashToken(rawRefreshToken);
    await Session.updateOne(
      { refreshTokenHash: tokenHash },
      { isRevoked: true, revokedReason: 'User logout' }
    );
  }
  if (userId) {
    await logAudit({
      actorId: userId,
      action: 'USER_LOGOUT',
      targetType: 'User',
      targetId: userId,
    });
  }
}

async function logoutAllSessions(userId) {
  await Session.updateMany(
    { userId, isRevoked: false },
    { isRevoked: true, revokedReason: 'Logout from all devices' }
  );
  await logAudit({
    actorId: userId,
    action: 'USER_LOGOUT_ALL',
    targetType: 'User',
    targetId: userId,
  });
}

async function verifyOtp(identifier, otp) {
  const cleanId = identifier.trim().toLowerCase();
  const user = await User.findOne({
    $or: [{ email: cleanId }, { mobile: identifier.trim() }],
  }).select('+otpHash +otpExpiresAt');

  if (!user || !user.otpHash || !user.otpExpiresAt) {
    throw new ApiError(400, 'No pending OTP verification found.', 'OTP_NOT_FOUND');
  }
  if (user.otpExpiresAt < new Date()) {
    throw new ApiError(400, 'OTP has expired. Request a new OTP.', 'OTP_EXPIRED');
  }
  if (user.otpHash !== hashToken(otp)) {
    throw new ApiError(400, 'Invalid verification OTP.', 'OTP_INVALID');
  }

  user.isVerified = true;
  user.otpHash = null;
  user.otpExpiresAt = null;
  await user.save();

  await logAudit({
    actorId: user._id,
    actorRole: user.role,
    action: 'ACCOUNT_VERIFIED',
    targetType: 'User',
    targetId: user._id,
  });

  return sanitizeUser(user);
}

async function resendOtp(identifier) {
  const cleanId = identifier.trim().toLowerCase();
  const user = await User.findOne({
    $or: [{ email: cleanId }, { mobile: identifier.trim() }],
  });
  if (!user) {
    throw new ApiError(404, 'Account not found.', 'USER_NOT_FOUND');
  }
  const otp = generateOtp();
  user.otpHash = hashToken(otp);
  user.otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
  await user.save();

  const smsResult = user.mobile
    ? await sendSms({
        to: user.mobile,
        otp,
        message: `Your SmartPay verification OTP is ${otp}. Valid for 10 minutes.`,
      })
    : { delivered: false };

  return {
    message: smsResult.delivered
      ? 'OTP sent to your registered mobile number.'
      : 'Simulated verification OTP generated (no SMS gateway configured).',
    smsDelivered: Boolean(smsResult.delivered),
    ...(smsResult.configured && !smsResult.delivered ? { smsError: smsResult.reason } : {}),
    ...(env.exposeSimulatedOtp && !smsResult.delivered ? { devSimulatedOtp: otp } : {}),
  };
}

async function forgotPassword(identifier) {
  const cleanId = identifier.trim().toLowerCase();
  const user = await User.findOne({
    $or: [{ email: cleanId }, { mobile: identifier.trim() }],
  });

  if (!user) {
    return { message: 'If an account matches that identifier, password reset instructions have been issued.' };
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  user.passwordResetTokenHash = hashToken(rawToken);
  user.passwordResetExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
  await user.save();

  return {
    message: 'If an account matches that identifier, password reset instructions have been issued.',
    ...(env.nodeEnv !== 'production' ? { devSimulatedResetToken: rawToken } : {}),
  };
}

async function resetPassword(token, newPassword) {
  const tokenHash = hashToken(token);
  const user = await User.findOne({
    passwordResetTokenHash: tokenHash,
    passwordResetExpiresAt: { $gt: new Date() },
  });

  if (!user) {
    throw new ApiError(400, 'Invalid or expired password reset token.', 'RESET_TOKEN_INVALID');
  }

  user.passwordHash = await argon2.hash(newPassword, { type: argon2.argon2id });
  user.passwordResetTokenHash = null;
  user.passwordResetExpiresAt = null;
  user.failedLoginAttempts = 0;
  user.lockUntil = null;
  await user.save();

  await Session.updateMany({ userId: user._id }, { isRevoked: true, revokedReason: 'Password reset' });

  await createAndDispatchNotification({
    userId: user._id,
    type: 'PASSWORD_CHANGED',
    category: NOTIFICATION_CATEGORIES.SECURITY,
    title: 'Password Reset Successful',
    message: 'Your SmartPay password was reset and previous sessions were signed out.',
    relatedEntityType: 'SECURITY',
    actionUrl: '/profile',
    isCriticalSecurity: true,
    sendEmailAlert: true,
  });

  return { message: 'Password has been reset successfully.' };
}

async function changePassword(userId, currentPassword, newPassword) {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user) throw new ApiError(404, 'User not found.', 'USER_NOT_FOUND');

  const valid = await argon2.verify(user.passwordHash, currentPassword);
  if (!valid) {
    throw new ApiError(401, 'Current password is incorrect.', 'INVALID_PASSWORD');
  }

  user.passwordHash = await argon2.hash(newPassword, { type: argon2.argon2id });
  await user.save();

  await createAndDispatchNotification({
    userId: user._id,
    type: 'PASSWORD_CHANGED',
    category: NOTIFICATION_CATEGORIES.SECURITY,
    title: 'Password Changed',
    message: 'Your SmartPay account password was recently updated.',
    relatedEntityType: 'SECURITY',
    actionUrl: '/profile',
    isCriticalSecurity: true,
    sendEmailAlert: true,
  });

  await logAudit({
    actorId: user._id,
    actorRole: user.role,
    action: 'PASSWORD_CHANGED',
    targetType: 'User',
    targetId: user._id,
  });

  return { message: 'Password updated successfully.' };
}

function computeSimulatedBankBalance(bankName, accountLast4) {
  const seedStr = `${String(bankName).toLowerCase()}-${String(accountLast4)}`;
  const hash = crypto.createHash('sha256').update(seedStr).digest();
  const num = hash.readUInt16BE(0);
  return 10000 + (num % 40000);
}

function generateDefaultIfsc(bankName) {
  const letters = String(bankName || 'SMPY')
    .toUpperCase()
    .replace(/[^A-Z]/g, '');
  const prefix = (letters.slice(0, 4) || 'SMPY').padEnd(4, 'X');
  return `${prefix}0001024`;
}

async function generateUniqueSimulatedAccountNumber() {
  for (let i = 0; i < 10; i++) {
    const num = `40${crypto.randomInt(1000000000, 9999999999)}`;
    const [bankExists, pendingExists] = await Promise.all([
      LinkedBankAccount.findOne({ simulatedAccountNumber: num }).lean(),
      PendingOnboarding.findOne({ simulatedAccountNumber: num }).lean(),
    ]);
    if (!bankExists && !pendingExists) return num;
  }
  return `40${Date.now().toString().slice(-10)}`;
}

function buildMobileLookupCandidates(mobileRaw) {
  const raw = String(mobileRaw || '').trim();
  const digits = raw.replace(/\D/g, '');
  const list = [raw, digits];
  if (digits.length > 10) {
    list.push(digits.slice(-10));
  }
  return Array.from(new Set(list.filter(Boolean)));
}

async function checkSignupMobileStatus(mobileRaw) {
  const raw = String(mobileRaw || '').trim();
  if (!/^\d{10}$/.test(raw)) {
    throw new ApiError(400, 'Enter a valid 10-digit mobile number.', 'INVALID_MOBILE');
  }
  const digits = raw;

  const candidates = buildMobileLookupCandidates(raw);
  const existingUser = await User.findOne({
    mobile: { $in: candidates },
    status: { $ne: 'DELETED' },
  });

  return {
    mobile: digits,
    alreadyCreated: Boolean(existingUser),
    status: existingUser ? 'ALREADY_CREATED' : 'AVAILABLE',
    message: existingUser
      ? 'Account already created for this mobile number. Please sign in.'
      : 'No account found for this mobile number yet.',
    account: existingUser
      ? {
          fullName: existingUser.fullName,
          smartPayId: existingUser.smartPayId,
          hasTransactionPin: Boolean(existingUser.hasTransactionPin),
        }
      : null,
  };
}

async function startMobileSignup(mobileRaw) {
  const mobile = String(mobileRaw || '').trim();
  enforceUserAuthAttemptLimit('signup', mobile);
  const candidates = buildMobileLookupCandidates(mobile);
  const existingUser = await User.findOne({ mobile: { $in: candidates }, status: { $ne: 'DELETED' } });
  if (existingUser) {
    throw new ApiError(
      409,
      'Account already created for this mobile number. Please sign in.',
      'MOBILE_EXISTS',
      {
        alreadyCreated: true,
        fullName: existingUser.fullName,
        smartPayId: existingUser.smartPayId,
      }
    );
  }

  const otp = generateOtp();
  const otpHash = hashToken(otp);
  const now = Date.now();

  await PendingOnboarding.findOneAndUpdate(
    { mobile },
    {
      mobile,
      otpHash,
      otpExpiresAt: new Date(now + 10 * 60 * 1000),
      otpAttempts: 0,
      isVerified: false,
      onboardingTokenHash: null,
      step: 'OTP_PENDING',
      fullName: null,
      email: null,
      accountType: 'CUSTOMER',
      businessName: null,
      bankName: null,
      ifscCode: null,
      simulatedAccountNumber: null,
      accountLast4: null,
      simulatedBankBalance: null,
      expiresAt: new Date(now + 30 * 60 * 1000),
    },
    { upsert: true, returnDocument: 'after' }
  );

  const smsResult = await sendSms({
    to: mobile,
    otp,
    message: `Your SmartPay verification OTP is ${otp}. Valid for 10 minutes. Do not share with anyone.`,
  });

  return {
    mobile,
    expiresInSeconds: 600,
    smsDelivered: Boolean(smsResult.delivered),
    simulatedMode: !smsResult.delivered,
    ...(smsResult.configured && !smsResult.delivered ? { smsError: smsResult.reason } : {}),
    ...(env.exposeSimulatedOtp && !smsResult.delivered ? { devSimulatedOtp: otp } : {}),
  };
}

async function startOtpLogin(mobileRaw) {
  const mobile = String(mobileRaw || '').trim();
  const candidates = buildMobileLookupCandidates(mobile);
  const user = await User.findOne({ mobile: { $in: candidates }, status: 'ACTIVE' });
  enforceUserAuthAttemptLimit('login', user ? String(user._id) : mobile);
  if (!user) {
    throw new ApiError(404, 'No active account found for this mobile number.', 'USER_NOT_FOUND');
  }

  const otp = generateOtp();
  user.otpHash = hashToken(otp);
  user.otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
  await user.save();

  const smsResult = await sendSms({
    to: user.mobile,
    otp,
    message: `Your SmartPay login OTP is ${otp}. Valid for 10 minutes. Never share this code.`,
  });

  return {
    mobile: user.mobile,
    alreadyCreated: true,
    account: {
      fullName: user.fullName,
      smartPayId: user.smartPayId,
    },
    expiresInSeconds: 600,
    smsDelivered: Boolean(smsResult.delivered),
    simulatedMode: !smsResult.delivered,
    ...(smsResult.configured && !smsResult.delivered ? { smsError: smsResult.reason } : {}),
    ...(env.exposeSimulatedOtp && !smsResult.delivered ? { devSimulatedOtp: otp } : {}),
  };
}

async function verifyOtpLogin(mobileRaw, otp, meta = {}) {
  const mobile = String(mobileRaw || '').trim();
  const candidates = buildMobileLookupCandidates(mobile);
  const user = await User.findOne({ mobile: { $in: candidates }, status: 'ACTIVE' }).select('+otpHash +otpExpiresAt');
  if (!user || !user.otpHash || !user.otpExpiresAt) {
    throw new ApiError(400, 'No pending login OTP found. Please request an OTP first.', 'OTP_NOT_FOUND');
  }
  if (user.otpExpiresAt < new Date()) {
    throw new ApiError(400, 'OTP expired. Please request a new OTP.', 'OTP_EXPIRED');
  }
  if (user.otpHash !== hashToken(otp)) {
    throw new ApiError(400, 'Invalid OTP entered.', 'OTP_INVALID');
  }

  user.otpHash = null;
  user.otpExpiresAt = null;
  user.isVerified = true;
  await user.save();

  const fingerprint = meta.deviceFingerprint || hashToken(`${meta.userAgent || 'browser'}`);
  const { accessToken, refreshToken } = await createSessionAndTokens(user, {
    ...meta,
    deviceFingerprint: fingerprint,
  });

  await LoginHistory.create({
    userId: user._id,
    identifier: mobile,
    success: true,
    ipAddress: meta.ipAddress || '',
    userAgent: meta.userAgent || '',
    deviceName: meta.deviceName || 'Web Browser',
  });

  await logAudit({
    actorId: user._id,
    actorRole: user.role,
    action: 'LOGIN_OTP_SUCCESS',
    targetType: 'User',
    targetId: user._id,
    ipAddress: meta.ipAddress,
  });

  return { user: sanitizeUser(user), accessToken, refreshToken };
}

async function verifyMobileSignupOtp(mobileRaw, otp) {
  const mobile = String(mobileRaw || '').trim();
  const record = await PendingOnboarding.findOne({ mobile });

  if (!record || record.otpExpiresAt < new Date()) {
    throw new ApiError(400, 'OTP expired or not requested. Please request a new OTP.', 'OTP_EXPIRED');
  }
  if (record.otpAttempts >= 5) {
    throw new ApiError(429, 'Too many failed OTP attempts. Please request a new OTP.', 'OTP_ATTEMPTS_EXCEEDED');
  }

  if (record.otpHash !== hashToken(otp)) {
    record.otpAttempts += 1;
    await record.save();
    throw new ApiError(400, 'Invalid OTP entered. Please check and try again.', 'OTP_INVALID');
  }

  const onboardingToken = crypto.randomBytes(32).toString('hex');
  record.isVerified = true;
  record.step = 'OTP_VERIFIED';
  record.onboardingTokenHash = hashToken(onboardingToken);
  record.expiresAt = new Date(Date.now() + 20 * 60 * 1000);
  await record.save();

  return { mobile, verified: true, step: record.step, onboardingToken };
}

async function findValidVerifiedOnboarding(onboardingToken) {
  const tokenHash = hashToken(onboardingToken);
  const pending = await PendingOnboarding.findOne({
    onboardingTokenHash: tokenHash,
    isVerified: true,
    expiresAt: { $gt: new Date() },
  });

  if (!pending) {
    throw new ApiError(400, 'Verified mobile onboarding session expired. Please verify OTP again.', 'ONBOARDING_EXPIRED');
  }
  return pending;
}

async function provisionOnboardedAccount(pending, data, meta = {}) {
  const mobile = pending.mobile;
  const email =
    data.email && data.email.trim()
      ? data.email.trim().toLowerCase()
      : `user.${mobile}@smartpay.local`;

  const existing = await User.findOne({
    $or: [{ mobile }, { email }],
  });
  if (existing) {
    throw new ApiError(409, 'An account with this mobile or email already exists.', 'ACCOUNT_EXISTS');
  }

  const role = data.accountType === 'MERCHANT' ? ROLES.MERCHANT : ROLES.CUSTOMER;
  let smartPayId = generateSmartPayId(data.fullName, mobile);
  if (await User.findOne({ smartPayId })) {
    smartPayId = `${smartPayId.split('@')[0]}${crypto.randomInt(10, 99)}@smartpay`;
  }

  const rawPassword = data.password || crypto.randomBytes(24).toString('hex');
  const passwordHash = await argon2.hash(rawPassword, { type: argon2.argon2id });
  const transactionPinHash = data.transactionPin
    ? await argon2.hash(String(data.transactionPin).trim(), { type: argon2.argon2id })
    : null;
  const transactionPinLength = data.transactionPin
    ? String(data.transactionPin).trim().length
    : 6;

  const user = await User.create({
    fullName: data.fullName,
    email,
    mobile,
    smartPayId,
    upiStyleId: smartPayId.replace('@smartpay', '@spay'),
    role,
    passwordHash,
    transactionPinHash,
    hasTransactionPin: Boolean(transactionPinHash),
    transactionPinLength,
    isVerified: true,
  });

  const wallet = await Wallet.create({
    userId: user._id,
    balance: 1000, // Simulated SmartPay starter balance shared with primary linked bank
    currency: 'INR',
  });

  syncUserAndWalletToSqlite({
    mongoId: user._id,
    fullName: user.fullName,
    email: user.email,
    mobile: user.mobile,
    smartPayId: user.smartPayId,
    role: user.role,
    balance: wallet.balance,
    currency: wallet.currency,
  });

  const linkedBank = await LinkedBankAccount.create({
    userId: user._id,
    bankName: data.bankName,
    ifscCode: data.ifscCode,
    accountLast4: data.accountLast4,
    simulatedAccountNumber: data.simulatedAccountNumber,
    accountHolderName: data.fullName,
    simulatedBankBalance: wallet.balance,
    isPrimary: true,
    isSimulated: true,
    syncWithWallet: true,
  });

  await NotificationPreference.create({ userId: user._id });

  if (role === ROLES.MERCHANT) {
    await Merchant.create({
      userId: user._id,
      businessName: data.businessName || `${data.fullName} Enterprises`,
      category: 'RETAIL',
      merchantCode: generateReference('MRC'),
      smartPayId: user.smartPayId,
      qrDestinationId: generateReference('QR-DEST'),
      verificationStatus: MERCHANT_VERIFICATION_STATUSES.PENDING,
    });
  }

  const deviceFingerprint = meta.deviceFingerprint || hashToken(`${meta.userAgent || 'browser'}`);
  await RegisteredDevice.create({
    userId: user._id,
    deviceFingerprint,
    deviceName: meta.deviceName || 'Primary Browser',
    userAgent: meta.userAgent || '',
    ipAddress: meta.ipAddress || '',
    isTrusted: true,
  });

  await PendingOnboarding.deleteOne({ _id: pending._id });

  const { accessToken, refreshToken } = await createSessionAndTokens(user, {
    ...meta,
    deviceFingerprint,
  });

  await logAudit({
    actorId: user._id,
    actorRole: user.role,
    action: data.auditAction || 'MOBILE_OTP_SIGNUP_COMPLETED',
    targetType: 'User',
    targetId: user._id,
    ipAddress: meta.ipAddress,
    metadata: { bankName: linkedBank.bankName, accountLast4: data.accountLast4 },
  });

  await createAndDispatchNotification({
    userId: user._id,
    type: 'BANK_LINKED_WELCOME',
    category: NOTIFICATION_CATEGORIES.SYSTEM,
    title: 'Account Ready & Simulated Bank Linked',
    message: data.welcomeMessage,
    actionUrl: '/',
  });

  return {
    user: sanitizeUser(user),
    wallet,
    linkedBank,
    accessToken,
    refreshToken,
  };
}

async function saveSignupAccountProfile(payload) {
  const pending = await findValidVerifiedOnboarding(payload.onboardingToken);

  const normalizedEmail =
    payload.email && payload.email.trim()
      ? payload.email.trim().toLowerCase()
      : `user.${pending.mobile}@smartpay.local`;

  const existing = await User.findOne({
    $or: [{ mobile: pending.mobile }, { email: normalizedEmail }],
    status: { $ne: 'DELETED' },
  });
  if (existing) {
    throw new ApiError(
      409,
      'Account already created for this mobile number or email. Please sign in.',
      'ACCOUNT_EXISTS',
      {
        alreadyCreated: true,
        fullName: existing.fullName,
        smartPayId: existing.smartPayId,
      }
    );
  }

  const normalizedType = payload.accountType === 'MERCHANT' ? 'MERCHANT' : 'CUSTOMER';
  const resolvedBusiness =
    normalizedType === 'MERCHANT'
      ? (payload.businessName && payload.businessName.trim()) || `${payload.fullName.trim()} Enterprises`
      : null;

  pending.fullName = payload.fullName.trim();
  pending.email = payload.email && payload.email.trim() ? normalizedEmail : null;
  pending.accountType = normalizedType;
  pending.businessName = resolvedBusiness;
  pending.step = 'ACCOUNT_CREATED';
  pending.expiresAt = new Date(Date.now() + 20 * 60 * 1000);
  await pending.save();

  return {
    mobile: pending.mobile,
    step: pending.step,
    fullName: pending.fullName,
    email: pending.email,
    accountType: pending.accountType,
    businessName: pending.businessName,
  };
}

async function createSignupBankAccount(payload) {
  const pending = await findValidVerifiedOnboarding(payload.onboardingToken);

  if (!['ACCOUNT_CREATED', 'BANK_CREATED'].includes(pending.step) || !pending.fullName) {
    throw new ApiError(
      400,
      'Please create your SmartPay account details before creating a bank account.',
      'ACCOUNT_STEP_REQUIRED'
    );
  }

  const bankName = payload.bankName.trim();
  const resolvedIfsc =
    payload.ifscCode && payload.ifscCode.trim()
      ? payload.ifscCode.trim().toUpperCase()
      : generateDefaultIfsc(bankName);

  const customNumber = payload.simulatedAccountNumber && payload.simulatedAccountNumber.trim();
  const generatedAccountNumber = customNumber
    ? customNumber
    : pending.bankName === bankName && pending.simulatedAccountNumber
    ? pending.simulatedAccountNumber
    : await generateUniqueSimulatedAccountNumber();

  const accountLast4 = generatedAccountNumber.slice(-4);
  const simulatedBankBalance = computeSimulatedBankBalance(bankName, accountLast4);

  pending.bankName = bankName;
  pending.ifscCode = resolvedIfsc;
  pending.simulatedAccountNumber = generatedAccountNumber;
  pending.accountLast4 = accountLast4;
  pending.simulatedBankBalance = simulatedBankBalance;
  pending.step = 'BANK_CREATED';
  pending.expiresAt = new Date(Date.now() + 20 * 60 * 1000);
  await pending.save();

  return {
    mobile: pending.mobile,
    step: pending.step,
    bankName: pending.bankName,
    ifscCode: pending.ifscCode,
    simulatedAccountNumber: pending.simulatedAccountNumber,
    accountLast4: pending.accountLast4,
    accountHolderName: pending.fullName,
    isSimulated: true,
  };
}

async function completeSignupWithPin(payload, meta = {}) {
  const pending = await findValidVerifiedOnboarding(payload.onboardingToken);

  if (
    pending.step !== 'BANK_CREATED' ||
    !pending.fullName ||
    !pending.bankName ||
    !pending.simulatedAccountNumber
  ) {
    throw new ApiError(
      400,
      'Please create your simulated bank account before setting your SmartPay PIN.',
      'BANK_STEP_REQUIRED'
    );
  }

  return provisionOnboardedAccount(
    pending,
    {
      fullName: pending.fullName,
      email: pending.email,
      accountType: pending.accountType || 'CUSTOMER',
      businessName: pending.businessName,
      transactionPin: payload.transactionPin,
      bankName: pending.bankName,
      ifscCode: pending.ifscCode,
      simulatedAccountNumber: pending.simulatedAccountNumber,
      accountLast4: pending.accountLast4 || pending.simulatedAccountNumber.slice(-4),
      simulatedBankBalance: pending.simulatedBankBalance,
      auditAction: 'MOBILE_OTP_SIGNUP_COMPLETED',
      welcomeMessage: `Welcome ${pending.fullName}! Your ${pending.bankName} account (${pending.simulatedAccountNumber}) and 4-digit SmartPay PIN are ready.`,
    },
    meta
  );
}

async function completeMobileSignupWithBank(payload, meta = {}) {
  const pending = await findValidVerifiedOnboarding(payload.onboardingToken);

  const generatedAccountNumber =
    payload.accountNumber && payload.accountNumber.trim()
      ? String(payload.accountNumber).trim()
      : await generateUniqueSimulatedAccountNumber();
  const accountLast4 = generatedAccountNumber.slice(-4);
  const resolvedIfsc =
    payload.ifscCode && payload.ifscCode.trim()
      ? payload.ifscCode.trim().toUpperCase()
      : generateDefaultIfsc(payload.bankName);
  const simulatedBankBalance = computeSimulatedBankBalance(payload.bankName, accountLast4);

  return provisionOnboardedAccount(
    pending,
    {
      fullName: payload.fullName,
      email: payload.email,
      accountType: payload.accountType,
      businessName: payload.businessName,
      password: payload.password,
      transactionPin: payload.transactionPin,
      bankName: payload.bankName,
      ifscCode: resolvedIfsc,
      simulatedAccountNumber: generatedAccountNumber,
      accountLast4,
      simulatedBankBalance,
      auditAction: 'MOBILE_OTP_SIGNUP_COMPLETED',
      welcomeMessage: `Welcome ${payload.fullName}! Your simulated ${payload.bankName} (••••${accountLast4}) is ready. Use Check Bank Balance anytime to view your simulated bank balance.`,
    },
    meta
  );
}

/**
 * Unified Mobile-Number-Only Auth: sends OTP for BOTH existing accounts (login)
 * and new mobile numbers (auto-register + immediate login upon OTP verification).
 */
async function startUnifiedMobileOtp(mobileRaw) {
  const mobile = String(mobileRaw || '').trim();
  const existingUser = await User.findOne({ mobile, status: { $ne: 'DELETED' } });

  if (existingUser) {
    if (existingUser.status !== 'ACTIVE') {
      throw new ApiError(403, 'This account is suspended or inactive.', 'ACCOUNT_UNAVAILABLE');
    }
    const loginRes = await startOtpLogin(mobile);
    return {
      ...loginRes,
      isExistingUser: true,
    };
  }

  const signupRes = await startMobileSignup(mobile);
  return {
    ...signupRes,
    isExistingUser: false,
  };
}

async function verifyUnifiedMobileOtp(mobileRaw, otp, meta = {}) {
  const mobile = String(mobileRaw || '').trim();
  const existingUser = await User.findOne({ mobile, status: { $ne: 'DELETED' } });

  if (existingUser) {
    if (existingUser.status !== 'ACTIVE') {
      throw new ApiError(403, 'This account is suspended or inactive.', 'ACCOUNT_UNAVAILABLE');
    }
    const loginData = await verifyOtpLogin(mobile, otp, meta);
    return {
      ...loginData,
      isNewUser: false,
    };
  }

  const record = await PendingOnboarding.findOne({ mobile });
  if (!record || record.otpExpiresAt < new Date()) {
    throw new ApiError(400, 'OTP expired or not requested. Please request a new OTP.', 'OTP_EXPIRED');
  }
  if (record.otpAttempts >= 5) {
    throw new ApiError(429, 'Too many failed OTP attempts. Please request a new OTP.', 'OTP_ATTEMPTS_EXCEEDED');
  }
  if (record.otpHash !== hashToken(otp)) {
    record.otpAttempts += 1;
    await record.save();
    throw new ApiError(400, 'Invalid OTP entered. Please check and try again.', 'OTP_INVALID');
  }

  const displayName = `SmartPay User ${mobile.slice(-4)}`;
  let smartPayId = generateSmartPayId('user', mobile);
  if (await User.findOne({ smartPayId })) {
    smartPayId = `user${mobile.slice(-4)}${crypto.randomInt(10, 99)}@smartpay`;
  }

  const randomInternalSecret = crypto.randomBytes(24).toString('hex');
  const passwordHash = await argon2.hash(randomInternalSecret, { type: argon2.argon2id });

  const user = await User.create({
    fullName: displayName,
    email: `user.${mobile}@smartpay.local`,
    mobile,
    smartPayId,
    upiStyleId: smartPayId.replace('@smartpay', '@spay'),
    role: ROLES.CUSTOMER,
    passwordHash,
    hasTransactionPin: false,
    isVerified: true,
  });

  const bankName = 'State Bank of India';
  const generatedAccountNumber = await generateUniqueSimulatedAccountNumber();
  const accountLast4 = generatedAccountNumber.slice(-4);

  const wallet = await Wallet.create({
    userId: user._id,
    balance: 1000,
    currency: 'INR',
  });

  syncUserAndWalletToSqlite({
    mongoId: user._id,
    fullName: user.fullName,
    email: user.email,
    mobile: user.mobile,
    smartPayId: user.smartPayId,
    role: user.role,
    balance: wallet.balance,
    currency: wallet.currency,
  });

  const linkedBank = await LinkedBankAccount.create({
    userId: user._id,
    bankName,
    ifscCode: 'SBIN0001024',
    accountLast4,
    simulatedAccountNumber: generatedAccountNumber,
    accountHolderName: displayName,
    simulatedBankBalance: wallet.balance,
    isPrimary: true,
    isSimulated: true,
    syncWithWallet: true,
  });

  await NotificationPreference.create({ userId: user._id });

  const deviceFingerprint = meta.deviceFingerprint || hashToken(`${meta.userAgent || 'browser'}`);
  await RegisteredDevice.create({
    userId: user._id,
    deviceFingerprint,
    deviceName: meta.deviceName || 'Primary Browser',
    userAgent: meta.userAgent || '',
    ipAddress: meta.ipAddress || '',
    isTrusted: true,
  });

  await PendingOnboarding.deleteOne({ _id: record._id });

  const { accessToken, refreshToken } = await createSessionAndTokens(user, {
    ...meta,
    deviceFingerprint,
  });

  await logAudit({
    actorId: user._id,
    actorRole: user.role,
    action: 'MOBILE_OTP_UNIFIED_SIGNUP',
    targetType: 'User',
    targetId: user._id,
    ipAddress: meta.ipAddress,
    metadata: { mobile, smartPayId },
  });

  await createAndDispatchNotification({
    userId: user._id,
    type: 'BANK_LINKED_WELCOME',
    category: NOTIFICATION_CATEGORIES.SYSTEM,
    title: 'Welcome to SmartPay',
    message: `Account created via mobile OTP! Simulated wallet (₹1,000) and ${bankName} (••••${accountLast4}) are ready. Set your 4-digit SmartPay PIN in Profile before sending money.`,
    actionUrl: '/profile',
  });

  return {
    isNewUser: true,
    user: sanitizeUser(user),
    wallet,
    linkedBank,
    accessToken,
    refreshToken,
  };
}

module.exports = {
  registerUser,
  loginUser,
  rotateRefreshToken,
  logoutSession,
  logoutAllSessions,
  verifyOtp,
  resendOtp,
  forgotPassword,
  resetPassword,
  changePassword,
  sanitizeUser,
  checkSignupMobileStatus,
  startMobileSignup,
  verifyMobileSignupOtp,
  saveSignupAccountProfile,
  createSignupBankAccount,
  completeSignupWithPin,
  completeMobileSignupWithBank,
  startOtpLogin,
  verifyOtpLogin,
  startUnifiedMobileOtp,
  verifyUnifiedMobileOtp,
  computeSimulatedBankBalance,
  generateDefaultIfsc,
  generateUniqueSimulatedAccountNumber,
};
