const crypto = require('crypto');
const argon2 = require('argon2');
const mongoose = require('mongoose');
const PaymentIntent = require('../models/PaymentIntent');
const User = require('../models/User');
const { RecipientRiskAssessment } = require('../models/FraudAndQr');
const {
  TRANSACTION_CATEGORIES,
  TRUST_OPTIONS,
  NOTIFICATION_CATEGORIES,
} = require('../constants');
const ApiError = require('../utils/ApiError');
const { generateReference, hashToken, formatMoney } = require('../utils/helpers');
const walletService = require('./walletService');
const fraudService = require('./fraudService');
const { createAndDispatchNotification } = require('./notificationService');
const { logAudit } = require('./auditService');

const MAX_PIN_ATTEMPTS = 5;
const PIN_LOCK_MS = 15 * 60 * 1000;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const INTENT_TTL_MS = 15 * 60 * 1000;
const SIMULATED_FEE = 0;

function computeChallengeBinding(intent) {
  const reviewedIso = intent.reviewedAt ? new Date(intent.reviewedAt).toISOString() : '';
  return hashToken(
    [
      String(intent._id),
      String(intent.userId),
      String(intent.recipientUserId || 'EXTERNAL'),
      intent.recipientIdentifier,
      String(Number(intent.amount)),
      String(intent.description || ''),
      reviewedIso,
    ].join('|')
  );
}

function getNextStep(intent) {
  switch (intent.workflowStatus) {
    case 'DRAFT':
      return 'REVIEW';
    case 'REVIEWED':
      return 'PIN';
    case 'PIN_VERIFIED':
      return 'TRUST';
    case 'TRUST_REVIEWED':
    case 'READY_TO_PAY':
      return 'CONFIRM';
    case 'PROCESSING':
      return 'PROCESSING';
    case 'SUCCESS':
    case 'FAILED':
    case 'PENDING':
      return 'RESULT';
    case 'CANCELLED':
    case 'BLOCKED':
      return intent.workflowStatus;
    default:
      return intent.workflowStatus;
  }
}

function appendStateHistory(intent, state, note = '') {
  intent.stateHistory.push({ state, at: new Date(), note });
}

function serializeIntentForCurrentStep(intent, currentWalletBalance = null) {
  const effectiveBalance =
    currentWalletBalance !== null ? currentWalletBalance : intent.walletBalanceSnapshot;

  const base = {
    id: String(intent._id),
    intentRef: intent.intentRef,
    recipientType: intent.recipientType || 'SMARTPAY_USER',
    isExternalRecipient: intent.recipientType === 'EXTERNAL_CUSTOMER',
    recipientName: intent.recipientName,
    recipientIdentifier: intent.recipientIdentifier,
    amount: intent.amount,
    feeAmount: intent.feeAmount || 0,
    totalPayable: intent.totalPayable || intent.amount,
    currentWalletBalance: effectiveBalance,
    estimatedBalanceAfter: Math.max(0, formatMoney(effectiveBalance - (intent.totalPayable || intent.amount))),
    category: intent.category,
    description: intent.description,
    workflowStatus: intent.workflowStatus,
    nextStep: getNextStep(intent),
    requiresTrustVerification: intent.requiresTrustVerification,
    transactionId: intent.transactionId ? String(intent.transactionId) : null,
    failureReason: intent.failureReason || '',
    reviewedAt: intent.reviewedAt,
    expiresAt: intent.expiresAt,
  };

  // Never expose recipient trust/risk details before PIN verification completes
  if (['DRAFT', 'REVIEWED'].includes(intent.workflowStatus)) {
    return base;
  }

  return {
    ...base,
    isUnknownRecipient: intent.isUnknownRecipient,
    mandatoryBlocked: intent.mandatoryBlocked,
    riskLevel: intent.riskLevel,
    riskScore: intent.riskScore,
    riskExplanation: intent.riskExplanation,
    riskIndicators: intent.riskIndicators,
    userTrustSelection: intent.userTrustSelection,
    cautionAcknowledged: intent.cautionAcknowledged,
    pinVerifiedAt: intent.pinVerifiedAt,
    trustVerifiedAt: intent.trustVerifiedAt,
    challengeExpiresAt: intent.challengeExpiresAt,
  };
}

