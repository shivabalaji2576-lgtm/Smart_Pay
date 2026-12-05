const { Transaction, LedgerEntry } = require('../models/Transaction');
const ApiError = require('../utils/ApiError');
const { parsePagination } = require('../utils/helpers');
const { generateTransactionReceiptPdf } = require('../services/pdfReceiptService');

async function listTransactions(req, res) {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { userId: req.user._id };

  if (req.query.status) filter.status = req.query.status;
  if (req.query.category) filter.category = req.query.category;
  if (req.query.type) filter.type = req.query.type;
  if (req.query.direction) filter.direction = req.query.direction;

  if (req.query.startDate || req.query.endDate) {
    filter.createdAt = {};
    if (req.query.startDate) filter.createdAt.$gte = new Date(req.query.startDate);
    if (req.query.endDate) {
      const end = new Date(req.query.endDate);
      end.setHours(23, 59, 59, 999);
      filter.createdAt.$lte = end;
    }
  }

  if (req.query.search) {
    const q = String(req.query.search).trim();
    filter.$or = [
      { referenceId: { $regex: q, $options: 'i' } },
      { recipientIdentifier: { $regex: q, $options: 'i' } },
      { recipientName: { $regex: q, $options: 'i' } },
      { description: { $regex: q, $options: 'i' } },
    ];
  }

  const [transactions, total] = await Promise.all([
    Transaction.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Transaction.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: {
      transactions,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    },
  });
}

async function getTransactionById(req, res) {
  const txn = await Transaction.findOne({ _id: req.params.id, userId: req.user._id });
  if (!txn) {
    throw new ApiError(404, 'Transaction not found.', 'TRANSACTION_NOT_FOUND');
  }
  const ledgerEntries = await LedgerEntry.find({ transactionId: txn._id, userId: req.user._id });
  res.json({ success: true, data: { transaction: txn, ledgerEntries } });
}

async function downloadReceipt(req, res) {
  const txn = await Transaction.findOne({ _id: req.params.id, userId: req.user._id });
  if (!txn) {
    throw new ApiError(404, 'Transaction not found.', 'TRANSACTION_NOT_FOUND');
  }

  const pdfBuffer = await generateTransactionReceiptPdf(txn, req.user);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="SmartPay-Receipt-${txn.referenceId}.pdf"`);
  res.send(pdfBuffer);
}

module.exports = {
  listTransactions,
  getTransactionById,
  downloadReceipt,
};
