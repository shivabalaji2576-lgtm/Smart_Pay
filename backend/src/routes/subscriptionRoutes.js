const express = require('express');
const subscriptionController = require('../controllers/subscriptionController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);

router.get('/', subscriptionController.listSubscriptions);
router.post('/', subscriptionController.createSubscription);
router.post('/:id/keep-active', subscriptionController.keepActive);
router.post('/:id/pause', subscriptionController.pauseSubscription);
router.post('/:id/confirm-pause', subscriptionController.confirmProviderPause);
router.post('/:id/cancel', subscriptionController.cancelSubscription);
router.post('/:id/confirm-cancel', subscriptionController.confirmProviderCancel);
router.post('/:id/resume', subscriptionController.resumeSubscription);
router.post('/:id/simulate-renewal', subscriptionController.renewNow);

module.exports = router;
