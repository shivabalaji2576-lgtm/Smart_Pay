const crypto = require('crypto');
const argon2 = require('argon2');
const mongoose = require('mongoose');
const BankBalanceEnquiry = require('../models/BankBalanceEnquiry');
const { LinkedBankAccount } = require('../models/OnboardingAndBank');
const User = require('../models/User');
const { NOTIFICATION_CATEGORIES } = require('../constants');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');
const { generateReference, hashToken } = require('../utils/helpers');
const walletService = require('./walletService');
const { createAndDispatchNotification } = require('./notificationService');
const { logAudit } = require('./auditService');

const MAX_PIN_ATTEMPTS = 5;
const PIN_LOCK_MS = 15 * 60 * 1000;

const OUTCOME_MESSAGES = Object.freeze({
  COMPLETED: 'Simulated bank gateway verified request and returned sample bank balance.',
  INVALID_PIN: 'Authentication declined by simulated UPI provider (incorrect PIN simulation).',
  CANCELLED: 'Bank balance enquiry was cancelled before provider authentication completed.',
  TIMEOUT: 'Authorised UPI provider did not respond within the allowed time window.',
  BANK_ERROR: 'Simulated bank switch is temporarily unavailable. Please try again shortly.',
});

function serializeEnquiry(enquiry, simulatedWalletBalance = null) {
  const isCompleted = enquiry.status === 'COMPLETED';
  return {
    id: String(enquiry._id),
    enquiryRef: enquiry.enquiryRef,
    linkedBankAccountId: String(enquiry.linkedBankAccountId),
    bankName: enquiry.bankName,
    ifscCode: enquiry.ifscCode,
    accountHolderName: enquiry.accountHolderName,
    accountLast4: enquiry.accountLast4,
    maskedAccountNumber: enquiry.maskedAccountNumber,
    providerMode: enquiry.providerMode,
    providerName: enquiry.providerName,
    status: enquiry.status,
    // Strict rule: never return a balance unless verified completion occurred
    returnedBalance: isCompleted ? enquiry.returnedBalance : null,
    simulatedWalletBalance: isCompleted ? simulatedWalletBalance : null,
    isSimulatedResult: Boolean(enquiry.isSimulatedResult),
    balanceLabel: enquiry.isSimulatedResult
      ? 'Simulated Bank Balance (Demonstration Mode)'
      : 'Available Bank Balance',
    providerMessage: enquiry.providerMessage || '',
    completedAt: enquiry.completedAt,
    expiresAt: enquiry.expiresAt,
    createdAt: enquiry.createdAt,
  };
}

function getProviderMeta() {
  const isLive = env.upiProviderMode === 'LIVE' && Boolean(env.upiProviderAuthUrl);
  return {
    providerMode: isLive ? 'LIVE_PSP' : 'SIMULATED_DEMO',
    isLiveIntegration: isLive,
    providerName: env.upiProviderName,
    notice: isLive
      ? 'Connected to configured external UPI PSP gateway.'
      : 'Demonstration mode active: no live licensed NPCI/UPI PSP gateway is connected. SmartPay never collects or stores real UPI PINs.',
  };
}

async function listMaskedLinkedAccounts(userId) {
  const accounts = await LinkedBankAccount.find({ userId }).sort({ isPrimary: -1, createdAt: -1 });
  return {
    accounts: accounts.map((acc) => ({
      id: String(acc._id),
      bankName: acc.bankName,
      ifscCode: acc.ifscCode,
      accountLast4: acc.accountLast4,
      maskedAccountNumber: `•••• •••• ${acc.accountLast4}`,
      accountHolderName: acc.accountHolderName,
      isPrimary: Boolean(acc.isPrimary),
      isSimulated: Boolean(acc.isSimulated),
    })),
    provider: getProviderMeta(),
  };
}

