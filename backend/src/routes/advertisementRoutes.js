const express = require('express');
const ctrl = require('../controllers/advertisementController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);

router.get('/active', ctrl.getActiveAds);
router.get('/placement/:placement', ctrl.getAdsByPlacement);
router.post('/:id/impression', ctrl.trackImpression);
router.post('/:id/click', ctrl.trackClick);

module.exports = router;
