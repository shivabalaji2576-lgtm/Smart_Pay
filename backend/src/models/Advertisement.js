const mongoose = require('mongoose');
const { AD_PLACEMENTS, AD_STATUSES, AD_AUDIENCES, AD_GRADIENTS } = require('../constants');

const advertisementSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, required: true, trim: true, maxlength: 320 },
    imageUrl: { type: String, trim: true, default: '' },
    advertiserName: { type: String, required: true, trim: true, maxlength: 80 },
    placement: {
      type: String,
      enum: Object.values(AD_PLACEMENTS),
      required: true,
      index: true,
    },
    targetPage: { type: String, trim: true, default: '/' },
    callToActionText: { type: String, required: true, trim: true, maxlength: 40 },
    destinationUrl: { type: String, required: true, trim: true, maxlength: 500 },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true, index: true },
    status: {
      type: String,
      enum: Object.values(AD_STATUSES),
      default: AD_STATUSES.ACTIVE,
      index: true,
    },
    priority: { type: Number, default: 50, min: 1, max: 100 },
    targetAudience: {
      type: String,
      enum: Object.values(AD_AUDIENCES),
      default: AD_AUDIENCES.ALL,
    },
    gradientTheme: {
      type: String,
      enum: Object.values(AD_GRADIENTS),
      default: AD_GRADIENTS.INDIGO_TEAL,
    },
    isSample: { type: Boolean, default: true },
    impressionCount: { type: Number, default: 0, min: 0 },
    clickCount: { type: Number, default: 0, min: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

advertisementSchema.index({ status: 1, placement: 1, priority: -1, createdAt: -1 });
advertisementSchema.index({ status: 1, startDate: 1, endDate: 1 });

/**
 * Tracks per-user 30-minute impression buckets so repeated React mounts or
 * carousel slide cycling never double-count impressions.
 */
const adImpressionDedupeSchema = new mongoose.Schema(
  {
    adId: { type: mongoose.Schema.Types.ObjectId, ref: 'Advertisement', required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    bucketKey: { type: String, required: true },
    createdAt: { type: Date, default: Date.now, expires: 1800 },
  },
  { versionKey: false }
);

adImpressionDedupeSchema.index({ adId: 1, userId: 1, bucketKey: 1 }, { unique: true });

const Advertisement = mongoose.model('Advertisement', advertisementSchema);
const AdImpressionDedupe = mongoose.model('AdImpressionDedupe', adImpressionDedupeSchema);

module.exports = {
  Advertisement,
  AdImpressionDedupe,
};