async function loadOwnedIntent(userId, intentId) {
  if (!mongoose.isValidObjectId(intentId)) {
    throw new ApiError(404, 'Payment intent not found.', 'INTENT_NOT_FOUND');
  }
  const intent = await PaymentIntent.findOne({ _id: intentId, userId });
  if (!intent) {
    throw new ApiError(404, 'Payment intent not found.', 'INTENT_NOT_FOUND');
  }
  if (
    intent.expiresAt < new Date() &&
    !['SUCCESS', 'FAILED', 'PENDING', 'CANCELLED', 'BLOCKED'].includes(intent.workflowStatus)
  ) {
    throw new ApiError(410, 'Payment session expired. Please initiate a new payment.', 'INTENT_EXPIRED');
  }
  return intent;
}

async function validateDraftInputs({ user, recipientIdentifier, amount, simulateFailure = false }) {
  const cleanAmount = formatMoney(amount);
  if (!Number.isFinite(cleanAmount) || cleanAmount < 1 || cleanAmount > 100000) {
    throw new ApiError(400, 'Payment amount must be between ₹1 and ₹1,00,000.', 'INVALID_AMOUNT');
  }

  const target = await walletService.resolveRecipientTarget(recipientIdentifier, {
    allowExternal: true,
    senderUserId: user._id,
  });
  if (!target.isExternal && target.userId.equals(user._id)) {
    throw new ApiError(400, 'You cannot send money to your own SmartPay account.', 'SELF_TRANSFER_DISALLOWED');
  }

  const wallet = await walletService.getWalletByUserId(user._id);
  if (wallet.status !== 'ACTIVE') {
    throw new ApiError(403, 'Your simulated wallet is inactive or frozen.', 'WALLET_UNAVAILABLE');
  }

  const feeAmount = SIMULATED_FEE;
  const totalPayable = formatMoney(cleanAmount + feeAmount);
  if (!simulateFailure && wallet.balance < totalPayable) {
    throw new ApiError(400, 'Insufficient simulated wallet balance.', 'INSUFFICIENT_BALANCE');
  }

  return {
    cleanAmount,
    feeAmount,
    totalPayable,
    target,
    recipientName: target.displayName,
    wallet,
  };
}

/**
 * STEP 1: Create draft PaymentIntent (never executes payment, never reveals trust/risk).
 */
async function createPaymentIntent({
  user,
  recipientIdentifier,
  amount,
  description = '',
  category = TRANSACTION_CATEGORIES.TRANSFER,
  simulateFailure = false,
  paymentRequestId = null,
}) {
  const { cleanAmount, feeAmount, totalPayable, target, recipientName, wallet } =
    await validateDraftInputs({ user, recipientIdentifier, amount, simulateFailure });

  const recipientType = target.isExternal ? 'EXTERNAL_CUSTOMER' : 'SMARTPAY_USER';

  const intent = await PaymentIntent.create({
    intentRef: generateReference('INT'),
    userId: user._id,
    recipientUserId: target.userId || null,
    recipientType,
    recipientIdentifier: target.identifier,
    recipientName,
    amount: cleanAmount,
    feeAmount,
    totalPayable,
    walletBalanceSnapshot: wallet.balance,
    category,
    description: String(description || '').trim(),
    simulateFailure: Boolean(simulateFailure),
    paymentRequestId: paymentRequestId || null,
    workflowStatus: 'DRAFT',
    stateHistory: [{ state: 'DRAFT', at: new Date(), note: 'Recipient and amount entered' }],
    expiresAt: new Date(Date.now() + INTENT_TTL_MS),
  });

  await logAudit({
    actorId: user._id,
    actorRole: user.role,
    action: 'PAYMENT_INTENT_CREATED',
    targetType: 'PaymentIntent',
    targetId: intent._id,
    metadata: { amount: cleanAmount, recipientIdentifier: target.identifier, recipientType },
  });

  return serializeIntentForCurrentStep(intent, wallet.balance);
}

/**
 * Update draft/review inputs if user navigates "Back to Edit" before PIN verification.
 */
