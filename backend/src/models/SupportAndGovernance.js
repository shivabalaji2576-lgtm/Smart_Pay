const mongoose = require('mongoose');
const { REFUND_STATUSES, DISPUTE_STATUSES, TRANSACTION_CATEGORIES } = require('../constants');

const refundSchema = new mongoose.Schema(
  {
    refundRef: { type: String, required: true, unique: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    transactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction', required: true, index: true },
    amount: { type: Number, required: true, min: 1 },
    reason: { type: String, required: true, trim: true, maxlength: 500 },
    status: {
      type: String,
      enum: Object.values(REFUND_STATUSES),
      default: REFUND_STATUSES.REQUESTED,
      index: true,
    },
    reviewerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewNotes: { type: String, default: '' },
    refundTransactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction', default: null },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

const disputeSchema = new mongoose.Schema(
  {
    disputeRef: { type: String, required: true, unique: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    transactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction', required: true, index: true },
    category: {
      type: String,
      enum: ['UNAUTHORIZED_TRANSACTION', 'WRONG_RECIPIENT', 'SERVICE_NOT_RECEIVED', 'DUPLICATE_CHARGE', 'RECHARGE_FAILED_DEBITED', 'OTHER'],
      required: true,
    },
    explanation: { type: String, required: true, trim: true, maxlength: 1000 },
    evidenceNote: { type: String, default: '' },
    status: {
      type: String,
      enum: Object.values(DISPUTE_STATUSES),
      default: DISPUTE_STATUSES.OPEN,
      index: true,
    },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    resolutionNotes: { type: String, default: '' },
    updates: [
      {
        authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        authorRole: String,
        message: String,
        createdAt: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

const budgetSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    month: { type: String, required: true }, // YYYY-MM
    category: {
      type: String,
      enum: ['OVERALL', ...Object.values(TRANSACTION_CATEGORIES)],
      required: true,
    },
    limitAmount: { type: Number, required: true, min: 1 },
    alertThresholdPercent: { type: Number, default: 80, min: 10, max: 100 },
  },
  { timestamps: true }
);

budgetSchema.index({ userId: 1, month: 1, category: 1 }, { unique: true });

const supportTicketSchema = new mongoose.Schema(
  {
    ticketRef: { type: String, required: true, unique: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    category: {
      type: String,
      enum: ['TRANSACTION', 'REFUND', 'ACCOUNT_SECURITY', 'RECHARGE_BILL', 'SUBSCRIPTION', 'GENERAL'],
      required: true,
    },
    subject: { type: String, required: true, trim: true, maxlength: 180 },
    description: { type: String, required: true, trim: true, maxlength: 1500 },
    relatedTransactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction', default: null },
    status: {
      type: String,
      enum: ['OPEN', 'IN_PROGRESS', 'WAITING_FOR_USER', 'RESOLVED', 'CLOSED'],
      default: 'OPEN',
      index: true,
    },
    priority: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH'], default: 'MEDIUM' },
    assignedAgentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

const supportMessageSchema = new mongoose.Schema(
  {
    ticketId: { type: mongoose.Schema.Types.ObjectId, ref: 'SupportTicket', required: true, index: true },
    senderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    senderRole: { type: String, required: true },
    message: { type: String, required: true, trim: true, maxlength: 1500 },
  },
  { timestamps: true }
);

const auditLogSchema = new mongoose.Schema(
  {
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    actorRole: { type: String, default: 'SYSTEM' },
    action: { type: String, required: true, index: true },
    targetType: { type: String, default: '' },
    targetId: { type: String, default: '' },
    ipAddress: { type: String, default: '' },
    status: { type: String, enum: ['SUCCESS', 'FAILURE'], default: 'SUCCESS' },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

auditLogSchema.index({ createdAt: -1 });

const chatbotConversationSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, default: 'SmartPay Assistant Chat' },
    messages: [
      {
        role: { type: String, enum: ['user', 'assistant'], required: true },
        content: { type: String, required: true },
        mode: { type: String, enum: ['AI_PROVIDER', 'RULE_BASED_FALLBACK'], default: 'RULE_BASED_FALLBACK' },
        createdAt: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

module.exports = {
  Refund: mongoose.model('Refund', refundSchema),
  Dispute: mongoose.model('Dispute', disputeSchema),
  Budget: mongoose.model('Budget', budgetSchema),
  SupportTicket: mongoose.model('SupportTicket', supportTicketSchema),
  SupportMessage: mongoose.model('SupportMessage', supportMessageSchema),
  AuditLog: mongoose.model('AuditLog', auditLogSchema),
  ChatbotConversation: mongoose.model('ChatbotConversation', chatbotConversationSchema),
};
