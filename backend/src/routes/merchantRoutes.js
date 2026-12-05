const express = require('express');
const merchantController = require('../controllers/merchantController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants');

const router = express.Router();

router.use(authenticate);

router.get('/dashboard', authorize(ROLES.MERCHANT, ROLES.ADMIN), merchantController.getMerchantDashboard);
router.put('/settings', authorize(ROLES.MERCHANT, ROLES.ADMIN), merchantController.updateMerchantSettings);
router.post('/verify-request', authorize(ROLES.MERCHANT), merchantController.submitVerificationRequest);
router.post('/payment-request', authorize(ROLES.MERCHANT), merchantController.createMerchantPaymentRequest);
router.get('/:id/records', authorize(ROLES.MERCHANT, ROLES.ADMIN), merchantController.getMerchantRecordsById);

module.exports = router;
