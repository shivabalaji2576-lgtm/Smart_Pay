const crypto = require('crypto');
const argon2 = require('argon2');
const mongoose = require('mongoose');
const PaymentIntent = require('../models/PaymentIntent');
const User = require('../models/User');
const { Transaction } = require('../models/Transaction');
const { RecipientRiskAssessment } = require('../models/FraudAndQr');
const {
  TRANSACTION_CATEGORIES,
  TRUST_OPTIONS,
  NOTIFICATION_CATEGORIES,
  QR_STATUSES,
} = require('../constants');
const ApiError = require('../utils/ApiError');
const { generateReference, hashToken, formatMoney } = require('../utils/helpers');
const { normalizePhoneNumber } = require('../utils/phoneUtils');
const walletService = require('./walletService');
const fraudService = require('./fraudService');
const { ensureQrTokenPayable, verifyQrPayload } = require('./qrService');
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
    case 'QR_SCANNED':
    case 'PAYMENT_INTENT_CREATED':
      return 'QR_DETAILS';
    case 'REVIEWED':
    case 'PAYMENT_DETAILS_REVIEWED':
      return 'PIN';
    case 'PIN_VERIFIED':
      return intent.flowType === 'QR_PAYMENT' ? 'CONFIRM' : 'TRUST';
    case 'TRUST_REVIEWED':
    case 'READY_TO_PAY':
    case 'READY_TO_CONFIRM':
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
    flowType: intent.flowType || 'DIRECT',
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
    deviceType: intent.deviceType || 'LEGACY',
    selectedFromContacts: Boolean(intent.selectedFromContacts),
    contactMatchVerified: Boolean(intent.contactMatchVerified),
    trustDecisionReason: intent.trustDecisionReason || '',
    qrToken: intent.qrToken || null,
    qrMetadata: intent.qrMetadata || null,
    isVerifiedMerchant: Boolean(intent.qrMetadata?.isVerifiedMerchant),
    transactionId: intent.transactionId ? String(intent.transactionId) : null,
    failureReason: intent.failureReason || '',
    reviewedAt: intent.reviewedAt,
    stateHistory: intent.stateHistory || [],
    expiresAt: intent.expiresAt,
  };

  // Never expose recipient trust/risk details before PIN verification completes
  if (
    ['DRAFT', 'REVIEWED', 'QR_SCANNED', 'PAYMENT_INTENT_CREATED', 'PAYMENT_DETAILS_REVIEWED'].includes(
      intent.workflowStatus
    )
  ) {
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

async function validateDraftInputs({ user, recipientIdentifier, amount, simulateFailure = false, qrToken = null }) {
  const cleanAmount = formatMoney(amount);
  if (!Number.isFinite(cleanAmount) || cleanAmount < 1 || cleanAmount > 100000) {
    throw new ApiError(400, 'Payment amount must be between ₹1 and ₹1,00,000.', 'INVALID_AMOUNT');
  }

  if (qrToken) {
    await ensureQrTokenPayable(qrToken);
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

function evaluateContactMatch({
  deviceType = 'LEGACY',
  selectedFromContacts = false,
  selectedContactPhone = null,
  rawRecipientInput = '',
  target = null,
}) {
  if (deviceType !== 'MOBILE') {
    return {
      deviceType: deviceType === 'DESKTOP' ? 'DESKTOP' : 'LEGACY',
      selectedFromContacts: false,
      contactMatchVerified: false,
      contactPhoneDigest: null,
      matchedTargetDigest: null,
    };
  }

  if (!selectedFromContacts || !selectedContactPhone) {
    return {
      deviceType: 'MOBILE',
      selectedFromContacts: false,
      contactMatchVerified: false,
      contactPhoneDigest: null,
      matchedTargetDigest: null,
    };
  }

  const normContact = normalizePhoneNumber(selectedContactPhone);
  const normInput = normalizePhoneNumber(rawRecipientInput);
  const isPhoneMatch = Boolean(normContact && normInput && normContact === normInput);
  const targetMatchesPhone =
    !target?.recipientUser?.mobile ||
    normalizePhoneNumber(target.recipientUser.mobile) === normContact;

  const matched = Boolean(isPhoneMatch && targetMatchesPhone);
  return {
    deviceType: 'MOBILE',
    selectedFromContacts: true,
    contactMatchVerified: matched,
    contactPhoneDigest: matched ? hashToken(normContact) : null,
    matchedTargetDigest: matched ? hashToken(String(target?.identifier || '').toLowerCase()) : null,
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
  qrToken = null,
  deviceType = 'LEGACY',
  selectedFromContacts = false,
  selectedContactPhone = null,
}) {
  const { cleanAmount, feeAmount, totalPayable, target, recipientName, wallet } =
    await validateDraftInputs({ user, recipientIdentifier, amount, simulateFailure, qrToken });

  const recipientType = target.isExternal ? 'EXTERNAL_CUSTOMER' : 'SMARTPAY_USER';
  const contactCheck = evaluateContactMatch({
    deviceType,
    selectedFromContacts,
    selectedContactPhone,
    rawRecipientInput: recipientIdentifier,
    target,
  });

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
    qrToken: qrToken || null,
    deviceType: contactCheck.deviceType,
    selectedFromContacts: contactCheck.selectedFromContacts,
    contactMatchVerified: contactCheck.contactMatchVerified,
    contactPhoneDigest: contactCheck.contactPhoneDigest,
    matchedTargetDigest: contactCheck.matchedTargetDigest,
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
    metadata: {
      amount: cleanAmount,
      recipientIdentifier: target.identifier,
      recipientType,
      deviceType: contactCheck.deviceType,
      contactMatchVerified: contactCheck.contactMatchVerified,
    },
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
  deviceType = undefined,
  selectedFromContacts = false,
  selectedContactPhone = null,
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

  const effectiveDeviceType = deviceType || intent.deviceType || 'LEGACY';
  const contactCheck = evaluateContactMatch({
    deviceType: effectiveDeviceType,
    selectedFromContacts,
    selectedContactPhone,
    rawRecipientInput: recipientIdentifier,
    target,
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
  intent.deviceType = contactCheck.deviceType;
  intent.selectedFromContacts = contactCheck.selectedFromContacts;
  intent.contactMatchVerified = contactCheck.contactMatchVerified;
  intent.contactPhoneDigest = contactCheck.contactPhoneDigest;
  intent.matchedTargetDigest = contactCheck.matchedTargetDigest;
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
  const cleanPin = String(pin || '').trim();
  if (!/^(?:\d{4}|\d{6})$/.test(cleanPin)) {
    throw new ApiError(400, 'Enter a valid 6-digit or 4-digit SmartPay transaction PIN.', 'INVALID_PIN_FORMAT');
  }

  const intent = await loadOwnedIntent(userId, intentId);
  if (intent.flowType === 'QR_PAYMENT') {
    if (['QR_SCANNED', 'PAYMENT_INTENT_CREATED', 'DRAFT'].includes(intent.workflowStatus)) {
      throw new ApiError(
        403,
        'Please review payment details and click Send Money before PIN verification.',
        'REVIEW_REQUIRED'
      );
    }
    if (intent.workflowStatus !== 'PAYMENT_DETAILS_REVIEWED') {
      throw new ApiError(409, 'PIN verification is not pending for this QR payment.', 'INVALID_WORKFLOW_STATE');
    }
  } else {
    if (intent.workflowStatus === 'DRAFT') {
      throw new ApiError(403, 'Please complete payment review before PIN verification.', 'REVIEW_REQUIRED');
    }
    if (intent.workflowStatus !== 'REVIEWED') {
      throw new ApiError(409, 'PIN verification is not pending for this payment.', 'INVALID_WORKFLOW_STATE');
    }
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

  const validPin = await argon2.verify(user.transactionPinHash, cleanPin);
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

  let requiresTrust = Boolean(
    risk.isUnknownRecipient ||
      risk.assessment.riskLevel !== 'LOW_RISK' ||
      risk.assessment.mandatoryBlocked
  );
  let trustDecisionReason = '';

  if (intent.flowType !== 'QR_PAYMENT') {
    if (intent.deviceType === 'DESKTOP') {
      // Desktop/laptop transfers always verify recipient trust regardless of saved beneficiaries
      requiresTrust = true;
      trustDecisionReason =
        'Desktop/laptop access always requires explicit recipient trust verification.';
    } else if (intent.deviceType === 'MOBILE') {
      const expectedTargetDigest = hashToken(
        String(intent.recipientIdentifier || '').toLowerCase()
      );
      const validMatchedContact = Boolean(
        intent.selectedFromContacts &&
          intent.contactMatchVerified &&
          intent.contactPhoneDigest &&
          intent.matchedTargetDigest === expectedTargetDigest
      );
      const securityClear =
        !risk.hasMandatorySecurityRisk && !risk.assessment.mandatoryBlocked;

      if (validMatchedContact && securityClear) {
        requiresTrust = false;
        trustDecisionReason =
          'Skipped: Recipient matched your selected mobile contact and passed mandatory security checks.';
      } else {
        requiresTrust = true;
        if (!securityClear) {
          trustDecisionReason = risk.assessment.mandatoryBlocked
            ? 'Mandatory high-risk security block detected — trust review required.'
            : 'Security risk indicators detected on this recipient.';
        } else if (intent.selectedFromContacts && !intent.contactMatchVerified) {
          trustDecisionReason =
            'Entered number does not match the selected phone contact — verify recipient trust.';
        } else {
          trustDecisionReason =
            'Manually entered or unverified contact — confirm recipient trust before paying.';
        }
      }
    }
  }

  const authorizationChallenge = crypto.randomBytes(32).toString('hex');
  intent.pinVerifiedAt = new Date();
  intent.requiresTrustVerification = requiresTrust;
  intent.trustDecisionReason = trustDecisionReason;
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
  if (intent.flowType === 'QR_PAYMENT') {
    if (risk.assessment.mandatoryBlocked) {
      intent.workflowStatus = 'BLOCKED';
      intent.authChallengeHash = null;
      appendStateHistory(intent, 'BLOCKED', 'Blocked due to mandatory high-risk security rules');
    } else {
      intent.workflowStatus = 'READY_TO_CONFIRM';
      appendStateHistory(intent, 'READY_TO_CONFIRM', 'PIN verified; ready for final QR confirmation');
    }
  } else if (requiresTrust) {
    intent.workflowStatus = 'PIN_VERIFIED';
    appendStateHistory(
      intent,
      'PIN_VERIFIED',
      trustDecisionReason || 'Recipient trust verification required'
    );
  } else {
    intent.workflowStatus = 'READY_TO_PAY';
    appendStateHistory(
      intent,
      'READY_TO_PAY',
      trustDecisionReason || 'Known trusted beneficiary; trust step skipped'
    );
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

  if (['DRAFT', 'QR_SCANNED', 'PAYMENT_INTENT_CREATED'].includes(existing.workflowStatus)) {
    throw new ApiError(403, 'Step skipped: Payment review is required before payment.', 'REVIEW_REQUIRED');
  }
  if (['REVIEWED', 'PAYMENT_DETAILS_REVIEWED'].includes(existing.workflowStatus)) {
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
  if (['SUCCESS', 'FAILED', 'PENDING'].includes(existing.workflowStatus) && existing.transactionId) {
    const existingTxn = await Transaction.findById(existing.transactionId);
    const matchingIdempotency =
      idempotencyKey &&
      existingTxn &&
      (existingTxn.idempotencyKey === idempotencyKey || existing.intentRef === idempotencyKey);
    if (matchingIdempotency) {
      const wallet = await walletService.getWalletByUserId(user._id);
      return {
        deduplicated: true,
        intent: serializeIntentForCurrentStep(existing, wallet.balance),
        transaction: existingTxn,
        walletBalance: wallet.balance,
        failed: existing.workflowStatus === 'FAILED',
        pending: existing.workflowStatus === 'PENDING',
      };
    }
    throw new ApiError(409, 'Payment already processed or authorization already consumed.', 'CHALLENGE_CONSUMED');
  }
  if (!['READY_TO_PAY', 'READY_TO_CONFIRM'].includes(existing.workflowStatus)) {
    throw new ApiError(409, 'Payment already processed or authorization already consumed.', 'CHALLENGE_CONSUMED');
  }

  if (existing.flowType !== 'QR_PAYMENT' && existing.requiresTrustVerification) {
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
  if (existing.qrToken) {
    await ensureQrTokenPayable(existing.qrToken);
  }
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
      workflowStatus: { $in: ['READY_TO_PAY', 'READY_TO_CONFIRM'] },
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
      qrToken: claimed.qrToken,
      recipientNameOverride: claimed.flowType === 'QR_PAYMENT' ? claimed.recipientName : null,
      extraMetadata: claimed.qrMetadata
        ? {
            qrFlow: true,
            upiId: claimed.qrMetadata.pa || claimed.recipientIdentifier,
            transactionReference: claimed.qrMetadata.tr || undefined,
            merchantCategory: claimed.qrMetadata.mc || undefined,
            isVerifiedMerchant: Boolean(claimed.qrMetadata.isVerifiedMerchant),
          }
        : null,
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

/**
 * QR FLOW STEP 1: Decode/verify QR payload and create a backend QR PaymentIntent (never charges wallet).
 */
async function createQrPaymentIntent({
  user,
  rawPayload,
  expectedMerchantName = '',
  scanMethod = 'CAMERA',
  allowRiskyProceed = false,
}) {
  const verification = await verifyQrPayload({
    userId: user._id,
    rawPayload,
    expectedMerchantName,
    scanMethod,
  });

  if (verification.isSelfQr) {
    throw new ApiError(400, 'You cannot scan or pay your own QR code.', 'SELF_TRANSFER_DISALLOWED');
  }

  if (verification.isInvalidated) {
    throw new ApiError(
      409,
      verification.warnings?.[0] || 'This created QR code has already been paid and is now invalid.',
      'QR_ALREADY_USED',
      { status: verification.status }
    );
  }

  if (!verification.decoded) {
    throw new ApiError(
      400,
      verification.message || 'This QR code is not a supported payment QR.',
      verification.errorCode || 'UNSUPPORTED_QR',
      { status: verification.status }
    );
  }

  if (verification.status === QR_STATUSES.DESTINATION_MISMATCH) {
    throw new ApiError(
      403,
      verification.warnings?.[0] || 'Destination does not match registered merchant details.',
      'QR_DESTINATION_MISMATCH',
      { status: verification.status }
    );
  }

  if (verification.status === QR_STATUSES.REPORTED_SUSPICIOUS) {
    throw new ApiError(
      403,
      verification.warnings?.[0] || 'This destination has verified suspicious reports and cannot be paid.',
      'QR_REPORTED_SUSPICIOUS',
      { status: verification.status }
    );
  }

  if (
    !verification.isVerifiedPaymentQr ||
    ![QR_STATUSES.VERIFIED_MERCHANT, QR_STATUSES.VERIFIED_PAYMENT_QR].includes(verification.status)
  ) {
    throw new ApiError(
      400,
      verification.message ||
        verification.warnings?.[0] ||
        'Unverified or self-created QR blocked. Only verified Bank Account, UPI app (PhonePe/GPay/Paytm/BHIM), BharatQR, or verified SmartPay QRs can be scanned.',
      verification.errorCode || 'UNVERIFIED_QR',
      { status: verification.status }
    );
  }

  const decoded = verification.decoded;
  const target = await walletService.resolveRecipientTarget(decoded.destination, {
    allowExternal: true,
    senderUserId: user._id,
  });

  if (!target.isExternal && target.userId.equals(user._id)) {
    throw new ApiError(400, 'You cannot scan or pay your own SmartPay QR code.', 'SELF_TRANSFER_DISALLOWED');
  }

  const wallet = await walletService.getWalletByUserId(user._id);
  if (wallet.status !== 'ACTIVE') {
    throw new ApiError(403, 'Your simulated wallet is inactive or frozen.', 'WALLET_UNAVAILABLE');
  }

  const isVerifiedMerchant =
    verification.status === QR_STATUSES.VERIFIED_MERCHANT && Boolean(verification.registeredMerchant);
  const merchantName = isVerifiedMerchant
    ? verification.registeredMerchant.businessName
    : decoded.claimedMerchantName || '';

  // Display honest recipient name without inventing names for unknown destinations
  const recipientName = isVerifiedMerchant
    ? verification.registeredMerchant.businessName
    : verification.registeredUser?.fullName || decoded.claimedMerchantName || decoded.destination;

  const fixedAmount =
    decoded.amount && Number.isFinite(Number(decoded.amount)) && Number(decoded.amount) > 0
      ? formatMoney(decoded.amount)
      : null;

  const initialAmount = fixedAmount || 0;
  const initialNote = String(decoded.transactionNote || decoded.note || '').trim().slice(0, 250);
  const category =
    target.merchant || decoded.merchantCategory
      ? TRANSACTION_CATEGORIES.MERCHANT
      : TRANSACTION_CATEGORIES.TRANSFER;

  const intent = await PaymentIntent.create({
    intentRef: generateReference('QINT'),
    flowType: 'QR_PAYMENT',
    userId: user._id,
    recipientUserId: target.userId || null,
    recipientType: target.isExternal ? 'EXTERNAL_CUSTOMER' : 'SMARTPAY_USER',
    recipientIdentifier: target.identifier,
    recipientName,
    amount: initialAmount,
    feeAmount: SIMULATED_FEE,
    totalPayable: initialAmount,
    walletBalanceSnapshot: wallet.balance,
    category,
    description: initialNote,
    qrToken: decoded.qrToken || null,
    qrMetadata: {
      pa: decoded.destination,
      pn: decoded.claimedMerchantName || '',
      am: fixedAmount,
      cu: decoded.currency || 'INR',
      tn: decoded.transactionNote || '',
      tr: decoded.transactionReference || '',
      mc: decoded.merchantCategory || decoded.qrDestinationId || '',
      isFixedAmount: Boolean(fixedAmount),
      qrStatus: verification.status,
      schemeLabel: decoded.schemeLabel || 'Payment QR',
      isVerifiedMerchant,
      merchantName,
      isExternalRecipient: Boolean(target.isExternal),
      verificationLogId: verification.log?._id ? String(verification.log._id) : null,
    },
    workflowStatus: 'PAYMENT_INTENT_CREATED',
    stateHistory: [
      { state: 'QR_SCANNED', at: new Date(), note: `${scanMethod} QR decoded (${decoded.schemeLabel})` },
      { state: 'PAYMENT_INTENT_CREATED', at: new Date(), note: 'QR payment intent initialized' },
    ],
    expiresAt: new Date(Date.now() + INTENT_TTL_MS),
  });

  await logAudit({
    actorId: user._id,
    actorRole: user.role,
    action: 'QR_PAYMENT_INTENT_CREATED',
    targetType: 'PaymentIntent',
    targetId: intent._id,
    metadata: {
      recipientIdentifier: target.identifier,
      recipientType: intent.recipientType,
      isFixedAmount: Boolean(fixedAmount),
      fixedAmount,
      qrStatus: verification.status,
    },
  });

  return {
    requiresShieldReview: false,
    verification,
    intent: serializeIntentForCurrentStep(intent, wallet.balance),
  };
}

/**
 * QR FLOW STEP 2: Submit amount & note on Payment Details ("Send Money" button - never charges wallet).
 */
async function submitQrPaymentDetails({ userId, intentId, amount, note = '' }) {
  const intent = await loadOwnedIntent(userId, intentId);
  if (intent.flowType !== 'QR_PAYMENT') {
    throw new ApiError(400, 'This payment intent does not belong to the QR payment flow.', 'INVALID_FLOW_TYPE');
  }
  if (!['QR_SCANNED', 'PAYMENT_INTENT_CREATED', 'PAYMENT_DETAILS_REVIEWED'].includes(intent.workflowStatus)) {
    throw new ApiError(
      409,
      'Payment details cannot be modified after PIN verification.',
      'INTENT_LOCKED'
    );
  }

  let effectiveAmount;
  if (intent.qrMetadata?.isFixedAmount && intent.qrMetadata?.am > 0) {
    if (
      amount !== undefined &&
      amount !== null &&
      String(amount).trim() !== '' &&
      Math.abs(formatMoney(amount) - formatMoney(intent.qrMetadata.am)) > 0.01
    ) {
      throw new ApiError(
        400,
        'This QR specifies a fixed payment amount and cannot be altered.',
        'FIXED_AMOUNT_LOCKED'
      );
    }
    effectiveAmount = formatMoney(intent.qrMetadata.am);
  } else {
    effectiveAmount = formatMoney(amount);
  }

  if (!Number.isFinite(effectiveAmount) || effectiveAmount < 1 || effectiveAmount > 100000) {
    throw new ApiError(400, 'Payment amount must be between ₹1 and ₹1,00,000.', 'INVALID_AMOUNT');
  }

  if (intent.qrToken) {
    await ensureQrTokenPayable(intent.qrToken);
  }

  const wallet = await walletService.getWalletByUserId(userId);
  if (wallet.status !== 'ACTIVE') {
    throw new ApiError(403, 'Your simulated wallet is inactive or frozen.', 'WALLET_UNAVAILABLE');
  }
  if (!intent.simulateFailure && wallet.balance < effectiveAmount) {
    throw new ApiError(400, 'Insufficient simulated wallet balance.', 'INSUFFICIENT_BALANCE');
  }

  intent.amount = effectiveAmount;
  intent.feeAmount = SIMULATED_FEE;
  intent.totalPayable = effectiveAmount;
  intent.description = String(note ?? intent.description ?? '').trim().slice(0, 250);
  intent.walletBalanceSnapshot = wallet.balance;
  intent.reviewedAt = new Date();
  intent.workflowStatus = 'PAYMENT_DETAILS_REVIEWED';
  appendStateHistory(intent, 'PAYMENT_DETAILS_REVIEWED', 'User submitted payment details; proceeding to PIN');
  await intent.save();

  return serializeIntentForCurrentStep(intent, wallet.balance);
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
  createQrPaymentIntent,
  submitQrPaymentDetails,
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
