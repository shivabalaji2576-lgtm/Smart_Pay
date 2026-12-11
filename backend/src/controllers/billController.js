const { ServiceProvider, SavedBiller, BillPayment } = require('../models/RechargeAndBill');
const rechargeBillService = require('../services/rechargeBillService');
const ApiError = require('../utils/ApiError');
const { parsePagination } = require('../utils/helpers');

async function getProviders(req, res) {
  const filter = { isActive: true };
  if (req.query.category) filter.category = req.query.category;
  if (req.query.search) filter.name = { $regex: req.query.search, $options: 'i' };

  const providers = await ServiceProvider.find(filter).sort({ category: 1, name: 1 });
  res.json({ success: true, data: { providers } });
}

async function fetchBill(req, res) {
  const bill = await rechargeBillService.fetchSimulatedBill({
    userId: req.user._id,
    category: req.body.category,
    providerCode: req.body.providerCode,
    consumerNumber: req.body.consumerNumber,
  });
  res.json({ success: true, data: { bill } });
}

async function payBill(req, res) {
  const idempotencyKey = req.headers['idempotency-key'] || req.body.idempotencyKey;
  const result = await rechargeBillService.payBill({
    user: req.user,
    billId: req.body.billId,
    category: req.body.category,
    providerCode: req.body.providerCode,
    consumerNumber: req.body.consumerNumber,
    amount: req.body.amount,
    idempotencyKey,
    billDetails: req.body.billDetails,
    saveBiller: Boolean(req.body.saveBiller),
    transactionPin: req.body.transactionPin,
  });

  res.status(result.deduplicated ? 200 : 201).json({
    success: true,
    message: result.deduplicated ? 'Duplicate bill payment prevented.' : 'Simulated bill payment completed.',
    data: result,
  });
}

async function getHistory(req, res) {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { userId: req.user._id };
  if (req.query.status) filter.status = req.query.status;
  if (req.query.category) filter.category = req.query.category;

  const [bills, total] = await Promise.all([
    BillPayment.find(filter).sort({ dueDate: 1, createdAt: -1 }).skip(skip).limit(limit),
    BillPayment.countDocuments(filter),
  ]);
  res.json({ success: true, data: { bills, pagination: { page, limit, total } } });
}

async function getSavedBillers(req, res) {
  const billers = await SavedBiller.find({ userId: req.user._id }).sort({ isFavorite: -1, lastUsedAt: -1 });
  res.json({ success: true, data: { billers } });
}

async function saveBiller(req, res) {
  const { category, providerCode, providerName, customerNumber, nickname, isFavorite } = req.body;
  if (!category || !providerCode || !customerNumber) {
    throw new ApiError(400, 'category, providerCode, and customerNumber are required.', 'VALIDATION_ERROR');
  }
  const biller = await SavedBiller.findOneAndUpdate(
    { userId: req.user._id, category, providerCode: providerCode.toUpperCase(), customerNumber },
    {
      providerName: providerName || providerCode,
      nickname: nickname || '',
      isFavorite: Boolean(isFavorite),
      lastUsedAt: new Date(),
    },
    { upsert: true, returnDocument: 'after' }
  );
  res.status(201).json({ success: true, data: { biller } });
}

async function deleteSavedBiller(req, res) {
  const deleted = await SavedBiller.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
  if (!deleted) throw new ApiError(404, 'Saved biller not found.', 'NOT_FOUND');
  res.json({ success: true, message: 'Saved biller deleted.' });
}

async function getReminders(req, res) {
  const dueBills = await BillPayment.find({
    userId: req.user._id,
    status: { $in: ['DUE', 'OVERDUE'] },
  }).sort({ dueDate: 1 });
  res.json({ success: true, data: { reminders: dueBills } });
}

module.exports = {
  getProviders,
  fetchBill,
  payBill,
  getHistory,
  getSavedBillers,
  saveBiller,
  deleteSavedBiller,
  getReminders,
};