async function updatePaymentIntentDraft({
  user,
  intentId,
  recipientIdentifier,
  amount,
  description = '',
  category = TRANSACTION_CATEGORIES.TRANSFER,
}) {
  const intent = await loadOwnedIntent(user._id, intentId);
  if (!['DRAFT', 'REVIEWED'].includes(intent.workflowStatus)) {
    throw new ApiError(
      409,
      'Payment details cannot be modified after PIN verification.',
      'INTENT_LOCKED'
    );
  }

  const { cleanAmount, feeAmount, totalPayable, target, recipientName, wallet } =
    await validateDraftInputs({
      user,
      recipientIdentifier,
      amount,
      simulateFailure: intent.simulateFailure,
    });

  intent.recipientUserId = target.userId || null;
  intent.recipientType = target.isExternal ? 'EXTERNAL_CUSTOMER' : 'SMARTPAY_USER';
  intent.recipientIdentifier = target.identifier;
  intent.recipientName = recipientName;
  intent.amount = cleanAmount;
  intent.feeAmount = feeAmount;
  intent.totalPayable = totalPayable;
  intent.walletBalanceSnapshot = wallet.balance;
  intent.category = category;
  intent.description = String(description || '').trim();
  intent.workflowStatus = 'DRAFT';
  intent.reviewedAt = null;
  appendStateHistory(intent, 'DRAFT', 'Payment details edited before PIN');
  await intent.save();

  return serializeIntentForCurrentStep(intent, wallet.balance);
}

async function returnIntentToDraft({ userId, intentId }) {
  const intent = await loadOwnedIntent(userId, intentId);
  if (!['DRAFT', 'REVIEWED'].includes(intent.workflowStatus)) {
    throw new ApiError(409, 'Cannot return to edit after PIN verification.', 'INTENT_LOCKED');
  }
  intent.workflowStatus = 'DRAFT';
  intent.reviewedAt = null;
  appendStateHistory(intent, 'DRAFT', 'Returned from review to edit');
  await intent.save();
  const wallet = await walletService.getWalletByUserId(userId);
  return serializeIntentForCurrentStep(intent, wallet.balance);
}

/**
 * STEP 2: Review Payment Details -> transitions DRAFT to REVIEWED without charging wallet.
 */
async function reviewPaymentIntent({ userId, intentId }) {
  const intent = await loadOwnedIntent(userId, intentId);
  if (!['DRAFT', 'REVIEWED'].includes(intent.workflowStatus)) {
    throw new ApiError(409, 'Review step is only valid before PIN verification.', 'INVALID_WORKFLOW_STATE');
  }

  const wallet = await walletService.getWalletByUserId(userId);
  if (wallet.status !== 'ACTIVE') {
    throw new ApiError(403, 'Your simulated wallet is inactive or frozen.', 'WALLET_UNAVAILABLE');
  }
  if (!intent.simulateFailure && wallet.balance < intent.totalPayable) {
    throw new ApiError(400, 'Insufficient simulated wallet balance.', 'INSUFFICIENT_BALANCE');
  }

  intent.walletBalanceSnapshot = wallet.balance;
  intent.reviewedAt = new Date();
  intent.workflowStatus = 'REVIEWED';
  appendStateHistory(intent, 'REVIEWED', 'User confirmed payment summary review');
  await intent.save();

  return serializeIntentForCurrentStep(intent, wallet.balance);
}

async function getPaymentIntentState(userId, intentId) {
  const intent = await loadOwnedIntent(userId, intentId);
  const wallet = await walletService.getWalletByUserId(userId);
  return serializeIntentForCurrentStep(intent, wallet.balance);
}

/**
 * STEP 3: Verify 4-digit Simulated SmartPay Transaction PIN.
 * Enforces REVIEWED -> PIN_VERIFIED (or READY_TO_PAY if known trusted recipient).
 */
