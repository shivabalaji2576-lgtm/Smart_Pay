const { Notification, NotificationPreference } = require('../models/Notification');
const User = require('../models/User');
const { NOTIFICATION_CATEGORIES } = require('../constants');
const { emitToUser } = require('../sockets/socketManager');
const { sendEmail } = require('../integrations/emailService');
const { logger } = require('../config/logger');

async function getOrCreatePreferences(userId) {
  let prefs = await NotificationPreference.findOne({ userId });
  if (!prefs) {
    prefs = await NotificationPreference.create({ userId });
  }
  return prefs;
}

function shouldSendByPreference(category, isCriticalSecurity, prefs) {
  if (isCriticalSecurity || category === NOTIFICATION_CATEGORIES.SECURITY) {
    return true;
  }
  if (category === NOTIFICATION_CATEGORIES.PROMOTIONAL && !prefs.promotional) {
    return false;
  }
  if (category === NOTIFICATION_CATEGORIES.PAYMENT && !prefs.transactionAlerts) {
    return false;
  }
  return true;
}

async function createAndDispatchNotification({
  userId,
  type,
  category,
  title,
  message,
  relatedEntityId = null,
  relatedEntityType = null,
  actionUrl = '/notifications',
  isCriticalSecurity = false,
  sendEmailAlert = false,
}) {
  try {
    const prefs = await getOrCreatePreferences(userId);
    const allowedInApp = shouldSendByPreference(category, isCriticalSecurity, prefs);
    if (!allowedInApp) {
      return null;
    }

    const wantEmail =
      (isCriticalSecurity || sendEmailAlert) && (isCriticalSecurity || prefs.emailAlerts);

    const notification = await Notification.create({
      userId,
      type,
      category,
      title,
      message,
      relatedEntityId: relatedEntityId ? String(relatedEntityId) : null,
      relatedEntityType,
      actionUrl,
      isCriticalSecurity,
      deliveryChannels: {
        inApp: true,
        realtime: true,
        email: wantEmail,
        browserPush: prefs.browserPush,
        sms: false,
      },
      deliveryStatus: {
        inApp: 'DELIVERED',
        realtime: 'PENDING',
        email: wantEmail ? 'PENDING' : 'SKIPPED',
        browserPush: prefs.browserPush ? 'DELIVERED' : 'SKIPPED',
        sms: 'SKIPPED',
      },
    });

    // Dispatch real-time Socket.IO event exclusively to the user's private room
    const emitted = emitToUser(userId, 'notification:new', {
      notification: notification.toObject(),
    });
    notification.deliveryStatus.realtime = emitted ? 'DELIVERED' : 'PENDING';

    if (wantEmail) {
      try {
        const user = await User.findById(userId).select('email fullName');
        if (user && user.email) {
          await sendEmail({
            to: user.email,
            subject: `[SmartPay] ${title}`,
            text: `Hello ${user.fullName},\n\n${message}\n\nNote: SmartPay never asks for passwords, OTPs, or PINs via email.`,
          });
          notification.deliveryStatus.email = 'DELIVERED';
        }
      } catch (emailErr) {
        notification.deliveryStatus.email = 'FAILED';
        notification.retryCount += 1;
        logger.warn('Email notification delivery failed; queued for retry', {
          notificationId: notification._id,
          error: emailErr.message,
        });
      }
    }

    await notification.save();
    return notification;
  } catch (err) {
    logger.error('Failed to create notification', { userId, type, error: err.message });
    return null;
  }
}

async function retryFailedDeliveries() {
  const failed = await Notification.find({
    'deliveryStatus.email': 'FAILED',
    retryCount: { $lt: 3 },
  }).limit(20);

  for (const notif of failed) {
    try {
      const user = await User.findById(notif.userId).select('email fullName');
      if (user?.email) {
        await sendEmail({
          to: user.email,
          subject: `[SmartPay] ${notif.title}`,
          text: notif.message,
        });
        notif.deliveryStatus.email = 'DELIVERED';
      }
    } catch {
      notif.retryCount += 1;
    }
    await notif.save();
  }
}

module.exports = {
  getOrCreatePreferences,
  createAndDispatchNotification,
  retryFailedDeliveries,
};
