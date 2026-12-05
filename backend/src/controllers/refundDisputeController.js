const { Refund, Dispute } = require('../models/SupportAndGovernance');
const { Transaction } = require('../models/Transaction');
const { withOptionalTransaction } = require('../config/db');
const {
  ROLES,
  REFUND_STATUSES,
  DISPUTE_STATUSES,
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES,
  TRANSACTION_CATEGORIES,
  NOTIFICATION_CATEGORIES,
} = require('../constants');
const ApiError = require('../utils/ApiError');
const { generateReference } = require('../utils/helpers');
const { creditWalletWithLedger } = require('../services/walletService');
const { createAndDispatchNotification } = require('../services/notificationService');
const { logAudit } = require('../services/auditService');

async function listRefunds(req, res) {
  const isStaff = [ROLES.ADMIN, ROLES.SUPPORT_AGENT].includes(req.user.role);
  const filter = isStaff && req.query.scope === 'all' ? {} : { userId: req.user._id };
  const refunds = await Refund.find(filter)
    .populate('transactionId', 'referenceId amount recipientName category status createdAt')
    .sort({ createdAt: -1 });
  res.json({ success: true, data: { refunds } });
}

async function requestRefund(req, res) {
  const { transactionId, reason } = req.body;
  if (!transactionId || !reason || String(reason).trim().length < 5) {
    throw new ApiError(400, 'Transaction ID and a valid refund reason are required.', 'VALIDATION_ERROR');
  }

  const txn = await Transaction.findOne({ _id: transactionId, userId: req.user._id });
  if (!txn) throw new ApiError(404, 'Transaction not found.', 'TRANSACTION_NOT_FOUND');
  if (txn.direction !== 'DEBIT' || ![TRANSACTION_STATUSES.SUCCESS, TRANSACTION_STATUSES.FAILED].includes(txn.status)) {
    throw new ApiError(400, 'This transaction is not eligible for a refund request.', 'REFUND_INELIGIBLE');
  }

  const existing = await Refund.findOne({
    transactionId: txn._id,
    status: { $in: [REFUND_STATUSES.REQUESTED, REFUND_STATUSES.UNDER_REVIEW, REFUND_STATUSES.APPROVED, REFUND_STATUSES.COMPLETED] },
  });
  if (existing) {
    throw new ApiError(409, 'A refund request already exists for this transaction.', 'REFUND_EXISTS');
  }

  const refund = await Refund.create({
    refundRef: generateReference('RFD'),
    userId: req.user._id,
    transactionId: txn._id,
    amount: txn.amount,
    reason: String(reason).trim(),
    status: REFUND_STATUSES.REQUESTED,
  });

  if (txn.status === TRANSACTION_STATUSES.SUCCESS) {
    txn.status = TRANSACTION_STATUSES.REFUND_PENDING;
    await txn.save();
  }

  await createAndDispatchNotification({
    userId: req.user._id,
    type: 'REFUND_REQUESTED',
    category: NOTIFICATION_CATEGORIES.PAYMENT,
    title: `Refund Requested (${refund.refundRef})`,
    message: `Your simulated refund request of ₹${txn.amount} for ${txn.referenceId} is submitted.`,
    relatedEntityId: refund._id,
    relatedEntityType: 'REFUND',
    actionUrl: '/refunds-disputes',
  });

  res.status(201).json({ success: true, message: 'Refund request submitted.', data: { refund } });
}

async function getRefundById(req, res) {
  const refund = await Refund.findById(req.params.id).populate('transactionId');
  if (!refund) throw new ApiError(404, 'Refund not found.', 'NOT_FOUND');
  const isStaff = [ROLES.ADMIN, ROLES.SUPPORT_AGENT].includes(req.user.role);
  if (!isStaff && !refund.userId.equals(req.user._id)) {
    throw new ApiError(403, 'Unauthorized to view this refund.', 'FORBIDDEN');
  }
  res.json({ success: true, data: { refund } });
}

