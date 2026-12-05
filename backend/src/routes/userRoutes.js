const express = require('express');
const userController = require('../controllers/userController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);

router.get('/profile', userController.getProfile);
router.put('/update', userController.updateProfile);
router.post('/transaction-pin', userController.setTransactionPin);
router.get('/devices', userController.getDevices);
router.patch('/devices/:id/trust', userController.toggleTrustDevice);
router.delete('/devices/:id', userController.removeDevice);
router.get('/login-history', userController.getLoginHistory);
router.get('/sessions', userController.getSessions);
router.delete('/sessions/:id', userController.revokeSession);
router.get('/beneficiaries', userController.getBeneficiaries);
router.post('/beneficiaries', userController.addBeneficiary);
router.delete('/beneficiaries/:id', userController.deleteBeneficiary);
router.post('/delete-account', userController.requestAccountDeletion);

module.exports = router;
