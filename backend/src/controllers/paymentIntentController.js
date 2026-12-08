const { z } = require('zod');
const paymentIntentService = require('../services/paymentIntentService');
const { TRANSACTION_CATEGORIES, TRUST_OPTIONS } = require('../constants');
const ApiError = require('../utils/ApiError');

const createIntentSchema = z.object({
  recipientIdentifier: z.string().trim().min(3, 'Recipient identifier is required'),
  amount: z.coerce.number().positive('Amount must be greater than zero').max(100000),
  description: z.string().trim().max(250).optional().default(''),
  category: z.enum(Object.values(TRANSACTION_CATEGORIES)).optional().default(TRANSACTION_CATEGORIES.TRANSFER),
  simulateFailure: z.boolean().optional().default(false),
  paymentRequestId: z.string().nullable().optional(),
  qrToken: z.string().trim().max(80).nullable().optional(),
  deviceType: z.enum(['MOBILE', 'DESKTOP', 'LEGACY']).optional().default('LEGACY'),
  selectedFromContacts: z.boolean().optional().default(false),
  selectedContactPhone: z.string().trim().max(40).nullable().optional(),
});

const createQrIntentSchema = z.object({
  rawPayload: z.string().trim().min(1, 'QR payload is required'),
  expectedMerchantName: z.string().trim().max(120).optional().default(''),
  scanMethod: z.enum(['CAMERA', 'IMAGE_UPLOAD', 'MANUAL_PAYLOAD']).optional().default('CAMERA'),
  allowRiskyProceed: z.boolean().optional().default(false),
});

const submitQrDetailsSchema = z.object({
  amount: z.coerce.number().positive('Amount must be greater than zero').max(100000).optional(),
  note: z.string().trim().max(250).optional().default(''),
});

const verifyPinSchema = z.object({
  pin: z.string().trim().regex(/^(?:\d{4}|\d{6})$/, 'Enter your 6-digit or 4-digit SmartPay transaction PIN'),
});

const verifyTransactionPinBodySchema = z.object({
  intentId: z.string().trim().min(10, 'Payment intent ID is required'),
  pin: z.string().trim().regex(/^(?:\d{4}|\d{6})$/, 'Enter your 6-digit or 4-digit SmartPay transaction PIN'),
});

const trustSchema = z.object({
  trustSelection: z.enum(Object.values(TRUST_OPTIONS)),
  cautionAcknowledged: z.boolean().optional().default(false),
  authorizationChallenge: z.string().min(10, 'Authorization challenge is required'),
});

const confirmSchema = z.object({
  authorizationChallenge: z.string().min(10, 'Authorization challenge is required'),
  idempotencyKey: z.string().trim().max(120).optional(),
});

async function createIntent(req, res) {
  const parsed = createIntentSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid payment details', 'VALIDATION_ERROR');
  }
  const intent = await paymentIntentService.createPaymentIntent({
    user: req.user,
    ...parsed.data,
  });
  res.status(201).json({
    success: true,
    message: 'Payment draft created. Proceed to payment review.',
    data: { intent },
  });
}

async function updateDraft(req, res) {
  const parsed = createIntentSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid payment details', 'VALIDATION_ERROR');
  }
  const intent = await paymentIntentService.updatePaymentIntentDraft({
    user: req.user,
    intentId: req.params.id,
    ...parsed.data,
  });
  res.json({
    success: true,
    message: 'Payment draft updated. Proceed to payment review.',
    data: { intent },
  });
}

async function editIntent(req, res) {
  const intent = await paymentIntentService.returnIntentToDraft({
    userId: req.user._id,
    intentId: req.params.id,
  });
  res.json({ success: true, data: { intent } });
}

async function reviewIntent(req, res) {
  const intent = await paymentIntentService.reviewPaymentIntent({
    userId: req.user._id,
    intentId: req.params.id,
  });
  res.json({
    success: true,
    message: 'Payment details reviewed. Proceed to SmartPay PIN verification.',
    data: { intent },
  });
}

