const { Subscription, SubscriptionPayment } = require('../models/Subscription');
const { LinkedBankAccount } = require('../models/OnboardingAndBank');
const { Notification } = require('../models/Notification');
const { withOptionalTransaction } = require('../config/db');
const {
  SUBSCRIPTION_STATUSES,
  MANDATE_STATUSES,
  TRANSACTION_TYPES,
  TRANSACTION_CATEGORIES,
  NOTIFICATION_CATEGORIES,
} = require('../constants');
const {
  AUTOPAY_INSTRUCTION_MODES,
  SUBSCRIPTION_PLANS,
  getPlanByCode,
} = require('../data/subscriptionPlans');
const ApiError = require('../utils/ApiError');
const { generateReference } = require('../utils/helpers');
const { debitWalletWithLedger } = require('./walletService');
const { verifyUserTransactionPin } = require('./pinService');
const { createAndDispatchNotification } = require('./notificationService');
const { logAudit } = require('./auditService');

function computeNextRenewal(fromDate, frequency) {
  const d = new Date(fromDate);
  if (frequency === 'WEEKLY') d.setDate(d.getDate() + 7);
  else if (frequency === 'QUARTERLY') d.setMonth(d.getMonth() + 3);
  else if (frequency === 'YEARLY') d.setFullYear(d.getFullYear() + 1);
  else d.setMonth(d.getMonth() + 1);
  return d;
}

function toMonthlyEquivalent(amount, frequency) {
  if (frequency === 'WEEKLY') return (Number(amount) * 52) / 12;
  if (frequency === 'QUARTERLY') return Number(amount) / 3;
  if (frequency === 'YEARLY') return Number(amount) / 12;
  return Number(amount);
}

async function resolveFundingAccount(userId, linkedBankAccountId) {
  if (linkedBankAccountId) {
    const bank = await LinkedBankAccount.findOne({ _id: linkedBankAccountId, userId });
    if (!bank) {
      throw new ApiError(404, 'Selected funding bank account was not found.', 'BANK_ACCOUNT_NOT_FOUND');
    }
    return {
      linkedBankAccountId: bank._id,
      fundingAccountLabel: `${bank.bankName} •••• ${bank.accountLast4}`,
    };
  }
  const primary = await LinkedBankAccount.findOne({ userId, isPrimary: true });
  return {
    linkedBankAccountId: primary?._id || null,
    fundingAccountLabel: primary ? `${primary.bankName} •••• ${primary.accountLast4}` : 'SmartPay Balance',
  };
}

function listSubscriptionPlans(category = 'ALL') {
  const cleanCategory = String(category || 'ALL').toUpperCase();
  const plans =
    cleanCategory && cleanCategory !== 'ALL'
      ? SUBSCRIPTION_PLANS.filter((p) => p.category === cleanCategory)
      : SUBSCRIPTION_PLANS;

  return {
    plans,
    instructionModes: AUTOPAY_INSTRUCTION_MODES,
    categories: ['ALL', 'STREAMING', 'TELECOM_BROADBAND', 'CLOUD_AI', 'FITNESS_LIFESTYLE', 'NEWS_LEARNING'],
  };
}

async function listUserSubscriptions(userId) {
  const subscriptions = await Subscription.find({ userId }).sort({ nextRenewalDate: 1 });
  const payments = await SubscriptionPayment.find({ userId }).sort({ createdAt: -1 }).limit(30);

  const activeSubs = subscriptions.filter((s) => s.status === SUBSCRIPTION_STATUSES.ACTIVE);
  const monthlyCommitment = Math.round(
    activeSubs.reduce((sum, s) => sum + toMonthlyEquivalent(s.amount, s.billingFrequency), 0) * 100
  ) / 100;

  return {
    subscriptions,
    payments,
    summary: {
      totalMandates: subscriptions.length,
      activeCount: activeSubs.length,
      awaitingApprovalCount: activeSubs.filter((s) => s.awaitingManualApproval).length,
      monthlyCommitment,
    },
  };
}

