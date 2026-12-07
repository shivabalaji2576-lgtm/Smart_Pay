const mongoose = require('mongoose');
const {
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES,
  TRANSACTION_CATEGORIES,
} = require('../constants');

const transactionSchema = new mongoose.Schema(
  {
    referenceId: { type: String, required: true, unique: true },
    transferId: { type: String, trim: true, index: true },
    idempotencyKey: { type: String },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    counterpartyUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    type: {
      type: String,
      enum: Object.values(TRANSACTION_TYPES),
      required: true,
      index: true,
    },
    category: {
      type: String,
      enum: Object.values(TRANSACTION_CATEGORIES),
      default: TRANSACTION_CATEGORIES.OTHER,
      index: true,
    },
    direction: {
      type: String,
      enum: ['DEBIT', 'CREDIT'],
      required: true,
    },
    amount: { type: Number, required: true, min: 0.01 },
    currency: { type: String, default: 'INR' },
    status: {
      type: String,
      enum: Object.values(TRANSACTION_STATUSES),
      default: TRANSACTION_STATUSES.INITIATED,
      index: true,
    },
    paymentMethod: {
      type: String,
      default: 'SMARTPAY_WALLET_SIMULATED',
    },
    description: { type: String, trim: true, maxlength: 250, default: '' },
    recipientIdentifier: { type: String, trim: true, default: '' },
    recipientName: { type: String, trim: true, default: '' },
    failureReason: { type: String, default: '' },
    reversedTransactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction', default: null },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    isSimulated: { type: Boolean, default: true },
  },
  { timestamps: true }
);

transactionSchema.index({ userId: 1, createdAt: -1 });
transactionSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  }
);
transactionSchema.index({ userId: 1, status: 1, category: 1 });

const ledgerEntrySchema = new mongoose.Schema(
  {
    entryRef: { type: String, required: true, unique: true },
    transactionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Transaction',
      required: true,
      index: true,
    },
    walletId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Wallet',
      required: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    entryType: {
      type: String,
      enum: ['DEBIT', 'CREDIT'],
      required: true,
    },
    accountType: {
      type: String,
      enum: ['USER_WALLET', 'SYSTEM_CLEARING', 'MERCHANT_SETTLEMENT', 'REWARD_POOL'],
      default: 'USER_WALLET',
    },
    amount: { type: Number, required: true, min: 0.01 },
    balanceBefore: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
    description: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

// Enforce immutability of ledger entries
ledgerEntrySchema.pre(['updateOne', 'findOneAndUpdate', 'deleteOne', 'deleteMany'], function () {
  throw new Error('Ledger entries are immutable and cannot be modified or deleted');
});

ledgerEntrySchema.index({ walletId: 1, createdAt: -1 });

module.exports = {
  Transaction: mongoose.model('Transaction', transactionSchema),
  LedgerEntry: mongoose.model('LedgerEntry', ledgerEntrySchema),
};
