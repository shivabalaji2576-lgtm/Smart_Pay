const qrService = require('../services/qrService');
const { QrVerificationLog } = require('../models/FraudAndQr');
const ApiError = require('../utils/ApiError');

async function scanQr(req, res) {
  let rawPayload = req.body.rawPayload;
  let scanMethod = req.body.scanMethod || 'CAMERA';

  if (!rawPayload && req.body.imageBase64) {
    rawPayload = await qrService.decodeQrImageBase64(req.body.imageBase64);
    scanMethod = 'IMAGE_UPLOAD';
  }

  if (!rawPayload) {
    throw new ApiError(400, 'Provide either rawPayload or imageBase64 to scan.', 'QR_INPUT_REQUIRED');
  }

  const verification = await qrService.verifyQrPayload({
    userId: req.user._id,
    rawPayload,
    expectedMerchantName: req.body.expectedMerchantName || '',
    scanMethod,
  });

  res.json({ success: true, data: verification });
}

async function verifyQr(req, res) {
  if (!req.body.rawPayload) {
    throw new ApiError(400, 'rawPayload is required for verification.', 'QR_PAYLOAD_REQUIRED');
  }
  const verification = await qrService.verifyQrPayload({
    userId: req.user._id,
    rawPayload: req.body.rawPayload,
    expectedMerchantName: req.body.expectedMerchantName || '',
    scanMethod: req.body.scanMethod || 'MANUAL_PAYLOAD',
  });
  res.json({ success: true, data: verification });
}

async function generateQr(req, res) {
  const { amount, note } = req.body || {};
  const data = await qrService.generateUserQr(req.user, { amount, note });
  res.json({ success: true, data });
}

async function getQrHistory(req, res) {
  const logs = await QrVerificationLog.find({ userId: req.user._id })
    .sort({ createdAt: -1 })
    .limit(30);
  res.json({ success: true, data: { history: logs } });
}

module.exports = {
  scanQr,
  verifyQr,
  generateQr,
  getQrHistory,
};