async function initiateBalanceEnquiry({ user, linkedBankAccountId }) {
  if (!mongoose.isValidObjectId(linkedBankAccountId)) {
    throw new ApiError(400, 'Please select a valid linked bank account.', 'INVALID_BANK_ACCOUNT');
  }

  const account = await LinkedBankAccount.findOne({ _id: linkedBankAccountId, userId: user._id });
  if (!account) {
    throw new ApiError(404, 'Linked bank account not found.', 'BANK_ACCOUNT_NOT_FOUND');
  }

  if (env.upiProviderMode === 'LIVE' && !env.upiProviderAuthUrl) {
    throw new ApiError(
      503,
      'Authorised live UPI PSP integration is not configured on this server.',
      'UPI_PROVIDER_NOT_CONFIGURED'
    );
  }

  const meta = getProviderMeta();
  const providerSessionToken = crypto.randomBytes(24).toString('hex');
  const ttlMs = Math.max(60000, Number(env.upiProviderTimeoutMs) || 300000);

  const enquiry = await BankBalanceEnquiry.create({
    enquiryRef: generateReference('BAL'),
    userId: user._id,
    linkedBankAccountId: account._id,
    bankName: account.bankName,
    ifscCode: account.ifscCode,
    accountHolderName: account.accountHolderName,
    accountLast4: account.accountLast4,
    maskedAccountNumber: `•••• •••• ${account.accountLast4}`,
    providerMode: meta.providerMode,
    providerName: meta.providerName,
    providerSessionHash: hashToken(providerSessionToken),
    status: 'AWAITING_PROVIDER_AUTH',
    returnedBalance: null,
    isSimulatedResult: !meta.isLiveIntegration,
    providerMessage: 'Redirecting to simulated UPI provider authentication sandbox.',
    expiresAt: new Date(Date.now() + ttlMs),
  });

  await logAudit({
    actorId: user._id,
    actorRole: user.role,
    action: 'BANK_BALANCE_ENQUIRY_INITIATED',
    targetType: 'BankBalanceEnquiry',
    targetId: enquiry._id,
    metadata: {
      bankName: account.bankName,
      accountLast4: account.accountLast4,
      providerMode: meta.providerMode,
    },
  });

  return {
    enquiry: serializeEnquiry(enquiry),
    providerAuthSession: {
      ...meta,
      providerSessionToken,
      authRoute: `/bank-balance/provider-auth/${enquiry._id}`,
    },
  };
}

async function getEnquiryDetails({ userId, enquiryId }) {
  if (!mongoose.isValidObjectId(enquiryId)) {
    throw new ApiError(404, 'Bank balance enquiry not found.', 'ENQUIRY_NOT_FOUND');
  }
  const enquiry = await BankBalanceEnquiry.findOne({ _id: enquiryId, userId });
  if (!enquiry) {
    throw new ApiError(404, 'Bank balance enquiry not found.', 'ENQUIRY_NOT_FOUND');
  }

  if (
    ['INITIATED', 'AWAITING_PROVIDER_AUTH', 'PROCESSING'].includes(enquiry.status) &&
    enquiry.expiresAt < new Date()
  ) {
    enquiry.status = 'TIMEOUT';
    enquiry.returnedBalance = null;
    enquiry.providerMessage = OUTCOME_MESSAGES.TIMEOUT;
    enquiry.providerSessionHash = null;
    await enquiry.save();
  }

  let walletBalance = null;
  if (enquiry.status === 'COMPLETED') {
    const wallet = await walletService.getWalletByUserId(userId).catch(() => null);
    walletBalance = wallet ? wallet.balance : null;
  }

  return serializeEnquiry(enquiry, walletBalance);
}

