const mongoose = require('mongoose');

const ENQUIRY_STATUSES = [
  'INITIATED',
  'AWAITING_PROVIDER_AUTH',
  'PROCESSING',
  'COMPLETED',
  'INVALID_PIN',
  'CANCELLED',
  'TIMEOUT',
  'BANK_ERROR',
];

const bankBalanceEnquirySchema = new mongoose.Schema(
  {
    enquiryRef: { type: String, required: true, unique: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    linkedBankAccountId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'LinkedBankAccount',
      required: true,
    },
    bankName: { type: String, required: true, trim: true },
    ifscCode: { type: String, required: true, uppercase: true, trim: true },
    accountHolderName: { type: String, required: true, trim: true },
    accountLast4: { type: String, required: true, length: 4 },
    maskedAccountNumber: { type: String, required: true, trim: true },

    providerMode: {
      type: String,
      enum: ['SIMULATED_DEMO', 'LIVE_PSP'],
      default: 'SIMULATED_DEMO',
    },
    providerName: { type: String, required: true, trim: true },
    providerSessionHash: { type: String, default: null },

    status: {
      type: String,
      enum: ENQUIRY_STATUSES,
      default: 'INITIATED',
      index: true,
    },
    // Balance MUST stay null until provider verifies authentication and responds with COMPLETED
    returnedBalance: { type: Number, default: null },
    isSimulatedResult: { type: Boolean, default: true },
    providerMessage: { type: String, default: '' },
    completedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

bankBalanceEnquirySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('BankBalanceEnquiry', bankBalanceEnquirySchema);
