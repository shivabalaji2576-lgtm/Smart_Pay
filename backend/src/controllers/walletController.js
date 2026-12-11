const walletService = require('../services/walletService');
const qrService = require('../services/qrService');
const { Transaction, LedgerEntry } = require('../models/Transaction');
const { PaymentRequest } = require('../models/Beneficiary');
const { LinkedBankAccount } = require('../models/OnboardingAndBank');
const {
  computeSimulatedBankBalance,
  generateDefaultIfsc,
  generateUniqueSimulatedAccountNumber,
} = require('../services/authService');
const { TRANSACTION_CATEGORIES, TRUST_OPTIONS } = require('../constants');
const {
  createSchema,
  fail,
  ok,
  checkString,
  checkNumber,
  checkEnum,
  checkBoolean,
} = require('../middleware/validate');
const ApiError = require('../utils/ApiError');
const { generateReference, parsePagination } = require('../utils/helpers');

const addMoneySchema = createSchema((body) => {
  const amount = checkNumber(body.amount, { positive: true, max: 100000 });
  if (amount.error) return fail('amount', amount.error);
  const method = checkString(body.method, { required: false, max: 60, defaultValue: 'SIMULATED_BANK_TRANSFER' });
  const idempotencyKey = checkString(body.idempotencyKey, { required: false, max: 100 });
  return ok({ amount: amount.value, method: method.value, idempotencyKey: idempotencyKey.value });
});

const transferSchema = createSchema((body) => {
  const recipientIdentifier = checkString(body.recipientIdentifier, { min: 3, patternMessage: 'Recipient identifier is required' });
  if (recipientIdentifier.error) return fail('recipientIdentifier', 'Recipient identifier is required');
  const amount = checkNumber(body.amount, { positive: true, max: 100000 });
  if (amount.error) return fail('amount', amount.error);
  const description = checkString(body.description, { required: false, max: 250, defaultValue: '' });
  const category = checkEnum(body.category, Object.values(TRANSACTION_CATEGORIES), {
    defaultValue: TRANSACTION_CATEGORIES.TRANSFER,
  });
  if (category.error) return fail('category', category.error);
  const idempotencyKey = checkString(body.idempotencyKey, { required: false, max: 100 });
  const trustSelection = checkEnum(body.trustSelection, [...Object.values(TRUST_OPTIONS), 'NOT_SPECIFIED'], {
    required: false,
  });
  if (trustSelection.error) return fail('trustSelection', trustSelection.error);
  const simulateFailure = checkBoolean(body.simulateFailure, { defaultValue: false });
  if (simulateFailure.error) return fail('simulateFailure', simulateFailure.error);
  const paymentRequestId = checkString(body.paymentRequestId, { required: false, trim: false });
  const qrToken = body.qrToken === null ? null : checkString(body.qrToken, { required: false, max: 80 });

  return ok({
    recipientIdentifier: recipientIdentifier.value,
    amount: amount.value,
    description: description.value,
    category: category.value,
    idempotencyKey: idempotencyKey.value,
    trustSelection: trustSelection.value,
    simulateFailure: simulateFailure.value,
    paymentRequestId: paymentRequestId.value,
    qrToken: qrToken === null ? null : qrToken.value,
  });
});

const createPaymentRequestSchema = createSchema((body) => {
  const payerIdentifier = checkString(body.payerIdentifier, { min: 3, patternMessage: 'Payer identifier is required' });
  if (payerIdentifier.error) return fail('payerIdentifier', 'Payer identifier is required');
  const amount = checkNumber(body.amount, { positive: true, max: 100000 });
  if (amount.error) return fail('amount', amount.error);
  const note = checkString(body.note, { required: false, max: 200, defaultValue: '' });
  return ok({ payerIdentifier: payerIdentifier.value, amount: amount.value, note: note.value });
});

async function getWallet(req, res) {
  const wallet = await walletService.getWalletByUserId(req.user._id);
  const { page, limit, skip } = parsePagination(req.query);

  const [ledgerEntries, totalLedger, linkedBanks] = await Promise.all([
    LedgerEntry.find({ userId: req.user._id }).sort({ createdAt: -1 }).skip(skip).limit(limit),
    LedgerEntry.countDocuments({ userId: req.user._id }),
    LinkedBankAccount.find({ userId: req.user._id }).sort({ isPrimary: -1, createdAt: -1 }),
  ]);

  res.json({
    success: true,
    data: {
      wallet,
      smartPayId: req.user.smartPayId,
      upiStyleId: req.user.upiStyleId,
      linkedBanks,
      ledgerEntries,
      pagination: { page, limit, total: totalLedger },
    },
  });
}

