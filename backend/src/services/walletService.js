const mongoose = require('mongoose');
const Wallet = require('../models/Wallet');
const User = require('../models/User');
const { Transaction, LedgerEntry } = require('../models/Transaction');
const { Beneficiary, PaymentRequest } = require('../models/Beneficiary');
const { LinkedBankAccount } = require('../models/OnboardingAndBank');
const { Merchant } = require('../models/Merchant');
const { KnownRiskIdentifier, FraudReport } = require('../models/FraudAndQr');
const { withOptionalTransaction } = require('../config/db');
const {
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES,
  TRANSACTION_CATEGORIES,
  NOTIFICATION_CATEGORIES,
  TRUST_OPTIONS,
  FRAUD_REPORT_STATUSES,
} = require('../constants');
const ApiError = require('../utils/ApiError');
const { generateReference, formatMoney } = require('../utils/helpers');
const { syncUserAndWalletToSqlite, recordSqlTransaction } = require('../config/sqliteDb');
const { createAndDispatchNotification } = require('./notificationService');
const { logAudit } = require('./auditService');
const {
  ensureQrTokenPayable,
  invalidateQrTokenInsideTx,
  notifyQrInvalidated,
} = require('./qrService');

async function getWalletByUserId(userId) {
  let wallet = await Wallet.findOne({ userId });
  if (!wallet) {
    wallet = await Wallet.create({ userId, balance: 0, currency: 'INR' });
  }
  return wallet;
}

/**
 * Shared atomic wallet debit + immutable ledger entry helper inside optional MongoDB transaction.
 */
async function debitWalletWithLedger({
  userId,
  amount,
  type,
  category,
  description,
  recipientIdentifier = '',
  recipientName = '',
  counterpartyUserId = null,
  transferId = undefined,
  idempotencyKey = undefined,
  paymentMethod = 'SMARTPAY_WALLET_SIMULATED',
  metadata = {},
  session = null,
}) {
  const cleanAmount = formatMoney(amount);
  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
    throw new ApiError(400, 'Amount must be greater than zero.', 'INVALID_AMOUNT');
  }

  const updatedWallet = await Wallet.findOneAndUpdate(
    { userId, status: 'ACTIVE', balance: { $gte: cleanAmount } },
    { $inc: { balance: -cleanAmount } },
    { returnDocument: 'after', session }
  );

  if (!updatedWallet) {
    const existing = await Wallet.findOne({ userId }).session(session);
    if (!existing || existing.status !== 'ACTIVE') {
      throw new ApiError(403, 'Wallet is inactive or frozen.', 'WALLET_UNAVAILABLE');
    }
    throw new ApiError(400, 'Insufficient simulated wallet balance.', 'INSUFFICIENT_BALANCE');
  }

  const balanceAfter = formatMoney(updatedWallet.balance);
  const balanceBefore = formatMoney(balanceAfter + cleanAmount);

  const [txn] = await Transaction.create(
    [
      {
        referenceId: generateReference('TXN'),
        ...(transferId ? { transferId } : {}),
        ...(idempotencyKey ? { idempotencyKey } : {}),
        userId,
        counterpartyUserId,
        type,
        category,
        direction: 'DEBIT',
        amount: cleanAmount,
        status: TRANSACTION_STATUSES.SUCCESS,
        paymentMethod,
        description,
        recipientIdentifier,
        recipientName,
        metadata,
      },
    ],
    { session }
  );

  await LedgerEntry.create(
    [
      {
        entryRef: generateReference('LED'),
        transactionId: txn._id,
        walletId: updatedWallet._id,
        userId,
        entryType: 'DEBIT',
        accountType: 'USER_WALLET',
        amount: cleanAmount,
        balanceBefore,
        balanceAfter,
        description,
      },
    ],
    { session }
  );

  await LinkedBankAccount.updateOne(
    { userId, isPrimary: true, syncWithWallet: true },
    { $set: { simulatedBankBalance: balanceAfter } },
    { session }
  );

  return { transaction: txn, wallet: updatedWallet };
}

