const mongoose = require('mongoose');
const { NOTIFICATION_CATEGORIES } = require('../constants');

const notificationSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: { type: String, required: true, index: true },
    category: {
      type: String,
      enum: Object.values(NOTIFICATION_CATEGORIES),
      required: true,
      index: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    message: { type: String, required: true, trim: true, maxlength: 600 },
    relatedEntityId: { type: String, default: null },
    relatedEntityType: {
      type: String,
      enum: ['TRANSACTION', 'SUBSCRIPTION', 'BILL', 'RECHARGE', 'SECURITY', 'FRAUD_REPORT', 'REFUND', 'DISPUTE', 'SUPPORT_TICKET', 'MERCHANT', null],
      default: null,
    },
    actionUrl: { type: String, default: '' },
    isRead: { type: Boolean, default: false, index: true },
    isArchived: { type: Boolean, default: false, index: true },
    isCriticalSecurity: { type: Boolean, default: false },
    deliveryChannels: {
      inApp: { type: Boolean, default: true },
      realtime: { type: Boolean, default: true },
      email: { type: Boolean, default: false },
      browserPush: { type: Boolean, default: false },
      sms: { type: Boolean, default: false },
    },
    deliveryStatus: {
      inApp: { type: String, enum: ['DELIVERED', 'PENDING', 'FAILED', 'SKIPPED'], default: 'DELIVERED' },
      realtime: { type: String, enum: ['DELIVERED', 'PENDING', 'FAILED', 'SKIPPED'], default: 'PENDING' },
      email: { type: String, enum: ['DELIVERED', 'PENDING', 'FAILED', 'SKIPPED'], default: 'SKIPPED' },
      browserPush: { type: String, enum: ['DELIVERED', 'PENDING', 'FAILED', 'SKIPPED'], default: 'SKIPPED' },
      sms: { type: String, enum: ['DELIVERED', 'PENDING', 'FAILED', 'SKIPPED'], default: 'SKIPPED' },
    },
    retryCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

notificationSchema.index({ userId: 1, isArchived: 1, isRead: 1, createdAt: -1 });

const notificationPreferenceSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
    promotional: { type: Boolean, default: false },
    billReminders: { type: Boolean, default: true },
    emailAlerts: { type: Boolean, default: true },
    browserPush: { type: Boolean, default: true },
    transactionAlerts: { type: Boolean, default: true },
    // Critical security notifications are always enabled and cannot be disabled
    criticalSecurityAlerts: { type: Boolean, default: true, immutable: true },
  },
  { timestamps: true }
);

const notificationTemplateSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, uppercase: true, trim: true },
    category: { type: String, enum: Object.values(NOTIFICATION_CATEGORIES), required: true },
    titleTemplate: { type: String, required: true },
    bodyTemplate: { type: String, required: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

module.exports = {
  Notification: mongoose.model('Notification', notificationSchema),
  NotificationPreference: mongoose.model('NotificationPreference', notificationPreferenceSchema),
  NotificationTemplate: mongoose.model('NotificationTemplate', notificationTemplateSchema),
};
