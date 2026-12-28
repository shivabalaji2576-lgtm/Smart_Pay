const subscriptionService = require('../services/subscriptionService');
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

const BILLING_FREQUENCIES = ['WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY'];
const INSTRUCTION_MODES = ['AUTO_EXECUTE', 'NOTIFY_BEFORE_DEBIT', 'MANUAL_APPROVAL'];
const POST_VALIDITY_CHOICES = ['CONTINUE_AUTOPAY', 'PAUSE_AUTOPAY', 'STOP_AFTER_VALIDITY'];

const createSubSchema = createSchema((body) => {
  const planCode = checkString(body.planCode, { required: false, max: 60 });
  const name = checkString(body.name, { required: false, min: 2, max: 120 });
  if (name.error) return fail('name', name.error);
  const serviceProvider = checkString(body.serviceProvider, { required: false, min: 2, max: 120 });
  if (serviceProvider.error) return fail('serviceProvider', serviceProvider.error);
  const category = checkString(body.category, { required: false, max: 60 });
  const amount = checkNumber(body.amount, { label: 'Amount', required: false, positive: true, max: 50000 });
  if (amount.error) return fail('amount', amount.error);

  const hasPlan = Boolean(planCode.value);
  const hasCustom = Boolean(name.value && serviceProvider.value && amount.value !== undefined);
  if (!hasPlan && !hasCustom) {
    return fail('planCode', 'Provide either a subscription planCode or name, serviceProvider, and amount.');
  }

  const billingFrequency = checkEnum(body.billingFrequency, BILLING_FREQUENCIES, { required: false });
  if (billingFrequency.error) return fail('billingFrequency', billingFrequency.error);
  const instructionMode = checkEnum(body.instructionMode, INSTRUCTION_MODES, { required: false });
  if (instructionMode.error) return fail('instructionMode', instructionMode.error);
  const postValidityAction = checkEnum(body.postValidityAction, POST_VALIDITY_CHOICES, { required: false });
  if (postValidityAction.error) return fail('postValidityAction', postValidityAction.error);

  const maxDebitAmount = checkNumber(body.maxDebitAmount, { required: false, positive: true, max: 100000 });
  if (maxDebitAmount.error) return fail('maxDebitAmount', maxDebitAmount.error);
  const notifyBeforeDays = checkNumber(body.notifyBeforeDays, { required: false, integer: true, min: 0, max: 14 });
  if (notifyBeforeDays.error) return fail('notifyBeforeDays', notifyBeforeDays.error);
  const retryOnFailure = checkBoolean(body.retryOnFailure, { required: false });
  if (retryOnFailure.error) return fail('retryOnFailure', retryOnFailure.error);
  const chargeFirstCycle = checkBoolean(body.chargeFirstCycle, { required: false });
  if (chargeFirstCycle.error) return fail('chargeFirstCycle', chargeFirstCycle.error);

  return ok({
    planCode: planCode.value,
    name: name.value,
    serviceProvider: serviceProvider.value,
    category: category.value,
    amount: amount.value,
    billingFrequency: billingFrequency.value,
    nextRenewalDate: checkString(body.nextRenewalDate, { required: false, trim: false }).value,
    linkedBankAccountId: checkString(body.linkedBankAccountId, { required: false }).value,
    instructionMode: instructionMode.value,
    postValidityAction: postValidityAction.value,
    maxDebitAmount: maxDebitAmount.value,
    notifyBeforeDays: notifyBeforeDays.value,
    retryOnFailure: retryOnFailure.value,
    validUntil: checkString(body.validUntil, { required: false, trim: false }).value,
    instructionNote: checkString(body.instructionNote, { required: false, max: 300 }).value,
    transactionPin: checkString(body.transactionPin, { required: false, max: 10 }).value,
    chargeFirstCycle: chargeFirstCycle.value,
  });
});

