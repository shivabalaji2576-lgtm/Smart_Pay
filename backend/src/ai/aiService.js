const Wallet = require('../models/Wallet');
const { Transaction } = require('../models/Transaction');
const { BillPayment, RechargeTransaction } = require('../models/RechargeAndBill');
const { Subscription } = require('../models/Subscription');
const { Refund, Budget, ChatbotConversation } = require('../models/SupportAndGovernance');
const { TRANSACTION_STATUSES } = require('../constants');

/**
 * Strictly gathers financial context scoped ONLY to the authenticated userId.
 */
async function buildUserFinancialContext(userId) {
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const [
    wallet,
    recentTransactions,
    monthlyDebits,
    failedTransactions,
    dueBills,
    subscriptions,
    recentRecharges,
    refunds,
    budgets,
  ] = await Promise.all([
    Wallet.findOne({ userId }).lean(),
    Transaction.find({ userId }).sort({ createdAt: -1 }).limit(10).lean(),
    Transaction.find({
      userId,
      direction: 'DEBIT',
      status: TRANSACTION_STATUSES.SUCCESS,
      createdAt: { $gte: startOfMonth },
    }).lean(),
    Transaction.find({ userId, status: TRANSACTION_STATUSES.FAILED }).sort({ createdAt: -1 }).limit(5).lean(),
    BillPayment.find({ userId, status: { $in: ['DUE', 'OVERDUE'] } }).sort({ dueDate: 1 }).lean(),
    Subscription.find({ userId }).sort({ nextRenewalDate: 1 }).lean(),
    RechargeTransaction.find({ userId }).sort({ createdAt: -1 }).limit(5).lean(),
    Refund.find({ userId }).sort({ createdAt: -1 }).limit(5).lean(),
    Budget.find({ userId, month: monthKey }).lean(),
  ]);

  const totalMonthlySpending = monthlyDebits.reduce((sum, t) => sum + t.amount, 0);
  const categoryBreakdown = {};
  for (const t of monthlyDebits) {
    categoryBreakdown[t.category] = (categoryBreakdown[t.category] || 0) + t.amount;
  }

  return {
    walletBalance: wallet?.balance ?? 0,
    monthKey,
    totalMonthlySpending,
    categoryBreakdown,
    recentTransactions: recentTransactions.map((t) => ({
      referenceId: t.referenceId,
      amount: t.amount,
      direction: t.direction,
      type: t.type,
      category: t.category,
      status: t.status,
      recipientName: t.recipientName || t.recipientIdentifier,
      description: t.description,
      failureReason: t.failureReason,
      date: t.createdAt,
    })),
    failedTransactions,
    dueBills,
    subscriptions,
    recentRecharges,
    refunds,
    budgets,
  };
}

