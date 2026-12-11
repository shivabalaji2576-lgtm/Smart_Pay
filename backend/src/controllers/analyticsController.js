const { Transaction } = require('../models/Transaction');
const Wallet = require('../models/Wallet');
const { Budget } = require('../models/SupportAndGovernance');
const {
  syncUserAndWalletToSqlite,
  recordSqlTransaction,
  getJoinedUserWalletSummary,
  getJoinedUserTransactions,
} = require('../config/sqliteDb');
const { TRANSACTION_STATUSES, TRANSACTION_CATEGORIES } = require('../constants');
const ApiError = require('../utils/ApiError');

async function getOverview(req, res) {
  const userId = req.user._id;
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const sevenDaysAgo = new Date(now.getTime() - 6 * 86400000);
  sevenDaysAgo.setHours(0, 0, 0, 0);

  const [monthTxns, weekTxns] = await Promise.all([
    Transaction.find({
      userId,
      status: TRANSACTION_STATUSES.SUCCESS,
      createdAt: { $gte: startOfMonth },
    }).lean(),
    Transaction.find({
      userId,
      direction: 'DEBIT',
      status: TRANSACTION_STATUSES.SUCCESS,
      createdAt: { $gte: sevenDaysAgo },
    }).lean(),
  ]);

  let totalIncoming = 0;
  let totalOutgoing = 0;
  let rechargeSpending = 0;
  let utilitySpending = 0;
  let subscriptionSpending = 0;

  for (const t of monthTxns) {
    if (t.direction === 'CREDIT') {
      totalIncoming += t.amount;
    } else {
      totalOutgoing += t.amount;
      if (t.category === TRANSACTION_CATEGORIES.RECHARGE) rechargeSpending += t.amount;
      if (t.category === TRANSACTION_CATEGORIES.UTILITIES) utilitySpending += t.amount;
      if (t.category === TRANSACTION_CATEGORIES.SUBSCRIPTION) subscriptionSpending += t.amount;
    }
  }

  // Weekly spending trend (7 days)
  const weeklyMap = {};
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86400000);
    const key = d.toISOString().slice(0, 10);
    weeklyMap[key] = {
      day: d.toLocaleDateString('en-US', { weekday: 'short' }),
      date: key,
      spending: 0,
    };
  }
  for (const t of weekTxns) {
    const key = new Date(t.createdAt).toISOString().slice(0, 10);
    if (weeklyMap[key]) weeklyMap[key].spending += t.amount;
  }

  res.json({
    success: true,
    data: {
      totalMonthlySpending: totalOutgoing,
      totalIncoming,
      totalOutgoing,
      rechargeSpending,
      utilitySpending,
      subscriptionSpending,
      weeklyTrend: Object.values(weeklyMap),
    },
  });
}

async function getMonthlyTrends(req, res) {
  const userId = req.user._id;
  const now = new Date();
  const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);

  const txns = await Transaction.find({
    userId,
    status: TRANSACTION_STATUSES.SUCCESS,
    createdAt: { $gte: sixMonthsAgo },
  }).lean();

  const monthsMap = {};
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    monthsMap[key] = {
      month: d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }),
      key,
      income: 0,
      expense: 0,
    };
  }

  for (const t of txns) {
    const d = new Date(t.createdAt);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (monthsMap[key]) {
      if (t.direction === 'CREDIT') monthsMap[key].income += t.amount;
      else monthsMap[key].expense += t.amount;
    }
  }

  res.json({ success: true, data: { monthly: Object.values(monthsMap) } });
}

async function getCategoriesBreakdown(req, res) {
  const userId = req.user._id;
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const agg = await Transaction.aggregate([
    {
      $match: {
        userId,
        direction: 'DEBIT',
        status: TRANSACTION_STATUSES.SUCCESS,
        createdAt: { $gte: startOfMonth },
      },
    },
    {
      $group: {
        _id: '$category',
        totalAmount: { $sum: '$amount' },
        count: { $sum: 1 },
      },
    },
    { $sort: { totalAmount: -1 } },
  ]);

  const categories = agg.map((c) => ({
    category: c._id,
    amount: c.totalAmount,
    count: c.count,
  }));

  res.json({ success: true, data: { categories } });
}

