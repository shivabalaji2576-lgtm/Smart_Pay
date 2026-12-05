const express = require('express');
const billController = require('../controllers/billController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);

router.get('/providers', billController.getProviders);
router.post('/fetch', billController.fetchBill);
router.post('/pay', billController.payBill);
router.get('/history', billController.getHistory);
router.get('/saved-billers', billController.getSavedBillers);
router.post('/saved-billers', billController.saveBiller);
router.delete('/saved-billers/:id', billController.deleteSavedBiller);
router.get('/reminders', billController.getReminders);

module.exports = router;
