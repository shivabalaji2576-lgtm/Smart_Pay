const User = require('../models/User');
const { Beneficiary } = require('../models/Beneficiary');
const { Merchant } = require('../models/Merchant');
const { Transaction } = require('../models/Transaction');
const {
  FraudReport,
  RecipientRiskAssessment,
  KnownRiskIdentifier,
} = require('../models/FraudAndQr');
const {
  RISK_LEVELS,
  FRAUD_REPORT_STATUSES,
  MERCHANT_VERIFICATION_STATUSES,
  NOTIFICATION_CATEGORIES,
} = require('../constants');
const ApiError = require('../utils/ApiError');
const { generateReference } = require('../utils/helpers');
const { buildPhoneLookupCandidates } = require('../utils/phoneUtils');
const { createAndDispatchNotification } = require('./notificationService');
const { logAudit } = require('./auditService');

async function evaluateRecipientRisk({ requesterUserId, recipientIdentifier }) {
  const raw = String(recipientIdentifier || '').trim();
  const clean = raw.toLowerCase();
  if (!clean) {
    throw new ApiError(400, 'Recipient identifier is required.', 'RECIPIENT_REQUIRED');
  }

  const mobileCandidates = buildPhoneLookupCandidates(raw);

  const recipient = await User.findOne({
    $or: [
      { smartPayId: clean },
      { upiStyleId: clean },
      ...mobileCandidates.map((mobile) => ({ mobile })),
    ],
  });

  const savedBeneficiary = await Beneficiary.findOne({
    userId: requesterUserId,
    $or: [
      ...(recipient ? [{ beneficiaryUserId: recipient._id }] : []),
      { smartPayId: clean },
      { upiStyleId: clean },
      ...mobileCandidates.map((mobile) => ({ mobile })),
    ],
  });

  const identifiersToCheck = Array.from(
    new Set(
      [
        clean,
        ...mobileCandidates.map((m) => m.toLowerCase()),
        recipient?.smartPayId,
        recipient?.mobile,
        recipient?.upiStyleId,
      ].filter(Boolean)
    )
  );

  const [knownRisk, verifiedReportsCount, pendingReportsCount, recentVelocityCount] = await Promise.all([
    KnownRiskIdentifier.findOne({ identifier: { $in: identifiersToCheck } }),
    FraudReport.countDocuments({
      $or: [
        { targetIdentifier: { $in: identifiersToCheck } },
        ...(recipient ? [{ targetUserId: recipient._id }] : []),
      ],
      status: FRAUD_REPORT_STATUSES.VERIFIED_RISK,
    }),
    FraudReport.countDocuments({
      $or: [
        { targetIdentifier: { $in: identifiersToCheck } },
        ...(recipient ? [{ targetUserId: recipient._id }] : []),
      ],
      status: { $in: [FRAUD_REPORT_STATUSES.SUBMITTED, FRAUD_REPORT_STATUSES.UNDER_REVIEW] },
    }),
    recipient
      ? Transaction.countDocuments({
          counterpartyUserId: recipient._id,
          createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
        })
      : Promise.resolve(0),
  ]);

  let riskScore = 10;
  const indicators = [];
  let mandatoryBlocked = false;

  const verifiedMerchant = recipient
    ? await Merchant.findOne({
        userId: recipient._id,
        verificationStatus: MERCHANT_VERIFICATION_STATUSES.VERIFIED,
      })
    : null;

  if (savedBeneficiary) {
    riskScore = Math.max(0, riskScore - 10);
    indicators.push('Recipient is in your saved beneficiaries.');
  } else if (verifiedMerchant) {
    riskScore = Math.max(0, riskScore - 5);
    indicators.push(`Verified SmartPay merchant: ${verifiedMerchant.businessName}.`);
  } else {
    riskScore += 20;
    indicators.push('Unknown number / recipient: not found in your saved beneficiaries.');
  }

  if (!recipient) {
    riskScore += 30;
    indicators.push('Recipient is not registered in the local SmartPay directory.');
  } else {
    if (!recipient.isVerified) {
      riskScore += 20;
      indicators.push('Recipient account verification is incomplete.');
    } else {
      indicators.push('Recipient account identity is verified.');
    }

    const accountAgeDays = (Date.now() - new Date(recipient.createdAt).getTime()) / 86400000;
    if (accountAgeDays < 3) {
      riskScore += 15;
      indicators.push('Newly created recipient account (< 3 days old).');
    }

    if (recipient.isHighRiskFlagged) {
      riskScore += 65;
      mandatoryBlocked = true;
      indicators.push('Recipient account has verified high-risk security flags.');
    }
  }

  if (knownRisk) {
    riskScore += knownRisk.riskLevel === RISK_LEVELS.HIGH_RISK ? 70 : 35;
    if (knownRisk.isBlocked) mandatoryBlocked = true;
    indicators.push(`Fraud intelligence match: ${knownRisk.reason}`);
  }

  if (verifiedReportsCount > 0) {
    riskScore += Math.min(60, verifiedReportsCount * 35);
    if (verifiedReportsCount >= 2) mandatoryBlocked = true;
    indicators.push(`${verifiedReportsCount} moderator-verified suspicious activity report(s) on record.`);
  }

  // Important rule: Do NOT automatically label someone fraudulent from a single unverified complaint
  if (pendingReportsCount === 1 && verifiedReportsCount === 0) {
    riskScore += 20;
    indicators.push('1 unverified user inquiry is pending review (not confirmed fraudulent).');
  } else if (pendingReportsCount > 1) {
    riskScore += 35;
    indicators.push(`${pendingReportsCount} pending community reports under moderator review.`);
  }

  if (recentVelocityCount >= 15) {
    riskScore += 20;
    indicators.push('Unusually high incoming transfer velocity in the last 24 hours.');
  }

  riskScore = Math.min(100, Math.max(0, riskScore));

  let riskLevel = RISK_LEVELS.LOW_RISK;
  if (riskScore >= 65 || mandatoryBlocked) {
    riskLevel = RISK_LEVELS.HIGH_RISK;
  } else if (riskScore >= 30) {
    riskLevel = RISK_LEVELS.MEDIUM_RISK;
  }

  const explanation =
    riskLevel === RISK_LEVELS.HIGH_RISK
      ? 'High risk detected due to verified fraud intelligence or multiple suspicious indicators. Strongly avoid transferring funds.'
      : riskLevel === RISK_LEVELS.MEDIUM_RISK
      ? 'Moderate risk indicators present (such as incomplete verification or unverified reports). Verify recipient identity independently before sending money.'
      : 'Low risk: no significant warning indicators found in simulated fraud intelligence.';

  const assessment = await RecipientRiskAssessment.create({
    requesterUserId,
    targetUserId: recipient ? recipient._id : null,
    targetIdentifier: clean,
    isSavedBeneficiary: Boolean(savedBeneficiary),
    riskLevel,
    riskScore,
    indicators,
    explanation,
    mandatoryBlocked,
  });

  if (riskLevel === RISK_LEVELS.HIGH_RISK) {
    await createAndDispatchNotification({
      userId: requesterUserId,
      type: 'HIGH_RISK_RECIPIENT_DETECTED',
      category: NOTIFICATION_CATEGORIES.SECURITY,
      title: 'High-Risk Recipient Warning',
      message: `Warning: Recipient ${clean} has a high-risk indicator (score ${riskScore}/100). Review the warning before proceeding.`,
      relatedEntityId: assessment._id,
      relatedEntityType: 'SECURITY',
      actionUrl: '/send-money',
      isCriticalSecurity: true,
    });
  }

  const hasMandatorySecurityRisk = Boolean(
    mandatoryBlocked ||
      riskLevel === RISK_LEVELS.HIGH_RISK ||
      knownRisk ||
      verifiedReportsCount > 0 ||
      pendingReportsCount > 0 ||
      recentVelocityCount >= 15 ||
      recipient?.isHighRiskFlagged ||
      (recipient && !recipient.isVerified)
  );

  return {
    assessment,
    isUnknownRecipient: !savedBeneficiary,
    hasMandatorySecurityRisk,
    recipient: recipient
      ? {
          id: recipient._id,
          fullName: recipient.fullName,
          smartPayId: recipient.smartPayId,
          upiStyleId: recipient.upiStyleId,
          isVerified: recipient.isVerified,
          role: recipient.role,
        }
      : null,
    trustOptions: ['I_TRUST', 'I_DO_NOT_TRUST', 'I_DO_NOT_KNOW'],
    disclaimer:
      'Simulated pre-payment risk check: real UPI post-PIN intervention requires authorized banking/NPCI integrations.',
  };
}