const updateInstructionsSchema = createSchema((body) => {
  const instructionMode = checkEnum(body.instructionMode, INSTRUCTION_MODES, { required: false });
  if (instructionMode.error) return fail('instructionMode', instructionMode.error);
  const postValidityAction = checkEnum(body.postValidityAction, POST_VALIDITY_CHOICES, { required: false });
  if (postValidityAction.error) return fail('postValidityAction', postValidityAction.error);
  const maxDebitAmount = checkNumber(body.maxDebitAmount, { required: false, positive: true, max: 100000 });
  if (maxDebitAmount.error) return fail('maxDebitAmount', maxDebitAmount.error);
  const notifyBeforeDays = checkNumber(body.notifyBeforeDays, { required: false, integer: true, min: 0, max: 14 });
  if (notifyBeforeDays.error) return fail('notifyBeforeDays', notifyBeforeDays.error);
  const retryOnFailure = checkBoolean(body.retryOnFailure, { required: false });
  if (retryOnFailure.error) return fail('retryOnFailure', retryOnFailure.error);
  const billingFrequency = checkEnum(body.billingFrequency, BILLING_FREQUENCIES, { required: false });
  if (billingFrequency.error) return fail('billingFrequency', billingFrequency.error);

  return ok({
    instructionMode: instructionMode.value,
    postValidityAction: postValidityAction.value,
    maxDebitAmount: maxDebitAmount.value,
    notifyBeforeDays: notifyBeforeDays.value,
    retryOnFailure: retryOnFailure.value,
    billingFrequency: billingFrequency.value,
    linkedBankAccountId:
      body.linkedBankAccountId === null ? null : checkString(body.linkedBankAccountId, { required: false }).value,
    validUntil: checkString(body.validUntil, { required: false, trim: false }).value,
    instructionNote: checkString(body.instructionNote, { required: false, max: 300 }).value,
  });
});

async function listPlans(req, res) {
  const data = subscriptionService.listSubscriptionPlans(req.query.category);
  res.json({ success: true, data });
}

async function listSubscriptions(req, res) {
  const data = await subscriptionService.listUserSubscriptions(req.user._id);
  res.json({ success: true, data });
}

async function createSubscription(req, res) {
  const parsed = createSubSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid subscription', 'VALIDATION_ERROR');
  }
  const out = await subscriptionService.createSubscription(req.user._id, parsed.data);
  const subscription = out?.subscription || out;
  const initialPayment = out?.initialPayment || null;
  res.status(201).json({
    success: true,
    message: initialPayment
      ? `AutoPay mandate authorized and ₹${subscription.amount} debited for first cycle.`
      : 'Smart AutoPay subscription mandate authorized.',
    data: {
      subscription,
      ...(initialPayment ? { initialPayment } : {}),
    },
  });
}

async function updateInstructions(req, res) {
  const parsed = updateInstructionsSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid AutoPay instructions', 'VALIDATION_ERROR');
  }
  const subscription = await subscriptionService.updateAutoPayInstructions(
    req.user._id,
    req.params.id,
    parsed.data
  );
  res.json({
    success: true,
    message: 'AutoPay standing instructions updated.',
    data: { subscription },
  });
}

async function keepActive(req, res) {
  const subscription = await subscriptionService.keepSubscriptionActive(req.user._id, req.params.id);
  res.json({ success: true, message: 'Subscription kept active.', data: { subscription } });
}

async function pauseSubscription(req, res) {
  const subscription = await subscriptionService.requestPauseSubscription(req.user._id, req.params.id);
  res.json({
    success: true,
    message: 'Pause requested and payment mandate paused. Awaiting simulated provider confirmation.',
    data: { subscription },
  });
}

async function confirmProviderPause(req, res) {
  const subscription = await subscriptionService.confirmProviderPause(req.user._id, req.params.id);
  res.json({
    success: true,
    message: 'Simulated provider confirmed service pause.',
    data: { subscription },
  });
}

