const express = require('express');
const ctrl = require('../controllers/paymentIntentController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);

// Step 3 exact API endpoint specified by SmartPay security requirements
router.post('/verify-transaction-pin', ctrl.verifyTransactionPinEndpoint);

// Payment Intent sequential state-machine endpoints
router.post('/intents', ctrl.createIntent);
router.get('/intents/:id', ctrl.getIntent);
router.get('/intents/:id/status', ctrl.getIntent);
router.put('/intents/:id', ctrl.updateDraft);
router.post('/intents/:id/edit', ctrl.editIntent);
router.post('/intents/:id/review', ctrl.reviewIntent);
router.post('/intents/:id/verify-pin', ctrl.verifyPin);
router.get('/intents/:id/risk', ctrl.checkIntentRisk);
router.post('/intents/:id/trust', ctrl.submitTrust);
router.post('/intents/:id/confirm', ctrl.confirmPayment);
router.post('/intents/:id/cancel', ctrl.cancelIntent);

module.exports = router;