async function submitFraudReport(user, payload) {
  const cleanTarget = payload.targetIdentifier.trim().toLowerCase();
  const targetUser = await User.findOne({
    $or: [{ smartPayId: cleanTarget }, { upiStyleId: cleanTarget }, { mobile: payload.targetIdentifier.trim() }],
  });

  if (targetUser && targetUser._id.equals(user._id)) {
    throw new ApiError(400, 'You cannot file a fraud report against yourself.', 'INVALID_REPORT');
  }

  const report = await FraudReport.create({
    reportRef: generateReference('FRD'),
    reporterUserId: user._id,
    targetUserId: targetUser ? targetUser._id : null,
    targetIdentifier: targetUser ? targetUser.smartPayId : cleanTarget,
    category: payload.category,
    description: payload.description,
    evidenceUrl: payload.evidenceUrl || '',
    evidenceNote: payload.evidenceNote || '',
    status: FRAUD_REPORT_STATUSES.SUBMITTED,
  });

  await logAudit({
    actorId: user._id,
    actorRole: user.role,
    action: 'FRAUD_REPORT_SUBMITTED',
    targetType: 'FraudReport',
    targetId: report._id,
    metadata: { targetIdentifier: report.targetIdentifier, category: report.category },
  });

  return report;
}

async function moderateFraudReport({ reportId, moderator, decision, notes }) {
  const report = await FraudReport.findById(reportId);
  if (!report) throw new ApiError(404, 'Fraud report not found.', 'REPORT_NOT_FOUND');

  report.status = decision;
  report.moderatorId = moderator._id;
  report.moderatorNotes = notes || '';
  report.resolvedAt = new Date();
  await report.save();

  if (decision === FRAUD_REPORT_STATUSES.VERIFIED_RISK) {
    await KnownRiskIdentifier.findOneAndUpdate(
      { identifier: report.targetIdentifier },
      {
        $set: {
          riskLevel: RISK_LEVELS.HIGH_RISK,
          reason: `Moderator verified fraud report (${report.category}): ${notes || report.description}`,
          isBlocked: true,
        },
        $inc: { reportCount: 1 },
      },
      { upsert: true, new: true }
    );
    if (report.targetUserId) {
      await User.updateOne(
        { _id: report.targetUserId },
        { isHighRiskFlagged: true, riskNotes: notes || 'Verified fraud report' }
      );
    }
  } else if (decision === FRAUD_REPORT_STATUSES.APPEAL_UPHELD || decision === FRAUD_REPORT_STATUSES.DISMISSED) {
    if (report.targetUserId) {
      const remaining = await FraudReport.countDocuments({
        targetUserId: report.targetUserId,
        status: FRAUD_REPORT_STATUSES.VERIFIED_RISK,
      });
      if (remaining === 0) {
        await User.updateOne({ _id: report.targetUserId }, { isHighRiskFlagged: false, riskNotes: '' });
        await KnownRiskIdentifier.deleteOne({ identifier: report.targetIdentifier });
      }
    }
  }

  await createAndDispatchNotification({
    userId: report.reporterUserId,
    type: 'FRAUD_REPORT_UPDATED',
    category: NOTIFICATION_CATEGORIES.SECURITY,
    title: `Fraud Report ${report.reportRef} Updated`,
    message: `Your suspicious recipient report status is now ${decision}.`,
    relatedEntityId: report._id,
    relatedEntityType: 'FRAUD_REPORT',
    actionUrl: '/security',
  });

  await logAudit({
    actorId: moderator._id,
    actorRole: moderator.role,
    action: 'FRAUD_REPORT_MODERATED',
    targetType: 'FraudReport',
    targetId: report._id,
    metadata: { decision, notes },
  });

  return report;
}

module.exports = {
  evaluateRecipientRisk,
  submitFraudReport,
  moderateFraudReport,
};
