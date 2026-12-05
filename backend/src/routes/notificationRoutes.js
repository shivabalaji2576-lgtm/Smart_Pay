const express = require('express');
const notificationController = require('../controllers/notificationController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);

router.get('/', notificationController.listNotifications);
router.patch('/read-all', notificationController.markAllAsRead);
router.get('/preferences', notificationController.getPreferences);
router.put('/preferences', notificationController.updatePreferences);
router.patch('/:id/read', notificationController.markAsRead);
router.patch('/:id/archive', notificationController.archiveNotification);
router.delete('/:id', notificationController.deleteNotification);

module.exports = router;
