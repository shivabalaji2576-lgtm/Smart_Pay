const { Transaction, LedgerEntry } = require('../models/Transaction');
const ApiError = require('../utils/ApiError');
const { parsePagination } = require('../utils/helpers');
const { generateTransactionReceiptPdf } = require('../services/pdfReceiptService');
const { pipeTransactionsCsvToStream, pipeBufferToStream } = require('../utils/streamProcessor');

function buildTransactionFilter(userId, query = {}) {
  const filter = { userId };

  if (query.status) filter.status = query.status;
  if (query.category) filter.category = query.category;
  if (query.type) filter.type = query.type;
  if (query.direction) filter.direction = query.direction;

  if (query.startDate || query.endDate) {
    filter.createdAt = {};
    if (query.startDate) filter.createdAt.$gte = new Date(query.startDate);
    if (query.endDate) {
      const end = new Date(query.endDate);
      end.setHours(23, 59, 59, 999);
      filter.createdAt.$lte = end;
    }
  }

  if (query.search) {
    const q = String(query.search).trim();
    filter.$or = [
      { referenceId: { $regex: q, $options: 'i' } },
      { recipientIdentifier: { $regex: q, $options: 'i' } },
      { recipientName: { $regex: q, $options: 'i' } },
      { description: { $regex: q, $options: 'i' } },
    ];
  }

  return filter;
}

async function listTransactions(req, res) {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = buildTransactionFilter(req.user._id, req.query);
  const sortOrder = String(req.query.sortOrder || 'desc').toLowerCase() === 'asc' ? 1 : -1;

  const [transactions, total] = await Promise.all([
    Transaction.find(filter).sort({ createdAt: sortOrder }).skip(skip).limit(limit),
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

async function exportTransactionsCsv(req, res) {
  const filter = buildTransactionFilter(req.user._id, req.query);
  const txns = await Transaction.find(filter).sort({ createdAt: -1 }).limit(500).lean();

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="SmartPay-Transactions.csv"');

  // Module 7: Readable -> Transform -> Duplex -> Response stream pipeline
  await pipeTransactionsCsvToStream(txns, res);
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
  res.setHeader('Content-Length', String(pdfBuffer.length));
  await pipeBufferToStream(pdfBuffer, res);
}

module.exports = {
  listTransactions,
  exportTransactionsCsv,
  getTransactionById,
  downloadReceipt,
};