/**
 * Shared atomic wallet credit + immutable ledger entry helper inside optional MongoDB transaction.
 */
async function creditWalletWithLedger({
  userId,
  amount,
  type,
  category,
  description,
  recipientIdentifier = '',
  recipientName = '',
  counterpartyUserId = null,
  transferId = undefined,
  idempotencyKey = undefined,
  paymentMethod = 'SMARTPAY_WALLET_SIMULATED',
  metadata = {},
  session = null,
}) {
  const cleanAmount = formatMoney(amount);
  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
    throw new ApiError(400, 'Amount must be greater than zero.', 'INVALID_AMOUNT');
  }

  const updatedWallet = await Wallet.findOneAndUpdate(
    { userId, status: 'ACTIVE' },
    { $inc: { balance: cleanAmount } },
    { returnDocument: 'after', session }
  );

  if (!updatedWallet) {
    throw new ApiError(404, 'Recipient wallet is unavailable.', 'WALLET_UNAVAILABLE');
  }

  const balanceAfter = formatMoney(updatedWallet.balance);
  const balanceBefore = formatMoney(balanceAfter - cleanAmount);

  const [txn] = await Transaction.create(
    [
      {
        referenceId: generateReference('TXN'),
        ...(transferId ? { transferId } : {}),
        ...(idempotencyKey ? { idempotencyKey } : {}),
        userId,
        counterpartyUserId,
        type,
        category,
        direction: 'CREDIT',
        amount: cleanAmount,
        status: TRANSACTION_STATUSES.SUCCESS,
        paymentMethod,
        description,
        recipientIdentifier,
        recipientName,
        metadata,
      },
    ],
    { session }
  );

  await LedgerEntry.create(
    [
      {
        entryRef: generateReference('LED'),
        transactionId: txn._id,
        walletId: updatedWallet._id,
        userId,
        entryType: 'CREDIT',
        accountType: 'USER_WALLET',
        amount: cleanAmount,
        balanceBefore,
        balanceAfter,
        description,
      },
    ],
    { session }
  );

  await LinkedBankAccount.updateOne(
    { userId, isPrimary: true, syncWithWallet: true },
    { $set: { simulatedBankBalance: balanceAfter } },
    { session }
  );

  return { transaction: txn, wallet: updatedWallet };
}

async function addMoney({ user, amount, method = 'SIMULATED_BANK_TRANSFER', idempotencyKey }) {
  const cleanAmount = formatMoney(amount);
  if (!Number.isFinite(cleanAmount) || cleanAmount < 1 || cleanAmount > 100000) {
    throw new ApiError(400, 'Add money amount must be between ₹1 and ₹1,00,000.', 'INVALID_AMOUNT');
  }

  if (idempotencyKey) {
    const existing = await Transaction.findOne({ userId: user._id, idempotencyKey });
    if (existing) {
      const wallet = await getWalletByUserId(user._id);
      return { deduplicated: true, transaction: existing, wallet };
    }
  }

  const result = await withOptionalTransaction(async (session) =>
    creditWalletWithLedger({
      userId: user._id,
      amount: cleanAmount,
      type: TRANSACTION_TYPES.ADD_MONEY,
      category: TRANSACTION_CATEGORIES.WALLET_TOPUP,
      description: `Simulated wallet top-up (${method})`,
      recipientIdentifier: user.smartPayId,
      recipientName: `${user.fullName} (Self)`,
      idempotencyKey,
      paymentMethod: method,
      metadata: { simulatedSource: method },
      session,
    })
  );

  await createAndDispatchNotification({
    userId: user._id,
    type: 'WALLET_TOPUP',
    category: NOTIFICATION_CATEGORIES.PAYMENT,
    title: 'Money Added to Wallet',
    message: `₹${cleanAmount.toLocaleString('en-IN')} was added to your simulated SmartPay wallet.`,
    relatedEntityId: result.transaction._id,
    relatedEntityType: 'TRANSACTION',
    actionUrl: '/transactions',
  });

  await logAudit({
    actorId: user._id,
    actorRole: user.role,
    action: 'WALLET_ADD_MONEY',
    targetType: 'Transaction',
    targetId: result.transaction._id,
    metadata: { amount: cleanAmount, method },
  });

  syncUserAndWalletToSqlite({
    mongoId: user._id,
    fullName: user.fullName,
    email: user.email,
    mobile: user.mobile,
    smartPayId: user.smartPayId,
    role: user.role,
    balance: result.wallet.balance,
    currency: result.wallet.currency,
  });
  recordSqlTransaction({
    referenceId: result.transaction.referenceId,
    userMongoId: user._id,
    amount: result.transaction.amount,
    direction: result.transaction.direction,
    category: result.transaction.category,
    status: result.transaction.status,
    recipientName: result.transaction.recipientName,
    description: result.transaction.description,
    createdAt: result.transaction.createdAt,
  });

  return {
    deduplicated: false,
    transaction: result.transaction,
    recipientTransaction: result.recipientTransaction,
    wallet: result.wallet,
    qrInvalidated: Boolean(result.invalidatedQr),
  };
}

