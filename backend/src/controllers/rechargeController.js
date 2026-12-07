const { ServiceProvider, RechargePlan, RechargeTransaction } = require('../models/RechargeAndBill');
const { BILL_CATEGORIES } = require('../constants');
const rechargeBillService = require('../services/rechargeBillService');
const { parsePagination } = require('../utils/helpers');

async function getProviders(req, res) {
  const filter = {
    isActive: true,
    category: { $in: [BILL_CATEGORIES.MOBILE_PREPAID, BILL_CATEGORIES.DTH, BILL_CATEGORIES.FASTAG] },
  };
  if (req.query.category) filter.category = req.query.category;
  if (req.query.search) filter.name = { $regex: req.query.search, $options: 'i' };

  const providers = await ServiceProvider.find(filter).sort({ name: 1 });
  res.json({ success: true, data: { providers } });
}

async function getPlans(req, res) {
  const filter = {};
  if (req.query.providerCode) filter.providerCode = req.query.providerCode.toUpperCase();
  if (req.query.category) filter.category = req.query.category;
  if (req.query.popular === 'true') filter.isPopular = true;

  const plans = await RechargePlan.find(filter).sort({ amount: 1 });
  res.json({ success: true, data: { plans } });
}

async function submitRecharge(req, res) {
  const idempotencyKey = req.headers['idempotency-key'] || req.body.idempotencyKey;
  const result = await rechargeBillService.submitRecharge({
    user: req.user,
    category: req.body.category,
    providerCode: req.body.providerCode,
    customerNumber: req.body.customerNumber,
    planId: req.body.planId,
    amount: req.body.amount,
    idempotencyKey,
    simulateFailure: Boolean(req.body.simulateFailure),
    saveBiller: Boolean(req.body.saveBiller),
    transactionPin: req.body.transactionPin,
  });

  res.status(result.failed || result.deduplicated ? 200 : 201).json({
    success: !result.failed,
    message: result.failed
      ? 'Simulated recharge failed; wallet balance unchanged.'
      : result.deduplicated
      ? 'Duplicate recharge prevented.'
      : 'Simulated recharge completed.',
    data: result,
  });
}

async function getHistory(req, res) {
  const { page, limit, skip } = parsePagination(req.query);
  const [history, total] = await Promise.all([
    RechargeTransaction.find({ userId: req.user._id }).sort({ createdAt: -1 }).skip(skip).limit(limit),
    RechargeTransaction.countDocuments({ userId: req.user._id }),
  ]);
  res.json({ success: true, data: { history, pagination: { page, limit, total } } });
}

module.exports = {
  getProviders,
  getPlans,
  submitRecharge,
  getHistory,
};