async function createSubscription(userId, payload) {
  let name = payload.name;
  let serviceProvider = payload.serviceProvider;
  let category = payload.category || 'SUBSCRIPTION';
  let billingFrequency = payload.billingFrequency || 'MONTHLY';
  let amount = payload.amount !== undefined ? Number(payload.amount) : undefined;
  let planCode = '';
  let planTierLabel = '';
  let instructionMode = payload.instructionMode || 'AUTO_EXECUTE';
  let defaultSuggestedCap = null;

  if (payload.planCode) {
    const plan = getPlanByCode(String(payload.planCode).trim());
    if (!plan) {
      throw new ApiError(404, 'Selected subscription plan was not found.', 'PLAN_NOT_FOUND');
    }
    planCode = plan.planCode;
    name = name || plan.name;
    serviceProvider = serviceProvider || plan.serviceProvider;
    category = payload.category || plan.category;

    const availableCycles = Object.keys(plan.cycles);
    if (!plan.cycles[billingFrequency]) {
      billingFrequency = availableCycles[0];
    }
    const chosenTier = plan.cycles[billingFrequency];
    amount = chosenTier.amount;
    planTierLabel = `${chosenTier.label} Plan`;
    defaultSuggestedCap = chosenTier.suggestedCap;
    if (!payload.instructionMode && plan.defaultInstructionMode) {
      instructionMode = plan.defaultInstructionMode;
    }
  }

  if (!name || !serviceProvider || !Number.isFinite(amount) || amount < 1) {
    throw new ApiError(400, 'Subscription name, service provider, and valid amount are required.', 'VALIDATION_ERROR');
  }

  const maxDebitAmount =
    payload.maxDebitAmount !== undefined && payload.maxDebitAmount !== null && payload.maxDebitAmount !== ''
      ? Number(payload.maxDebitAmount)
      : defaultSuggestedCap || amount;

  if (!Number.isFinite(maxDebitAmount) || maxDebitAmount < amount) {
    throw new ApiError(
      400,
      'Max AutoPay debit limit cannot be lower than the subscription amount.',
      'VALIDATION_ERROR'
    );
  }

  const validUntil = payload.validUntil
    ? new Date(payload.validUntil)
    : new Date(Date.now() + 365 * 86400000);
  if (Number.isNaN(validUntil.getTime()) || validUntil <= new Date()) {
    throw new ApiError(400, 'Mandate validity date must be in the future.', 'VALIDATION_ERROR');
  }

  const funding = await resolveFundingAccount(userId, payload.linkedBankAccountId);
  await verifyUserTransactionPin({
    userId,
    pin: payload.transactionPin,
    required: false,
    actionType: 'AUTOPAY_MANDATE_PIN_FAILED',
    targetType: 'Subscription',
  });

  const nextRenewalDate = payload.nextRenewalDate
    ? new Date(payload.nextRenewalDate)
    : computeNextRenewal(new Date(), billingFrequency);

  const sub = await Subscription.create({
    userId,
    planCode,
    planTierLabel,
    name,
    serviceProvider,
    category,
    amount,
    billingFrequency,
    nextRenewalDate,
    linkedBankAccountId: funding.linkedBankAccountId,
    fundingAccountLabel: funding.fundingAccountLabel,
    instructionMode,
    maxDebitAmount,
    notifyBeforeDays: payload.notifyBeforeDays !== undefined ? Number(payload.notifyBeforeDays) : 2,
    retryOnFailure: payload.retryOnFailure !== undefined ? Boolean(payload.retryOnFailure) : true,
    validUntil,
    instructionNote: payload.instructionNote || '',
    umn: generateReference('UMN'),
    status: SUBSCRIPTION_STATUSES.ACTIVE,
    mandateStatus: MANDATE_STATUSES.AUTHORIZED,
    simulatedProviderRef: generateReference('SIM-SUB'),
  });

  if (payload.chargeFirstCycle) {
    try {
      const debitRes = await executeSubscriptionDebit(sub);
      await logAudit({
        actorId: userId,
        action: 'SUBSCRIPTION_AUTOPAY_CREATED',
        targetType: 'Subscription',
        targetId: sub._id,
        metadata: {
          planCode: sub.planCode || null,
          instructionMode: sub.instructionMode,
          maxDebitAmount: sub.maxDebitAmount,
          umn: sub.umn,
          chargeFirstCycle: true,
        },
      });
      return {
        subscription: debitRes.subscription,
        initialPayment: debitRes.payment,
        transaction: debitRes.transaction,
      };
    } catch (err) {
      await SubscriptionPayment.deleteMany({ subscriptionId: sub._id });
      await Subscription.deleteOne({ _id: sub._id });
      throw err;
    }
  }

  await createAndDispatchNotification({
    userId,
    type: 'SUBSCRIPTION_CREATED',
    category: NOTIFICATION_CATEGORIES.SUBSCRIPTION,
    title: 'Smart AutoPay Mandate Created',
    message: `AutoPay mandate authorized for ${sub.name} (₹${sub.amount}/${sub.billingFrequency.toLowerCase()}, max cap ₹${sub.maxDebitAmount}, rule: ${sub.instructionMode.replace(/_/g, ' ').toLowerCase()}).`,
    relatedEntityId: sub._id,
    relatedEntityType: 'SUBSCRIPTION',
    actionUrl: '/autopay',
  });

  await logAudit({
    actorId: userId,
    action: 'SUBSCRIPTION_AUTOPAY_CREATED',
    targetType: 'Subscription',
    targetId: sub._id,
    metadata: {
      planCode: sub.planCode || null,
      instructionMode: sub.instructionMode,
      maxDebitAmount: sub.maxDebitAmount,
      umn: sub.umn,
    },
  });

  return sub;
}

