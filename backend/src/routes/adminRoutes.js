const express = require('express');
const adminController = require('../controllers/adminController');
const adController = require('../controllers/advertisementController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants');

const router = express.Router();

router.use(authenticate);

// Shared staff dashboard overview (Admin, Moderator, Support Agent)
router.get(
  '/dashboard',
  authorize(ROLES.ADMIN, ROLES.MODERATOR, ROLES.SUPPORT_AGENT),
  adminController.getDashboardStats
);

// Moderator & Admin fraud queue
router.get(
  '/fraud-reports',
  authorize(ROLES.MODERATOR, ROLES.ADMIN),
  adminController.listFraudReports
);

// Strictly Administrator-only endpoints
router.get('/users', authorize(ROLES.ADMIN), adminController.listUsers);
router.patch('/users/:id/status', authorize(ROLES.ADMIN), adminController.updateUserStatus);
router.get('/transactions', authorize(ROLES.ADMIN), adminController.listAllTransactions);
router.get('/merchants', authorize(ROLES.ADMIN), adminController.listMerchants);
router.patch('/merchants/:id/verify', authorize(ROLES.ADMIN), adminController.verifyMerchant);
router.get('/audit-logs', authorize(ROLES.ADMIN), adminController.listAuditLogs);
router.get('/sql-audit', authorize(ROLES.ADMIN), adminController.listSqlAuditLogs);
router.delete('/sql-audit/:id', authorize(ROLES.ADMIN), adminController.deleteSqlAuditLog);
router.get('/providers', authorize(ROLES.ADMIN), adminController.listProviders);
router.patch('/providers/:id/toggle', authorize(ROLES.ADMIN), adminController.toggleProvider);
router.get('/notification-templates', authorize(ROLES.ADMIN), adminController.listNotificationTemplates);
router.put('/notification-templates/:id', authorize(ROLES.ADMIN), adminController.updateNotificationTemplate);

// Administrator-only Advertisement Management & Analytics
router.get('/ads', authorize(ROLES.ADMIN), adController.adminListAds);
router.post('/ads/upload-image', authorize(ROLES.ADMIN), adController.adminUploadBannerImage);
router.post('/ads', authorize(ROLES.ADMIN), adController.adminCreateAd);
router.put('/ads/:id', authorize(ROLES.ADMIN), adController.adminUpdateAd);
router.patch('/ads/:id/status', authorize(ROLES.ADMIN), adController.adminToggleStatus);
router.delete('/ads/:id', authorize(ROLES.ADMIN), adController.adminDeleteAd);

module.exports = router;