async function verifyIntentPin({ userId, intentId, pin }) {
  if (!/^\d{4}$/.test(String(pin || '').trim())) {
    throw new ApiError(400, 'Enter a valid 4-digit SmartPay transaction PIN.', 'INVALID_PIN_FORMAT');
  }

  const intent = await loadOwnedIntent(userId, intentId);
  if (intent.workflowStatus === 'DRAFT') {
    throw new ApiError(403, 'Please complete payment review before PIN verification.', 'REVIEW_REQUIRED');
  }
  if (intent.workflowStatus !== 'REVIEWED') {
    throw new ApiError(409, 'PIN verification is not pending for this payment.', 'INVALID_WORKFLOW_STATE');
  }

  const user = await User.findById(userId).select('+transactionPinHash');
  if (!user || !user.hasTransactionPin || !user.transactionPinHash) {
    throw new ApiError(
      400,
      'SmartPay transaction PIN is not configured. Please create one in Profile & Settings first.',
      'TRANSACTION_PIN_NOT_SET'
    );
  }

  if (user.pinLockUntil && user.pinLockUntil > new Date()) {
    throw new ApiError(
      423,
      'Transaction PIN verification is temporarily locked due to repeated incorrect attempts. Please try again later.',
      'PIN_LOCKED'
    );
  }

  const validPin = await argon2.verify(user.transactionPinHash, String(pin).trim());
  if (!validPin) {
    user.pinFailedAttempts += 1;
    if (user.pinFailedAttempts >= MAX_PIN_ATTEMPTS) {
      user.pinLockUntil = new Date(Date.now() + PIN_LOCK_MS);
      await createAndDispatchNotification({
        userId: user._id,
        type: 'PIN_LOCKED_ALERT',
        category: NOTIFICATION_CATEGORIES.SECURITY,
        title: 'Transaction PIN Temporarily Locked',
        message: 'Multiple incorrect SmartPay transaction PIN attempts occurred. PIN verification was locked for 15 minutes.',
        relatedEntityType: 'SECURITY',
        actionUrl: '/profile',
        isCriticalSecurity: true,
      });
    }
    await user.save();

    await logAudit({
      actorId: user._id,
      actorRole: user.role,
      action: 'PAYMENT_PIN_FAILED',
      targetType: 'PaymentIntent',
      targetId: intent._id,
      status: 'FAILURE',
    });

    // Generic authentication failure without leaking sensitive details
    throw new ApiError(401, 'Incorrect SmartPay transaction PIN. Please try again.', 'INVALID_TRANSACTION_PIN');
  }

  user.pinFailedAttempts = 0;
  user.pinLockUntil = null;
  await user.save();

  // Evaluate recipient risk AFTER PIN verification succeeds
  const risk = await fraudService.evaluateRecipientRisk({
    requesterUserId: userId,
    recipientIdentifier: intent.recipientIdentifier,
  });

  const requiresTrust = Boolean(
    risk.isUnknownRecipient ||
      risk.assessment.riskLevel !== 'LOW_RISK' ||
      risk.assessment.mandatoryBlocked
  );

  const authorizationChallenge = crypto.randomBytes(32).toString('hex');
  intent.pinVerifiedAt = new Date();
  intent.requiresTrustVerification = requiresTrust;
  intent.isUnknownRecipient = Boolean(risk.isUnknownRecipient);
  intent.mandatoryBlocked = Boolean(risk.assessment.mandatoryBlocked);
  intent.riskAssessmentId = risk.assessment._id;
  intent.riskLevel = risk.assessment.riskLevel;
  intent.riskScore = risk.assessment.riskScore;
  intent.riskExplanation = risk.assessment.explanation;
  intent.riskIndicators = risk.assessment.indicators;
  intent.authChallengeHash = hashToken(authorizationChallenge);
  intent.challengeBindingHash = computeChallengeBinding(intent);
  intent.challengeExpiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);

  appendStateHistory(intent, 'PIN_VERIFIED', 'SmartPay transaction PIN verified');
  if (requiresTrust) {
    intent.workflowStatus = 'PIN_VERIFIED';
  } else {
    intent.workflowStatus = 'READY_TO_PAY';
    appendStateHistory(intent, 'READY_TO_PAY', 'Known trusted beneficiary; trust step skipped');
  }

  await intent.save();

  await logAudit({
    actorId: user._id,
    actorRole: user.role,
    action: 'PAYMENT_PIN_VERIFIED',
    targetType: 'PaymentIntent',
    targetId: intent._id,
    metadata: { requiresTrustVerification: requiresTrust, riskLevel: intent.riskLevel },
  });

  const wallet = await walletService.getWalletByUserId(userId);
  return {
    intent: serializeIntentForCurrentStep(intent, wallet.balance),
    authorizationChallenge,
  };
}