async function updateAutoPayInstructions(userId, subscriptionId, payload) {
  const sub = await Subscription.findOne({ _id: subscriptionId, userId });
  if (!sub) throw new ApiError(404, 'Subscription not found.', 'SUBSCRIPTION_NOT_FOUND');
  if ([SUBSCRIPTION_STATUSES.CANCELLED, SUBSCRIPTION_STATUSES.CANCEL_PENDING].includes(sub.status)) {
    throw new ApiError(400, 'Cannot modify AutoPay instructions on a cancelling or cancelled mandate.', 'INVALID_STATE');
  }

  let nextAmount = sub.amount;
  let nextFrequency = payload.billingFrequency || sub.billingFrequency;
  let nextTierLabel = sub.planTierLabel;

  if (payload.billingFrequency && sub.planCode) {
    const plan = getPlanByCode(sub.planCode);
    if (plan?.cycles?.[payload.billingFrequency]) {
      nextAmount = plan.cycles[payload.billingFrequency].amount;
      nextTierLabel = `${plan.cycles[payload.billingFrequency].label} Plan`;
    }
  }

  const nextMaxCap =
    payload.maxDebitAmount !== undefined && payload.maxDebitAmount !== null && payload.maxDebitAmount !== ''
      ? Number(payload.maxDebitAmount)
      : sub.maxDebitAmount || nextAmount;

  if (!Number.isFinite(nextMaxCap) || nextMaxCap < nextAmount) {
    throw new ApiError(
      400,
      `Max AutoPay debit limit (₹${nextMaxCap}) cannot be lower than renewal amount (₹${nextAmount}).`,
      'VALIDATION_ERROR'
    );
  }

  if (payload.validUntil) {
    const parsedEnd = new Date(payload.validUntil);
    if (Number.isNaN(parsedEnd.getTime()) || parsedEnd <= new Date()) {
      throw new ApiError(400, 'Mandate validity date must be in the future.', 'VALIDATION_ERROR');
    }
    sub.validUntil = parsedEnd;
  }

  if (payload.linkedBankAccountId !== undefined) {
    const funding = await resolveFundingAccount(userId, payload.linkedBankAccountId);
    sub.linkedBankAccountId = funding.linkedBankAccountId;
    sub.fundingAccountLabel = funding.fundingAccountLabel;
  }

  sub.billingFrequency = nextFrequency;
  sub.amount = nextAmount;
  sub.planTierLabel = nextTierLabel;
  if (payload.instructionMode) {
    sub.instructionMode = payload.instructionMode;
    if (payload.instructionMode !== 'MANUAL_APPROVAL') {
      sub.awaitingManualApproval = false;
    }
  }
  sub.maxDebitAmount = nextMaxCap;
  if (payload.notifyBeforeDays !== undefined) {
    sub.notifyBeforeDays = Number(payload.notifyBeforeDays);
  }
  if (payload.retryOnFailure !== undefined) {
    sub.retryOnFailure = Boolean(payload.retryOnFailure);
  }
  if (payload.instructionNote !== undefined) {
    sub.instructionNote = String(payload.instructionNote).trim();
  }
  sub.providerNotes = `AutoPay instructions updated (${sub.instructionMode.replace(/_/g, ' ')}, cap ₹${sub.maxDebitAmount}).`;
  await sub.save();

  await createAndDispatchNotification({
    userId,
    type: 'AUTOPAY_INSTRUCTIONS_UPDATED',
    category: NOTIFICATION_CATEGORIES.SUBSCRIPTION,
    title: `AutoPay Instructions Updated: ${sub.name}`,
    message: `Standing rule set to ${sub.instructionMode.replace(/_/g, ' ')} with max debit cap ₹${sub.maxDebitAmount} (${sub.fundingAccountLabel}).`,
    relatedEntityId: sub._id,
    relatedEntityType: 'SUBSCRIPTION',
    actionUrl: '/autopay',
  });

  await logAudit({
    actorId: userId,
    action: 'AUTOPAY_INSTRUCTIONS_UPDATED',
    targetType: 'Subscription',
    targetId: sub._id,
    metadata: {
      instructionMode: sub.instructionMode,
      maxDebitAmount: sub.maxDebitAmount,
      notifyBeforeDays: sub.notifyBeforeDays,
      retryOnFailure: sub.retryOnFailure,
    },
  });

  return sub;
}