async function linkSimulatedBank(req, res) {
  const { bankName, ifscCode, accountNumber } = req.body;
  if (!bankName || !String(bankName).trim()) {
    throw new ApiError(400, 'Bank name is required.', 'VALIDATION_ERROR');
  }
  const hasManual = Boolean(accountNumber && String(accountNumber).trim());
  if (hasManual && !/^\d{6,18}$/.test(String(accountNumber).trim())) {
    throw new ApiError(400, 'Account number must be 6-18 digits.', 'VALIDATION_ERROR');
  }

  const generatedNumber = hasManual ? '' : await generateUniqueSimulatedAccountNumber();
  const accountLast4 = generatedNumber
    ? generatedNumber.slice(-4)
    : String(accountNumber).trim().slice(-4);
  const resolvedIfsc =
    ifscCode && String(ifscCode).trim()
      ? String(ifscCode).trim().toUpperCase()
      : generateDefaultIfsc(bankName);

  const existingCount = await LinkedBankAccount.countDocuments({ userId: req.user._id });
  const isFirstPrimary = existingCount === 0;
  let simulatedBankBalance = computeSimulatedBankBalance(bankName, accountLast4);
  if (isFirstPrimary) {
    const wallet = await walletService.getWalletByUserId(req.user._id);
    simulatedBankBalance = wallet.balance;
  }

  const bank = await LinkedBankAccount.create({
    userId: req.user._id,
    bankName: String(bankName).trim(),
    ifscCode: resolvedIfsc,
    accountLast4,
    simulatedAccountNumber: generatedNumber,
    accountHolderName: req.user.fullName,
    simulatedBankBalance,
    isPrimary: isFirstPrimary,
    isSimulated: true,
    syncWithWallet: isFirstPrimary,
  });

  res.status(201).json({
    success: true,
    message: 'Simulated bank account opened and linked.',
    data: { bank },
  });
}

async function addMoney(req, res) {
  const parsed = addMoneySchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid input', 'VALIDATION_ERROR');
  }
  const idempotencyKey = req.headers['idempotency-key'] || parsed.data.idempotencyKey;
  const result = await walletService.addMoney({
    user: req.user,
    amount: parsed.data.amount,
    method: parsed.data.method,
    idempotencyKey,
  });

  res.status(result.deduplicated ? 200 : 201).json({
    success: true,
    message: result.deduplicated
      ? 'Duplicate top-up request safely ignored; existing record returned.'
      : 'Simulated wallet top-up successful.',
    data: result,
  });
}

async function transfer(req, res) {
  const parsed = transferSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid transfer input', 'VALIDATION_ERROR');
  }

  const idempotencyKey = req.headers['idempotency-key'] || parsed.data.idempotencyKey;
  const result = await walletService.transferMoney({
    sender: req.user,
    ...parsed.data,
    idempotencyKey,
  });

  const statusCode = result.failed ? 200 : result.deduplicated ? 200 : 201;
  res.status(statusCode).json({
    success: !result.failed,
    message: result.failed
      ? 'Simulated payment failed; wallet balance unchanged.'
      : result.deduplicated
      ? 'Duplicate payment prevented; existing transaction returned.'
      : 'Simulated payment completed successfully.',
    data: result,
  });
}

async function getReceiveDetails(req, res) {
  const [incomingRequests, outgoingRequests, recentIncoming, activeQr] = await Promise.all([
    PaymentRequest.find({ payerUserId: req.user._id }).populate('requesterUserId', 'fullName smartPayId').sort({ createdAt: -1 }).limit(10),
    PaymentRequest.find({ requesterUserId: req.user._id }).sort({ createdAt: -1 }).limit(10),
    Transaction.find({ userId: req.user._id, direction: 'CREDIT' }).sort({ createdAt: -1 }).limit(10),
    qrService.getOrCreateActiveUserQr(req.user),
  ]);

  res.json({
    success: true,
    data: {
      smartPayId: req.user.smartPayId,
      upiStyleId: req.user.upiStyleId,
      mobile: req.user.mobile,
      personalQrPayload: activeQr.payloadString,
      personalQrToken: activeQr.qrToken,
      personalQrStatus: activeQr.status || 'ACTIVE',
      incomingRequests,
      outgoingRequests,
      recentIncoming,
    },
  });
}

async function createPaymentRequest(req, res) {
  const parsed = createPaymentRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid request', 'VALIDATION_ERROR');
  }

  let payerUser = null;
  try {
    payerUser = await walletService.resolveRecipient(parsed.data.payerIdentifier);
  } catch {
    payerUser = null;
  }

  const request = await PaymentRequest.create({
    requestRef: generateReference('REQ'),
    requesterUserId: req.user._id,
    payerUserId: payerUser ? payerUser._id : null,
    payerIdentifier: parsed.data.payerIdentifier,
    amount: parsed.data.amount,
    note: parsed.data.note,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  });

  res.status(201).json({
    success: true,
    message: 'Simulated payment request created.',
    data: { request },
  });
}

async function resolveRecipient(req, res) {
  const identifier = String(req.query.identifier || '').trim();
  if (!identifier) {
    throw new ApiError(400, 'Recipient identifier is required.', 'RECIPIENT_REQUIRED');
  }
  const target = await walletService.resolveRecipientTarget(identifier, {
    allowExternal: true,
    senderUserId: req.user._id,
  });
  const isSelf = Boolean(!target.isExternal && target.userId && target.userId.equals(req.user._id));
  res.json({
    success: true,
    data: {
      isSelf,
      isExternal: target.isExternal,
      identifier: target.identifier,
      displayName: target.displayName,
      isMerchant: Boolean(target.merchant),
      recipientMobile: target.recipientUser?.mobile || null,
    },
  });
}

module.exports = {
  getWallet,
  resolveRecipient,
  linkSimulatedBank,
  addMoney,
  transfer,
  getReceiveDetails,
  createPaymentRequest,
};