async function completeProviderEnquiry({ user, enquiryId, providerSessionToken, simulatedOutcome }) {
  if (!mongoose.isValidObjectId(enquiryId)) {
    throw new ApiError(404, 'Bank balance enquiry not found.', 'ENQUIRY_NOT_FOUND');
  }

  const existing = await BankBalanceEnquiry.findOne({ _id: enquiryId, userId: user._id });
  if (!existing) {
    throw new ApiError(404, 'Bank balance enquiry not found.', 'ENQUIRY_NOT_FOUND');
  }

  if (existing.expiresAt < new Date() && existing.status === 'AWAITING_PROVIDER_AUTH') {
    existing.status = 'TIMEOUT';
    existing.returnedBalance = null;
    existing.providerMessage = OUTCOME_MESSAGES.TIMEOUT;
    existing.providerSessionHash = null;
    await existing.save();
    return serializeEnquiry(existing);
  }

  if (existing.status !== 'AWAITING_PROVIDER_AUTH') {
    throw new ApiError(
      409,
      'This bank balance enquiry session has already completed or expired.',
      'ENQUIRY_ALREADY_FINALIZED'
    );
  }

  if (!providerSessionToken || existing.providerSessionHash !== hashToken(providerSessionToken)) {
    throw new ApiError(403, 'Invalid provider authorisation session token.', 'INVALID_PROVIDER_SESSION');
  }

  // Atomically claim the single-use provider session
  const claimed = await BankBalanceEnquiry.findOneAndUpdate(
    {
      _id: existing._id,
      userId: user._id,
      status: 'AWAITING_PROVIDER_AUTH',
      providerSessionHash: hashToken(providerSessionToken),
    },
    {
      $set: {
        status: 'PROCESSING',
        providerSessionHash: null,
      },
    },
    { returnDocument: 'after' }
  );

  if (!claimed) {
    throw new ApiError(409, 'Enquiry session was already processed.', 'ENQUIRY_ALREADY_FINALIZED');
  }

  if (simulatedOutcome === 'SUCCESS') {
    const account = await LinkedBankAccount.findOne({
      _id: claimed.linkedBankAccountId,
      userId: user._id,
    });
    if (!account) {
      claimed.status = 'BANK_ERROR';
      claimed.returnedBalance = null;
      claimed.providerMessage = 'Linked bank account reference is no longer active.';
      await claimed.save();
      return serializeEnquiry(claimed);
    }

    const wallet = await walletService.getWalletByUserId(user._id).catch(() => null);
    let effectiveBankBalance = Number(account.simulatedBankBalance);
    if (account.syncWithWallet && wallet) {
      effectiveBankBalance = Number(wallet.balance);
      if (account.simulatedBankBalance !== effectiveBankBalance) {
        await LinkedBankAccount.updateOne(
          { _id: account._id },
          { $set: { simulatedBankBalance: effectiveBankBalance } }
        );
      }
    }

    claimed.status = 'COMPLETED';
    claimed.returnedBalance = effectiveBankBalance;
    claimed.isSimulatedResult = true;
    claimed.providerMessage = OUTCOME_MESSAGES.COMPLETED;
    claimed.completedAt = new Date();
    await claimed.save();

    await logAudit({
      actorId: user._id,
      actorRole: user.role,
      action: 'BANK_BALANCE_ENQUIRY_COMPLETED',
      targetType: 'BankBalanceEnquiry',
      targetId: claimed._id,
      metadata: {
        bankName: claimed.bankName,
        accountLast4: claimed.accountLast4,
        isSimulatedResult: true,
      },
    });

    return serializeEnquiry(claimed, wallet ? wallet.balance : null);
  }

  const failureMap = {
    INVALID_PIN: 'INVALID_PIN',
    CANCELLED: 'CANCELLED',
    TIMEOUT: 'TIMEOUT',
    BANK_ERROR: 'BANK_ERROR',
  };
  const resolvedFailure = failureMap[simulatedOutcome] || 'BANK_ERROR';
  claimed.status = resolvedFailure;
  claimed.returnedBalance = null;
  claimed.providerMessage = OUTCOME_MESSAGES[resolvedFailure];
  claimed.completedAt = new Date();
  await claimed.save();

  await logAudit({
    actorId: user._id,
    actorRole: user.role,
    action: `BANK_BALANCE_ENQUIRY_${resolvedFailure}`,
    targetType: 'BankBalanceEnquiry',
    targetId: claimed._id,
    status: 'FAILURE',
    metadata: { bankName: claimed.bankName, accountLast4: claimed.accountLast4 },
  });

  return serializeEnquiry(claimed);
}

/**
 * Verifies the user's simulated 4-digit SmartPay sandbox PIN (never a real bank UPI PIN)
 * before revealing simulated bank & wallet balances on the dedicated result screen.
 */
