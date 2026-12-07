const mongoose = require('mongoose');
const {
  RISK_LEVELS,
  TRUST_OPTIONS,
  FRAUD_REPORT_STATUSES,
  QR_STATUSES,
} = require('../constants');

const fraudReportSchema = new mongoose.Schema(
  {
    reportRef: { type: String, required: true, unique: true },
    reporterUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    targetUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    targetIdentifier: { type: String, required: true, lowercase: true, trim: true, index: true },
    category: {
      type: String,
      enum: ['SCAM_IMPERSONATION', 'FAKE_MERCHANT_QR', 'PHISHING_REQUEST', 'NON_DELIVERY', 'SUSPICIOUS_ACTIVITY', 'OTHER'],
      required: true,
    },
    description: { type: String, required: true, trim: true, maxlength: 1000 },
    evidenceUrl: { type: String, default: '' },
    evidenceNote: { type: String, default: '' },
    status: {
      type: String,
      enum: Object.values(FRAUD_REPORT_STATUSES),
      default: FRAUD_REPORT_STATUSES.SUBMITTED,
      index: true,
    },
    moderatorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    moderatorNotes: { type: String, default: '' },
    appealReason: { type: String, default: '' },
    appealSubmittedAt: { type: Date, default: null },
    resolvedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

const recipientRiskAssessmentSchema = new mongoose.Schema(
  {
    requesterUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    targetUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    targetIdentifier: { type: String, required: true, lowercase: true, trim: true, index: true },
    isSavedBeneficiary: { type: Boolean, default: false },
    riskLevel: {
      type: String,
      enum: Object.values(RISK_LEVELS),
      required: true,
    },
    riskScore: { type: Number, required: true, min: 0, max: 100 },
    indicators: [{ type: String }],
    explanation: { type: String, required: true },
    userTrustSelection: {
      type: String,
      enum: [...Object.values(TRUST_OPTIONS), null],
      default: null,
    },
    mandatoryBlocked: { type: Boolean, default: false },
  },
  { timestamps: true }
);

const knownRiskIdentifierSchema = new mongoose.Schema(
  {
    identifier: { type: String, required: true, unique: true, lowercase: true, trim: true },
    riskLevel: { type: String, enum: Object.values(RISK_LEVELS), default: RISK_LEVELS.HIGH_RISK },
    reason: { type: String, required: true },
    reportCount: { type: Number, default: 1 },
    isBlocked: { type: Boolean, default: false },
    source: { type: String, default: 'SIMULATED_FRAUD_INTEL' },
  },
  { timestamps: true }
);

const qrVerificationLogSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    rawPayload: { type: String, required: true, maxlength: 1000 },
    decodedDestination: { type: String, default: '' },
    claimedMerchantName: { type: String, default: '' },
    merchantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Merchant', default: null },
    status: {
      type: String,
      enum: Object.values(QR_STATUSES),
      required: true,
    },
    warnings: [{ type: String }],
    amount: { type: Number, default: null },
    scanMethod: { type: String, enum: ['CAMERA', 'IMAGE_UPLOAD', 'MANUAL_PAYLOAD'], default: 'MANUAL_PAYLOAD' },
  },
  { timestamps: true }
);

const generatedQrSchema = new mongoose.Schema(
  {
    qrToken: { type: String, required: true, unique: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    destination: { type: String, required: true, lowercase: true, trim: true },
    recipientName: { type: String, default: '' },
    amount: { type: Number, default: null },
    note: { type: String, default: '' },
    status: {
      type: String,
      enum: ['ACTIVE', 'INVALIDATED', 'EXPIRED'],
      default: 'ACTIVE',
      index: true,
    },
    paidTransactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction', default: null },
    paidByUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    usedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = {
  FraudReport: mongoose.model('FraudReport', fraudReportSchema),
  RecipientRiskAssessment: mongoose.model('RecipientRiskAssessment', recipientRiskAssessmentSchema),
  KnownRiskIdentifier: mongoose.model('KnownRiskIdentifier', knownRiskIdentifierSchema),
  QrVerificationLog: mongoose.model('QrVerificationLog', qrVerificationLogSchema),
  GeneratedQr: mongoose.model('GeneratedQr', generatedQrSchema),
};
