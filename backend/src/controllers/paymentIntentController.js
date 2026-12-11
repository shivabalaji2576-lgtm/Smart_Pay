const paymentIntentService = require('../services/paymentIntentService');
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

const PIN_PATTERN = /^(?:\d{4}|\d{6})$/;

const createIntentSchema = createSchema((body) => {
  const recipientIdentifier = checkString(body.recipientIdentifier, { min: 3, patternMessage: 'Recipient identifier is required' });
  if (recipientIdentifier.error) return fail('recipientIdentifier', 'Recipient identifier is required');

  const amount = checkNumber(body.amount, { label: 'Amount', positive: true, max: 100000 });
  if (amount.error) return fail('amount', amount.error);

  const description = checkString(body.description, { required: false, max: 250, defaultValue: '' });
  if (description.error) return fail('description', description.error);

  const category = checkEnum(body.category, Object.values(TRANSACTION_CATEGORIES), {
    defaultValue: TRANSACTION_CATEGORIES.TRANSFER,
  });
  if (category.error) return fail('category', category.error);

  const simulateFailure = checkBoolean(body.simulateFailure, { defaultValue: false });
  if (simulateFailure.error) return fail('simulateFailure', simulateFailure.error);

  const paymentRequestId = body.paymentRequestId === null ? null : checkString(body.paymentRequestId, { required: false, trim: false }).value;
  const qrToken = body.qrToken === null ? null : checkString(body.qrToken, { required: false, max: 80 });
  if (qrToken && qrToken.error) return fail('qrToken', qrToken.error);

  const deviceType = checkEnum(body.deviceType, ['MOBILE', 'DESKTOP', 'LEGACY'], { defaultValue: 'LEGACY' });
  if (deviceType.error) return fail('deviceType', deviceType.error);

  const selectedFromContacts = checkBoolean(body.selectedFromContacts, { defaultValue: false });
  if (selectedFromContacts.error) return fail('selectedFromContacts', selectedFromContacts.error);

  const selectedContactPhone =
    body.selectedContactPhone === null ? null : checkString(body.selectedContactPhone, { required: false, max: 40 }).value;

  return ok({
    recipientIdentifier: recipientIdentifier.value,
    amount: amount.value,
    description: description.value,
    category: category.value,
    simulateFailure: simulateFailure.value,
    paymentRequestId,
    qrToken: qrToken === null ? null : qrToken.value,
    deviceType: deviceType.value,
    selectedFromContacts: selectedFromContacts.value,
    selectedContactPhone,
  });
});

const createQrIntentSchema = createSchema((body) => {
  const rawPayload = checkString(body.rawPayload, { min: 1, patternMessage: 'QR payload is required' });
  if (rawPayload.error) return fail('rawPayload', 'QR payload is required');
  const expectedMerchantName = checkString(body.expectedMerchantName, { required: false, max: 120, defaultValue: '' });
  const scanMethod = checkEnum(body.scanMethod, ['CAMERA', 'IMAGE_UPLOAD', 'MANUAL_PAYLOAD'], { defaultValue: 'CAMERA' });
  if (scanMethod.error) return fail('scanMethod', scanMethod.error);
  const allowRiskyProceed = checkBoolean(body.allowRiskyProceed, { defaultValue: false });
  if (allowRiskyProceed.error) return fail('allowRiskyProceed', allowRiskyProceed.error);

  return ok({
    rawPayload: rawPayload.value,
    expectedMerchantName: expectedMerchantName.value,
    scanMethod: scanMethod.value,
    allowRiskyProceed: allowRiskyProceed.value,
  });
});

const submitQrDetailsSchema = createSchema((body) => {
  const amount = checkNumber(body.amount, { label: 'Amount', required: false, positive: true, max: 100000 });
  if (amount.error) return fail('amount', amount.error);
  const note = checkString(body.note, { required: false, max: 250, defaultValue: '' });
  return ok({ amount: amount.value, note: note.value });
});

const verifyPinSchema = createSchema((body) => {
  const pin = checkString(body.pin, { pattern: PIN_PATTERN, patternMessage: 'Enter your 6-digit or 4-digit SmartPay transaction PIN' });
  if (pin.error) return fail('pin', pin.error);
  return ok({ pin: pin.value });
});

const verifyTransactionPinBodySchema = createSchema((body) => {
  const intentId = checkString(body.intentId, { min: 10, patternMessage: 'Payment intent ID is required' });
  if (intentId.error) return fail('intentId', 'Payment intent ID is required');
  const pin = checkString(body.pin, { pattern: PIN_PATTERN, patternMessage: 'Enter your 6-digit or 4-digit SmartPay transaction PIN' });
  if (pin.error) return fail('pin', pin.error);
  return ok({ intentId: intentId.value, pin: pin.value });
});

const trustSchema = createSchema((body) => {
  const trustSelection = checkEnum(body.trustSelection, Object.values(TRUST_OPTIONS));
  if (trustSelection.error) return fail('trustSelection', trustSelection.error);
  const cautionAcknowledged = checkBoolean(body.cautionAcknowledged, { defaultValue: false });
  if (cautionAcknowledged.error) return fail('cautionAcknowledged', cautionAcknowledged.error);
  const authorizationChallenge = checkString(body.authorizationChallenge, { min: 10, trim: false, patternMessage: 'Authorization challenge is required' });
  if (authorizationChallenge.error) return fail('authorizationChallenge', 'Authorization challenge is required');

  return ok({
    trustSelection: trustSelection.value,
    cautionAcknowledged: cautionAcknowledged.value,
    authorizationChallenge: authorizationChallenge.value,
  });
});

const confirmSchema = createSchema((body) => {
  const authorizationChallenge = checkString(body.authorizationChallenge, { min: 10, trim: false, patternMessage: 'Authorization challenge is required' });
  if (authorizationChallenge.error) return fail('authorizationChallenge', 'Authorization challenge is required');
  const idempotencyKey = checkString(body.idempotencyKey, { required: false, max: 120 });
  return ok({
    authorizationChallenge: authorizationChallenge.value,
    idempotencyKey: idempotencyKey.value,
  });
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
