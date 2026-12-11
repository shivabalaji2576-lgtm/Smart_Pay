const { Notification } = require('../models/Notification');
const { getOrCreatePreferences } = require('../services/notificationService');
const ApiError = require('../utils/ApiError');
const { parsePagination } = require('../utils/helpers');

async function listNotifications(req, res) {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {
    userId: req.user._id,
    isArchived: req.query.archived === 'true',
  };

  if (req.query.category) filter.category = req.query.category;
  if (req.query.isRead === 'true') filter.isRead = true;
  if (req.query.isRead === 'false') filter.isRead = false;
  if (req.query.search) {
    const q = String(req.query.search).trim();
    filter.$or = [
      { title: { $regex: q, $options: 'i' } },
      { message: { $regex: q, $options: 'i' } },
    ];
  }

  const [notifications, total, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Notification.countDocuments(filter),
    Notification.countDocuments({ userId: req.user._id, isRead: false, isArchived: false }),
  ]);

  res.json({
    success: true,
    data: {
      notifications,
      unreadCount,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
    },
  });
}

async function markAsRead(req, res) {
  const notif = await Notification.findOneAndUpdate(
    { _id: req.params.id, userId: req.user._id },
    { isRead: true },
    { returnDocument: 'after' }
  );
  if (!notif) throw new ApiError(404, 'Notification not found.', 'NOTIFICATION_NOT_FOUND');
  const unreadCount = await Notification.countDocuments({
    userId: req.user._id,
    isRead: false,
    isArchived: false,
  });
  res.json({ success: true, data: { notification: notif, unreadCount } });
}

async function markAllAsRead(req, res) {
  await Notification.updateMany({ userId: req.user._id, isRead: false }, { isRead: true });
  res.json({ success: true, message: 'All notifications marked as read.', data: { unreadCount: 0 } });
}

async function archiveNotification(req, res) {
  const notif = await Notification.findOneAndUpdate(
    { _id: req.params.id, userId: req.user._id },
    { isArchived: true, isRead: true },
    { returnDocument: 'after' }
  );
  if (!notif) throw new ApiError(404, 'Notification not found.', 'NOTIFICATION_NOT_FOUND');
  res.json({ success: true, data: { notification: notif } });
}

async function deleteNotification(req, res) {
  const deleted = await Notification.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
  if (!deleted) throw new ApiError(404, 'Notification not found.', 'NOTIFICATION_NOT_FOUND');
  res.json({ success: true, message: 'Notification deleted.' });
}

async function getPreferences(req, res) {
  const preferences = await getOrCreatePreferences(req.user._id);
  res.json({ success: true, data: { preferences } });
}

async function updatePreferences(req, res) {
  const prefs = await getOrCreatePreferences(req.user._id);
  const { promotional, billReminders, emailAlerts, browserPush, transactionAlerts } = req.body || {};

  if (typeof promotional === 'boolean') prefs.promotional = promotional;
  if (typeof billReminders === 'boolean') prefs.billReminders = billReminders;
  if (typeof emailAlerts === 'boolean') prefs.emailAlerts = emailAlerts;
  if (typeof browserPush === 'boolean') prefs.browserPush = browserPush;
  if (typeof transactionAlerts === 'boolean') prefs.transactionAlerts = transactionAlerts;

  // Critical security notifications cannot be disabled
  await prefs.save();
  res.json({
    success: true,
    message: 'Notification preferences updated. Critical security alerts remain active.',
    data: { preferences: prefs },
  });
}

module.exports = {
  listNotifications,
  markAsRead,
  markAllAsRead,
  archiveNotification,
  deleteNotification,
  getPreferences,
  updatePreferences,
};