/**
 * Retrieve backend recipient risk assessment (only allowed after PIN verification).
 */
async function getIntentRiskAssessment({ userId, intentId }) {
  const intent = await loadOwnedIntent(userId, intentId);
  if (['DRAFT', 'REVIEWED'].includes(intent.workflowStatus)) {
    throw new ApiError(403, 'PIN verification required before viewing recipient risk assessment.', 'PIN_VERIFICATION_REQUIRED');
  }
  return {
    riskLevel: intent.riskLevel,
    riskScore: intent.riskScore,
    riskExplanation: intent.riskExplanation,
    riskIndicators: intent.riskIndicators,
    isUnknownRecipient: intent.isUnknownRecipient,
    mandatoryBlocked: intent.mandatoryBlocked,
  };
}

/**
 * STEP 4: Unknown/Flagged Recipient Trust Verification.
 * Enforces mandatory high-risk block, requires explicit confirmation for I_DO_NOT_KNOW,
 * cancels cleanly on I_DO_NOT_TRUST, or advances to TRUST_REVIEWED -> READY_TO_PAY.
 */
async function submitIntentTrust({
  userId,
  intentId,
  trustSelection,
  cautionAcknowledged = false,
  authorizationChallenge,
}) {
  if (!Object.values(TRUST_OPTIONS).includes(trustSelection)) {
    throw new ApiError(400, 'Please select a valid trust option.', 'INVALID_TRUST_OPTION');
  }

  const intent = await loadOwnedIntent(userId, intentId);
  if (intent.workflowStatus === 'DRAFT') {
    throw new ApiError(403, 'Payment review is required before recipient trust verification.', 'REVIEW_REQUIRED');
  }
  if (intent.workflowStatus === 'REVIEWED') {
    throw new ApiError(403, 'Transaction PIN verification is required before recipient trust verification.', 'PIN_VERIFICATION_REQUIRED');
  }
  if (intent.workflowStatus !== 'PIN_VERIFIED') {
    throw new ApiError(409, 'Trust verification is not pending for this payment.', 'INVALID_WORKFLOW_STATE');
  }

  if (
    !authorizationChallenge ||
    !intent.challengeExpiresAt ||
    intent.challengeExpiresAt < new Date() ||
    intent.authChallengeHash !== hashToken(authorizationChallenge) ||
    intent.challengeBindingHash !== computeChallengeBinding(intent)
  ) {
    throw new ApiError(403, 'Invalid or expired payment authorization challenge.', 'INVALID_AUTH_CHALLENGE');
  }

  if (intent.mandatoryBlocked) {
    intent.workflowStatus = 'BLOCKED';
    intent.authChallengeHash = null;
    intent.failureReason = 'Blocked by mandatory high-risk fraud intelligence rules.';
    appendStateHistory(intent, 'BLOCKED', 'Mandatory high-risk security block enforced');
    await intent.save();
    throw new ApiError(
      403,
      'Payment blocked by mandatory high-risk security rules. User trust selection cannot override this block.',
      'MANDATORY_HIGH_RISK_BLOCKED'
    );
  }

  if (trustSelection === TRUST_OPTIONS.DO_NOT_KNOW && !cautionAcknowledged) {
    throw new ApiError(
      400,
      'Please review recipient details and confirm explicit awareness before continuing.',
      'CAUTION_CONFIRMATION_REQUIRED'
    );
  }

  intent.userTrustSelection = trustSelection;
  intent.cautionAcknowledged = Boolean(cautionAcknowledged);
  intent.trustVerifiedAt = new Date();

  if (intent.riskAssessmentId) {
    await RecipientRiskAssessment.updateOne(
      { _id: intent.riskAssessmentId, requesterUserId: userId },
      { userTrustSelection: trustSelection }
    );
  }

  if (trustSelection === TRUST_OPTIONS.DO_NOT_TRUST) {
    intent.workflowStatus = 'CANCELLED';
    intent.authChallengeHash = null;
    intent.failureReason = 'Cancelled by user after recipient trust check.';
    appendStateHistory(intent, 'CANCELLED', 'User selected I Do Not Trust This Recipient');
    await intent.save();

    await logAudit({
      actorId: userId,
      action: 'PAYMENT_CANCELLED_UNTRUSTED_RECIPIENT',
      targetType: 'PaymentIntent',
      targetId: intent._id,
    });

    return {
      cancelled: true,
      intent: serializeIntentForCurrentStep(intent),
    };
  }

  const nextChallenge = crypto.randomBytes(32).toString('hex');
  intent.authChallengeHash = hashToken(nextChallenge);
  intent.challengeExpiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);
  appendStateHistory(intent, 'TRUST_REVIEWED', `Saved user trust choice: ${trustSelection}`);
  intent.workflowStatus = 'READY_TO_PAY';
  appendStateHistory(intent, 'READY_TO_PAY', 'Ready for final user payment confirmation');
  await intent.save();

  const wallet = await walletService.getWalletByUserId(userId);
  return {
    cancelled: false,
    intent: serializeIntentForCurrentStep(intent, wallet.balance),
    authorizationChallenge: nextChallenge,
  };
}

