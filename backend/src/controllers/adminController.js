const User = require('../models/User');
const { Transaction } = require('../models/Transaction');
const { Merchant, MerchantVerification } = require('../models/Merchant');
const { FraudReport } = require('../models/FraudAndQr');
const { ServiceProvider } = require('../models/RechargeAndBill');
const { NotificationTemplate } = require('../models/Notification');
const {
  Refund,
  Dispute,
  SupportTicket,
  AuditLog,
} = require('../models/SupportAndGovernance');
const {
  TRANSACTION_STATUSES,
  REFUND_STATUSES,
  DISPUTE_STATUSES,
  FRAUD_REPORT_STATUSES,
  MERCHANT_VERIFICATION_STATUSES,
  NOTIFICATION_CATEGORIES,
} = require('../constants');
const ApiError = require('../utils/ApiError');
const { parsePagination } = require('../utils/helpers');
const { getSqlAuditLogs, deleteSqlAuditLogById } = require('../config/sqliteDb');
const { logAudit } = require('../services/auditService');
const { createAndDispatchNotification } = require('../services/notificationService');

async function getDashboardStats(_req, res) {
  const [
    totalUsers,
    activeUsers,
    totalTransactions,
    successfulTransactions,
    failedTransactions,
    volumeAgg,
    pendingRefunds,
    pendingDisputes,
    openFraudReports,
    pendingMerchants,
    openSupportTickets,
  ] = await Promise.all([
    User.countDocuments({ status: { $ne: 'DELETED' } }),
    User.countDocuments({ status: 'ACTIVE' }),
    Transaction.countDocuments(),
    Transaction.countDocuments({ status: TRANSACTION_STATUSES.SUCCESS }),
    Transaction.countDocuments({ status: TRANSACTION_STATUSES.FAILED }),
    Transaction.aggregate([
      { $match: { status: TRANSACTION_STATUSES.SUCCESS, direction: 'DEBIT' } },
      { $group: { _id: null, totalVolume: { $sum: '$amount' } } },
    ]),
    Refund.countDocuments({ status: { $in: [REFUND_STATUSES.REQUESTED, REFUND_STATUSES.UNDER_REVIEW] } }),
    Dispute.countDocuments({ status: { $in: [DISPUTE_STATUSES.OPEN, DISPUTE_STATUSES.UNDER_REVIEW] } }),
    FraudReport.countDocuments({
      status: {
        $in: [FRAUD_REPORT_STATUSES.SUBMITTED, FRAUD_REPORT_STATUSES.UNDER_REVIEW, FRAUD_REPORT_STATUSES.APPEALED],
      },
    }),
    Merchant.countDocuments({
      verificationStatus: {
        $in: [MERCHANT_VERIFICATION_STATUSES.PENDING, MERCHANT_VERIFICATION_STATUSES.UNDER_REVIEW],
      },
    }),
    SupportTicket.countDocuments({ status: { $in: ['OPEN', 'IN_PROGRESS'] } }),
  ]);

  res.json({
    success: true,
    data: {
      stats: {
        totalUsers,
        activeUsers,
        totalTransactions,
        successfulTransactions,
        failedTransactions,
        totalSimulatedVolume: volumeAgg[0]?.totalVolume || 0,
        pendingRefunds,
        pendingDisputes,
        openFraudReports,
        pendingMerchants,
        openSupportTickets,
      },
    },
  });
}

async function listUsers(req, res) {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {};
  if (req.query.role) filter.role = req.query.role;
  if (req.query.status) filter.status = req.query.status;
  if (req.query.search) {
    const q = String(req.query.search).trim();
    filter.$or = [
      { fullName: { $regex: q, $options: 'i' } },
      { email: { $regex: q, $options: 'i' } },
      { smartPayId: { $regex: q, $options: 'i' } },
      { mobile: { $regex: q, $options: 'i' } },
    ];
  }

  const [users, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    User.countDocuments(filter),
  ]);

  res.json({ success: true, data: { users, pagination: { page, limit, total } } });
}

async function updateUserStatus(req, res) {
  const { status } = req.body;
  if (!['ACTIVE', 'SUSPENDED', 'RESTRICTED'].includes(status)) {
    throw new ApiError(400, 'Invalid account status.', 'VALIDATION_ERROR');
  }
  if (req.params.id === String(req.user._id)) {
    throw new ApiError(400, 'Administrators cannot suspend or restrict their own account.', 'SELF_ACTION_BLOCKED');
  }

  const user = await User.findByIdAndUpdate(req.params.id, { status }, { returnDocument: 'after' });
  if (!user) throw new ApiError(404, 'User not found.', 'USER_NOT_FOUND');

  await createAndDispatchNotification({
    userId: user._id,
    type: 'ACCOUNT_STATUS_CHANGED',
    category: NOTIFICATION_CATEGORIES.SECURITY,
    title: `Account Security Restriction: ${status}`,
    message: `Your SmartPay account status was updated to ${status} by administration.`,
    relatedEntityType: 'SECURITY',
    actionUrl: '/security',
    isCriticalSecurity: true,
  });

  await logAudit({
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'ADMIN_USER_STATUS_UPDATED',
    targetType: 'User',
    targetId: user._id,
    ipAddress: req.ip,
    metadata: { status },
  });

  res.json({ success: true, message: `User status updated to ${status}.`, data: { user } });
}

