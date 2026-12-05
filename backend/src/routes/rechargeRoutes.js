const express = require('express');
const rechargeController = require('../controllers/rechargeController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);

router.get('/providers', rechargeController.getProviders);
router.get('/plans', rechargeController.getPlans);
router.post('/submit', rechargeController.submitRecharge);
router.get('/history', rechargeController.getHistory);

module.exports = router;