async function keepSubscriptionActive(userId, subscriptionId) {
  const sub = await Subscription.findOne({ _id: subscriptionId, userId });
  if (!sub) throw new ApiError(404, 'Subscription not found.', 'SUBSCRIPTION_NOT_FOUND');
  if (sub.status === SUBSCRIPTION_STATUSES.CANCELLED) {
    throw new ApiError(400, 'Cancelled subscription cannot be kept active.', 'SUBSCRIPTION_CANCELLED');
  }
  sub.status = SUBSCRIPTION_STATUSES.ACTIVE;
  sub.mandateStatus = MANDATE_STATUSES.AUTHORIZED;
  sub.providerNotes = 'User confirmed Keep Active.';
  await sub.save();

  await SubscriptionPayment.findOneAndUpdate(
    { subscriptionId: sub._id, userId },
    { userDecision: 'KEEP_ACTIVE' },
    { sort: { createdAt: -1 } }
  );
  return sub;
}

/**
 * Pause Immediately:
 * Stops future recurring payment mandate immediately, sets subscription to PAUSE_PENDING,
 * and NEVER shows PAUSED until simulated provider confirmation arrives.
 */
async function requestPauseSubscription(userId, subscriptionId, { autoConfirmDelayMs = 0 } = {}) {
  const sub = await Subscription.findOne({ _id: subscriptionId, userId });
  if (!sub) throw new ApiError(404, 'Subscription not found.', 'SUBSCRIPTION_NOT_FOUND');
  if (sub.status === SUBSCRIPTION_STATUSES.CANCELLED || sub.status === SUBSCRIPTION_STATUSES.CANCEL_PENDING) {
    throw new ApiError(400, 'Subscription is already being cancelled or cancelled.', 'INVALID_STATE');
  }
  if (sub.status === SUBSCRIPTION_STATUSES.PAUSED) {
    return sub;
  }

  sub.mandateStatus = MANDATE_STATUSES.PAUSED;
  sub.status = SUBSCRIPTION_STATUSES.PAUSE_PENDING;
  sub.awaitingManualApproval = false;
  sub.pauseRequestedAt = new Date();
  sub.providerNotes = 'Payment mandate paused. Waiting for simulated service provider pause confirmation.';
  await sub.save();

  await SubscriptionPayment.findOneAndUpdate(
    { subscriptionId: sub._id, userId },
    { userDecision: 'PAUSE_REQUESTED' },
    { sort: { createdAt: -1 } }
  );

  await createAndDispatchNotification({
    userId,
    type: 'SUBSCRIPTION_PAUSE_REQUESTED',
    category: NOTIFICATION_CATEGORIES.SUBSCRIPTION,
    title: `Pause Requested: ${sub.name}`,
    message: `Your payment mandate for ${sub.name} is paused. Waiting for ${sub.serviceProvider} to confirm service pause.`,
    relatedEntityId: sub._id,
    relatedEntityType: 'SUBSCRIPTION',
    actionUrl: '/autopay',
  });

  await logAudit({
    actorId: userId,
    action: 'SUBSCRIPTION_PAUSE_REQUESTED',
    targetType: 'Subscription',
    targetId: sub._id,
  });

  if (autoConfirmDelayMs > 0) {
    setTimeout(() => {
      confirmProviderPause(userId, sub._id).catch(() => {});
    }, autoConfirmDelayMs).unref();
  }

  return sub;
}

