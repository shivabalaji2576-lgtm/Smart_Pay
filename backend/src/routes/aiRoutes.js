const express = require('express');
const aiController = require('../controllers/aiController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);

router.post('/chat', aiController.chat);
router.get('/financial-summary', aiController.getFinancialSummary);
router.get('/conversations', aiController.getConversations);

module.exports = router;