/**
 * STEP 5 & 6: Final Payment Confirmation & Backend Execution.
 * Independently verifies auth, ownership, single-use challenge, expiry, binding,
 * recipient validity & risk restrictions, trust decision, balance, and idempotency.
 */
async function confirmAndExecuteIntent({ user, intentId, authorizationChallenge, idempotencyKey = null }) {
  const existing = await loadOwnedIntent(user._id, intentId);

  if (existing.workflowStatus === 'DRAFT') {
    throw new ApiError(403, 'Step skipped: Payment review is required before payment.', 'REVIEW_REQUIRED');
  }
  if (existing.workflowStatus === 'REVIEWED') {
    throw new ApiError(403, 'Step skipped: PIN verification is required before payment.', 'PIN_VERIFICATION_REQUIRED');
  }
  if (existing.workflowStatus === 'PIN_VERIFIED') {
    throw new ApiError(403, 'Step skipped: Recipient trust verification is required before payment.', 'TRUST_VERIFICATION_REQUIRED');
  }
  if (existing.workflowStatus === 'BLOCKED' || existing.mandatoryBlocked) {
    throw new ApiError(403, 'Payment blocked due to mandatory high-risk security rules.', 'MANDATORY_HIGH_RISK_BLOCKED');
  }
  if (existing.workflowStatus === 'CANCELLED') {
    throw new ApiError(409, 'This payment was cancelled.', 'INTENT_CANCELLED');
  }
  if (existing.workflowStatus !== 'READY_TO_PAY') {
    throw new ApiError(409, 'Payment already processed or authorization already consumed.', 'CHALLENGE_CONSUMED');
  }

  if (existing.requiresTrustVerification) {
    if (!['I_TRUST', 'I_DO_NOT_KNOW'].includes(existing.userTrustSelection)) {
      throw new ApiError(403, 'Recipient trust confirmation is required before payment.', 'TRUST_VERIFICATION_REQUIRED');
    }
    if (existing.userTrustSelection === 'I_DO_NOT_KNOW' && !existing.cautionAcknowledged) {
      throw new ApiError(403, 'Explicit caution acknowledgement is required before payment.', 'CAUTION_CONFIRMATION_REQUIRED');
    }
  }

  if (!authorizationChallenge) {
    throw new ApiError(403, 'Single-use payment authorization challenge is required.', 'AUTH_CHALLENGE_REQUIRED');
  }

  // Re-verify recipient validity & up-to-date risk rules before claiming challenge
  await walletService.resolveRecipientTarget(existing.recipientIdentifier, {
    allowExternal: true,
    senderUserId: user._id,
  });
  const liveRisk = await fraudService.evaluateRecipientRisk({
    requesterUserId: user._id,
    recipientIdentifier: existing.recipientIdentifier,
  });
  if (liveRisk.assessment.mandatoryBlocked) {
    existing.mandatoryBlocked = true;
    existing.workflowStatus = 'BLOCKED';
    existing.authChallengeHash = null;
    appendStateHistory(existing, 'BLOCKED', 'Blocked during pre-execution security re-check');
    await existing.save();
    throw new ApiError(403, 'Payment blocked by high-risk fraud restrictions.', 'MANDATORY_HIGH_RISK_BLOCKED');
  }

  // Re-verify available balance & amount
  const currentWallet = await walletService.getWalletByUserId(user._id);
  if (!existing.simulateFailure && currentWallet.balance < existing.totalPayable) {
    throw new ApiError(400, 'Insufficient simulated wallet balance.', 'INSUFFICIENT_BALANCE');
  }

  const challengeHash = hashToken(authorizationChallenge);
  const bindingHash = computeChallengeBinding(existing);
  const now = new Date();

  if (!existing.challengeExpiresAt || existing.challengeExpiresAt < now) {
    throw new ApiError(410, 'Payment authorization challenge expired. Please verify your PIN again.', 'CHALLENGE_EXPIRED');
  }

  // Atomic single-use claim prevents concurrent/duplicate execution
  const claimed = await PaymentIntent.findOneAndUpdate(
    {
      _id: existing._id,
      userId: user._id,
      workflowStatus: 'READY_TO_PAY',
      authChallengeHash: challengeHash,
      challengeBindingHash: bindingHash,
      challengeExpiresAt: { $gt: now },
      expiresAt: { $gt: now },
    },
    {
      $set: {
        workflowStatus: 'PROCESSING',
        authChallengeHash: null,
      },
      $push: {
        stateHistory: { state: 'PROCESSING', at: now, note: 'Single-use authorization consumed' },
      },
    },
    { returnDocument: 'after' }
  );

  if (!claimed) {
    throw new ApiError(403, 'Invalid, expired, or already-used payment authorization challenge.', 'INVALID_AUTH_CHALLENGE');
  }

  const effectiveIdempotencyKey = idempotencyKey || claimed.intentRef;

  try {
    const transferRes = await walletService.transferMoney({
      sender: user,
      recipientIdentifier: claimed.recipientIdentifier,
      amount: claimed.amount,
      description: claimed.description,
      category: claimed.category,
      idempotencyKey: effectiveIdempotencyKey,
      trustSelection: claimed.userTrustSelection || TRUST_OPTIONS.TRUST,
      simulateFailure: claimed.simulateFailure,
      paymentRequestId: claimed.paymentRequestId,
    });

    const txnStatus = transferRes.transaction.status;
    const finalState = txnStatus === 'SUCCESS' ? 'SUCCESS' : txnStatus === 'PENDING' ? 'PENDING' : 'FAILED';
    claimed.workflowStatus = finalState;
    claimed.transactionId = transferRes.transaction._id;
    claimed.failureReason = transferRes.transaction.failureReason || '';
    appendStateHistory(claimed, finalState, `Transaction finished with status ${finalState}`);
    await claimed.save();

    return {
      intent: serializeIntentForCurrentStep(claimed, transferRes.wallet.balance),
      transaction: transferRes.transaction,
      walletBalance: transferRes.wallet.balance,
      failed: finalState === 'FAILED',
      pending: finalState === 'PENDING',
    };
  } catch (err) {
    claimed.workflowStatus = 'FAILED';
    claimed.failureReason = err.message || 'Payment execution failed.';
    appendStateHistory(claimed, 'FAILED', claimed.failureReason);
    await claimed.save();
    throw err;
  }
}

async function cancelPaymentIntent({ userId, intentId }) {
  const intent = await loadOwnedIntent(userId, intentId);
  if (['SUCCESS', 'PROCESSING'].includes(intent.workflowStatus)) {
    throw new ApiError(400, 'Completed or processing payment cannot be cancelled.', 'CANNOT_CANCEL');
  }
  intent.workflowStatus = 'CANCELLED';
  intent.authChallengeHash = null;
  intent.failureReason = 'Cancelled by user.';
  appendStateHistory(intent, 'CANCELLED', 'Cancelled by user');
  await intent.save();
  return serializeIntentForCurrentStep(intent);
}

module.exports = {
  createPaymentIntent,
  updatePaymentIntentDraft,
  returnIntentToDraft,
  reviewPaymentIntent,
  getPaymentIntentState,
  verifyIntentPin,
  getIntentRiskAssessment,
  submitIntentTrust,
  confirmAndExecuteIntent,
  cancelPaymentIntent,
};