async function confirmProviderPause(userId, subscriptionId) {
  const sub = await Subscription.findOne({ _id: subscriptionId, userId });
  if (!sub) throw new ApiError(404, 'Subscription not found.', 'SUBSCRIPTION_NOT_FOUND');
  if (sub.status !== SUBSCRIPTION_STATUSES.PAUSE_PENDING) {
    throw new ApiError(400, 'Subscription is not awaiting pause confirmation.', 'INVALID_STATE');
  }

  sub.status = SUBSCRIPTION_STATUSES.PAUSED;
  sub.pauseConfirmedAt = new Date();
  sub.providerNotes = `Simulated provider (${sub.serviceProvider}) confirmed service pause.`;
  await sub.save();

  await createAndDispatchNotification({
    userId,
    type: 'SUBSCRIPTION_PAUSE_CONFIRMED',
    category: NOTIFICATION_CATEGORIES.SUBSCRIPTION,
    title: `Subscription Paused: ${sub.name}`,
    message: `${sub.serviceProvider} confirmed that ${sub.name} is now PAUSED.`,
    relatedEntityId: sub._id,
    relatedEntityType: 'SUBSCRIPTION',
    actionUrl: '/autopay',
  });

  return sub;
}

/**
 * Stop/Cancel:
 * Revokes payment mandate immediately and marks subscription CANCEL_PENDING until
 * the simulated merchant confirms cancellation.
 */
async function requestCancelSubscription(userId, subscriptionId, { autoConfirmDelayMs = 0 } = {}) {
  const sub = await Subscription.findOne({ _id: subscriptionId, userId });
  if (!sub) throw new ApiError(404, 'Subscription not found.', 'SUBSCRIPTION_NOT_FOUND');
  if (sub.status === SUBSCRIPTION_STATUSES.CANCELLED) {
    return sub;
  }

  sub.mandateStatus = MANDATE_STATUSES.REVOKED;
  sub.status = SUBSCRIPTION_STATUSES.CANCEL_PENDING;
  sub.awaitingManualApproval = false;
  sub.cancelRequestedAt = new Date();
  sub.providerNotes = 'Payment mandate revoked. Waiting for simulated service provider cancellation confirmation.';
  await sub.save();

  await SubscriptionPayment.findOneAndUpdate(
    { subscriptionId: sub._id, userId },
    { userDecision: 'CANCEL_REQUESTED' },
    { sort: { createdAt: -1 } }
  );

  await createAndDispatchNotification({
    userId,
    type: 'SUBSCRIPTION_CANCEL_REQUESTED',
    category: NOTIFICATION_CATEGORIES.SUBSCRIPTION,
    title: `Cancellation Requested: ${sub.name}`,
    message: `AutoPay mandate revoked for ${sub.name}. Awaiting cancellation confirmation from ${sub.serviceProvider}.`,
    relatedEntityId: sub._id,
    relatedEntityType: 'SUBSCRIPTION',
    actionUrl: '/autopay',
  });

  await logAudit({
    actorId: userId,
    action: 'SUBSCRIPTION_CANCEL_REQUESTED',
    targetType: 'Subscription',
    targetId: sub._id,
  });

  if (autoConfirmDelayMs > 0) {
    setTimeout(() => {
      confirmProviderCancel(userId, sub._id).catch(() => {});
    }, autoConfirmDelayMs).unref();
  }

  return sub;
}

async function confirmProviderCancel(userId, subscriptionId) {
  const sub = await Subscription.findOne({ _id: subscriptionId, userId });
  if (!sub) throw new ApiError(404, 'Subscription not found.', 'SUBSCRIPTION_NOT_FOUND');
  if (sub.status !== SUBSCRIPTION_STATUSES.CANCEL_PENDING) {
    throw new ApiError(400, 'Subscription is not awaiting cancellation confirmation.', 'INVALID_STATE');
  }

  sub.status = SUBSCRIPTION_STATUSES.CANCELLED;
  sub.cancelConfirmedAt = new Date();
  sub.providerNotes = `Simulated provider (${sub.serviceProvider}) confirmed subscription cancellation.`;
  await sub.save();

  await createAndDispatchNotification({
    userId,
    type: 'SUBSCRIPTION_CANCEL_CONFIRMED',
    category: NOTIFICATION_CATEGORIES.SUBSCRIPTION,
    title: `Subscription Cancelled: ${sub.name}`,
    message: `${sub.serviceProvider} confirmed cancellation of ${sub.name}. No future renewals will occur.`,
    relatedEntityId: sub._id,
    relatedEntityType: 'SUBSCRIPTION',
    actionUrl: '/autopay',
  });

  return sub;
}

