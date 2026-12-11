const adService = require('../services/advertisementService');
const { AD_PLACEMENTS, AD_STATUSES, AD_AUDIENCES, AD_GRADIENTS } = require('../constants');
const {
  createSchema,
  fail,
  ok,
  checkString,
  checkNumber,
  checkEnum,
  checkBoolean,
} = require('../middleware/validate');
const ApiError = require('../utils/ApiError');

function validateAdInput(body, isUpdate = false) {
  const out = {};

  if (!isUpdate || body.title !== undefined) {
    const title = checkString(body.title, { label: 'Title', min: 3, max: 120 });
    if (title.error) return fail('title', title.error);
    out.title = title.value;
  }
  if (!isUpdate || body.description !== undefined) {
    const desc = checkString(body.description, { label: 'Description', min: 8, max: 320 });
    if (desc.error) return fail('description', desc.error);
    out.description = desc.value;
  }
  if (body.imageUrl !== undefined || !isUpdate) {
    const img = checkString(body.imageUrl, { label: 'Image URL', required: false, max: 500, defaultValue: '' });
    if (img.error) return fail('imageUrl', img.error);
    out.imageUrl = img.value;
  }
  if (!isUpdate || body.advertiserName !== undefined) {
    const adv = checkString(body.advertiserName, { label: 'Advertiser name', min: 2, max: 80 });
    if (adv.error) return fail('advertiserName', adv.error);
    out.advertiserName = adv.value;
  }
  if (!isUpdate || body.placement !== undefined) {
    const placement = checkEnum(body.placement, Object.values(AD_PLACEMENTS), { label: 'Placement' });
    if (placement.error) return fail('placement', placement.error);
    out.placement = placement.value;
  }
  if (body.targetPage !== undefined) {
    const targetPage = checkString(body.targetPage, { required: false, max: 80 });
    if (targetPage.error) return fail('targetPage', targetPage.error);
    out.targetPage = targetPage.value;
  }
  if (!isUpdate || body.callToActionText !== undefined) {
    const cta = checkString(body.callToActionText, { label: 'CTA text', min: 2, max: 40 });
    if (cta.error) return fail('callToActionText', cta.error);
    out.callToActionText = cta.value;
  }
  if (!isUpdate || body.destinationUrl !== undefined) {
    const dest = checkString(body.destinationUrl, { label: 'Destination URL', min: 1, max: 500 });
    if (dest.error) return fail('destinationUrl', dest.error);
    out.destinationUrl = dest.value;
  }
  if (!isUpdate || body.startDate !== undefined) {
    const start = checkString(body.startDate, { label: 'Start date', min: 4 });
    if (start.error) return fail('startDate', start.error);
    out.startDate = start.value;
  }
  if (!isUpdate || body.endDate !== undefined) {
    const end = checkString(body.endDate, { label: 'End date', min: 4 });
    if (end.error) return fail('endDate', end.error);
    out.endDate = end.value;
  }
  if (body.status !== undefined || !isUpdate) {
    const status = checkEnum(body.status, Object.values(AD_STATUSES), { label: 'Status', defaultValue: AD_STATUSES.ACTIVE });
    if (status.error) return fail('status', status.error);
    out.status = status.value;
  }
  if (body.priority !== undefined || !isUpdate) {
    const priority = checkNumber(body.priority, { label: 'Priority', min: 1, max: 100, integer: true, defaultValue: 50 });
    if (priority.error) return fail('priority', priority.error);
    out.priority = priority.value;
  }
  if (body.targetAudience !== undefined || !isUpdate) {
    const audience = checkEnum(body.targetAudience, Object.values(AD_AUDIENCES), { label: 'Audience', defaultValue: AD_AUDIENCES.ALL });
    if (audience.error) return fail('targetAudience', audience.error);
    out.targetAudience = audience.value;
  }
  if (body.gradientTheme !== undefined || !isUpdate) {
    const grad = checkEnum(body.gradientTheme, Object.values(AD_GRADIENTS), { label: 'Gradient theme', defaultValue: AD_GRADIENTS.INDIGO_TEAL });
    if (grad.error) return fail('gradientTheme', grad.error);
    out.gradientTheme = grad.value;
  }
  if (body.isSample !== undefined || !isUpdate) {
    const sample = checkBoolean(body.isSample, { defaultValue: true });
    if (sample.error) return fail('isSample', sample.error);
    out.isSample = sample.value;
  }

  return ok(out);
}

const createAdSchema = createSchema((body) => validateAdInput(body, false));
const updateAdSchema = createSchema((body) => validateAdInput(body, true));
const uploadImageSchema = createSchema((body) => {
  const mime = checkEnum(body.mimeType, ['image/png', 'image/jpeg', 'image/webp'], { label: 'Image type' });
  if (mime.error) return fail('mimeType', mime.error);
  const data = checkString(body.dataBase64, { min: 16 });
  if (data.error) return fail('dataBase64', data.error);
  return ok({ mimeType: mime.value, dataBase64: data.value });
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
