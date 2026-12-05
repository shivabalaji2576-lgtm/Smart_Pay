const { SupportTicket, SupportMessage } = require('../models/SupportAndGovernance');
const { ROLES, NOTIFICATION_CATEGORIES } = require('../constants');
const ApiError = require('../utils/ApiError');
const { generateReference } = require('../utils/helpers');
const { createAndDispatchNotification } = require('../services/notificationService');

const FAQS = [
  {
    id: 'faq-1',
    category: 'WALLET_PAYMENTS',
    question: 'Are SmartPay transactions real bank or UPI transfers?',
    answer:
      'No. SmartPay is an educational and portfolio prototype. All wallet balances, P2P transfers, recharges, and bill payments are simulated with a double-entry ledger engine.',
  },
  {
    id: 'faq-2',
    category: 'SMART_AUTOPAY',
    question: 'Why does a paused subscription show PAUSE_PENDING before PAUSED?',
    answer:
      'Stopping or pausing a payment mandate does not automatically confirm that the merchant stopped the underlying service. SmartPay separates mandate status from provider confirmation.',
  },
  {
    id: 'faq-3',
    category: 'QR_SHIELD',
    question: 'What does QR Shield check when I scan a QR code?',
    answer:
      'QR Shield validates payload structure, checks fraud intelligence for suspicious destinations, and verifies merchant destinations against registered merchant records to catch swapped QR stickers.',
  },
  {
    id: 'faq-4',
    category: 'SECURITY',
    question: 'Does SmartPay ever ask for my password, OTP, or UPI PIN?',
    answer:
      'Never. SmartPay does not store or collect real UPI PINs or bank passwords, and SmartPay Assistant will never ask for credentials.',
  },
  {
    id: 'faq-5',
    category: 'REFUNDS',
    question: 'How do simulated refunds work?',
    answer:
      'You can request a refund for an eligible debit transaction. Once reviewed and approved by support or admin, the amount is atomically credited back to your wallet with a REFUND ledger entry.',
  },
];

async function getFaqs(_req, res) {
  res.json({ success: true, data: { faqs: FAQS } });
}

async function listTickets(req, res) {
  const isStaff = [ROLES.SUPPORT_AGENT, ROLES.ADMIN].includes(req.user.role);
  const filter = isStaff && req.query.scope === 'all' ? {} : { userId: req.user._id };
  if (req.query.status) filter.status = req.query.status;

  const tickets = await SupportTicket.find(filter)
    .populate('userId', 'fullName email smartPayId')
    .sort({ createdAt: -1 });
  res.json({ success: true, data: { tickets } });
}

async function createTicket(req, res) {
  const { category, subject, description, relatedTransactionId, priority } = req.body;
  if (!category || !subject || !description) {
    throw new ApiError(400, 'category, subject, and description are required.', 'VALIDATION_ERROR');
  }

  const ticket = await SupportTicket.create({
    ticketRef: generateReference('TKT'),
    userId: req.user._id,
    category,
    subject: String(subject).trim(),
    description: String(description).trim(),
    relatedTransactionId: relatedTransactionId || null,
    priority: priority || 'MEDIUM',
  });

  await SupportMessage.create({
    ticketId: ticket._id,
    senderId: req.user._id,
    senderRole: req.user.role,
    message: String(description).trim(),
  });

  res.status(201).json({ success: true, message: 'Support ticket created.', data: { ticket } });
}

async function getTicketDetails(req, res) {
  const ticket = await SupportTicket.findById(req.params.id).populate('userId', 'fullName email smartPayId');
  if (!ticket) throw new ApiError(404, 'Support ticket not found.', 'NOT_FOUND');

  const isStaff = [ROLES.SUPPORT_AGENT, ROLES.ADMIN].includes(req.user.role);
  if (!isStaff && !ticket.userId._id.equals(req.user._id)) {
    throw new ApiError(403, 'Unauthorized to view this ticket.', 'FORBIDDEN');
  }

  const messages = await SupportMessage.find({ ticketId: ticket._id })
    .populate('senderId', 'fullName role')
    .sort({ createdAt: 1 });

  res.json({ success: true, data: { ticket, messages } });
}

async function addTicketReply(req, res) {
  const ticket = await SupportTicket.findById(req.params.id);
  if (!ticket) throw new ApiError(404, 'Support ticket not found.', 'NOT_FOUND');

  const isStaff = [ROLES.SUPPORT_AGENT, ROLES.ADMIN].includes(req.user.role);
  if (!isStaff && !ticket.userId.equals(req.user._id)) {
    throw new ApiError(403, 'Unauthorized to reply to this ticket.', 'FORBIDDEN');
  }

  if (!req.body.message || !String(req.body.message).trim()) {
    throw new ApiError(400, 'Reply message cannot be empty.', 'VALIDATION_ERROR');
  }

  const reply = await SupportMessage.create({
    ticketId: ticket._id,
    senderId: req.user._id,
    senderRole: req.user.role,
    message: String(req.body.message).trim(),
  });

  if (isStaff && ticket.status === 'OPEN') {
    ticket.status = 'IN_PROGRESS';
    ticket.assignedAgentId = req.user._id;
    await ticket.save();
  }

  if (isStaff && !ticket.userId.equals(req.user._id)) {
    await createAndDispatchNotification({
      userId: ticket.userId,
      type: 'SUPPORT_REPLY',
      category: NOTIFICATION_CATEGORIES.SUPPORT,
      title: `Support Reply: ${ticket.ticketRef}`,
      message: `A SmartPay support agent replied to "${ticket.subject}".`,
      relatedEntityId: ticket._id,
      relatedEntityType: 'SUPPORT_TICKET',
      actionUrl: '/support',
    });
  }

  res.status(201).json({ success: true, data: { reply } });
}

async function updateTicketStatus(req, res) {
  const { status } = req.body;
  const ticket = await SupportTicket.findById(req.params.id);
  if (!ticket) throw new ApiError(404, 'Ticket not found.', 'NOT_FOUND');

  if (!['OPEN', 'IN_PROGRESS', 'WAITING_FOR_USER', 'RESOLVED', 'CLOSED'].includes(status)) {
    throw new ApiError(400, 'Invalid ticket status.', 'VALIDATION_ERROR');
  }

  ticket.status = status;
  ticket.assignedAgentId = req.user._id;
  await ticket.save();

  await createAndDispatchNotification({
    userId: ticket.userId,
    type: 'SUPPORT_STATUS_CHANGED',
    category: NOTIFICATION_CATEGORIES.SUPPORT,
    title: `Ticket ${ticket.ticketRef} ${status}`,
    message: `Your support ticket "${ticket.subject}" is now marked ${status}.`,
    relatedEntityId: ticket._id,
    relatedEntityType: 'SUPPORT_TICKET',
    actionUrl: '/support',
  });

  res.json({ success: true, data: { ticket } });
}

module.exports = {
  getFaqs,
  listTickets,
  createTicket,
  getTicketDetails,
  addTicketReply,
  updateTicketStatus,
};