async function listAllTransactions(req, res) {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  if (req.query.type) filter.type = req.query.type;

  const [transactions, total] = await Promise.all([
    Transaction.find(filter)
      .populate('userId', 'fullName smartPayId email')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Transaction.countDocuments(filter),
  ]);

  res.json({ success: true, data: { transactions, pagination: { page, limit, total } } });
}

async function listFraudReports(req, res) {
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  const reports = await FraudReport.find(filter)
    .populate('reporterUserId', 'fullName smartPayId')
    .sort({ createdAt: -1 })
    .limit(100);
  res.json({ success: true, data: { reports } });
}

async function listMerchants(_req, res) {
  const [merchants, verifications] = await Promise.all([
    Merchant.find().populate('userId', 'fullName email smartPayId').sort({ createdAt: -1 }),
    MerchantVerification.find().sort({ createdAt: -1 }).limit(50),
  ]);
  res.json({ success: true, data: { merchants, verifications } });
}

async function verifyMerchant(req, res) {
  const { status, reviewNotes = '' } = req.body;
  if (!Object.values(MERCHANT_VERIFICATION_STATUSES).includes(status)) {
    throw new ApiError(400, 'Invalid verification status.', 'VALIDATION_ERROR');
  }
  const merchant = await Merchant.findByIdAndUpdate(
    req.params.id,
    { verificationStatus: status },
    { returnDocument: 'after' }
  );
  if (!merchant) throw new ApiError(404, 'Merchant not found.', 'MERCHANT_NOT_FOUND');

  await MerchantVerification.updateMany(
    { merchantId: merchant._id, status: MERCHANT_VERIFICATION_STATUSES.PENDING },
    { status, reviewerId: req.user._id, reviewNotes, reviewedAt: new Date() }
  );

  await createAndDispatchNotification({
    userId: merchant.userId,
    type: 'MERCHANT_VERIFICATION_UPDATED',
    category: NOTIFICATION_CATEGORIES.SYSTEM,
    title: `Merchant Verification: ${status}`,
    message: `Your merchant verification status for ${merchant.businessName} is now ${status}.`,
    relatedEntityId: merchant._id,
    relatedEntityType: 'MERCHANT',
    actionUrl: '/merchant',
  });

  await logAudit({
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'ADMIN_MERCHANT_VERIFIED',
    targetType: 'Merchant',
    targetId: merchant._id,
    ipAddress: req.ip,
    metadata: { status, reviewNotes },
  });

  res.json({ success: true, message: `Merchant updated to ${status}.`, data: { merchant } });
}

async function listAuditLogs(req, res) {
  const { page, limit, skip } = parsePagination(req.query);
  const [logs, total] = await Promise.all([
    AuditLog.find().populate('actorId', 'fullName email role').sort({ createdAt: -1 }).skip(skip).limit(limit),
    AuditLog.countDocuments(),
  ]);
  res.json({ success: true, data: { logs, pagination: { page, limit, total } } });
}

async function listProviders(_req, res) {
  const providers = await ServiceProvider.find().sort({ category: 1, name: 1 });
  res.json({ success: true, data: { providers } });
}

async function toggleProvider(req, res) {
  const provider = await ServiceProvider.findById(req.params.id);
  if (!provider) throw new ApiError(404, 'Provider not found.', 'NOT_FOUND');
  provider.isActive = !provider.isActive;
  await provider.save();

  await logAudit({
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'ADMIN_PROVIDER_TOGGLED',
    targetType: 'ServiceProvider',
    targetId: provider._id,
    metadata: { isActive: provider.isActive },
  });

  res.json({ success: true, data: { provider } });
}

async function listNotificationTemplates(_req, res) {
  const templates = await NotificationTemplate.find().sort({ key: 1 });
  res.json({ success: true, data: { templates } });
}

async function updateNotificationTemplate(req, res) {
  const { titleTemplate, bodyTemplate, isActive } = req.body;
  const tpl = await NotificationTemplate.findById(req.params.id);
  if (!tpl) throw new ApiError(404, 'Template not found.', 'NOT_FOUND');

  if (titleTemplate) tpl.titleTemplate = titleTemplate;
  if (bodyTemplate) tpl.bodyTemplate = bodyTemplate;
  if (typeof isActive === 'boolean') tpl.isActive = isActive;
  await tpl.save();

  await logAudit({
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'ADMIN_NOTIFICATION_TEMPLATE_UPDATED',
    targetType: 'NotificationTemplate',
    targetId: tpl._id,
  });

  res.json({ success: true, data: { template: tpl } });
}

async function listSqlAuditLogs(req, res) {
  const logs = getSqlAuditLogs({
    action: req.query.action || '',
    limit: req.query.limit || 50,
  });
  res.json({ success: true, data: { logs } });
}

async function deleteSqlAuditLog(req, res) {
  const deleted = deleteSqlAuditLogById(req.params.id);
  if (!deleted) {
    throw new ApiError(404, 'SQLite audit log record not found.', 'NOT_FOUND');
  }
  res.json({ success: true, message: 'SQLite audit log record deleted.' });
}

module.exports = {
  getDashboardStats,
  listUsers,
  updateUserStatus,
  listAllTransactions,
  listFraudReports,
  listMerchants,
  verifyMerchant,
  listAuditLogs,
  listSqlAuditLogs,
  deleteSqlAuditLog,
  listProviders,
  toggleProvider,
  listNotificationTemplates,
  updateNotificationTemplate,
};
