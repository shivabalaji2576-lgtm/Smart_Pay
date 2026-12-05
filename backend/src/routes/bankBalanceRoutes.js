const express = require('express');
const ctrl = require('../controllers/bankBalanceController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);

router.get('/accounts', ctrl.listAccounts);
router.post('/enquiries', ctrl.initiateEnquiry);
router.get('/enquiries/:id', ctrl.getEnquiry);
router.post('/enquiries/:id/provider-complete', ctrl.completeProviderCallback);
router.post('/enquiries/:id/verify-simulated-pin', ctrl.verifySimulatedPin);

module.exports = router;
