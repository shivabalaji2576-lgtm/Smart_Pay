const QRCode = require('qrcode');
const { Merchant, MerchantVerification } = require('../models/Merchant');
const { Transaction } = require('../models/Transaction');
const { PaymentRequest } = require('../models/Beneficiary');
const { Refund } = require('../models/SupportAndGovernance');
const { ROLES, MERCHANT_VERIFICATION_STATUSES } = require('../constants');
const ApiError = require('../utils/ApiError');
const { generateReference } = require('../utils/helpers');
const { logAudit } = require('../services/auditService');

async function getMerchantDashboard(req, res) {
  const merchant = await Merchant.findOne({ userId: req.user._id });
  if (!merchant) {
    throw new ApiError(404, 'Merchant profile not found for this account.', 'MERCHANT_NOT_FOUND');
  }

  const [incomingTxns, verifications, paymentRequests] = await Promise.all([
    Transaction.find({ userId: req.user._id, direction: 'CREDIT' }).sort({ createdAt: -1 }).limit(25),
    MerchantVerification.find({ merchantId: merchant._id }).sort({ createdAt: -1 }).limit(5),
    PaymentRequest.find({ requesterUserId: req.user._id }).sort({ createdAt: -1 }).limit(15),
  ]);

  const merchantTxnIds = incomingTxns.map((t) => t.metadata?.linkedDebitTxnId).filter(Boolean);
  const refundRequests = await Refund.find({ transactionId: { $in: merchantTxnIds } }).sort({ createdAt: -1 });

  const qrPayloadObj = {
    protocol: 'SMARTPAY_QR_V1',
    destination: merchant.smartPayId,
    name: merchant.businessName,
    merchantName: merchant.businessName,
    qrDestinationId: merchant.qrDestinationId,
    type: 'MERCHANT',
  };
  const qrPayloadString = JSON.stringify(qrPayloadObj);
  const qrDataUrl = await QRCode.toDataURL(qrPayloadString, { width: 280, margin: 2 });

  res.json({
    success: true,
    data: {
      merchant,
      qrPayloadString,
      qrDataUrl,
      incomingTransactions: incomingTxns,
      verifications,
      paymentRequests,
      refundRequests,
    },
  });
}

async function getMerchantRecordsById(req, res) {
  const merchant = await Merchant.findById(req.params.id);
  if (!merchant) throw new ApiError(404, 'Merchant not found.', 'MERCHANT_NOT_FOUND');

  if (req.user.role !== ROLES.ADMIN && !merchant.userId.equals(req.user._id)) {
    throw new ApiError(403, 'You are not authorized to access another merchant’s records.', 'FORBIDDEN');
  }

  const transactions = await Transaction.find({ userId: merchant.userId }).sort({ createdAt: -1 }).limit(50);
  res.json({ success: true, data: { merchant, transactions } });
}

async function updateMerchantSettings(req, res) {
  const merchant = await Merchant.findOne({ userId: req.user._id });
  if (!merchant) throw new ApiError(404, 'Merchant not found.', 'MERCHANT_NOT_FOUND');

  const { businessName, category, address, website, registrationNumber } = req.body;
  if (businessName) merchant.businessName = String(businessName).trim();
  if (category) merchant.category = String(category).trim();
  if (address !== undefined) merchant.address = String(address).trim();
  if (website !== undefined) merchant.website = String(website).trim();
  if (registrationNumber !== undefined) merchant.registrationNumber = String(registrationNumber).trim();

  await merchant.save();
  res.json({ success: true, message: 'Merchant settings updated.', data: { merchant } });
}

async function submitVerificationRequest(req, res) {
  const merchant = await Merchant.findOne({ userId: req.user._id });
  if (!merchant) throw new ApiError(404, 'Merchant not found.', 'MERCHANT_NOT_FOUND');

  const { businessRegDocRef, taxId = '', notes = '' } = req.body;
  if (!businessRegDocRef || String(businessRegDocRef).trim().length < 3) {
    throw new ApiError(400, 'Business registration document reference is required.', 'VALIDATION_ERROR');
  }

  const verification = await MerchantVerification.create({
    merchantId: merchant._id,
    userId: req.user._id,
    businessRegDocRef: String(businessRegDocRef).trim(),
    taxId: String(taxId).trim(),
    notes: String(notes).trim(),
    status: MERCHANT_VERIFICATION_STATUSES.PENDING,
  });

  merchant.verificationStatus = MERCHANT_VERIFICATION_STATUSES.UNDER_REVIEW;
  await merchant.save();

  await logAudit({
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'MERCHANT_VERIFICATION_SUBMITTED',
    targetType: 'MerchantVerification',
    targetId: verification._id,
  });

  res.status(201).json({
    success: true,
    message: 'Merchant QR Shield verification request submitted.',
    data: { verification, merchant },
  });
}

async function createMerchantPaymentRequest(req, res) {
  const merchant = await Merchant.findOne({ userId: req.user._id });
  if (!merchant) throw new ApiError(404, 'Merchant not found.', 'MERCHANT_NOT_FOUND');

  const { payerIdentifier, amount, note = '' } = req.body;
  if (!payerIdentifier || !amount || Number(amount) <= 0) {
    throw new ApiError(400, 'Valid payerIdentifier and positive amount are required.', 'VALIDATION_ERROR');
  }

  const request = await PaymentRequest.create({
    requestRef: generateReference('MREQ'),
    requesterUserId: req.user._id,
    payerIdentifier: String(payerIdentifier).trim(),
    amount: Number(amount),
    note: `[${merchant.businessName}] ${note}`.trim(),
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  });

  res.status(201).json({ success: true, data: { request } });
}

module.exports = {
  getMerchantDashboard,
  getMerchantRecordsById,
  updateMerchantSettings,
  submitVerificationRequest,
  createMerchantPaymentRequest,
};
