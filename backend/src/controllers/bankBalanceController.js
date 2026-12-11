const bankBalanceService = require('../services/bankBalanceService');
const { createSchema, fail, ok, checkString, checkEnum } = require('../middleware/validate');
const ApiError = require('../utils/ApiError');

const FORBIDDEN_PIN_KEYS = new Set([
  'pin',
  'upipin',
  'upi_pin',
  'mpin',
  'atmpin',
  'bankpin',
  'cardpin',
]);

/**
 * Security boundary: SmartPay must NEVER accept, process, log, or store real bank UPI PINs.
 */
function assertNoUpiPinSubmitted(body) {
  if (!body || typeof body !== 'object') return;
  for (const key of Object.keys(body)) {
    if (FORBIDDEN_PIN_KEYS.has(key.toLowerCase())) {
      throw new ApiError(
        400,
        'SmartPay never collects, accepts, or stores bank UPI PINs. Complete authentication in the authorised UPI provider interface.',
        'UPI_PIN_NOT_PERMITTED_IN_SMARTPAY'
      );
    }
  }
}

const initiateSchema = createSchema((body) => {
  const linkedBankAccountId = checkString(body.linkedBankAccountId, { min: 10, patternMessage: 'Linked bank account ID is required' });
  if (linkedBankAccountId.error) return fail('linkedBankAccountId', 'Linked bank account ID is required');
  return ok({ linkedBankAccountId: linkedBankAccountId.value });
});

const completeSchema = createSchema((body) => {
  const providerSessionToken = checkString(body.providerSessionToken, { min: 10, patternMessage: 'Provider session token is required' });
  if (providerSessionToken.error) return fail('providerSessionToken', 'Provider session token is required');
  const simulatedOutcome = checkEnum(
    body.simulatedOutcome,
    ['SUCCESS', 'INVALID_PIN', 'CANCELLED', 'TIMEOUT', 'BANK_ERROR'],
    { defaultValue: 'SUCCESS' }
  );
  if (simulatedOutcome.error) return fail('simulatedOutcome', simulatedOutcome.error);
  return ok({ providerSessionToken: providerSessionToken.value, simulatedOutcome: simulatedOutcome.value });
});

const verifySimulatedPinSchema = createSchema((body) => {
  const providerSessionToken = checkString(body.providerSessionToken, { min: 10, patternMessage: 'Provider session token is required' });
  if (providerSessionToken.error) return fail('providerSessionToken', 'Provider session token is required');
  const simulatedSmartPayPin = checkString(body.simulatedSmartPayPin, {
    pattern: /^\d{4}$/,
    patternMessage: 'Enter your 4-digit SmartPay sandbox PIN',
  });
  if (simulatedSmartPayPin.error) return fail('simulatedSmartPayPin', simulatedSmartPayPin.error);
  return ok({ providerSessionToken: providerSessionToken.value, simulatedSmartPayPin: simulatedSmartPayPin.value });
});

async function listAccounts(req, res) {
  const data = await bankBalanceService.listMaskedLinkedAccounts(req.user._id);
  res.json({ success: true, data });
}

async function initiateEnquiry(req, res) {
  assertNoUpiPinSubmitted(req.body);
  const parsed = initiateSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid bank selection', 'VALIDATION_ERROR');
  }
  const data = await bankBalanceService.initiateBalanceEnquiry({
    user: req.user,
    linkedBankAccountId: parsed.data.linkedBankAccountId,
  });
  res.status(201).json({
    success: true,
    message: 'Authorised UPI balance enquiry initiated.',
    data,
  });
}

async function getEnquiry(req, res) {
  const enquiry = await bankBalanceService.getEnquiryDetails({
    userId: req.user._id,
    enquiryId: req.params.id,
  });
  res.json({ success: true, data: { enquiry } });
}

async function completeProviderCallback(req, res) {
  assertNoUpiPinSubmitted(req.body);
  const parsed = completeSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid provider completion request', 'VALIDATION_ERROR');
  }
  const enquiry = await bankBalanceService.completeProviderEnquiry({
    user: req.user,
    enquiryId: req.params.id,
    providerSessionToken: parsed.data.providerSessionToken,
    simulatedOutcome: parsed.data.simulatedOutcome,
  });
  res.json({
    success: enquiry.status === 'COMPLETED',
    message: enquiry.providerMessage,
    data: { enquiry },
  });
}

async function verifySimulatedPin(req, res) {
  assertNoUpiPinSubmitted(req.body);
  const parsed = verifySimulatedPinSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid simulated PIN input', 'VALIDATION_ERROR');
  }
  const enquiry = await bankBalanceService.verifySimulatedBalancePin({
    user: req.user,
    enquiryId: req.params.id,
    providerSessionToken: parsed.data.providerSessionToken,
    simulatedSmartPayPin: parsed.data.simulatedSmartPayPin,
  });
  res.json({
    success: true,
    message: enquiry.providerMessage,
    data: { enquiry },
  });
}

module.exports = {
  listAccounts,
  initiateEnquiry,
  getEnquiry,
  completeProviderCallback,
  verifySimulatedPin,
};
