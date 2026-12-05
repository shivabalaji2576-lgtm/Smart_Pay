const { z } = require('zod');
const adService = require('../services/advertisementService');
const { AD_PLACEMENTS, AD_STATUSES, AD_AUDIENCES, AD_GRADIENTS } = require('../constants');
const ApiError = require('../utils/ApiError');

const createAdSchema = z.object({
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().min(8).max(320),
  imageUrl: z.string().trim().max(500).optional().default(''),
  advertiserName: z.string().trim().min(2).max(80),
  placement: z.enum(Object.values(AD_PLACEMENTS)),
  targetPage: z.string().trim().max(80).optional(),
  callToActionText: z.string().trim().min(2).max(40),
  destinationUrl: z.string().trim().min(1).max(500),
  startDate: z.string().min(4),
  endDate: z.string().min(4),
  status: z.enum(Object.values(AD_STATUSES)).optional().default(AD_STATUSES.ACTIVE),
  priority: z.coerce.number().int().min(1).max(100).optional().default(50),
  targetAudience: z.enum(Object.values(AD_AUDIENCES)).optional().default(AD_AUDIENCES.ALL),
  gradientTheme: z.enum(Object.values(AD_GRADIENTS)).optional().default(AD_GRADIENTS.INDIGO_TEAL),
  isSample: z.boolean().optional().default(true),
});

const updateAdSchema = createAdSchema.partial();

const uploadImageSchema = z.object({
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
  dataBase64: z.string().min(16),
});

async function getActiveAds(req, res) {
  const carousel = req.query.carousel === 'true' || req.query.carousel === '1';
  const placement = req.query.placement || null;
  const limit = req.query.limit;
  const ads = await adService.getActiveAdvertisements({
    user: req.user,
    placement,
    carousel,
    limit,
  });
  res.json({ success: true, data: { ads } });
}

async function getAdsByPlacement(req, res) {
  const ads = await adService.getActiveAdvertisements({
    user: req.user,
    placement: req.params.placement,
  });
  res.json({ success: true, data: { ads } });
}

async function trackImpression(req, res) {
  const result = await adService.recordImpression({
    adId: req.params.id,
    userId: req.user._id,
    clientSessionKey: req.body?.viewSessionKey || '',
  });
  res.json({ success: true, data: result });
}

async function trackClick(req, res) {
  const result = await adService.recordClick({ adId: req.params.id });
  res.json({ success: true, data: result });
}

async function adminListAds(req, res) {
  const result = await adService.listAdminAdvertisements({
    status: req.query.status,
    placement: req.query.placement,
  });
  res.json({ success: true, data: result });
}

async function adminCreateAd(req, res) {
  const parsed = createAdSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid advertisement details', 'VALIDATION_ERROR');
  }
  const ad = await adService.createAdvertisement({
    adminUser: req.user,
    payload: parsed.data,
  });
  res.status(201).json({ success: true, message: 'Promotional advertisement created.', data: { ad } });
}

async function adminUpdateAd(req, res) {
  const parsed = updateAdSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid advertisement update', 'VALIDATION_ERROR');
  }
  const ad = await adService.updateAdvertisement({
    adminUser: req.user,
    adId: req.params.id,
    payload: parsed.data,
  });
  res.json({ success: true, message: 'Advertisement updated.', data: { ad } });
}

async function adminToggleStatus(req, res) {
  const ad = await adService.updateAdvertisementStatus({
    adminUser: req.user,
    adId: req.params.id,
    status: req.body?.status,
  });
  res.json({ success: true, message: `Advertisement marked ${ad.status}.`, data: { ad } });
}

async function adminDeleteAd(req, res) {
  const result = await adService.deleteAdvertisement({
    adminUser: req.user,
    adId: req.params.id,
  });
  res.json({ success: true, message: 'Advertisement deleted.', data: result });
}

async function adminUploadBannerImage(req, res) {
  const parsed = uploadImageSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, 'Provide a valid PNG, JPEG, or WEBP image.', 'VALIDATION_ERROR');
  }
  const result = await adService.saveBannerImage({
    adminUser: req.user,
    ...parsed.data,
  });
  res.status(201).json({ success: true, data: result });
}

module.exports = {
  getActiveAds,
  getAdsByPlacement,
  trackImpression,
  trackClick,
  adminListAds,
  adminCreateAd,
  adminUpdateAd,
  adminToggleStatus,
  adminDeleteAd,
  adminUploadBannerImage,
};
