const { z } = require('zod');
const fraudService = require('../services/fraudService');
const {
  FraudReport,
  RecipientRiskAssessment,
} = require('../models/FraudAndQr');
const { ROLES, FRAUD_REPORT_STATUSES, TRUST_OPTIONS } = require('../constants');
const ApiError = require('../utils/ApiError');

const checkRecipientSchema = z.object({
  recipientIdentifier: z.string().trim().min(2, 'Recipient identifier is required'),
});

const trustSelectionSchema = z.object({
  assessmentId: z.string().min(1),
  trustSelection: z.enum(Object.values(TRUST_OPTIONS)),
});

const reportSchema = z.object({
  targetIdentifier: z.string().trim().min(2, 'Target identifier is required'),
  category: z.enum(['SCAM_IMPERSONATION', 'FAKE_MERCHANT_QR', 'PHISHING_REQUEST', 'NON_DELIVERY', 'SUSPICIOUS_ACTIVITY', 'OTHER']),
  description: z.string().trim().min(10, 'Please provide at least 10 characters describing the issue').max(1000),
  evidenceUrl: z.string().trim().max(2500000).optional(),
  evidenceNote: z.string().trim().max(500).optional(),
});

const moderateSchema = z.object({
  decision: z.enum([
    FRAUD_REPORT_STATUSES.UNDER_REVIEW,
    FRAUD_REPORT_STATUSES.VERIFIED_RISK,
    FRAUD_REPORT_STATUSES.DISMISSED,
    FRAUD_REPORT_STATUSES.APPEAL_UPHELD,
  ]),
  notes: z.string().trim().max(500).optional(),
});

async function checkRecipient(req, res) {
  const parsed = checkRecipientSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid recipient', 'VALIDATION_ERROR');
  }
  const data = await fraudService.evaluateRecipientRisk({
    requesterUserId: req.user._id,
    recipientIdentifier: parsed.data.recipientIdentifier,
  });
  res.json({ success: true, data });
}

async function recordTrustDecision(req, res) {
  const parsed = trustSelectionSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid trust selection', 'VALIDATION_ERROR');
  }
  const assessment = await RecipientRiskAssessment.findOne({
    _id: parsed.data.assessmentId,
    requesterUserId: req.user._id,
  });
  if (!assessment) throw new ApiError(404, 'Risk assessment not found.', 'ASSESSMENT_NOT_FOUND');

  assessment.userTrustSelection = parsed.data.trustSelection;
  await assessment.save();

  res.json({
    success: true,
    data: {
      assessment,
      canProceed: !assessment.mandatoryBlocked && parsed.data.trustSelection !== TRUST_OPTIONS.DO_NOT_TRUST,
    },
  });
}

async function getRecipientRisk(req, res) {
  const data = await fraudService.evaluateRecipientRisk({
    requesterUserId: req.user._id,
    recipientIdentifier: req.params.recipientId,
  });
  res.json({ success: true, data });
}

async function createReport(req, res) {
  const parsed = reportSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid fraud report', 'VALIDATION_ERROR');
  }
  const report = await fraudService.submitFraudReport(req.user, parsed.data);
  res.status(201).json({
    success: true,
    message: 'Fraud report submitted for moderator review.',
    data: { report },
  });
}

async function getReportStatus(req, res) {
  const report = await FraudReport.findById(req.params.id);
  if (!report) throw new ApiError(404, 'Report not found.', 'REPORT_NOT_FOUND');

  const isPrivileged = [ROLES.MODERATOR, ROLES.ADMIN].includes(req.user.role);
  if (!isPrivileged && !report.reporterUserId.equals(req.user._id)) {
    throw new ApiError(403, 'You are not authorized to view this report.', 'FORBIDDEN');
  }
  res.json({ success: true, data: { report } });
}

async function listMyReports(req, res) {
  const reports = await FraudReport.find({ reporterUserId: req.user._id }).sort({ createdAt: -1 });
  res.json({ success: true, data: { reports } });
}

async function listReportsAgainstMe(req, res) {
  const reports = await FraudReport.find({ targetUserId: req.user._id }).sort({ createdAt: -1 });
  res.json({ success: true, data: { reports } });
}

async function appealReport(req, res) {
  const { appealReason } = req.body;
  if (!appealReason || String(appealReason).trim().length < 10) {
    throw new ApiError(400, 'Appeal reason must be at least 10 characters.', 'VALIDATION_ERROR');
  }
  const report = await FraudReport.findById(req.params.id);
  if (!report) throw new ApiError(404, 'Report not found.', 'REPORT_NOT_FOUND');

  if (!report.targetUserId || !report.targetUserId.equals(req.user._id)) {
    throw new ApiError(403, 'Only the reported account holder can appeal this report.', 'FORBIDDEN');
  }

  report.status = FRAUD_REPORT_STATUSES.APPEALED;
  report.appealReason = String(appealReason).trim();
  report.appealSubmittedAt = new Date();
  await report.save();

  res.json({ success: true, message: 'Appeal submitted for moderator review.', data: { report } });
}

async function moderateReport(req, res) {
  const parsed = moderateSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid moderation input', 'VALIDATION_ERROR');
  }
  const report = await fraudService.moderateFraudReport({
    reportId: req.params.id,
    moderator: req.user,
    decision: parsed.data.decision,
    notes: parsed.data.notes,
  });
  res.json({ success: true, message: 'Fraud report moderated.', data: { report } });
}

module.exports = {
  checkRecipient,
  recordTrustDecision,
  getRecipientRisk,
  createReport,
  getReportStatus,
  listMyReports,
  listReportsAgainstMe,
  appealReport,
  moderateReport,
};
