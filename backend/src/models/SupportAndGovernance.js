const mongoose = require('mongoose');
const { TRANSACTION_CATEGORIES } = require('../constants');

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
      enum: ['TRANSACTION', 'ACCOUNT_SECURITY', 'RECHARGE_BILL', 'SUBSCRIPTION', 'GENERAL'],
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
  Budget: mongoose.model('Budget', budgetSchema),
  SupportTicket: mongoose.model('SupportTicket', supportTicketSchema),
  SupportMessage: mongoose.model('SupportMessage', supportMessageSchema),
  AuditLog: mongoose.model('AuditLog', auditLogSchema),
  ChatbotConversation: mongoose.model('ChatbotConversation', chatbotConversationSchema),
};
