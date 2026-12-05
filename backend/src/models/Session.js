const mongoose = require('mongoose');

const sessionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    refreshTokenHash: { type: String, required: true, index: true },
    familyId: { type: String, required: true, index: true },
    deviceId: { type: String, default: 'unknown' },
    deviceName: { type: String, default: 'Web Browser' },
    userAgent: { type: String, default: '' },
    ipAddress: { type: String, default: '' },
    isRevoked: { type: Boolean, default: false, index: true },
    revokedReason: { type: String, default: '' },
    lastUsedAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('Session', sessionSchema);
