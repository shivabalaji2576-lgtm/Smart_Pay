const mongoose = require('mongoose');
const { SUBSCRIPTION_STATUSES, MANDATE_STATUSES } = require('../constants');

const subscriptionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    merchantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Merchant', default: null },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    serviceProvider: { type: String, required: true, trim: true, maxlength: 120 },
    category: { type: String, default: 'STREAMING', trim: true },
    amount: { type: Number, required: true, min: 1 },
    billingFrequency: {
      type: String,
      enum: ['WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY'],
      default: 'MONTHLY',
    },
    nextRenewalDate: { type: Date, required: true, index: true },
    paymentMethod: { type: String, default: 'SMARTPAY_AUTOPAY_MANDATE' },
    status: {
      type: String,
      enum: Object.values(SUBSCRIPTION_STATUSES),
      default: SUBSCRIPTION_STATUSES.ACTIVE,
      index: true,
    },
    mandateStatus: {
      type: String,
      enum: Object.values(MANDATE_STATUSES),
      default: MANDATE_STATUSES.AUTHORIZED,
    },
    simulatedProviderRef: { type: String, required: true },
    pauseRequestedAt: { type: Date, default: null },
    pauseConfirmedAt: { type: Date, default: null },
    cancelRequestedAt: { type: Date, default: null },
    cancelConfirmedAt: { type: Date, default: null },
    lastPaymentStatus: { type: String, default: 'SUCCESS' },
    lastRenewalAt: { type: Date, default: null },
    providerNotes: { type: String, default: '' },
  },
  { timestamps: true }
);

subscriptionSchema.index({ userId: 1, status: 1 });

const subscriptionPaymentSchema = new mongoose.Schema(
  {
    subscriptionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subscription', required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    transactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction', default: null },
    amount: { type: Number, required: true, min: 0 },
    status: { type: String, enum: ['SUCCESS', 'FAILED', 'PENDING'], required: true },
    billingCycleDate: { type: Date, required: true },
    failureReason: { type: String, default: '' },
    userDecision: {
      type: String,
      enum: ['NONE', 'KEEP_ACTIVE', 'PAUSE_REQUESTED', 'CANCEL_REQUESTED'],
      default: 'NONE',
    },
  },
  { timestamps: true }
);

module.exports = {
  Subscription: mongoose.model('Subscription', subscriptionSchema),
  SubscriptionPayment: mongoose.model('SubscriptionPayment', subscriptionPaymentSchema),
};
