const mongoose = require('mongoose');

const loginHistorySchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    identifier: { type: String, required: true },
    success: { type: Boolean, required: true },
    ipAddress: { type: String, default: '' },
    userAgent: { type: String, default: '' },
    deviceName: { type: String, default: 'Unknown Device' },
    isUnfamiliarDevice: { type: Boolean, default: false },
    failureReason: { type: String, default: '' },
  },
  { timestamps: true }
);

loginHistorySchema.index({ userId: 1, createdAt: -1 });

const registeredDeviceSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    deviceFingerprint: { type: String, required: true },
    deviceName: { type: String, default: 'Web Browser' },
    userAgent: { type: String, default: '' },
    ipAddress: { type: String, default: '' },
    isTrusted: { type: Boolean, default: true },
    lastActiveAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

registeredDeviceSchema.index({ userId: 1, deviceFingerprint: 1 }, { unique: true });

module.exports = {
  LoginHistory: mongoose.model('LoginHistory', loginHistorySchema),
  RegisteredDevice: mongoose.model('RegisteredDevice', registeredDeviceSchema),
};
