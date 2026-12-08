const { z } = require('zod');
const subscriptionService = require('../services/subscriptionService');
const ApiError = require('../utils/ApiError');

const createSubSchema = z
  .object({
    planCode: z.string().trim().max(60).optional(),
    name: z.string().trim().min(2).max(120).optional(),
    serviceProvider: z.string().trim().min(2).max(120).optional(),
    category: z.string().trim().max(60).optional(),
    amount: z.coerce.number().positive().max(50000).optional(),
    billingFrequency: z.enum(['WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY']).optional(),
    nextRenewalDate: z.string().optional(),
    linkedBankAccountId: z.string().trim().optional(),
    instructionMode: z.enum(['AUTO_EXECUTE', 'NOTIFY_BEFORE_DEBIT', 'MANUAL_APPROVAL']).optional(),
    postValidityAction: z.enum(['CONTINUE_AUTOPAY', 'PAUSE_AUTOPAY', 'STOP_AFTER_VALIDITY']).optional(),
    maxDebitAmount: z.coerce.number().positive().max(100000).optional(),
    notifyBeforeDays: z.coerce.number().int().min(0).max(14).optional(),
    retryOnFailure: z.boolean().optional(),
    validUntil: z.string().optional(),
    instructionNote: z.string().trim().max(300).optional(),
    transactionPin: z.string().trim().max(10).optional(),
    chargeFirstCycle: z.boolean().optional(),
  })
  .refine(
    (d) => Boolean(d.planCode) || (Boolean(d.name) && Boolean(d.serviceProvider) && d.amount !== undefined),
    { message: 'Provide either a subscription planCode or name, serviceProvider, and amount.' }
  );

const updateInstructionsSchema = z.object({
  instructionMode: z.enum(['AUTO_EXECUTE', 'NOTIFY_BEFORE_DEBIT', 'MANUAL_APPROVAL']).optional(),
  postValidityAction: z.enum(['CONTINUE_AUTOPAY', 'PAUSE_AUTOPAY', 'STOP_AFTER_VALIDITY']).optional(),
  maxDebitAmount: z.coerce.number().positive().max(100000).optional(),
  notifyBeforeDays: z.coerce.number().int().min(0).max(14).optional(),
  retryOnFailure: z.boolean().optional(),
  billingFrequency: z.enum(['WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY']).optional(),
  linkedBankAccountId: z.string().trim().nullable().optional(),
  validUntil: z.string().optional(),
  instructionNote: z.string().trim().max(300).optional(),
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
  res.json({
    success: true,
    message: 'Cancellation requested and payment mandate revoked. Awaiting simulated provider confirmation.',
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