async function resumeSubscription(userId, subscriptionId) {
  const sub = await Subscription.findOne({ _id: subscriptionId, userId });
  if (!sub) throw new ApiError(404, 'Subscription not found.', 'SUBSCRIPTION_NOT_FOUND');
  if (![SUBSCRIPTION_STATUSES.PAUSED, SUBSCRIPTION_STATUSES.PAUSE_PENDING, SUBSCRIPTION_STATUSES.PAYMENT_FAILED].includes(sub.status)) {
    throw new ApiError(400, 'Only paused or payment-failed subscriptions can be resumed.', 'INVALID_STATE');
  }

  sub.status = SUBSCRIPTION_STATUSES.ACTIVE;
  sub.mandateStatus = MANDATE_STATUSES.AUTHORIZED;
  sub.retryCount = 0;
  sub.awaitingManualApproval = false;
  sub.providerNotes = 'Subscription resumed and AutoPay mandate re-authorized.';
  await sub.save();

  await createAndDispatchNotification({
    userId,
    type: 'SUBSCRIPTION_RESUMED',
    category: NOTIFICATION_CATEGORIES.SUBSCRIPTION,
    title: `Subscription Resumed: ${sub.name}`,
    message: `AutoPay is now active again for ${sub.name}.`,
    relatedEntityId: sub._id,
    relatedEntityType: 'SUBSCRIPTION',
    actionUrl: '/autopay',
  });

  return sub;
}

