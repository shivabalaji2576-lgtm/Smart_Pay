const { retryFailedDeliveries } = require('../services/notificationService');
const { BillPayment } = require('../models/RechargeAndBill');
const { Subscription } = require('../models/Subscription');
const { Notification } = require('../models/Notification');
const { NOTIFICATION_CATEGORIES, SUBSCRIPTION_STATUSES } = require('../constants');
const { createAndDispatchNotification } = require('../services/notificationService');
const { logger } = require('../config/logger');

let intervalHandle = null;

async function runPeriodicMaintenance() {
  try {
    await retryFailedDeliveries();

    const soon = new Date(Date.now() + 3 * 86400000);
    const now = new Date();

    // Upcoming bill reminders (avoid duplicate reminders within 24h)
    const dueBills = await BillPayment.find({
      status: 'DUE',
      dueDate: { $gte: now, $lte: soon },
    }).limit(20);

    for (const bill of dueBills) {
      const recent = await Notification.findOne({
        userId: bill.userId,
        type: 'BILL_DUE_REMINDER',
        relatedEntityId: String(bill._id),
        createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      });
      if (!recent) {
        await createAndDispatchNotification({
          userId: bill.userId,
          type: 'BILL_DUE_REMINDER',
          category: NOTIFICATION_CATEGORIES.RECHARGE_BILL,
          title: `Upcoming Bill Due: ${bill.providerName}`,
          message: `Your simulated bill of ₹${bill.amount} (${bill.consumerNumber}) is due by ${new Date(
            bill.dueDate
          ).toLocaleDateString('en-IN')}.`,
          relatedEntityId: bill._id,
          relatedEntityType: 'BILL',
          actionUrl: '/recharge-bills',
        });
      }
    }

    // Upcoming subscription renewal reminders
    const upcomingSubs = await Subscription.find({
      status: SUBSCRIPTION_STATUSES.ACTIVE,
      nextRenewalDate: { $gte: now, $lte: soon },
    }).limit(20);

    for (const sub of upcomingSubs) {
      const recent = await Notification.findOne({
        userId: sub.userId,
        type: 'SUBSCRIPTION_RENEWAL_UPCOMING',
        relatedEntityId: String(sub._id),
        createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      });
      if (!recent) {
        await createAndDispatchNotification({
          userId: sub.userId,
          type: 'SUBSCRIPTION_RENEWAL_UPCOMING',
          category: NOTIFICATION_CATEGORIES.SUBSCRIPTION,
          title: `Upcoming Renewal: ${sub.name}`,
          message: `${sub.name} (₹${sub.amount}) is scheduled to renew on ${new Date(
            sub.nextRenewalDate
          ).toLocaleDateString('en-IN')}.`,
          relatedEntityId: sub._id,
          relatedEntityType: 'SUBSCRIPTION',
          actionUrl: '/autopay',
        });
      }
    }
  } catch (err) {
    logger.warn('Background scheduler tick warning', { error: err.message });
  }
}

function startScheduler() {
  if (intervalHandle) return;
  intervalHandle = setInterval(runPeriodicMaintenance, 5 * 60 * 1000);
  intervalHandle.unref();
}

function stopScheduler() {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
}

module.exports = { startScheduler, stopScheduler, runPeriodicMaintenance };