async function getBudgets(req, res) {
  const userId = req.user._id;
  const now = new Date();
  const monthKey = req.query.month || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const [budgets, txns] = await Promise.all([
    Budget.find({ userId }).sort({ month: -1, category: 1 }).lean(),
    Transaction.find({
      userId,
      direction: 'DEBIT',
      status: TRANSACTION_STATUSES.SUCCESS,
      createdAt: {
        $gte: new Date(`${monthKey}-01T00:00:00.000Z`),
      },
    }).lean(),
  ]);

  const spentByCategory = {};
  let totalSpent = 0;
  for (const t of txns) {
    const tMonth = new Date(t.createdAt).toISOString().slice(0, 7);
    if (tMonth === monthKey) {
      totalSpent += t.amount;
      spentByCategory[t.category] = (spentByCategory[t.category] || 0) + t.amount;
    }
  }

  const enriched = budgets.map((b) => {
    const spent = b.category === 'OVERALL' ? totalSpent : spentByCategory[b.category] || 0;
    const usagePercent = Math.round((spent / b.limitAmount) * 100);
    return {
      ...b,
      spentAmount: spent,
      remainingAmount: Math.max(0, b.limitAmount - spent),
      usagePercent,
      warning: usagePercent >= b.alertThresholdPercent,
      exceeded: spent > b.limitAmount,
    };
  });

  res.json({ success: true, data: { budgets: enriched, currentMonth: monthKey } });
}

async function upsertBudget(req, res) {
  const { month, category, limitAmount, alertThresholdPercent = 80 } = req.body;
  const now = new Date();
  const monthKey = month || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  if (!category || !limitAmount || Number(limitAmount) <= 0) {
    throw new ApiError(400, 'Category and positive limitAmount are required.', 'VALIDATION_ERROR');
  }

  const budget = await Budget.findOneAndUpdate(
    { userId: req.user._id, month: monthKey, category },
    { limitAmount: Number(limitAmount), alertThresholdPercent: Number(alertThresholdPercent) },
    { upsert: true, returnDocument: 'after' }
  );

  res.status(201).json({ success: true, message: 'Budget saved.', data: { budget } });
}

async function deleteBudget(req, res) {
  const deleted = await Budget.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
  if (!deleted) throw new ApiError(404, 'Budget not found.', 'NOT_FOUND');
  res.json({ success: true, message: 'Budget removed.' });
}

async function getSqlLedger(req, res) {
  const [wallet, recentMongoTxns] = await Promise.all([
    Wallet.findOne({ userId: req.user._id }).lean(),
    Transaction.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(50).lean(),
  ]);

  syncUserAndWalletToSqlite({
    mongoId: req.user._id,
    fullName: req.user.fullName,
    email: req.user.email,
    mobile: req.user.mobile,
    smartPayId: req.user.smartPayId,
    role: req.user.role,
    balance: wallet ? wallet.balance : 0,
    currency: wallet?.currency || 'INR',
  });

  for (const t of recentMongoTxns) {
    recordSqlTransaction({
      referenceId: t.referenceId,
      userMongoId: req.user._id,
      amount: t.amount,
      direction: t.direction,
      category: t.category,
      status: t.status,
      recipientName: t.recipientName || t.recipientIdentifier,
      description: t.description,
      createdAt: t.createdAt,
    });
  }

  const summary = getJoinedUserWalletSummary(req.user._id);
  const transactions = getJoinedUserTransactions(req.user._id, {
    category: req.query.category || '',
    search: req.query.search || '',
    sortDir: req.query.sortDir || 'DESC',
    limit: req.query.limit || 25,
  });

  res.json({
    success: true,
    data: {
      summary,
      transactions,
    },
  });
}

module.exports = {
  getOverview,
  getMonthlyTrends,
  getCategoriesBreakdown,
  getBudgets,
  upsertBudget,
  deleteBudget,
  getSqlLedger,
};