async function executeSubscriptionDebit(sub) {
  const userId = sub.userId;

  if (sub.validUntil && new Date(sub.validUntil) < new Date()) {
    sub.status = SUBSCRIPTION_STATUSES.PAUSED;
    sub.mandateStatus = MANDATE_STATUSES.PAUSED;
    sub.awaitingManualApproval = false;
    sub.providerNotes = 'AutoPay mandate validity period ended. Resume or extend validUntil to continue.';
    await sub.save();

    await createAndDispatchNotification({
      userId,
      type: 'AUTOPAY_MANDATE_EXPIRED',
      category: NOTIFICATION_CATEGORIES.SUBSCRIPTION,
      title: `Mandate Validity Ended: ${sub.name}`,
      message: `AutoPay did not debit ${sub.name} because mandate validity expired.`,
      relatedEntityId: sub._id,
      relatedEntityType: 'SUBSCRIPTION',
      actionUrl: '/autopay',
    });

    throw new ApiError(400, 'AutoPay mandate validity date has expired.', 'MANDATE_EXPIRED');
  }

  if (sub.maxDebitAmount && Number(sub.amount) > Number(sub.maxDebitAmount)) {
    sub.lastPaymentStatus = 'FAILED';
    sub.providerNotes = `Blocked by AutoPay instruction guard: ₹${sub.amount} exceeds max debit limit ₹${sub.maxDebitAmount}.`;
    await sub.save();

    await SubscriptionPayment.create({
      subscriptionId: sub._id,
      userId,
      amount: sub.amount,
      status: 'FAILED',
      billingCycleDate: new Date(),
      failureReason: `Renewal ₹${sub.amount} exceeds mandate max debit cap ₹${sub.maxDebitAmount}`,
    });

    await createAndDispatchNotification({
      userId,
      type: 'AUTOPAY_LIMIT_EXCEEDED',
      category: NOTIFICATION_CATEGORIES.SUBSCRIPTION,
      title: `Debit Blocked Above Mandate Cap: ${sub.name}`,
      message: `Blocked ₹${sub.amount} debit for ${sub.name} because your max AutoPay cap is ₹${sub.maxDebitAmount}.`,
      relatedEntityId: sub._id,
      relatedEntityType: 'SUBSCRIPTION',
      actionUrl: '/autopay',
    });

    throw new ApiError(
      400,
      `Renewal amount ₹${sub.amount} exceeds AutoPay max debit limit ₹${sub.maxDebitAmount}.`,
      'MAX_DEBIT_EXCEEDED'
    );
  }

  try {
    const result = await withOptionalTransaction(async (session) => {
      const debit = await debitWalletWithLedger({
        userId,
        amount: sub.amount,
        type: TRANSACTION_TYPES.SUBSCRIPTION_RENEWAL,
        category: TRANSACTION_CATEGORIES.SUBSCRIPTION,
        description: `${sub.name} AutoPay Renewal (${sub.serviceProvider})`,
        recipientIdentifier: sub.simulatedProviderRef,
        recipientName: sub.serviceProvider,
        paymentMethod: 'SMARTPAY_AUTOPAY_MANDATE',
        metadata: {
          subscriptionId: sub._id,
          umn: sub.umn || sub.simulatedProviderRef,
          instructionMode: sub.instructionMode,
        },
        session,
      });

      const [payment] = await SubscriptionPayment.create(
        [
          {
            subscriptionId: sub._id,
            userId,
            transactionId: debit.transaction._id,
            amount: sub.amount,
            status: 'SUCCESS',
            billingCycleDate: new Date(),
          },
        ],
        { session }
      );

      sub.lastPaymentStatus = 'SUCCESS';
      sub.lastRenewalAt = new Date();
      sub.nextRenewalDate = computeNextRenewal(new Date(), sub.billingFrequency);
      sub.executionCount = (sub.executionCount || 0) + 1;
      sub.retryCount = 0;
      sub.awaitingManualApproval = false;
      sub.providerNotes = `AutoPay cycle #${sub.executionCount} debited ₹${sub.amount} via ${sub.fundingAccountLabel}.`;
      await sub.save({ session });

      return { subscription: sub, payment, transaction: debit.transaction };
    });

    await createAndDispatchNotification({
      userId,
      type: 'SUBSCRIPTION_RENEWAL_SUCCESS',
      category: NOTIFICATION_CATEGORIES.SUBSCRIPTION,
      title: `AutoPay Renewed: ${sub.name}`,
      message: `₹${sub.amount} was paid for ${sub.name}. You can keep active, update instructions, pause immediately, or cancel anytime.`,
      relatedEntityId: sub._id,
      relatedEntityType: 'SUBSCRIPTION',
      actionUrl: '/autopay',
    });

    return result;
  } catch (err) {
    sub.status = SUBSCRIPTION_STATUSES.PAYMENT_FAILED;
    sub.lastPaymentStatus = 'FAILED';
    sub.retryCount = (sub.retryCount || 0) + 1;
    sub.awaitingManualApproval = false;
    sub.providerNotes = `Payment failed (${err.message}).${
      sub.retryOnFailure && sub.retryCount < (sub.maxRetryAttempts || 2)
        ? ` Auto-retry ${sub.retryCount}/${sub.maxRetryAttempts || 2} permitted.`
        : ''
    }`;
    await sub.save();

    await SubscriptionPayment.create({
      subscriptionId: sub._id,
      userId,
      amount: sub.amount,
      status: 'FAILED',
      billingCycleDate: new Date(),
      failureReason: err.message,
    });

    await createAndDispatchNotification({
      userId,
      type: 'SUBSCRIPTION_RENEWAL_FAILED',
      category: NOTIFICATION_CATEGORIES.SUBSCRIPTION,
      title: `AutoPay Renewal Failed: ${sub.name}`,
      message: `AutoPay renewal of ₹${sub.amount} for ${sub.name} failed (${err.message}).`,
      relatedEntityId: sub._id,
      relatedEntityType: 'SUBSCRIPTION',
      actionUrl: '/autopay',
    });

    throw err;
  }
}

