const express = require('express');
const fraudController = require('../controllers/fraudController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants');

const router = express.Router();

router.use(authenticate);

router.post('/check-recipient', fraudController.checkRecipient);
router.post('/trust-decision', fraudController.recordTrustDecision);
router.get('/recipient-risk/:recipientId', fraudController.getRecipientRisk);
router.post('/report', fraudController.createReport);
router.get('/my-reports', fraudController.listMyReports);
router.get('/reports-against-me', fraudController.listReportsAgainstMe);
router.get('/report-status/:id', fraudController.getReportStatus);
router.post('/reports/:id/appeal', fraudController.appealReport);
router.patch(
  '/reports/:id/moderate',
  authorize(ROLES.MODERATOR, ROLES.ADMIN),
  fraudController.moderateReport
);

module.exports = router;
