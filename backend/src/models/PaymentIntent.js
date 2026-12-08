const mongoose = require('mongoose');
const { TRANSACTION_CATEGORIES, RISK_LEVELS, TRUST_OPTIONS } = require('../constants');

const WORKFLOW_STATES = [
  'DRAFT',
  'REVIEWED',
  'QR_SCANNED',
  'PAYMENT_INTENT_CREATED',
  'PAYMENT_DETAILS_REVIEWED',
  'PIN_VERIFIED',
  'TRUST_REVIEWED',
  'READY_TO_PAY',
  'READY_TO_CONFIRM',
  'PROCESSING',
  'SUCCESS',
  'FAILED',
  'PENDING',
  'CANCELLED',
  'BLOCKED',
];

const paymentIntentSchema = new mongoose.Schema(
  {
    intentRef: { type: String, required: true, unique: true, index: true },
    flowType: {
      type: String,
      enum: ['DIRECT', 'QR_PAYMENT'],
      default: 'DIRECT',
      index: true,
    },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    recipientUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    recipientType: {
      type: String,
      enum: ['SMARTPAY_USER', 'EXTERNAL_CUSTOMER'],
      default: 'SMARTPAY_USER',
    },
    recipientIdentifier: { type: String, required: true, lowercase: true, trim: true },
    recipientName: { type: String, required: true, trim: true },
    amount: { type: Number, required: true, min: 0 },
    feeAmount: { type: Number, default: 0, min: 0 },
    totalPayable: { type: Number, required: true, min: 0 },
    walletBalanceSnapshot: { type: Number, default: 0 },
    category: {
      type: String,
      enum: Object.values(TRANSACTION_CATEGORIES),
      default: TRANSACTION_CATEGORIES.TRANSFER,
    },
    description: { type: String, trim: true, maxlength: 250, default: '' },
    simulateFailure: { type: Boolean, default: false },
    paymentRequestId: { type: String, default: null },
    qrToken: { type: String, trim: true, default: null },
    qrMetadata: { type: mongoose.Schema.Types.Mixed, default: null },

    // Ephemeral checkout-session context for mobile contact-based recipient verification (no address book persisted)
    deviceType: {
      type: String,
      enum: ['MOBILE', 'DESKTOP', 'LEGACY'],
      default: 'LEGACY',
    },
    selectedFromContacts: { type: Boolean, default: false },
    contactMatchVerified: { type: Boolean, default: false },
    contactPhoneDigest: { type: String, default: null },
    matchedTargetDigest: { type: String, default: null },
    trustDecisionReason: { type: String, default: '' },

    workflowStatus: {
      type: String,
      enum: WORKFLOW_STATES,
      default: 'DRAFT',
      index: true,
    },
    reviewedAt: { type: Date, default: null },
    pinVerifiedAt: { type: Date, default: null },

    requiresTrustVerification: { type: Boolean, default: false },
    isUnknownRecipient: { type: Boolean, default: false },
    mandatoryBlocked: { type: Boolean, default: false },
    riskAssessmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'RecipientRiskAssessment',
      default: null,
    },
    riskLevel: {
      type: String,
      enum: [...Object.values(RISK_LEVELS), null],
      default: null,
    },
    riskScore: { type: Number, default: null },
    riskExplanation: { type: String, default: '' },
    riskIndicators: [{ type: String }],
    userTrustSelection: {
      type: String,
      enum: [...Object.values(TRUST_OPTIONS), null],
      default: null,
    },
    cautionAcknowledged: { type: Boolean, default: false },
    trustVerifiedAt: { type: Date, default: null },

    // Short-lived, single-use authorization challenge bound to intent, user, recipient, amount, review & expiry
    authChallengeHash: { type: String, default: null },
    challengeBindingHash: { type: String, default: null },
    challengeExpiresAt: { type: Date, default: null },
    transactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction', default: null },
    failureReason: { type: String, default: '' },

    stateHistory: [
      {
        state: { type: String, required: true },
        at: { type: Date, default: Date.now },
        note: { type: String, default: '' },
      },
    ],

    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

paymentIntentSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('PaymentIntent', paymentIntentSchema);