async function cancelSubscription(req, res) {
  const subscription = await subscriptionService.requestCancelSubscription(req.user._id, req.params.id);
  const scheduledAfterValidity =
    subscription.status === 'ACTIVE' && subscription.postValidityAction === 'STOP_AFTER_VALIDITY';
  res.json({
    success: true,
    message: scheduledAfterValidity
      ? 'AutoPay cancelled. Subscription remains active until current validity ends, then stops automatically.'
      : 'Cancellation requested and payment mandate revoked. Awaiting simulated provider confirmation.',
    data: { subscription },
  });
}

async function confirmProviderCancel(req, res) {
  const subscription = await subscriptionService.confirmProviderCancel(req.user._id, req.params.id);
  res.json({
    success: true,
    message: 'Simulated provider confirmed cancellation.',
    data: { subscription },
  });
}

async function resumeSubscription(req, res) {
  const subscription = await subscriptionService.resumeSubscription(req.user._id, req.params.id);
  res.json({ success: true, message: 'Subscription resumed.', data: { subscription } });
}

async function setPostValidityChoice(req, res) {
  const subscription = await subscriptionService.updatePostValidityChoice(
    req.user._id,
    req.params.id,
    req.body?.postValidityAction
  );
  res.json({
    success: true,
    message: 'Post-validity AutoPay preference saved.',
    data: { subscription },
  });
}

async function extendPauseSubscription(req, res) {
  const subscription = await subscriptionService.extendPauseSubscription(req.user._id, req.params.id, {
    extendDays: req.body?.extendDays,
    pausedUntil: req.body?.pausedUntil,
  });
  res.json({
    success: true,
    message: 'Subscription pause duration extended.',
    data: { subscription },
  });
}

async function renewSubscription(req, res) {
  const data = await subscriptionService.renewSubscription(req.user._id, req.params.id, {
    chargeNow: Boolean(req.body?.chargeNow),
    transactionPin: req.body?.transactionPin,
    postValidityAction: req.body?.postValidityAction,
  });
  res.json({
    success: true,
    message: data?.payment ? 'Subscription renewed and payment processed.' : 'Subscription renewed.',
    data,
  });
}

async function deleteSubscription(req, res) {
  const data = await subscriptionService.deleteSubscription(req.user._id, req.params.id);
  res.json({
    success: true,
    message: `${data.name} AutoPay mandate deleted.`,
    data,
  });
}

async function renewNow(req, res) {
  const data = await subscriptionService.triggerSimulatedRenewal(req.user._id, req.params.id, {
    transactionPin: req.body?.transactionPin,
    postValidityAction: req.body?.postValidityAction,
  });
  res.json({ success: true, message: 'Simulated renewal processed.', data });
}

async function approveRenewal(req, res) {
  const data = await subscriptionService.approveManualRenewal(req.user._id, req.params.id, {
    transactionPin: req.body?.transactionPin,
    postValidityAction: req.body?.postValidityAction,
  });
  res.json({ success: true, message: 'AutoPay renewal approved and debited.', data });
}

async function processDue(req, res) {
  const summary = await subscriptionService.processDueAutoPayInstructions(req.user._id, {
    transactionPin: req.body?.transactionPin,
    enforcePin: true,
  });
  res.json({
    success: true,
    message:
      summary.processedCount === 0
        ? 'No due AutoPay mandates pending right now.'
        : `Processed ${summary.processedCount} due AutoPay mandate(s).`,
    data: summary,
  });
}

module.exports = {
  listPlans,
  listSubscriptions,
  createSubscription,
  updateInstructions,
  setPostValidityChoice,
  keepActive,
  pauseSubscription,
  confirmProviderPause,
  extendPauseSubscription,
  cancelSubscription,
  confirmProviderCancel,
  resumeSubscription,
  renewSubscription,
  deleteSubscription,
  renewNow,
  approveRenewal,
  processDue,
};
