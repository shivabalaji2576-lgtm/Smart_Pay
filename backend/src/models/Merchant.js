const mongoose = require('mongoose');
const { MERCHANT_VERIFICATION_STATUSES } = require('../constants');

const merchantSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
    businessName: { type: String, required: true, trim: true, maxlength: 120 },
    category: { type: String, required: true, trim: true, default: 'RETAIL' },
    merchantCode: { type: String, required: true, unique: true, index: true },
    smartPayId: { type: String, required: true, unique: true, lowercase: true, index: true },
    qrDestinationId: { type: String, required: true, unique: true, index: true },
    verificationStatus: {
      type: String,
      enum: Object.values(MERCHANT_VERIFICATION_STATUSES),
      default: MERCHANT_VERIFICATION_STATUSES.PENDING,
      index: true,
    },
    registrationNumber: { type: String, trim: true, default: '' },
    address: { type: String, trim: true, default: '' },
    website: { type: String, trim: true, default: '' },
    totalSimulatedSales: { type: Number, default: 0 },
    totalTransactionsCount: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

const merchantVerificationSchema = new mongoose.Schema(
  {
    merchantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Merchant', required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    businessRegDocRef: { type: String, required: true, trim: true },
    taxId: { type: String, trim: true, default: '' },
    notes: { type: String, trim: true, default: '' },
    status: {
      type: String,
      enum: Object.values(MERCHANT_VERIFICATION_STATUSES),
      default: MERCHANT_VERIFICATION_STATUSES.PENDING,
    },
    reviewerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewNotes: { type: String, default: '' },
    reviewedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = {
  Merchant: mongoose.model('Merchant', merchantSchema),
  MerchantVerification: mongoose.model('MerchantVerification', merchantVerificationSchema),
};