async function triggerSimulatedRenewal(
  userId,
  subscriptionId,
  { fromScheduler = false, transactionPin } = {}
) {
  const sub = await Subscription.findOne({ _id: subscriptionId, userId });
  if (!sub) throw new ApiError(404, 'Subscription not found.', 'SUBSCRIPTION_NOT_FOUND');
  if (sub.status !== SUBSCRIPTION_STATUSES.ACTIVE || sub.mandateStatus !== MANDATE_STATUSES.AUTHORIZED) {
    throw new ApiError(400, 'AutoPay renewal cannot run because subscription or mandate is not ACTIVE.', 'MANDATE_INACTIVE');
  }

  if (!fromScheduler) {
    await verifyUserTransactionPin({
      userId,
      pin: transactionPin,
      required: false,
      actionType: 'AUTOPAY_PAYMENT_PIN_FAILED',
      targetType: 'Subscription',
      targetId: sub._id,
    });
  }

  if (fromScheduler && sub.instructionMode === 'MANUAL_APPROVAL') {
    if (!sub.awaitingManualApproval) {
      sub.awaitingManualApproval = true;
      sub.providerNotes = 'Renewal due — awaiting your manual approval per AutoPay standing instruction.';
      await sub.save();

      const recentApprovalAlert = await Notification.findOne({
        userId,
        type: 'AUTOPAY_APPROVAL_REQUIRED',
        relatedEntityId: String(sub._id),
        createdAt: { $gte: new Date(Date.now() - 12 * 60 * 60 * 1000) },
      });

      if (!recentApprovalAlert) {
        await createAndDispatchNotification({
          userId,
          type: 'AUTOPAY_APPROVAL_REQUIRED',
          category: NOTIFICATION_CATEGORIES.SUBSCRIPTION,
          title: `Approval Required: ${sub.name}`,
          message: `Your standing rule requires manual approval before paying ₹${sub.amount} for ${sub.name}.`,
          relatedEntityId: sub._id,
          relatedEntityType: 'SUBSCRIPTION',
          actionUrl: '/autopay',
        });
      }
    }
    return { subscription: sub, awaitingApproval: true };
  }

  return executeSubscriptionDebit(sub);
}

async function approveManualRenewal(userId, subscriptionId, { transactionPin } = {}) {
  const sub = await Subscription.findOne({ _id: subscriptionId, userId });
  if (!sub) throw new ApiError(404, 'Subscription not found.', 'SUBSCRIPTION_NOT_FOUND');
  if (sub.status !== SUBSCRIPTION_STATUSES.ACTIVE || sub.mandateStatus !== MANDATE_STATUSES.AUTHORIZED) {
    throw new ApiError(400, 'AutoPay mandate is not active.', 'MANDATE_INACTIVE');
  }
  await verifyUserTransactionPin({
    userId,
    pin: transactionPin,
    required: false,
    actionType: 'AUTOPAY_PAYMENT_PIN_FAILED',
    targetType: 'Subscription',
    targetId: sub._id,
  });
  return executeSubscriptionDebit(sub);
}

async function processDueAutoPayInstructions(
  userId = null,
  { transactionPin, enforcePin = false } = {}
) {
  if (userId && enforcePin) {
    await verifyUserTransactionPin({
      userId,
      pin: transactionPin,
      required: false,
      actionType: 'AUTOPAY_BATCH_PIN_FAILED',
      targetType: 'Subscription',
    });
  }
  const now = new Date();
  const filter = {
    status: SUBSCRIPTION_STATUSES.ACTIVE,
    mandateStatus: MANDATE_STATUSES.AUTHORIZED,
    nextRenewalDate: { $lte: now },
    awaitingManualApproval: { $ne: true },
  };
  if (userId) filter.userId = userId;

  const dueMandates = await Subscription.find(filter).limit(50);
  const summary = {
    processedCount: dueMandates.length,
    executedCount: 0,
    awaitedApprovalCount: 0,
    failedCount: 0,
    results: [],
  };

  for (const sub of dueMandates) {
    try {
      const res = await triggerSimulatedRenewal(sub.userId, sub._id, { fromScheduler: true });
      if (res.awaitingApproval) {
        summary.awaitedApprovalCount += 1;
        summary.results.push({ subscriptionId: sub._id, name: sub.name, outcome: 'AWAITING_APPROVAL' });
      } else {
        summary.executedCount += 1;
        summary.results.push({ subscriptionId: sub._id, name: sub.name, outcome: 'PAID', amount: sub.amount });
      }
    } catch (err) {
      summary.failedCount += 1;
      summary.results.push({ subscriptionId: sub._id, name: sub.name, outcome: 'FAILED', reason: err.message });
    }
  }

  return summary;
}

module.exports = {
  listSubscriptionPlans,
  listUserSubscriptions,
  createSubscription,
  updateAutoPayInstructions,
  keepSubscriptionActive,
  requestPauseSubscription,
  confirmProviderPause,
  requestCancelSubscription,
  confirmProviderCancel,
  resumeSubscription,
  triggerSimulatedRenewal,
  approveManualRenewal,
  processDueAutoPayInstructions,
};
