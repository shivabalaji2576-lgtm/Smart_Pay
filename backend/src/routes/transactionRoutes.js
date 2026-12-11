const express = require('express');
const transactionController = require('../controllers/transactionController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);

router.get('/', transactionController.listTransactions);
router.get('/export', transactionController.exportTransactionsCsv);
router.get('/:id', transactionController.getTransactionById);
router.get('/:id/receipt', transactionController.downloadReceipt);

module.exports = router;
