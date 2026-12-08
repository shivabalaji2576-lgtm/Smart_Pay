const mongoose = require('mongoose');
const { SUBSCRIPTION_STATUSES, MANDATE_STATUSES } = require('../constants');

const subscriptionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    merchantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Merchant', default: null },
    planCode: { type: String, trim: true, default: '' },
    planTierLabel: { type: String, trim: true, default: '' },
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
    linkedBankAccountId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'LinkedBankAccount',
      default: null,
    },
    fundingAccountLabel: { type: String, trim: true, default: 'SmartPay Balance' },
    instructionMode: {
      type: String,
      enum: ['AUTO_EXECUTE', 'NOTIFY_BEFORE_DEBIT', 'MANUAL_APPROVAL'],
      default: 'AUTO_EXECUTE',
    },
    postValidityAction: {
      type: String,
      enum: ['CONTINUE_AUTOPAY', 'PAUSE_AUTOPAY', 'STOP_AFTER_VALIDITY'],
      default: 'CONTINUE_AUTOPAY',
    },
    pausedUntil: { type: Date, default: null },
    pauseExtensionCount: { type: Number, min: 0, default: 0 },
    maxDebitAmount: { type: Number, min: 1, default: null },
    notifyBeforeDays: { type: Number, min: 0, max: 14, default: 2 },
    retryOnFailure: { type: Boolean, default: true },
    maxRetryAttempts: { type: Number, min: 0, max: 3, default: 2 },
    retryCount: { type: Number, min: 0, default: 0 },
    validUntil: { type: Date, default: null },
    instructionNote: { type: String, trim: true, maxlength: 300, default: '' },
    executionCount: { type: Number, min: 0, default: 0 },
    awaitingManualApproval: { type: Boolean, default: false },
    umn: { type: String, trim: true, default: '' },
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
      enum: [
        'NONE',
        'KEEP_ACTIVE',
        'CONTINUE_AUTOPAY',
        'PAUSE_REQUESTED',
        'PAUSE_AUTOPAY',
        'STOP_AFTER_VALIDITY',
        'CANCEL_REQUESTED',
      ],
      default: 'NONE',
    },
  },
  { timestamps: true }
);

module.exports = {
  Subscription: mongoose.model('Subscription', subscriptionSchema),
  SubscriptionPayment: mongoose.model('SubscriptionPayment', subscriptionPaymentSchema),
};
