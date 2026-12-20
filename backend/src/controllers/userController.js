const argon2 = require('argon2');
const User = require('../models/User');
const Session = require('../models/Session');
const { LoginHistory, RegisteredDevice } = require('../models/SecurityActivity');
const { Beneficiary } = require('../models/Beneficiary');
const { Transaction } = require('../models/Transaction');
const { NOTIFICATION_CATEGORIES } = require('../constants');
const { createSchema, fail, ok, checkString, checkEnum, checkBoolean } = require('../middleware/validate');
const ApiError = require('../utils/ApiError');
const { sanitizeUser } = require('../services/authService');
const { createAndDispatchNotification } = require('../services/notificationService');
const { logAudit } = require('../services/auditService');
const { normalizePhoneNumber, buildPhoneLookupCandidates } = require('../utils/phoneUtils');

const updateProfileSchema = createSchema((body) => {
  const fullName = checkString(body.fullName, { required: false, min: 2, max: 100 });
  if (fullName.error) return fail('fullName', fullName.error);
  const profileImage = checkString(body.profileImage, { required: false, max: 500 });
  if (profileImage.error) return fail('profileImage', profileImage.error);
  const themePreference = checkEnum(body.themePreference, ['light', 'dark', 'system'], { required: false });
  if (themePreference.error) return fail('themePreference', themePreference.error);
  return ok({
    fullName: fullName.value,
    profileImage: profileImage.value,
    themePreference: themePreference.value,
  });
});

const addBeneficiarySchema = createSchema((body) => {
  const name = checkString(body.name, { min: 2, max: 100 });
  if (name.error) return fail('name', name.error);
  const identifier = checkString(body.identifier, { min: 3, max: 120 });
  if (identifier.error) return fail('identifier', identifier.error);
  const nickname = checkString(body.nickname, { required: false, max: 60 });
  const isFavorite = checkBoolean(body.isFavorite, { required: false });
  if (isFavorite.error) return fail('isFavorite', isFavorite.error);
  return ok({
    name: name.value,
    identifier: identifier.value,
    nickname: nickname.value,
    isFavorite: isFavorite.value,
  });
});

async function getProfile(req, res) {
  const beneficiariesCount = await Beneficiary.countDocuments({ userId: req.user._id });
  const activeSessionsCount = await Session.countDocuments({
    userId: req.user._id,
    isRevoked: false,
    expiresAt: { $gt: new Date() },
  });
  res.json({
    success: true,
    data: {
      user: sanitizeUser(req.user),
      stats: { beneficiariesCount, activeSessionsCount },
    },
  });
}

async function updateProfile(req, res) {
  const parsed = updateProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid profile input', 'VALIDATION_ERROR');
  }
  const { fullName, profileImage, themePreference } = parsed.data;
  if (fullName !== undefined) req.user.fullName = fullName;
  if (profileImage !== undefined) req.user.profileImage = profileImage;
  if (themePreference !== undefined) req.user.themePreference = themePreference;
  await req.user.save();

  await createAndDispatchNotification({
    userId: req.user._id,
    type: 'PROFILE_UPDATED',
    category: NOTIFICATION_CATEGORIES.SECURITY,
    title: 'Account Details Updated',
    message: 'Your SmartPay profile settings were updated.',
    relatedEntityType: 'SECURITY',
    actionUrl: '/profile',
    isCriticalSecurity: true,
  });

  await logAudit({
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'PROFILE_UPDATED',
    targetType: 'User',
    targetId: req.user._id,
  });

  res.json({
    success: true,
    message: 'Profile updated successfully.',
    data: { user: sanitizeUser(req.user) },
  });
}

async function getDevices(req, res) {
  const devices = await RegisteredDevice.find({ userId: req.user._id }).sort({ lastActiveAt: -1 });
  res.json({ success: true, data: { devices } });
}

async function toggleTrustDevice(req, res) {
  const device = await RegisteredDevice.findOne({ _id: req.params.id, userId: req.user._id });
  if (!device) throw new ApiError(404, 'Device not found.', 'DEVICE_NOT_FOUND');
  device.isTrusted = !device.isTrusted;
  await device.save();
  res.json({ success: true, data: { device } });
}

async function removeDevice(req, res) {
  const deleted = await RegisteredDevice.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
  if (!deleted) throw new ApiError(404, 'Device not found.', 'DEVICE_NOT_FOUND');
  res.json({ success: true, message: 'Device removed.' });
}

async function getLoginHistory(req, res) {
  const history = await LoginHistory.find({ userId: req.user._id })
    .sort({ createdAt: -1 })
    .limit(50);
  res.json({ success: true, data: { history } });
}

