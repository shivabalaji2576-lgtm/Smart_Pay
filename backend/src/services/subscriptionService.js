const { Subscription, SubscriptionPayment } = require('../models/Subscription');
const { withOptionalTransaction } = require('../config/db');
const {
  SUBSCRIPTION_STATUSES,
  MANDATE_STATUSES,
  TRANSACTION_TYPES,
  TRANSACTION_CATEGORIES,
  NOTIFICATION_CATEGORIES,
} = require('../constants');
const ApiError = require('../utils/ApiError');
const { generateReference } = require('../utils/helpers');
const { debitWalletWithLedger } = require('./walletService');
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

async function listUserSubscriptions(userId) {
  const subscriptions = await Subscription.find({ userId }).sort({ nextRenewalDate: 1 });
  const payments = await SubscriptionPayment.find({ userId }).sort({ createdAt: -1 }).limit(30);
  return { subscriptions, payments };
}

async function createSubscription(userId, payload) {
  const sub = await Subscription.create({
    userId,
    name: payload.name,
    serviceProvider: payload.serviceProvider,
    category: payload.category || 'SUBSCRIPTION',
    amount: payload.amount,
    billingFrequency: payload.billingFrequency || 'MONTHLY',
    nextRenewalDate: payload.nextRenewalDate ? new Date(payload.nextRenewalDate) : computeNextRenewal(new Date(), payload.billingFrequency || 'MONTHLY'),
    status: SUBSCRIPTION_STATUSES.ACTIVE,
    mandateStatus: MANDATE_STATUSES.AUTHORIZED,
    simulatedProviderRef: generateReference('SIM-SUB'),
  });

  await createAndDispatchNotification({
    userId,
    type: 'SUBSCRIPTION_CREATED',
    category: NOTIFICATION_CATEGORIES.SUBSCRIPTION,
    title: 'Smart AutoPay Mandate Created',
    message: `AutoPay mandate authorized for ${sub.name} (₹${sub.amount}/${sub.billingFrequency.toLowerCase()}).`,
    relatedEntityId: sub._id,
    relatedEntityType: 'SUBSCRIPTION',
    actionUrl: '/autopay',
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

async function triggerSimulatedRenewal(userId, subscriptionId) {
  const sub = await Subscription.findOne({ _id: subscriptionId, userId });
  if (!sub) throw new ApiError(404, 'Subscription not found.', 'SUBSCRIPTION_NOT_FOUND');
  if (sub.status !== SUBSCRIPTION_STATUSES.ACTIVE || sub.mandateStatus !== MANDATE_STATUSES.AUTHORIZED) {
    throw new ApiError(400, 'AutoPay renewal cannot run because subscription or mandate is not ACTIVE.', 'MANDATE_INACTIVE');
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
        metadata: { subscriptionId: sub._id },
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
      await sub.save({ session });

      return { subscription: sub, payment, transaction: debit.transaction };
    });

    await createAndDispatchNotification({
      userId,
      type: 'SUBSCRIPTION_RENEWAL_SUCCESS',
      category: NOTIFICATION_CATEGORIES.SUBSCRIPTION,
      title: `AutoPay Renewed: ${sub.name}`,
      message: `₹${sub.amount} was paid for ${sub.name}. You can keep active, pause immediately, or cancel anytime.`,
      relatedEntityId: sub._id,
      relatedEntityType: 'SUBSCRIPTION',
      actionUrl: '/autopay',
    });

    return result;
  } catch (err) {
    sub.status = SUBSCRIPTION_STATUSES.PAYMENT_FAILED;
    sub.lastPaymentStatus = 'FAILED';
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

module.exports = {
  listUserSubscriptions,
  createSubscription,
  keepSubscriptionActive,
  requestPauseSubscription,
  confirmProviderPause,
  requestCancelSubscription,
  confirmProviderCancel,
  resumeSubscription,
  triggerSimulatedRenewal,
};