function formatExternalRecipientName(raw, savedBeneficiary = null) {
  if (savedBeneficiary?.name) {
    return savedBeneficiary.name;
  }
  const compact = String(raw || '').replace(/\s+/g, ' ').trim();
  if (compact.includes('@')) {
    const localPart = compact.split('@')[0] || '';
    const words = localPart
      .split(/[._-]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase());
    if (words.length > 0) {
      return words.join(' ');
    }
    return compact;
  }
  if (/^\+?[\d\s()-]{7,18}$/.test(compact)) {
    const cleanPhone = compact.replace(/\s+/g, '');
    return cleanPhone.length > 13 ? `Bank Account (${cleanPhone})` : `Customer (${cleanPhone})`;
  }
  return compact.length <= 40 ? compact : `${compact.slice(0, 37)}...`;
}

function buildMobileCandidates(raw) {
  const candidates = [raw];
  if (/^\+?[\d\s()-]{7,18}$/.test(raw)) {
    const digits = raw.replace(/\D/g, '');
    if (digits) candidates.push(digits);
    if (digits.length > 10) candidates.push(digits.slice(-10));
  }
  return Array.from(new Set(candidates.filter(Boolean)));
}

async function resolveRecipientTarget(identifier, { allowExternal = true, senderUserId = null } = {}) {
  const raw = String(identifier || '').trim();
  const clean = raw.toLowerCase();
  if (!clean) {
    throw new ApiError(400, 'Recipient identifier is required.', 'RECIPIENT_REQUIRED');
  }

  const mobileCandidates = buildMobileCandidates(raw);
  const matchedUser = await User.findOne({
    $or: [
      { smartPayId: clean },
      { upiStyleId: clean },
      ...mobileCandidates.map((mobile) => ({ mobile })),
    ],
  });

  if (matchedUser) {
    if (matchedUser.status !== 'ACTIVE') {
      throw new ApiError(403, 'Recipient SmartPay account is currently inactive or unavailable.', 'RECIPIENT_UNAVAILABLE');
    }
    const merchant = await Merchant.findOne({ userId: matchedUser._id });
    return {
      isExternal: false,
      recipientUser: matchedUser,
      userId: matchedUser._id,
      identifier: matchedUser.smartPayId,
      displayName: merchant ? merchant.businessName : matchedUser.fullName,
      merchant,
      knownIdentifiers: Array.from(
        new Set([matchedUser.smartPayId, matchedUser.upiStyleId, matchedUser.mobile].filter(Boolean))
      ),
    };
  }

  if (!allowExternal) {
    throw new ApiError(404, 'No active SmartPay recipient found for that identifier.', 'RECIPIENT_NOT_FOUND');
  }

  if (raw.length < 3 || raw.length > 120 || !/[a-zA-Z0-9].*[a-zA-Z0-9]/.test(raw)) {
    throw new ApiError(
      400,
      'Enter a valid mobile number, UPI ID, bank handle, or recipient identifier.',
      'INVALID_RECIPIENT'
    );
  }

  let savedBeneficiary = null;
  if (senderUserId) {
    savedBeneficiary = await Beneficiary.findOne({
      userId: senderUserId,
      $or: [
        { smartPayId: clean },
        { upiStyleId: clean },
        ...mobileCandidates.map((mobile) => ({ mobile })),
      ],
    });
  }

  return {
    isExternal: true,
    recipientUser: null,
    userId: null,
    identifier: clean,
    displayName: formatExternalRecipientName(raw, savedBeneficiary),
    merchant: null,
    knownIdentifiers: Array.from(new Set([clean, ...mobileCandidates.map((m) => m.toLowerCase())])),
  };
}

