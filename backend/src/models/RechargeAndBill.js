const mongoose = require('mongoose');
const { BILL_CATEGORIES } = require('../constants');

const serviceProviderSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    category: { type: String, enum: Object.values(BILL_CATEGORIES), required: true, index: true },
    isActive: { type: Boolean, default: true },
    isSimulated: { type: Boolean, default: true },
    description: { type: String, default: '' },
    sampleCustomerFormat: { type: String, default: '' },
  },
  { timestamps: true }
);

const rechargePlanSchema = new mongoose.Schema(
  {
    providerCode: { type: String, required: true, uppercase: true, index: true },
    category: {
      type: String,
      enum: [BILL_CATEGORIES.MOBILE_PREPAID, BILL_CATEGORIES.DTH, BILL_CATEGORIES.FASTAG],
      required: true,
      index: true,
    },
    planCode: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    amount: { type: Number, required: true, min: 1 },
    validityDays: { type: Number, default: 28 },
    dataAllowance: { type: String, default: 'N/A' },
    voiceBenefits: { type: String, default: 'Unlimited Calls' },
    smsBenefits: { type: String, default: '100 SMS/day' },
    isPopular: { type: Boolean, default: false },
    description: { type: String, default: '' },
  },
  { timestamps: true }
);

const savedBillerSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    category: { type: String, enum: Object.values(BILL_CATEGORIES), required: true },
    providerCode: { type: String, required: true, uppercase: true },
    providerName: { type: String, required: true },
    customerNumber: { type: String, required: true, trim: true },
    nickname: { type: String, trim: true, default: '' },
    isFavorite: { type: Boolean, default: false },
    lastUsedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

savedBillerSchema.index({ userId: 1, category: 1, providerCode: 1, customerNumber: 1 }, { unique: true });

const rechargeTransactionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    transactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction', required: true },
    category: { type: String, enum: Object.values(BILL_CATEGORIES), required: true },
    providerCode: { type: String, required: true },
    providerName: { type: String, required: true },
    customerNumber: { type: String, required: true },
    planId: { type: mongoose.Schema.Types.ObjectId, ref: 'RechargePlan', default: null },
    planSummary: { type: String, default: '' },
    amount: { type: Number, required: true, min: 1 },
    status: { type: String, enum: ['SUCCESS', 'FAILED', 'PENDING', 'REFUNDED'], required: true },
    failureReason: { type: String, default: '' },
    isSimulated: { type: Boolean, default: true },
  },
  { timestamps: true }
);

const billPaymentSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    transactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction', default: null },
    category: { type: String, enum: Object.values(BILL_CATEGORIES), required: true, index: true },
    providerCode: { type: String, required: true },
    providerName: { type: String, required: true },
    consumerNumber: { type: String, required: true },
    billNumber: { type: String, required: true },
    amount: { type: Number, required: true, min: 1 },
    dueDate: { type: Date, required: true },
    status: { type: String, enum: ['DUE', 'PAID', 'FAILED', 'OVERDUE', 'REFUNDED'], default: 'DUE' },
    billDetails: { type: mongoose.Schema.Types.Mixed, default: {} },
    paidAt: { type: Date, default: null },
    isSimulated: { type: Boolean, default: true },
  },
  { timestamps: true }
);

billPaymentSchema.index({ userId: 1, status: 1, dueDate: 1 });

module.exports = {
  ServiceProvider: mongoose.model('ServiceProvider', serviceProviderSchema),
  RechargePlan: mongoose.model('RechargePlan', rechargePlanSchema),
  SavedBiller: mongoose.model('SavedBiller', savedBillerSchema),
  RechargeTransaction: mongoose.model('RechargeTransaction', rechargeTransactionSchema),
  BillPayment: mongoose.model('BillPayment', billPaymentSchema),
};
