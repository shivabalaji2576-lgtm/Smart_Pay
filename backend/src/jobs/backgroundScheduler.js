const { retryFailedDeliveries } = require('../services/notificationService');
const { BillPayment } = require('../models/RechargeAndBill');
const { Subscription } = require('../models/Subscription');
const { Notification } = require('../models/Notification');
const { NOTIFICATION_CATEGORIES, SUBSCRIPTION_STATUSES, MANDATE_STATUSES } = require('../constants');
const { createAndDispatchNotification } = require('../services/notificationService');
const { processDueAutoPayInstructions } = require('../services/subscriptionService');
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

    // Upcoming subscription pre-debit reminders honoring notifyBeforeDays
    const upcomingSubs = await Subscription.find({
      status: SUBSCRIPTION_STATUSES.ACTIVE,
      mandateStatus: MANDATE_STATUSES.AUTHORIZED,
      nextRenewalDate: { $gt: now, $lte: new Date(Date.now() + 14 * 86400000) },
    }).limit(30);

    for (const sub of upcomingSubs) {
      const notifyDays = Number.isFinite(sub.notifyBeforeDays) ? sub.notifyBeforeDays : 2;
      if (notifyDays <= 0) continue;
      const reminderWindowEnd = new Date(Date.now() + notifyDays * 86400000);
      if (sub.nextRenewalDate > reminderWindowEnd) continue;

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
          title: `Pre-Debit AutoPay Alert: ${sub.name}`,
          message: `${sub.name} (₹${sub.amount}) will run via ${sub.instructionMode.replace(/_/g, ' ').toLowerCase()} on ${new Date(
            sub.nextRenewalDate
          ).toLocaleDateString('en-IN')}.`,
          relatedEntityId: sub._id,
          relatedEntityType: 'SUBSCRIPTION',
          actionUrl: '/autopay',
        });
      }
    }

    // Execute due AutoPay standing instructions
    await processDueAutoPayInstructions();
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