async function resolveRecipient(identifier) {
  const target = await resolveRecipientTarget(identifier, { allowExternal: false });
  return target.recipientUser;
}

async function transferMoney({
  sender,
  recipientIdentifier,
  amount,
  description = '',
  category = TRANSACTION_CATEGORIES.TRANSFER,
  idempotencyKey,
  trustSelection = null,
  simulateFailure = false,
  paymentRequestId = null,
  qrToken = null,
  recipientNameOverride = null,
  extraMetadata = null,
}) {
  const cleanAmount = formatMoney(amount);
  if (!Number.isFinite(cleanAmount) || cleanAmount < 1 || cleanAmount > 100000) {
    throw new ApiError(400, 'Transfer amount must be between ₹1 and ₹1,00,000.', 'INVALID_AMOUNT');
  }

  // Idempotency protection: prevent duplicate deductions on double-submit
  if (idempotencyKey) {
    const existing = await Transaction.findOne({ userId: sender._id, idempotencyKey });
    if (existing) {
      const wallet = await getWalletByUserId(sender._id);
      await createAndDispatchNotification({
        userId: sender._id,
        type: 'DUPLICATE_PAYMENT_PREVENTED',
        category: NOTIFICATION_CATEGORIES.PAYMENT,
        title: 'Duplicate Payment Attempt Prevented',
        message: `A duplicate submission for ₹${existing.amount} (${existing.referenceId}) was safely blocked.`,
        relatedEntityId: existing._id,
        relatedEntityType: 'TRANSACTION',
        actionUrl: '/transactions',
      });
      return { deduplicated: true, transaction: existing, wallet };
    }
  }

  const target = await resolveRecipientTarget(recipientIdentifier, {
    allowExternal: true,
    senderUserId: sender._id,
  });
  if (!target.isExternal && target.userId.equals(sender._id)) {
    throw new ApiError(400, 'You cannot transfer money to your own SmartPay account.', 'SELF_TRANSFER_DISALLOWED');
  }

  if (qrToken) {
    await ensureQrTokenPayable(qrToken);
  }

  // Mandatory fraud & risk guard: user trust never overrides mandatory blocking
  const fraudReportOr = [{ targetIdentifier: { $in: target.knownIdentifiers } }];
  if (target.userId) {
    fraudReportOr.push({ targetUserId: target.userId });
  }

  const [knownRisk, verifiedFraudReports] = await Promise.all([
    KnownRiskIdentifier.findOne({
      identifier: { $in: target.knownIdentifiers },
      isBlocked: true,
    }),
    FraudReport.countDocuments({
      $or: fraudReportOr,
      status: FRAUD_REPORT_STATUSES.VERIFIED_RISK,
    }),
  ]);

  if (knownRisk || target.recipientUser?.isHighRiskFlagged || verifiedFraudReports >= 2) {
    await createAndDispatchNotification({
      userId: sender._id,
      type: 'HIGH_RISK_TRANSFER_BLOCKED',
      category: NOTIFICATION_CATEGORIES.SECURITY,
      title: 'High-Risk Transfer Blocked',
      message: `Warning: Payment to ${target.identifier} was blocked due to verified high-risk indicators.`,
      relatedEntityType: 'SECURITY',
      actionUrl: '/security',
      isCriticalSecurity: true,
    });
    throw new ApiError(
      403,
      'Transfer blocked: recipient is flagged under mandatory high-risk fraud protection.',
      'HIGH_RISK_BLOCKED'
    );
  }

  if (trustSelection === TRUST_OPTIONS.DO_NOT_TRUST) {
    throw new ApiError(
      400,
      'Transfer cancelled because you indicated you do not trust this recipient.',
      'USER_DECLINED_UNTRUSTED_RECIPIENT'
    );
  }

  const paymentMethod = target.isExternal ? 'EXTERNAL_TRANSFER_SIMULATED' : 'SMARTPAY_WALLET_SIMULATED';

  // Optional simulated failure path for testing / QA
  if (simulateFailure) {
    const failedTxn = await Transaction.create({
      referenceId: generateReference('TXN'),
      ...(idempotencyKey ? { idempotencyKey } : {}),
      userId: sender._id,
      counterpartyUserId: target.userId || null,
      type: TRANSACTION_TYPES.P2P_TRANSFER,
      category,
      direction: 'DEBIT',
      amount: cleanAmount,
      status: TRANSACTION_STATUSES.FAILED,
      paymentMethod,
      description: description || `Payment to ${target.displayName}`,
      recipientIdentifier: target.identifier,
      recipientName: target.displayName,
      failureReason: 'Simulated clearing failure; wallet balance unchanged.',
      metadata: {
        recipientType: target.isExternal ? 'EXTERNAL_CUSTOMER' : 'SMARTPAY_USER',
      },
    });

    await createAndDispatchNotification({
      userId: sender._id,
      type: 'PAYMENT_FAILED',
      category: NOTIFICATION_CATEGORIES.PAYMENT,
      title: 'Payment Failed',
      message: `Your simulated payment of ₹${cleanAmount} to ${target.displayName} failed. No money was deducted.`,
      relatedEntityId: failedTxn._id,
      relatedEntityType: 'TRANSACTION',
      actionUrl: '/transactions',
    });

    const wallet = await getWalletByUserId(sender._id);
    return { deduplicated: false, failed: true, transaction: failedTxn, wallet };
  }

  const txnType = target.merchant ? TRANSACTION_TYPES.MERCHANT_PAYMENT : TRANSACTION_TYPES.P2P_TRANSFER;

  const resolvedRecipientName =
    recipientNameOverride && String(recipientNameOverride).trim()
      ? String(recipientNameOverride).trim()
      : target.displayName;
  const transferId = generateReference('TRF');

  const result = await withOptionalTransaction(async (session) => {
    const debitRes = await debitWalletWithLedger({
      userId: sender._id,
      amount: cleanAmount,
      type: txnType,
      category,
      description: description || `Payment to ${resolvedRecipientName}`,
      recipientIdentifier: target.identifier,
      recipientName: resolvedRecipientName,
      counterpartyUserId: target.userId || null,
      transferId,
      idempotencyKey,
      paymentMethod,
      metadata: {
        recipientType: target.isExternal ? 'EXTERNAL_CUSTOMER' : 'SMARTPAY_USER',
        isSimulatedExternal: Boolean(target.isExternal),
        ...(target.isExternal ? { externalIdentifier: target.identifier } : { peerSmartPayId: target.identifier }),
        trustSelection: trustSelection || 'NOT_SPECIFIED',
        transferId,
        ...(extraMetadata && typeof extraMetadata === 'object' ? extraMetadata : {}),
      },
      session,
    });

    let recipientTransaction = null;
    if (!target.isExternal && target.userId) {
      const creditRes = await creditWalletWithLedger({
        userId: target.userId,
        amount: cleanAmount,
        type: txnType,
        category,
        description: description || `Received from ${sender.fullName}`,
        recipientIdentifier: sender.smartPayId,
        recipientName: sender.fullName,
        counterpartyUserId: sender._id,
        transferId,
        metadata: {
          linkedDebitTxnId: debitRes.transaction._id,
          transferId,
          peerSmartPayId: sender.smartPayId,
        },
        session,
      });
      recipientTransaction = creditRes.transaction;
    }

    if (target.merchant) {
      await Merchant.updateOne(
        { _id: target.merchant._id },
        { $inc: { totalSimulatedSales: cleanAmount, totalTransactionsCount: 1 } },
        { session }
      );
    }

    if (paymentRequestId && mongoose.Types.ObjectId.isValid(paymentRequestId)) {
      await PaymentRequest.updateOne(
        { _id: paymentRequestId, status: 'PENDING' },
        { status: 'PAID', paidTransactionId: debitRes.transaction._id },
        { session }
      );
    }

    let invalidatedQr = null;
    if (qrToken) {
      invalidatedQr = await invalidateQrTokenInsideTx({
        qrToken,
        paidTransactionId: debitRes.transaction._id,
        paidByUserId: sender._id,
        session,
      });
    }

    return {
      transaction: debitRes.transaction,
      recipientTransaction,
      wallet: debitRes.wallet,
      invalidatedQr,
    };
  });

  if (result.invalidatedQr) {
    notifyQrInvalidated(result.invalidatedQr);
  }

  // Notify sender (and registered SmartPay recipient if internal) in their private rooms
  await createAndDispatchNotification({
    userId: sender._id,
    type: 'PAYMENT_SENT',
    category: NOTIFICATION_CATEGORIES.PAYMENT,
    title: 'Payment Completed',
    message: `Your payment of ₹${cleanAmount.toLocaleString('en-IN')} to ${target.displayName} was completed successfully.`,
    relatedEntityId: result.transaction._id,
    relatedEntityType: 'TRANSACTION',
    actionUrl: '/transactions',
  });

  if (!target.isExternal && target.userId && result.recipientTransaction) {
    await createAndDispatchNotification({
      userId: target.userId,
      type: 'PAYMENT_RECEIVED',
      category: NOTIFICATION_CATEGORIES.PAYMENT,
      title: 'Money Received',
      message: `You received ₹${cleanAmount.toLocaleString('en-IN')} from ${sender.fullName} (${sender.smartPayId}).`,
      relatedEntityId: result.recipientTransaction._id,
      relatedEntityType: 'TRANSACTION',
      actionUrl: '/transactions',
    });
  }

  await logAudit({
    actorId: sender._id,
    actorRole: sender.role,
    action: 'WALLET_TRANSFER',
    targetType: 'Transaction',
    targetId: result.transaction._id,
    metadata: {
      amount: cleanAmount,
      recipientId: target.userId ? String(target.userId) : null,
      recipientIdentifier: target.identifier,
      recipientType: target.isExternal ? 'EXTERNAL_CUSTOMER' : 'SMARTPAY_USER',
    },
  });

  syncUserAndWalletToSqlite({
    mongoId: sender._id,
    fullName: sender.fullName,
    email: sender.email,
    mobile: sender.mobile,
    smartPayId: sender.smartPayId,
    role: sender.role,
    balance: result.wallet.balance,
    currency: result.wallet.currency,
  });
  recordSqlTransaction({
    referenceId: result.transaction.referenceId,
    userMongoId: sender._id,
    amount: result.transaction.amount,
    direction: result.transaction.direction,
    category: result.transaction.category,
    status: result.transaction.status,
    recipientName: result.transaction.recipientName,
    description: result.transaction.description,
    createdAt: result.transaction.createdAt,
  });
  if (!target.isExternal && target.recipientUser && result.recipientTransaction) {
    const recWallet = await Wallet.findOne({ userId: target.userId });
    syncUserAndWalletToSqlite({
      mongoId: target.recipientUser._id,
      fullName: target.recipientUser.fullName,
      email: target.recipientUser.email,
      mobile: target.recipientUser.mobile,
      smartPayId: target.recipientUser.smartPayId,
      role: target.recipientUser.role,
      balance: recWallet ? recWallet.balance : 0,
      currency: recWallet?.currency || 'INR',
    });
    recordSqlTransaction({
      referenceId: result.recipientTransaction.referenceId,
      userMongoId: target.userId,
      amount: result.recipientTransaction.amount,
      direction: 'CREDIT',
      category: result.recipientTransaction.category,
      status: result.recipientTransaction.status,
      recipientName: result.recipientTransaction.recipientName,
      description: result.recipientTransaction.description,
      createdAt: result.recipientTransaction.createdAt,
    });
  }

  return {
    deduplicated: false,
    transaction: result.transaction,
    recipientTransaction: result.recipientTransaction,
    wallet: result.wallet,
    qrInvalidated: Boolean(result.invalidatedQr),
  };
}

