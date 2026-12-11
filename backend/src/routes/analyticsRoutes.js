const express = require('express');
const analyticsController = require('../controllers/analyticsController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);

router.get('/overview', analyticsController.getOverview);
router.get('/monthly', analyticsController.getMonthlyTrends);
router.get('/categories', analyticsController.getCategoriesBreakdown);
router.get('/budgets', analyticsController.getBudgets);
router.post('/budgets', analyticsController.upsertBudget);
router.delete('/budgets/:id', analyticsController.deleteBudget);
router.get('/sql-ledger', analyticsController.getSqlLedger);

module.exports = router;