async function getSessions(req, res) {
  const sessions = await Session.find({
    userId: req.user._id,
    isRevoked: false,
    expiresAt: { $gt: new Date() },
  })
    .select('-refreshTokenHash')
    .sort({ lastUsedAt: -1 });
  res.json({ success: true, data: { sessions, currentSessionId: req.authSessionId } });
}

async function revokeSession(req, res) {
  const session = await Session.findOne({ _id: req.params.id, userId: req.user._id });
  if (!session) throw new ApiError(404, 'Session not found.', 'SESSION_NOT_FOUND');
  session.isRevoked = true;
  session.revokedReason = 'Revoked by user';
  await session.save();
  res.json({ success: true, message: 'Session revoked.' });
}

async function getBeneficiaries(req, res) {
  const beneficiaries = await Beneficiary.find({ userId: req.user._id }).sort({ isFavorite: -1, createdAt: -1 });
  const responseData = { beneficiaries };

  if (req.query?.includeRecent === 'true') {
    const recentTxns = await Transaction.find({
      userId: req.user._id,
      status: 'SUCCESS',
      type: { $in: ['P2P_TRANSFER', 'MERCHANT_PAYMENT'] },
    })
      .select('counterpartyUserId recipientIdentifier recipientName createdAt')
      .populate('counterpartyUserId', 'fullName mobile smartPayId upiStyleId')
      .sort({ createdAt: -1 })
      .limit(100);

    const seenPhones = new Set(
      beneficiaries.map((b) => normalizePhoneNumber(b.mobile)).filter(Boolean)
    );
    const recentContacts = [];
    for (const txn of recentTxns) {
      const cp = txn.counterpartyUserId;
      const mobile = normalizePhoneNumber(cp?.mobile || txn.recipientIdentifier);
      if (!mobile || seenPhones.has(mobile)) continue;
      seenPhones.add(mobile);
      recentContacts.push({
        id: String(txn._id),
        name: cp?.fullName || txn.recipientName || `SmartPay User ${mobile.slice(-4)}`,
        mobile,
        identifier: cp?.smartPayId || txn.recipientIdentifier || mobile,
      });
      if (recentContacts.length >= 50) break;
    }
    responseData.recentContacts = recentContacts;
  }

  res.json({ success: true, data: responseData });
}

async function addBeneficiary(req, res) {
  const parsed = addBeneficiarySchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid beneficiary', 'VALIDATION_ERROR');
  }
  const { name, identifier, nickname, isFavorite } = parsed.data;
  const cleanId = identifier.toLowerCase();
  const normalizedPhone = normalizePhoneNumber(identifier);
  const mobileCandidates = buildPhoneLookupCandidates(identifier);

  const targetUser = await User.findOne({
    $or: [
      { smartPayId: cleanId },
      { upiStyleId: cleanId },
      ...mobileCandidates.map((mobile) => ({ mobile })),
    ],
  });

  const resolvedMobile = targetUser ? targetUser.mobile : normalizedPhone;
  const resolvedSmartPayId = targetUser ? targetUser.smartPayId : cleanId.includes('@') ? cleanId : '';
  const resolvedUpiStyleId = targetUser ? targetUser.upiStyleId : cleanId;

  const existingFilters = [
    ...(resolvedMobile ? [{ mobile: resolvedMobile }] : []),
    ...(resolvedSmartPayId ? [{ smartPayId: resolvedSmartPayId }] : []),
    ...(targetUser ? [{ beneficiaryUserId: targetUser._id }] : []),
  ];

  if (existingFilters.length > 0) {
    const existing = await Beneficiary.findOne({
      userId: req.user._id,
      $or: existingFilters,
    });
    if (existing) {
      existing.name = name || existing.name;
      existing.nickname = nickname || existing.nickname;
      if (isFavorite !== undefined) existing.isFavorite = Boolean(isFavorite);
      if (resolvedMobile && !existing.mobile) existing.mobile = resolvedMobile;
      await existing.save();
      return res.status(200).json({
        success: true,
        message: 'Contact is already in your saved contact list.',
        data: { beneficiary: existing, alreadySaved: true },
      });
    }
  }

  const beneficiary = await Beneficiary.create({
    userId: req.user._id,
    beneficiaryUserId: targetUser ? targetUser._id : null,
    name: targetUser && !name ? targetUser.fullName : name,
    smartPayId: resolvedSmartPayId,
    mobile: resolvedMobile,
    upiStyleId: resolvedUpiStyleId,
    nickname: nickname || name,
    isFavorite: Boolean(isFavorite),
    isTrusted: true,
  });

  res.status(201).json({ success: true, message: 'Beneficiary saved.', data: { beneficiary } });
}