async function reverseTransaction({ transactionId, actorId, actorRole, reason = 'Transaction reversal' }) {
  const orig = await Transaction.findById(transactionId);
  if (!orig) {
    throw new ApiError(404, 'Transaction not found.', 'TRANSACTION_NOT_FOUND');
  }
  if (orig.status !== TRANSACTION_STATUSES.SUCCESS) {
    throw new ApiError(400, 'Only completed SUCCESS transactions can be reversed.', 'INVALID_REVERSAL_STATE');
  }
  if (orig.direction !== 'DEBIT') {
    throw new ApiError(400, 'Only DEBIT transactions can be reversed.', 'INVALID_REVERSAL_DIRECTION');
  }

  const result = await withOptionalTransaction(async (session) => {
    // Atomically mark original transaction REVERSED first so double-reversal is impossible
    const marked = await Transaction.findOneAndUpdate(
      { _id: orig._id, status: TRANSACTION_STATUSES.SUCCESS },
      { status: TRANSACTION_STATUSES.REVERSED },
      { returnDocument: 'after', session }
    );
    if (!marked) {
      throw new ApiError(409, 'Transaction already reversed or modified.', 'ALREADY_REVERSED');
    }

    // If P2P transfer, debit counterparty if they have sufficient balance
    if (orig.counterpartyUserId) {
      await debitWalletWithLedger({
        userId: orig.counterpartyUserId,
        amount: orig.amount,
        type: TRANSACTION_TYPES.REVERSAL,
        category: TRANSACTION_CATEGORIES.REFUND,
        description: `Reversal debit: ${reason}`,
        recipientIdentifier: orig.recipientIdentifier,
        counterpartyUserId: orig.userId,
        metadata: { reversedTransactionId: orig._id },
        session,
      });
    }

    const creditRes = await creditWalletWithLedger({
      userId: orig.userId,
      amount: orig.amount,
      type: TRANSACTION_TYPES.REVERSAL,
      category: TRANSACTION_CATEGORIES.REFUND,
      description: `Reversal credit (${orig.referenceId}): ${reason}`,
      recipientIdentifier: orig.recipientIdentifier,
      counterpartyUserId: orig.counterpartyUserId,
      metadata: { reversedTransactionId: orig._id },
      session,
    });

    marked.reversedTransactionId = creditRes.transaction._id;
    await marked.save({ session });

    return { originalTransaction: marked, reversalTransaction: creditRes.transaction, wallet: creditRes.wallet };
  });

  await createAndDispatchNotification({
    userId: orig.userId,
    type: 'PAYMENT_REVERSED',
    category: NOTIFICATION_CATEGORIES.PAYMENT,
    title: 'Payment Reversed',
    message: `₹${orig.amount.toLocaleString('en-IN')} from transaction ${orig.referenceId} has been reversed to your wallet.`,
    relatedEntityId: result.reversalTransaction._id,
    relatedEntityType: 'TRANSACTION',
    actionUrl: '/transactions',
  });

  await logAudit({
    actorId,
    actorRole,
    action: 'TRANSACTION_REVERSED',
    targetType: 'Transaction',
    targetId: orig._id,
    metadata: { reason, amount: orig.amount },
  });

  return result;
}

module.exports = {
  getWalletByUserId,
  debitWalletWithLedger,
  creditWalletWithLedger,
  addMoney,
  transferMoney,
  reverseTransaction,
  resolveRecipient,
  resolveRecipientTarget,
};