async function processRefundDecision(req, res) {
  const { status, reviewNotes = '' } = req.body;
  const refund = await Refund.findById(req.params.id);
  if (!refund) throw new ApiError(404, 'Refund not found.', 'NOT_FOUND');

  if (!Object.values(REFUND_STATUSES).includes(status)) {
    throw new ApiError(400, 'Invalid refund status.', 'VALIDATION_ERROR');
  }

  if (refund.status === REFUND_STATUSES.COMPLETED) {
    throw new ApiError(400, 'Refund is already completed.', 'ALREADY_COMPLETED');
  }

  if (status === REFUND_STATUSES.COMPLETED || status === REFUND_STATUSES.APPROVED) {
    await withOptionalTransaction(async (session) => {
      const creditRes = await creditWalletWithLedger({
        userId: refund.userId,
        amount: refund.amount,
        type: TRANSACTION_TYPES.REFUND,
        category: TRANSACTION_CATEGORIES.REFUND,
        description: `Simulated refund completed (${refund.refundRef})`,
        recipientIdentifier: refund.refundRef,
        recipientName: 'SmartPay Refund Clearing',
        metadata: { refundId: refund._id, originalTransactionId: refund.transactionId },
        session,
      });

      refund.status = REFUND_STATUSES.COMPLETED;
      refund.reviewerId = req.user._id;
      refund.reviewNotes = reviewNotes;
      refund.refundTransactionId = creditRes.transaction._id;
      refund.completedAt = new Date();
      await refund.save({ session });

      await Transaction.updateOne(
        { _id: refund.transactionId },
        { status: TRANSACTION_STATUSES.REFUNDED },
        { session }
      );
    });

    await createAndDispatchNotification({
      userId: refund.userId,
      type: 'REFUND_COMPLETED',
      category: NOTIFICATION_CATEGORIES.PAYMENT,
      title: `Refund Completed (${refund.refundRef})`,
      message: `₹${refund.amount} has been credited back to your simulated SmartPay wallet.`,
      relatedEntityId: refund._id,
      relatedEntityType: 'REFUND',
      actionUrl: '/refunds-disputes',
    });
  } else {
    refund.status = status;
    refund.reviewerId = req.user._id;
    refund.reviewNotes = reviewNotes;
    await refund.save();

    if (status === REFUND_STATUSES.REJECTED) {
      await Transaction.updateOne(
        { _id: refund.transactionId, status: TRANSACTION_STATUSES.REFUND_PENDING },
        { status: TRANSACTION_STATUSES.SUCCESS }
      );
    }

    await createAndDispatchNotification({
      userId: refund.userId,
      type: 'REFUND_UPDATED',
      category: NOTIFICATION_CATEGORIES.PAYMENT,
      title: `Refund ${refund.refundRef} ${status}`,
      message: `Your refund request status is now ${status}. ${reviewNotes}`,
      relatedEntityId: refund._id,
      relatedEntityType: 'REFUND',
      actionUrl: '/refunds-disputes',
    });
  }

  await logAudit({
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'REFUND_DECISION',
    targetType: 'Refund',
    targetId: refund._id,
    metadata: { status: refund.status, reviewNotes },
  });

  res.json({ success: true, message: `Refund updated to ${refund.status}.`, data: { refund } });
}

async function listDisputes(req, res) {
  const isStaff = [ROLES.ADMIN, ROLES.SUPPORT_AGENT, ROLES.MODERATOR].includes(req.user.role);
  const filter = isStaff && req.query.scope === 'all' ? {} : { userId: req.user._id };
  const disputes = await Dispute.find(filter)
    .populate('transactionId', 'referenceId amount recipientName status createdAt')
    .sort({ createdAt: -1 });
  res.json({ success: true, data: { disputes } });
}

async function createDispute(req, res) {
  const { transactionId, category, explanation, evidenceNote = '' } = req.body;
  if (!transactionId || !category || !explanation || String(explanation).trim().length < 10) {
    throw new ApiError(400, 'Transaction ID, category, and explanation (min 10 chars) are required.', 'VALIDATION_ERROR');
  }
  const txn = await Transaction.findOne({ _id: transactionId, userId: req.user._id });
  if (!txn) throw new ApiError(404, 'Transaction not found.', 'TRANSACTION_NOT_FOUND');

  const dispute = await Dispute.create({
    disputeRef: generateReference('DSP'),
    userId: req.user._id,
    transactionId: txn._id,
    category,
    explanation: String(explanation).trim(),
    evidenceNote: String(evidenceNote).trim(),
    status: DISPUTE_STATUSES.OPEN,
    updates: [
      {
        authorId: req.user._id,
        authorRole: req.user.role,
        message: 'Dispute opened by user.',
      },
    ],
  });

  res.status(201).json({ success: true, message: 'Dispute raised.', data: { dispute } });
}

async function getDisputeById(req, res) {
  const dispute = await Dispute.findById(req.params.id).populate('transactionId');
  if (!dispute) throw new ApiError(404, 'Dispute not found.', 'NOT_FOUND');
  const isStaff = [ROLES.ADMIN, ROLES.SUPPORT_AGENT, ROLES.MODERATOR].includes(req.user.role);
  if (!isStaff && !dispute.userId.equals(req.user._id)) {
    throw new ApiError(403, 'Unauthorized to access this dispute.', 'FORBIDDEN');
  }
  res.json({ success: true, data: { dispute } });
}

async function updateDispute(req, res) {
  const dispute = await Dispute.findById(req.params.id);
  if (!dispute) throw new ApiError(404, 'Dispute not found.', 'NOT_FOUND');

  const isStaff = [ROLES.ADMIN, ROLES.SUPPORT_AGENT, ROLES.MODERATOR].includes(req.user.role);
  if (!isStaff && !dispute.userId.equals(req.user._id)) {
    throw new ApiError(403, 'Unauthorized.', 'FORBIDDEN');
  }

  const { status, message, resolutionNotes } = req.body;
  if (status && isStaff && Object.values(DISPUTE_STATUSES).includes(status)) {
    dispute.status = status;
    dispute.assignedTo = req.user._id;
  }
  if (resolutionNotes && isStaff) {
    dispute.resolutionNotes = resolutionNotes;
  }
  if (message) {
    dispute.updates.push({
      authorId: req.user._id,
      authorRole: req.user.role,
      message: String(message).trim(),
    });
  }
  await dispute.save();

  if (isStaff) {
    await createAndDispatchNotification({
      userId: dispute.userId,
      type: 'DISPUTE_UPDATED',
      category: NOTIFICATION_CATEGORIES.SUPPORT,
      title: `Dispute ${dispute.disputeRef} Updated`,
      message: `Your dispute status is ${dispute.status}.`,
      relatedEntityId: dispute._id,
      relatedEntityType: 'DISPUTE',
      actionUrl: '/refunds-disputes',
    });
  }

  res.json({ success: true, data: { dispute } });
}

module.exports = {
  listRefunds,
  requestRefund,
  getRefundById,
  processRefundDecision,
  listDisputes,
  createDispute,
  getDisputeById,
  updateDispute,
};