function generateRuleBasedResponse(message, ctx, user) {
  const q = String(message || '').toLowerCase();

  // Safety guard: refuse executing payments or cancelling subscriptions directly
  if (
    /\b(send|transfer|pay|deduct)\s+.*(\d+|rupees|inr|₹|money)\b/i.test(q) ||
    /\b(cancel|stop|pause)\s+(my\s+)?subscription\b/i.test(q)
  ) {
    return (
      'For your security, SmartPay Assistant cannot independently execute payments, wallet transfers, or subscription cancellations. ' +
      'Please review details and confirm directly from the **Send Money** or **Smart AutoPay** page.'
    );
  }

  if (q.includes('password') || q.includes('otp') || q.includes('pin')) {
    return 'Security reminder: SmartPay Assistant will never ask for or process your password, OTP, or UPI PIN.';
  }

  // Monthly spending & category spending
  if (q.includes('spend') && (q.includes('food') || q.includes('shopping'))) {
    const food = ctx.categoryBreakdown.FOOD || 0;
    const shopping = ctx.categoryBreakdown.SHOPPING || 0;
    return `This month (${ctx.monthKey}), your simulated spending is:\n• Food: ₹${food.toLocaleString('en-IN')}\n• Shopping: ₹${shopping.toLocaleString('en-IN')}\n• Combined: ₹${(food + shopping).toLocaleString('en-IN')}`;
  }

  if (q.includes('spend') && q.includes('month')) {
    const breakdownLines = Object.entries(ctx.categoryBreakdown)
      .map(([cat, amt]) => `• ${cat}: ₹${amt.toLocaleString('en-IN')}`)
      .join('\n');
    return `Your total simulated spending for ${ctx.monthKey} is **₹${ctx.totalMonthlySpending.toLocaleString('en-IN')}**.\n${
      breakdownLines || 'No completed debit transactions this month yet.'
    }`;
  }

  if (q.includes('last') && (q.includes('transaction') || q.includes('five') || q.includes('5'))) {
    const lastFive = ctx.recentTransactions.slice(0, 5);
    if (!lastFive.length) return 'You do not have any recorded transactions yet.';
    const lines = lastFive.map(
      (t, idx) =>
        `${idx + 1}. ${t.referenceId} — ₹${t.amount} (${t.direction}, ${t.status}) — ${t.recipientName || t.description}`
    );
    return `Here are your last ${lastFive.length} simulated transactions:\n${lines.join('\n')}`;
  }

  if (q.includes('bill') && (q.includes('due') || q.includes('upcoming') || q.includes('soon'))) {
    if (!ctx.dueBills.length) return 'You have no upcoming due bills right now.';
    const lines = ctx.dueBills.map(
      (b) =>
        `• ${b.providerName} (${b.consumerNumber}): ₹${b.amount} due on ${new Date(b.dueDate).toLocaleDateString('en-IN')}`
    );
    return `Upcoming simulated bills due soon:\n${lines.join('\n')}\nYou can review and pay them in **Recharge & Bills**.`;
  }

  if (q.includes('recharge') && (q.includes('fail') || q.includes('why') || q.includes('history'))) {
    const failedRecharge = ctx.recentRecharges.find((r) => r.status === 'FAILED') ||
      ctx.failedTransactions.find((t) => t.type === 'RECHARGE');
    if (q.includes('fail')) {
      if (!failedRecharge) {
        return 'None of your recent recharges failed. All recent simulated recharges succeeded.';
      }
      return `Your last failed recharge (₹${failedRecharge.amount} for ${
        failedRecharge.customerNumber || failedRecharge.recipientIdentifier
      }) failed because: "${
        failedRecharge.failureReason || 'Simulated provider timeout'
      }". No funds were deducted from your wallet.`;
    }
    if (!ctx.recentRecharges.length) return 'You have no recharge history yet.';
    return ctx.recentRecharges
      .map((r) => `• ${r.providerName} (${r.customerNumber}): ₹${r.amount} — ${r.status}`)
      .join('\n');
  }

  if (q.includes('fail')) {
    if (!ctx.failedTransactions.length) {
      return 'You have no failed transactions in your recent history.';
    }
    return ctx.failedTransactions
      .map((t) => `• ${t.referenceId} (₹${t.amount}): ${t.failureReason || 'Simulated processing error'}`)
      .join('\n');
  }

  if (q.includes('refund')) {
    if (!ctx.refunds.length) {
      return 'You have no refund requests on record. You can request a refund on eligible transactions from the **Transactions** or **Refunds & Disputes** page.';
    }
    return ctx.refunds
      .map((r) => `• ${r.refundRef}: ₹${r.amount} — Status: ${r.status}`)
      .join('\n');
  }

  if (q.includes('subscription') || q.includes('autopay') || q.includes('renewal')) {
    if (!ctx.subscriptions.length) return 'You have no active Smart AutoPay subscriptions.';
    return ctx.subscriptions
      .map(
        (s) =>
          `• ${s.name} (${s.serviceProvider}): ₹${s.amount}/${s.billingFrequency} — Status: **${s.status}** (Mandate: ${s.mandateStatus}), Next renewal: ${new Date(
            s.nextRenewalDate
          ).toLocaleDateString('en-IN')}`
      )
      .join('\n');
  }

  if (q.includes('budget') || q.includes('save') || q.includes('tip')) {
    const overallBudget = ctx.budgets.find((b) => b.category === 'OVERALL');
    const budgetText = overallBudget
      ? `Your overall monthly budget is ₹${overallBudget.limitAmount.toLocaleString('en-IN')}, and you have spent ₹${ctx.totalMonthlySpending.toLocaleString('en-IN')} so far.`
      : 'You have not set an overall monthly budget yet.';
    return `${budgetText}\nTip: Review recurring mandates in **Smart AutoPay** and pause unused subscriptions to reduce fixed monthly expenses.`;
  }

  if (q.includes('fraud') || q.includes('risk') || q.includes('qr') || q.includes('warning')) {
    return (
      'SmartPay includes **Recipient Trust** and **QR Shield**:\n' +
      '• Recipient Trust evaluates fraud reports and known risk identifiers before you send money.\n' +
      '• QR Shield verifies merchant QR destinations against registered merchant details to detect swapped QR stickers.\n' +
      'Never proceed with a transfer if a recipient shows HIGH RISK or a QR shows DESTINATION MISMATCH.'
    );
  }

  if (q.includes('balance') || q.includes('wallet')) {
    return `Your current simulated SmartPay wallet balance is **₹${ctx.walletBalance.toLocaleString('en-IN')}**.`;
  }

  return (
    `Hello ${user.fullName}! I am **SmartPay Assistant** (using rule-based financial analysis). ` +
    `Your current simulated wallet balance is ₹${ctx.walletBalance.toLocaleString('en-IN')} and monthly spending is ₹${ctx.totalMonthlySpending.toLocaleString('en-IN')}. ` +
    `You can ask me:\n• "How much did I spend this month?"\n• "Show my last five transactions"\n• "Which bills are due soon?"\n• "Why did my last recharge fail?"\n• "How much did I spend on food and shopping?"`
  );
}

async function chatWithAssistant({ user, message, conversationId = null }) {
  const ctx = await buildUserFinancialContext(user._id);
  const mode = 'RULE_BASED_FALLBACK';
  const reply = generateRuleBasedResponse(message, ctx, user);

  let convo;
  if (conversationId) {
    convo = await ChatbotConversation.findOne({ _id: conversationId, userId: user._id });
  }
  if (!convo) {
    convo = new ChatbotConversation({
      userId: user._id,
      title: String(message).slice(0, 50),
      messages: [],
    });
  }

  convo.messages.push({ role: 'user', content: message, mode });
  convo.messages.push({ role: 'assistant', content: reply, mode });
  await convo.save();

  return {
    conversationId: convo._id,
    reply,
    mode,
    messages: convo.messages,
  };
}

module.exports = {
  buildUserFinancialContext,
  chatWithAssistant,
};
