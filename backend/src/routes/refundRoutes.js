const express = require('express');
const ctrl = require('../controllers/refundDisputeController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants');

const router = express.Router();

router.use(authenticate);

router.get('/', ctrl.listRefunds);
router.post('/', ctrl.requestRefund);
router.get('/:id', ctrl.getRefundById);
router.patch('/:id/decision', authorize(ROLES.ADMIN, ROLES.SUPPORT_AGENT), ctrl.processRefundDecision);

module.exports = router;