async function deleteBeneficiary(req, res) {
  const deleted = await Beneficiary.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
  if (!deleted) throw new ApiError(404, 'Beneficiary not found.', 'BENEFICIARY_NOT_FOUND');
  res.json({ success: true, message: 'Beneficiary removed.' });
}

async function requestAccountDeletion(req, res) {
  const { password } = req.body;
  if (!password) {
    throw new ApiError(400, 'Password reauthentication is required to delete your account.', 'REAUTH_REQUIRED');
  }
  const user = await User.findById(req.user._id).select('+passwordHash');
  const valid = await argon2.verify(user.passwordHash, password);
  if (!valid) {
    throw new ApiError(401, 'Incorrect password.', 'INVALID_PASSWORD');
  }

  user.deletionRequestedAt = new Date();
  user.status = 'DELETED';
  await user.save();
  await Session.updateMany({ userId: user._id }, { isRevoked: true, revokedReason: 'Account deleted' });

  await logAudit({
    actorId: user._id,
    actorRole: user.role,
    action: 'ACCOUNT_DELETION_REQUESTED',
    targetType: 'User',
    targetId: user._id,
  });

  res.json({ success: true, message: 'Account marked for deletion and all sessions terminated.' });
}

async function setTransactionPin(req, res) {
  const { pin, currentPassword, currentPin } = req.body;
  const cleanPin = String(pin || '').trim();
  if (!/^(?:\d{4}|\d{6})$/.test(cleanPin)) {
    throw new ApiError(400, 'Simulated SmartPay PIN must be 4 or 6 digits.', 'INVALID_PIN_FORMAT');
  }

  const user = await User.findById(req.user._id).select('+passwordHash +transactionPinHash');
  if (!user) throw new ApiError(404, 'User not found.', 'USER_NOT_FOUND');

  // Changing an existing PIN requires either current PIN OR account password reauthentication
  if (user.hasTransactionPin) {
    if (currentPin) {
      const cleanOldPin = String(currentPin).trim();
      if (!/^(?:\d{4}|\d{6})$/.test(cleanOldPin) || !user.transactionPinHash) {
        throw new ApiError(401, 'Incorrect current PIN.', 'INVALID_TRANSACTION_PIN');
      }
      const validOldPin = await argon2.verify(user.transactionPinHash, cleanOldPin);
      if (!validOldPin) {
        throw new ApiError(401, 'Incorrect current PIN.', 'INVALID_TRANSACTION_PIN');
      }
    } else if (currentPassword) {
      const validPw = await argon2.verify(user.passwordHash, currentPassword);
      if (!validPw) {
        throw new ApiError(401, 'Incorrect password.', 'INVALID_PASSWORD');
      }
    } else {
      throw new ApiError(
        400,
        'Enter your current PIN or account password to update an existing PIN.',
        'REAUTH_REQUIRED'
      );
    }
  }

  user.transactionPinHash = await argon2.hash(cleanPin, { type: argon2.argon2id });
  user.hasTransactionPin = true;
  user.transactionPinLength = cleanPin.length;
  user.pinFailedAttempts = 0;
  user.pinLockUntil = null;
  await user.save();

  await createAndDispatchNotification({
    userId: user._id,
    type: 'TRANSACTION_PIN_UPDATED',
    category: NOTIFICATION_CATEGORIES.SECURITY,
    title: 'SmartPay Transaction PIN Updated',
    message: `Your simulated ${cleanPin.length}-digit SmartPay transaction PIN was set or updated.`,
    relatedEntityType: 'SECURITY',
    actionUrl: '/profile',
    isCriticalSecurity: true,
  });

  await logAudit({
    actorId: user._id,
    actorRole: user.role,
    action: 'TRANSACTION_PIN_UPDATED',
    targetType: 'User',
    targetId: user._id,
  });

  res.json({
    success: true,
    message: `Simulated ${cleanPin.length}-digit SmartPay transaction PIN saved.`,
    data: { user: sanitizeUser(user) },
  });
}

module.exports = {
  getProfile,
  updateProfile,
  setTransactionPin,
  getDevices,
  toggleTrustDevice,
  removeDevice,
  getLoginHistory,
  getSessions,
  revokeSession,
  getBeneficiaries,
  addBeneficiary,
  deleteBeneficiary,
  requestAccountDeletion,
};
