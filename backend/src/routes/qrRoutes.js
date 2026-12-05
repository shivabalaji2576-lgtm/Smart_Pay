const express = require('express');
const qrController = require('../controllers/qrController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);

router.post('/scan', qrController.scanQr);
router.post('/verify', qrController.verifyQr);
router.post('/generate', qrController.generateQr);
router.get('/history', qrController.getQrHistory);

module.exports = router;
