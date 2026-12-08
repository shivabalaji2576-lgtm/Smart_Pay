const express = require('express');
const subscriptionController = require('../controllers/subscriptionController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);

router.get('/plans', subscriptionController.listPlans);
router.get('/', subscriptionController.listSubscriptions);
router.post('/', subscriptionController.createSubscription);
router.post('/process-due', subscriptionController.processDue);
router.patch('/:id/instructions', subscriptionController.updateInstructions);
router.post('/:id/post-validity', subscriptionController.setPostValidityChoice);
router.post('/:id/keep-active', subscriptionController.keepActive);
router.post('/:id/pause', subscriptionController.pauseSubscription);
router.post('/:id/confirm-pause', subscriptionController.confirmProviderPause);
router.post('/:id/extend-pause', subscriptionController.extendPauseSubscription);
router.post('/:id/cancel', subscriptionController.cancelSubscription);
router.post('/:id/confirm-cancel', subscriptionController.confirmProviderCancel);
router.post('/:id/resume', subscriptionController.resumeSubscription);
router.post('/:id/renew', subscriptionController.renewSubscription);
router.post('/:id/simulate-renewal', subscriptionController.renewNow);
router.post('/:id/approve-renewal', subscriptionController.approveRenewal);
router.delete('/:id', subscriptionController.deleteSubscription);

module.exports = router;
