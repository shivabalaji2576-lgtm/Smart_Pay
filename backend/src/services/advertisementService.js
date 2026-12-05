const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');
const { Advertisement, AdImpressionDedupe } = require('../models/Advertisement');
const {
  AD_PLACEMENTS,
  AD_STATUSES,
  AD_AUDIENCES,
  AD_GRADIENTS,
  ROLES,
} = require('../constants');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');
const { logAudit } = require('./auditService');

const MAX_ACTIVE_ADS = 5;

const DEFAULT_TARGET_PAGE_BY_PLACEMENT = Object.freeze({
  [AD_PLACEMENTS.HOMEPAGE_BANNER]: '/',
  [AD_PLACEMENTS.RECHARGE_BILL_OFFERS]: '/recharge-bills',
  [AD_PLACEMENTS.REWARDS_REFERRAL]: '/profile',
  [AD_PLACEMENTS.MERCHANT_OFFERS]: '/scan-pay',
  [AD_PLACEMENTS.PARTNER_SERVICES]: '/autopay',
});

const ALLOWED_IMAGE_MIMES = Object.freeze({
  'image/png': { ext: 'png', magic: [0x89, 0x50, 0x4e, 0x47] },
  'image/jpeg': { ext: 'jpg', magic: [0xff, 0xd8, 0xff] },
  'image/webp': { ext: 'webp', magic: [0x52, 0x49, 0x46, 0x46] },
});

