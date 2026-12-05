const mongoose = require('mongoose');

const beneficiarySchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    beneficiaryUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    smartPayId: { type: String, lowercase: true, trim: true, default: '' },
    mobile: { type: String, trim: true, default: '' },
    upiStyleId: { type: String, lowercase: true, trim: true, default: '' },
    nickname: { type: String, trim: true, default: '' },
    isTrusted: { type: Boolean, default: true },
    isFavorite: { type: Boolean, default: false },
  },
  { timestamps: true }
);

beneficiarySchema.index({ userId: 1, smartPayId: 1 });

const paymentRequestSchema = new mongoose.Schema(
  {
    requestRef: { type: String, required: true, unique: true },
    requesterUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    payerUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    payerIdentifier: { type: String, required: true, trim: true },
    amount: { type: Number, required: true, min: 1 },
    note: { type: String, trim: true, maxlength: 200, default: '' },
    status: {
      type: String,
      enum: ['PENDING', 'PAID', 'DECLINED', 'EXPIRED'],
      default: 'PENDING',
    },
    paidTransactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction', default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

module.exports = {
  Beneficiary: mongoose.model('Beneficiary', beneficiarySchema),
  PaymentRequest: mongoose.model('PaymentRequest', paymentRequestSchema),
};
