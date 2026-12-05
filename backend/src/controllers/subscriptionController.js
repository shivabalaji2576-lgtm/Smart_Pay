const { z } = require('zod');
const subscriptionService = require('../services/subscriptionService');
const ApiError = require('../utils/ApiError');

const createSubSchema = z.object({
  name: z.string().trim().min(2).max(120),
  serviceProvider: z.string().trim().min(2).max(120),
  category: z.string().trim().max(60).optional(),
  amount: z.coerce.number().positive().max(50000),
  billingFrequency: z.enum(['WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY']).optional(),
  nextRenewalDate: z.string().optional(),
});

async function listSubscriptions(req, res) {
  const data = await subscriptionService.listUserSubscriptions(req.user._id);
  res.json({ success: true, data });
}

async function createSubscription(req, res) {
  const parsed = createSubSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid subscription', 'VALIDATION_ERROR');
  }
  const subscription = await subscriptionService.createSubscription(req.user._id, parsed.data);
  res.status(201).json({ success: true, message: 'Smart AutoPay subscription added.', data: { subscription } });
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

async function renewNow(req, res) {
  const data = await subscriptionService.triggerSimulatedRenewal(req.user._id, req.params.id);
  res.json({ success: true, message: 'Simulated renewal processed.', data });
}

module.exports = {
  listSubscriptions,
  createSubscription,
  keepActive,
  pauseSubscription,
  confirmProviderPause,
  cancelSubscription,
  confirmProviderCancel,
  resumeSubscription,
  renewNow,
};
