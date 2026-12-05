const express = require('express');
const supportController = require('../controllers/supportController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants');

const router = express.Router();

router.get('/faqs', supportController.getFaqs);

router.use(authenticate);

router.get('/tickets', supportController.listTickets);
router.post('/tickets', supportController.createTicket);
router.get('/tickets/:id', supportController.getTicketDetails);
router.post('/tickets/:id/messages', supportController.addTicketReply);
router.patch(
  '/tickets/:id/status',
  authorize(ROLES.SUPPORT_AGENT, ROLES.ADMIN),
  supportController.updateTicketStatus
);

module.exports = router;
