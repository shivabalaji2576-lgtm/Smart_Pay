const express = require('express');
const ctrl = require('../controllers/refundDisputeController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);

router.get('/', ctrl.listDisputes);
router.post('/', ctrl.createDispute);
router.get('/:id', ctrl.getDisputeById);
router.patch('/:id', ctrl.updateDispute);

module.exports = router;