function sanitizePromoText(value, maxLen = 300) {
  return String(value || '')
    .replace(/<[^>]*>/g, '')
    .replace(/javascript:/gi, '')
    .replace(/on\w+\s*=/gi, '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function validateUrl(urlValue, { allowEmpty = false, allowUploadPath = false } = {}) {
  const raw = String(urlValue || '').trim();
  if (!raw) {
    if (allowEmpty) return '';
    throw new ApiError(400, 'Destination URL is required.', 'INVALID_DESTINATION_URL');
  }

  // Allow safe in-app relative routes (must start with '/' and not '//')
  if (raw.startsWith('/')) {
    if (raw.startsWith('//') || /[\s<>'"`\\]/.test(raw) || raw.toLowerCase().includes('javascript:')) {
      throw new ApiError(400, 'Invalid internal route path.', 'INVALID_DESTINATION_URL');
    }
    return raw;
  }

  if (allowUploadPath && raw.startsWith('/uploads/')) {
    return raw;
  }

  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new ApiError(400, 'Enter a valid http(s) URL or internal /route.', 'INVALID_DESTINATION_URL');
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new ApiError(400, 'Only http, https, or internal SmartPay routes are permitted.', 'INVALID_DESTINATION_URL');
  }
  if (parsed.username || parsed.password) {
    throw new ApiError(400, 'Embedded URL credentials are not permitted.', 'INVALID_DESTINATION_URL');
  }

  return parsed.toString();
}

function serializePublicAd(ad) {
  return {
    id: String(ad._id),
    _id: ad._id,
    title: ad.title,
    description: ad.description,
    imageUrl: ad.imageUrl || '',
    advertiserName: ad.advertiserName,
    placement: ad.placement,
    targetPage: ad.targetPage,
    callToActionText: ad.callToActionText,
    destinationUrl: ad.destinationUrl,
    startDate: ad.startDate,
    endDate: ad.endDate,
    priority: ad.priority,
    targetAudience: ad.targetAudience,
    gradientTheme: ad.gradientTheme || AD_GRADIENTS.INDIGO_TEAL,
    isSample: Boolean(ad.isSample),
  };
}

function serializeAdminAd(ad) {
  const impressions = Number(ad.impressionCount || 0);
  const clicks = Number(ad.clickCount || 0);
  const ctr = impressions > 0 ? Number(((clicks / impressions) * 100).toFixed(2)) : 0;
  const now = new Date();
  const isExpired = ad.status === AD_STATUSES.EXPIRED || new Date(ad.endDate) < now;

  return {
    ...serializePublicAd(ad),
    status: isExpired ? AD_STATUSES.EXPIRED : ad.status,
    impressionCount: impressions,
    clickCount: clicks,
    ctr,
    isExpired,
    createdAt: ad.createdAt,
    updatedAt: ad.updatedAt,
  };
}

async function syncExpiredAdvertisements() {
  const now = new Date();
  await Advertisement.updateMany(
    { status: AD_STATUSES.ACTIVE, endDate: { $lt: now } },
    { $set: { status: AD_STATUSES.EXPIRED } }
  );
}

function buildAudienceFilter(user) {
  if (!user || user.role === ROLES.ADMIN) {
    return Object.values(AD_AUDIENCES);
  }
  const audiences = [AD_AUDIENCES.ALL];
  if (user.role === ROLES.MERCHANT) audiences.push(AD_AUDIENCES.MERCHANTS);
  if (user.role === ROLES.CUSTOMER) audiences.push(AD_AUDIENCES.CUSTOMERS);

  if (user.createdAt && Date.now() - new Date(user.createdAt).getTime() <= 14 * 24 * 60 * 60 * 1000) {
    audiences.push(AD_AUDIENCES.NEW_USERS);
  }
  return audiences;
}

async function getActiveAdvertisements({ user, placement = null, carousel = false, limit = MAX_ACTIVE_ADS }) {
  await syncExpiredAdvertisements();
  const now = new Date();
  const cappedLimit = Math.min(MAX_ACTIVE_ADS, Math.max(1, Number(limit) || MAX_ACTIVE_ADS));

  const query = {
    status: AD_STATUSES.ACTIVE,
    startDate: { $lte: now },
    endDate: { $gte: now },
    targetAudience: { $in: buildAudienceFilter(user) },
  };

  if (placement && !carousel) {
    if (!Object.values(AD_PLACEMENTS).includes(placement)) {
      throw new ApiError(400, 'Invalid advertisement placement.', 'INVALID_PLACEMENT');
    }
    query.placement = placement;
  }

  const ads = await Advertisement.find(query)
    .sort({ priority: -1, createdAt: -1 })
    .limit(cappedLimit);

  // If homepage carousel mode is requested, order HOMEPAGE_BANNER ads first while keeping top 5 active ads
  const ordered = carousel
    ? [...ads].sort((a, b) => {
        const aHome = a.placement === AD_PLACEMENTS.HOMEPAGE_BANNER ? 1 : 0;
        const bHome = b.placement === AD_PLACEMENTS.HOMEPAGE_BANNER ? 1 : 0;
        if (aHome !== bHome) return bHome - aHome;
        return b.priority - a.priority;
      })
    : ads;

  return ordered.map(serializePublicAd);
}

async function recordImpression({ adId, userId, clientSessionKey = '' }) {
  if (!mongoose.isValidObjectId(adId)) {
    throw new ApiError(404, 'Advertisement not found.', 'AD_NOT_FOUND');
  }
  await syncExpiredAdvertisements();

  const now = new Date();
  const ad = await Advertisement.findOne({
    _id: adId,
    status: AD_STATUSES.ACTIVE,
    startDate: { $lte: now },
    endDate: { $gte: now },
  });
  if (!ad) {
    throw new ApiError(404, 'Active advertisement not found.', 'AD_NOT_ACTIVE');
  }

  // 30-minute time bucket + optional sanitized session key to prevent double-counting repeated renders
  const windowBucket = Math.floor(Date.now() / (30 * 60 * 1000));
  const cleanSession = sanitizePromoText(clientSessionKey, 40);
  const bucketKey = cleanSession ? `${windowBucket}:${cleanSession}` : String(windowBucket);

  try {
    await AdImpressionDedupe.create({ adId: ad._id, userId, bucketKey });
    const updated = await Advertisement.findByIdAndUpdate(
      ad._id,
      { $inc: { impressionCount: 1 } },
      { returnDocument: 'after' }
    );
    return {
      recorded: true,
      duplicate: false,
      impressionCount: updated?.impressionCount || ad.impressionCount + 1,
    };
  } catch (err) {
    if (err.code === 11000) {
      return {
        recorded: false,
        duplicate: true,
        impressionCount: ad.impressionCount,
      };
    }
    throw err;
  }
}

async function recordClick({ adId }) {
  if (!mongoose.isValidObjectId(adId)) {
    throw new ApiError(404, 'Advertisement not found.', 'AD_NOT_FOUND');
  }
  await syncExpiredAdvertisements();

  const now = new Date();
  const updated = await Advertisement.findOneAndUpdate(
    {
      _id: adId,
      status: AD_STATUSES.ACTIVE,
      startDate: { $lte: now },
      endDate: { $gte: now },
    },
    { $inc: { clickCount: 1 } },
    { returnDocument: 'after' }
  );
  if (!updated) {
    throw new ApiError(404, 'Active advertisement not found.', 'AD_NOT_ACTIVE');
  }
  return {
    recorded: true,
    clickCount: updated.clickCount,
    destinationUrl: updated.destinationUrl,
  };
}

function validateAndCleanAdPayload(payload, { isUpdate = false } = {}) {
  const cleaned = {};

  if (!isUpdate || payload.title !== undefined) {
    cleaned.title = sanitizePromoText(payload.title, 120);
    if (cleaned.title.length < 3) {
      throw new ApiError(400, 'Advertisement title must be at least 3 characters.', 'VALIDATION_ERROR');
    }
  }
  if (!isUpdate || payload.description !== undefined) {
    cleaned.description = sanitizePromoText(payload.description, 320);
    if (cleaned.description.length < 8) {
      throw new ApiError(400, 'Advertisement description must be at least 8 characters.', 'VALIDATION_ERROR');
    }
  }
  if (!isUpdate || payload.advertiserName !== undefined) {
    cleaned.advertiserName = sanitizePromoText(payload.advertiserName, 80);
    if (cleaned.advertiserName.length < 2) {
      throw new ApiError(400, 'Advertiser name is required.', 'VALIDATION_ERROR');
    }
  }
  if (!isUpdate || payload.callToActionText !== undefined) {
    cleaned.callToActionText = sanitizePromoText(payload.callToActionText, 40);
    if (cleaned.callToActionText.length < 2) {
      throw new ApiError(400, 'Call-to-action label is required.', 'VALIDATION_ERROR');
    }
  }
  if (!isUpdate || payload.placement !== undefined) {
    if (!Object.values(AD_PLACEMENTS).includes(payload.placement)) {
      throw new ApiError(400, 'Invalid advertisement placement.', 'VALIDATION_ERROR');
    }
    cleaned.placement = payload.placement;
  }
  if (!isUpdate || payload.targetPage !== undefined) {
    cleaned.targetPage =
      sanitizePromoText(payload.targetPage, 80) ||
      DEFAULT_TARGET_PAGE_BY_PLACEMENT[cleaned.placement || AD_PLACEMENTS.HOMEPAGE_BANNER];
  }
  if (!isUpdate || payload.destinationUrl !== undefined) {
    cleaned.destinationUrl = validateUrl(payload.destinationUrl);
  }
  if (!isUpdate || payload.imageUrl !== undefined) {
    cleaned.imageUrl = validateUrl(payload.imageUrl, { allowEmpty: true, allowUploadPath: true });
  }
  if (!isUpdate || payload.startDate !== undefined) {
    const sd = new Date(payload.startDate);
    if (Number.isNaN(sd.getTime())) {
      throw new ApiError(400, 'Valid startDate is required.', 'VALIDATION_ERROR');
    }
    cleaned.startDate = sd;
  }
  if (!isUpdate || payload.endDate !== undefined) {
    const ed = new Date(payload.endDate);
    if (Number.isNaN(ed.getTime())) {
      throw new ApiError(400, 'Valid endDate is required.', 'VALIDATION_ERROR');
    }
    cleaned.endDate = ed;
  }
  if (payload.priority !== undefined) {
    const p = Number(payload.priority);
    if (!Number.isFinite(p) || p < 1 || p > 100) {
      throw new ApiError(400, 'Priority must be between 1 and 100.', 'VALIDATION_ERROR');
    }
    cleaned.priority = Math.round(p);
  }
  if (payload.targetAudience !== undefined) {
    if (!Object.values(AD_AUDIENCES).includes(payload.targetAudience)) {
      throw new ApiError(400, 'Invalid targetAudience.', 'VALIDATION_ERROR');
    }
    cleaned.targetAudience = payload.targetAudience;
  }
  if (payload.gradientTheme !== undefined) {
    if (!Object.values(AD_GRADIENTS).includes(payload.gradientTheme)) {
      throw new ApiError(400, 'Invalid gradientTheme.', 'VALIDATION_ERROR');
    }
    cleaned.gradientTheme = payload.gradientTheme;
  }
  if (payload.status !== undefined) {
    if (!Object.values(AD_STATUSES).includes(payload.status)) {
      throw new ApiError(400, 'Invalid advertisement status.', 'VALIDATION_ERROR');
    }
    cleaned.status = payload.status;
  }
  if (payload.isSample !== undefined) {
    cleaned.isSample = Boolean(payload.isSample);
  }

  return cleaned;
}

async function listAdminAdvertisements({ status, placement } = {}) {
  await syncExpiredAdvertisements();

  const filter = {};
  if (status && status !== 'ALL') {
    filter.status = status;
  }
  if (placement && placement !== 'ALL') {
    filter.placement = placement;
  }

  const allAds = await Advertisement.find({}).sort({ priority: -1, createdAt: -1 });
  const filteredAds =
    status || placement
      ? await Advertisement.find(filter).sort({ priority: -1, createdAt: -1 })
      : allAds;

  const totalImpressions = allAds.reduce((sum, a) => sum + Number(a.impressionCount || 0), 0);
  const totalClicks = allAds.reduce((sum, a) => sum + Number(a.clickCount || 0), 0);
  const activeCount = allAds.filter((a) => a.status === AD_STATUSES.ACTIVE).length;
  const pausedCount = allAds.filter((a) => a.status === AD_STATUSES.PAUSED).length;
  const expiredCount = allAds.filter((a) => a.status === AD_STATUSES.EXPIRED).length;

  return {
    ads: filteredAds.map(serializeAdminAd),
    summary: {
      totalAds: allAds.length,
      activeCount,
      liveDisplayCap: MAX_ACTIVE_ADS,
      pausedCount,
      expiredCount,
      totalImpressions,
      totalClicks,
      averageCtr: totalImpressions > 0 ? Number(((totalClicks / totalImpressions) * 100).toFixed(2)) : 0,
    },
  };
}

async function createAdvertisement({ adminUser, payload }) {
  const cleaned = validateAndCleanAdPayload(payload);
  if (cleaned.endDate <= cleaned.startDate) {
    throw new ApiError(400, 'Expiry date must be after start date.', 'INVALID_DATE_RANGE');
  }
  if (cleaned.endDate < new Date()) {
    cleaned.status = AD_STATUSES.EXPIRED;
  }

  const ad = await Advertisement.create({
    ...cleaned,
    createdBy: adminUser._id,
  });

  await logAudit({
    actorId: adminUser._id,
    actorRole: adminUser.role,
    action: 'ADVERTISEMENT_CREATED',
    targetType: 'Advertisement',
    targetId: ad._id,
    metadata: { placement: ad.placement, status: ad.status },
  });

  return serializeAdminAd(ad);
}

async function updateAdvertisement({ adminUser, adId, payload }) {
  if (!mongoose.isValidObjectId(adId)) {
    throw new ApiError(404, 'Advertisement not found.', 'AD_NOT_FOUND');
  }
  const ad = await Advertisement.findById(adId);
  if (!ad) {
    throw new ApiError(404, 'Advertisement not found.', 'AD_NOT_FOUND');
  }

  const cleaned = validateAndCleanAdPayload(payload, { isUpdate: true });
  const nextStart = cleaned.startDate || ad.startDate;
  const nextEnd = cleaned.endDate || ad.endDate;
  if (nextEnd <= nextStart) {
    throw new ApiError(400, 'Expiry date must be after start date.', 'INVALID_DATE_RANGE');
  }

  Object.assign(ad, cleaned);
  if (ad.endDate < new Date()) {
    ad.status = AD_STATUSES.EXPIRED;
  }
  await ad.save();

  await logAudit({
    actorId: adminUser._id,
    actorRole: adminUser.role,
    action: 'ADVERTISEMENT_UPDATED',
    targetType: 'Advertisement',
    targetId: ad._id,
    metadata: { placement: ad.placement, status: ad.status },
  });

  return serializeAdminAd(ad);
}

async function updateAdvertisementStatus({ adminUser, adId, status }) {
  if (!mongoose.isValidObjectId(adId)) {
    throw new ApiError(404, 'Advertisement not found.', 'AD_NOT_FOUND');
  }
  if (![AD_STATUSES.ACTIVE, AD_STATUSES.PAUSED].includes(status)) {
    throw new ApiError(400, 'Status must be ACTIVE or PAUSED.', 'INVALID_AD_STATUS');
  }

  const ad = await Advertisement.findById(adId);
  if (!ad) {
    throw new ApiError(404, 'Advertisement not found.', 'AD_NOT_FOUND');
  }

  if (status === AD_STATUSES.ACTIVE && new Date(ad.endDate) < new Date()) {
    throw new ApiError(
      400,
      'Cannot activate an expired advertisement. Extend its expiry date first.',
      'AD_EXPIRED'
    );
  }

  ad.status = status;
  await ad.save();

  await logAudit({
    actorId: adminUser._id,
    actorRole: adminUser.role,
    action: status === AD_STATUSES.ACTIVE ? 'ADVERTISEMENT_ACTIVATED' : 'ADVERTISEMENT_PAUSED',
    targetType: 'Advertisement',
    targetId: ad._id,
    metadata: { status },
  });

  return serializeAdminAd(ad);
}

async function deleteAdvertisement({ adminUser, adId }) {
  if (!mongoose.isValidObjectId(adId)) {
    throw new ApiError(404, 'Advertisement not found.', 'AD_NOT_FOUND');
  }
  const deleted = await Advertisement.findByIdAndDelete(adId);
  if (!deleted) {
    throw new ApiError(404, 'Advertisement not found.', 'AD_NOT_FOUND');
  }
  await AdImpressionDedupe.deleteMany({ adId: deleted._id });

  await logAudit({
    actorId: adminUser._id,
    actorRole: adminUser.role,
    action: 'ADVERTISEMENT_DELETED',
    targetType: 'Advertisement',
    targetId: deleted._id,
    metadata: { title: deleted.title },
  });

  return { deletedId: String(deleted._id) };
}

async function saveBannerImage({ adminUser, mimeType, dataBase64 }) {
  const mimeInfo = ALLOWED_IMAGE_MIMES[String(mimeType || '').toLowerCase()];
  if (!mimeInfo) {
    throw new ApiError(400, 'Only PNG, JPEG, and WEBP banner images are supported.', 'INVALID_IMAGE_TYPE');
  }

  const cleanBase64 = String(dataBase64 || '').replace(/^data:image\/[a-z+]+;base64,/i, '').trim();
  if (!cleanBase64) {
    throw new ApiError(400, 'Image data is empty.', 'EMPTY_IMAGE');
  }

  const buffer = Buffer.from(cleanBase64, 'base64');
  const maxBytes = (env.maxUploadSizeMb || 5) * 1024 * 1024;
  if (buffer.length === 0 || buffer.length > maxBytes) {
    throw new ApiError(400, `Banner image must be under ${env.maxUploadSizeMb || 5} MB.`, 'IMAGE_TOO_LARGE');
  }

  // Verify leading magic bytes match declared MIME type
  const hasValidMagic = mimeInfo.magic.every((byte, idx) => buffer[idx] === byte);
  if (!hasValidMagic) {
    throw new ApiError(400, 'Uploaded file header does not match image format.', 'INVALID_IMAGE_HEADER');
  }

  const adsDir = path.resolve(process.cwd(), env.uploadDir || 'uploads', 'ads');
  await fs.promises.mkdir(adsDir, { recursive: true });

  const fileName = `ad-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${mimeInfo.ext}`;
  await fs.promises.writeFile(path.join(adsDir, fileName), buffer);

  await logAudit({
    actorId: adminUser._id,
    actorRole: adminUser.role,
    action: 'ADVERTISEMENT_IMAGE_UPLOADED',
    targetType: 'AdvertisementAsset',
    metadata: { fileName, mimeType, bytes: buffer.length },
  });

  return {
    imageUrl: `/uploads/ads/${fileName}`,
  };
}

module.exports = {
  MAX_ACTIVE_ADS,
  sanitizePromoText,
  validateUrl,
  getActiveAdvertisements,
  recordImpression,
  recordClick,
  listAdminAdvertisements,
  createAdvertisement,
  updateAdvertisement,
  updateAdvertisementStatus,
  deleteAdvertisement,
  saveBannerImage,
};
