const express = require('express');
const walletController = require('../controllers/walletController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);

router.get('/', walletController.getWallet);
router.post('/banks', walletController.linkSimulatedBank);
router.post('/add-money', walletController.addMoney);
router.post('/transfer', walletController.transfer);
router.get('/receive', walletController.getReceiveDetails);
router.post('/request', walletController.createPaymentRequest);

module.exports = router;