async function verifySimulatedBalancePin({ user, enquiryId, providerSessionToken, simulatedSmartPayPin }) {
  if (!/^\d{4}$/.test(String(simulatedSmartPayPin || '').trim())) {
    throw new ApiError(400, 'Enter your 4-digit SmartPay sandbox PIN.', 'INVALID_PIN_FORMAT');
  }

  if (!mongoose.isValidObjectId(enquiryId)) {
    throw new ApiError(404, 'Bank balance enquiry not found.', 'ENQUIRY_NOT_FOUND');
  }

  const existing = await BankBalanceEnquiry.findOne({ _id: enquiryId, userId: user._id });
  if (!existing) {
    throw new ApiError(404, 'Bank balance enquiry not found.', 'ENQUIRY_NOT_FOUND');
  }
  if (existing.expiresAt < new Date() && existing.status === 'AWAITING_PROVIDER_AUTH') {
    existing.status = 'TIMEOUT';
    existing.returnedBalance = null;
    existing.providerMessage = OUTCOME_MESSAGES.TIMEOUT;
    existing.providerSessionHash = null;
    await existing.save();
    throw new ApiError(410, 'Balance enquiry session timed out. Please retry.', 'ENQUIRY_EXPIRED');
  }
  if (existing.status !== 'AWAITING_PROVIDER_AUTH') {
    throw new ApiError(409, 'This balance enquiry has already finished.', 'ENQUIRY_ALREADY_FINALIZED');
  }
  if (!providerSessionToken || existing.providerSessionHash !== hashToken(providerSessionToken)) {
    throw new ApiError(403, 'Invalid enquiry authorisation session.', 'INVALID_PROVIDER_SESSION');
  }

  const dbUser = await User.findById(user._id).select('+transactionPinHash');
  if (!dbUser || !dbUser.hasTransactionPin || !dbUser.transactionPinHash) {
    throw new ApiError(
      400,
      'Create your 4-digit SmartPay sandbox PIN before checking balance.',
      'TRANSACTION_PIN_NOT_SET'
    );
  }

  if (dbUser.pinLockUntil && dbUser.pinLockUntil > new Date()) {
    throw new ApiError(
      423,
      'SmartPay sandbox PIN verification temporarily locked due to repeated failed attempts.',
      'PIN_LOCKED'
    );
  }

  const valid = await argon2.verify(dbUser.transactionPinHash, String(simulatedSmartPayPin).trim());
  if (!valid) {
    dbUser.pinFailedAttempts += 1;
    if (dbUser.pinFailedAttempts >= MAX_PIN_ATTEMPTS) {
      dbUser.pinLockUntil = new Date(Date.now() + PIN_LOCK_MS);
      await createAndDispatchNotification({
        userId: dbUser._id,
        type: 'PIN_LOCKED_ALERT',
        category: NOTIFICATION_CATEGORIES.SECURITY,
        title: 'SmartPay PIN Temporarily Locked',
        message: 'Multiple incorrect simulated SmartPay PIN attempts occurred during balance verification.',
        relatedEntityType: 'SECURITY',
        actionUrl: '/profile',
        isCriticalSecurity: true,
      });
    }
    await dbUser.save();

    await logAudit({
      actorId: dbUser._id,
      actorRole: dbUser.role,
      action: 'BANK_BALANCE_PIN_FAILED',
      targetType: 'BankBalanceEnquiry',
      targetId: existing._id,
      status: 'FAILURE',
    });

    throw new ApiError(401, 'Incorrect 4-digit SmartPay sandbox PIN. Please try again.', 'INVALID_TRANSACTION_PIN');
  }

  dbUser.pinFailedAttempts = 0;
  dbUser.pinLockUntil = null;
  await dbUser.save();

  return completeProviderEnquiry({
    user,
    enquiryId,
    providerSessionToken,
    simulatedOutcome: 'SUCCESS',
  });
}

module.exports = {
  listMaskedLinkedAccounts,
  initiateBalanceEnquiry,
  getEnquiryDetails,
  completeProviderEnquiry,
  verifySimulatedBalancePin,
};