async function getIntent(req, res) {
  const intent = await paymentIntentService.getPaymentIntentState(req.user._id, req.params.id);
  res.json({ success: true, data: { intent } });
}

async function verifyPin(req, res) {
  const parsed = verifyPinSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid PIN format', 'VALIDATION_ERROR');
  }
  const data = await paymentIntentService.verifyIntentPin({
    userId: req.user._id,
    intentId: req.params.id,
    pin: parsed.data.pin,
  });
  res.json({
    success: true,
    message: 'SmartPay transaction PIN verified.',
    data,
  });
}

async function verifyTransactionPinEndpoint(req, res) {
  const parsed = verifyTransactionPinBodySchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid PIN verification request', 'VALIDATION_ERROR');
  }
  const data = await paymentIntentService.verifyIntentPin({
    userId: req.user._id,
    intentId: parsed.data.intentId,
    pin: parsed.data.pin,
  });
  res.json({
    success: true,
    message: 'SmartPay transaction PIN verified.',
    data,
  });
}

async function checkIntentRisk(req, res) {
  const risk = await paymentIntentService.getIntentRiskAssessment({
    userId: req.user._id,
    intentId: req.params.id,
  });
  res.json({ success: true, data: risk });
}

async function submitTrust(req, res) {
  const parsed = trustSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid trust input', 'VALIDATION_ERROR');
  }
  const data = await paymentIntentService.submitIntentTrust({
    userId: req.user._id,
    intentId: req.params.id,
    ...parsed.data,
  });
  res.json({
    success: true,
    message: data.cancelled ? 'Payment cancelled.' : 'Recipient trust choice recorded.',
    data,
  });
}

async function confirmPayment(req, res) {
  const parsed = confirmSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid authorization challenge', 'VALIDATION_ERROR');
  }
  const idempotencyKey = req.headers['idempotency-key'] || parsed.data.idempotencyKey || null;
  const data = await paymentIntentService.confirmAndExecuteIntent({
    user: req.user,
    intentId: req.params.id,
    authorizationChallenge: parsed.data.authorizationChallenge,
    idempotencyKey,
  });
  res.status(data.failed ? 200 : 201).json({
    success: !data.failed,
    message: data.failed
      ? 'Payment failed; wallet balance unchanged.'
      : data.pending
      ? 'Payment is currently processing.'
      : 'Payment completed successfully.',
    data,
  });
}

async function createQrIntent(req, res) {
  const parsed = createQrIntentSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid QR scan request', 'VALIDATION_ERROR');
  }
  const result = await paymentIntentService.createQrPaymentIntent({
    user: req.user,
    ...parsed.data,
  });
  res.status(result.intent ? 201 : 200).json({
    success: true,
    message: result.requiresShieldReview
      ? 'QR Shield detected security warnings. Review before continuing.'
      : 'QR payment intent created. Proceed to payment details.',
    data: result,
  });
}

async function submitQrDetails(req, res) {
  const parsed = submitQrDetailsSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid payment details', 'VALIDATION_ERROR');
  }
  const intent = await paymentIntentService.submitQrPaymentDetails({
    userId: req.user._id,
    intentId: req.params.id,
    ...parsed.data,
  });
  res.json({
    success: true,
    message: 'Payment details saved. Proceed to SmartPay Transaction PIN verification.',
    data: { intent },
  });
}

async function cancelIntent(req, res) {
  const intent = await paymentIntentService.cancelPaymentIntent({
    userId: req.user._id,
    intentId: req.params.id,
  });
  res.json({ success: true, message: 'Payment cancelled.', data: { intent } });
}

module.exports = {
  createIntent,
  createQrIntent,
  submitQrDetails,
  updateDraft,
  editIntent,
  reviewIntent,
  getIntent,
  verifyPin,
  verifyTransactionPinEndpoint,
  checkIntentRisk,
  submitTrust,
  confirmPayment,
  cancelIntent,
};
