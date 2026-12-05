const QRCode = require('qrcode');
const jsQR = require('jsqr');
const { Jimp } = require('jimp');
const User = require('../models/User');
const { Merchant } = require('../models/Merchant');
const { QrVerificationLog, KnownRiskIdentifier, FraudReport } = require('../models/FraudAndQr');
const {
  QR_STATUSES,
  MERCHANT_VERIFICATION_STATUSES,
  FRAUD_REPORT_STATUSES,
  NOTIFICATION_CATEGORIES,
} = require('../constants');
const ApiError = require('../utils/ApiError');
const { createAndDispatchNotification } = require('./notificationService');

function parseQrPayload(rawPayload) {
  const trimmed = String(rawPayload || '').trim();
  if (!trimmed || trimmed.length < 4) {
    return { valid: false, reason: 'QR payload is empty or too short.' };
  }

  // 1. SmartPay JSON QR format
  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed);
      if (!obj.destination && !obj.smartPayId) {
        return { valid: false, reason: 'JSON QR missing payment destination.' };
      }
      return {
        valid: true,
        destination: String(obj.destination || obj.smartPayId).trim().toLowerCase(),
        claimedMerchantName: String(obj.merchantName || obj.name || '').trim(),
        qrDestinationId: obj.qrDestinationId ? String(obj.qrDestinationId).trim() : '',
        amount: obj.amount ? Number(obj.amount) : null,
        type: obj.type || 'UNKNOWN',
      };
    } catch {
      return { valid: false, reason: 'Malformed JSON QR payload.' };
    }
  }

  // 2. Standard UPI-style URI: upi://pay?pa=freshmart@smartpay&pn=FreshMart&am=250
  if (trimmed.toLowerCase().startsWith('upi://pay')) {
    try {
      const url = new URL(trimmed);
      const pa = url.searchParams.get('pa');
      if (!pa) return { valid: false, reason: 'UPI-style QR missing payee address (pa).' };
      return {
        valid: true,
        destination: pa.trim().toLowerCase(),
        claimedMerchantName: (url.searchParams.get('pn') || '').trim(),
        qrDestinationId: (url.searchParams.get('mc') || '').trim(),
        amount: url.searchParams.get('am') ? Number(url.searchParams.get('am')) : null,
        type: 'UPI_STYLE',
      };
    } catch {
      return { valid: false, reason: 'Malformed UPI-style QR URI.' };
    }
  }

  // 3. Direct SmartPay/UPI identifier string
  if (/^[a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+$/.test(trimmed)) {
    return {
      valid: true,
      destination: trimmed.toLowerCase(),
      claimedMerchantName: '',
      qrDestinationId: '',
      amount: null,
      type: 'DIRECT_ID',
    };
  }

  return { valid: false, reason: 'Unsupported or invalid QR code format.' };
}

async function decodeQrImageBase64(imageBase64) {
  if (!imageBase64) {
    throw new ApiError(400, 'QR image data is required.', 'IMAGE_REQUIRED');
  }
  const base64Body = imageBase64.replace(/^data:image\/\w+;base64,/, '');
  const buffer = Buffer.from(base64Body, 'base64');

  const image = await Jimp.read(buffer);
  const { width, height, data } = image.bitmap;
  const code = jsQR(new Uint8ClampedArray(data), width, height);

  if (!code || !code.data) {
    throw new ApiError(400, 'Could not detect a valid QR code in the uploaded image.', 'QR_DECODE_FAILED');
  }
  return code.data;
}

async function verifyQrPayload({ userId, rawPayload, expectedMerchantName = '', scanMethod = 'MANUAL_PAYLOAD' }) {
  const parsed = parseQrPayload(rawPayload);
  const warnings = [];

  if (!parsed.valid) {
    warnings.push(parsed.reason || 'Invalid or unsupported QR code.');
    const log = await QrVerificationLog.create({
      userId,
      rawPayload: String(rawPayload || '').slice(0, 1000),
      status: QR_STATUSES.INVALID_QR,
      warnings,
      scanMethod,
    });
    return {
      status: QR_STATUSES.INVALID_QR,
      bannerTitle: 'Invalid or unsupported QR code',
      warnings,
      decoded: null,
      log,
    };
  }

  const destination = parsed.destination;
  const claimedName = (expectedMerchantName || parsed.claimedMerchantName || '').trim();

  // Check fraud intelligence & verified reports
  const [knownRisk, verifiedFraudCount] = await Promise.all([
    KnownRiskIdentifier.findOne({
      identifier: { $in: [destination, parsed.qrDestinationId].filter(Boolean) },
    }),
    FraudReport.countDocuments({
      targetIdentifier: destination,
      status: FRAUD_REPORT_STATUSES.VERIFIED_RISK,
    }),
  ]);

  if (knownRisk || verifiedFraudCount > 0) {
    warnings.push('This destination has suspicious reports in SmartPay fraud intelligence.');
    if (knownRisk?.reason) warnings.push(knownRisk.reason);

    const log = await QrVerificationLog.create({
      userId,
      rawPayload: String(rawPayload).slice(0, 1000),
      decodedDestination: destination,
      claimedMerchantName: claimedName,
      status: QR_STATUSES.REPORTED_SUSPICIOUS,
      warnings,
      amount: parsed.amount,
      scanMethod,
    });

    await createAndDispatchNotification({
      userId,
      type: 'QR_REPORTED_SUSPICIOUS',
      category: NOTIFICATION_CATEGORIES.SECURITY,
      title: 'Suspicious QR Destination Detected',
      message: `QR Shield flagged destination ${destination} as reported suspicious. Do not pay unless verified.`,
      relatedEntityId: log._id,
      relatedEntityType: 'SECURITY',
      actionUrl: '/scan-pay',
      isCriticalSecurity: true,
    });

    return {
      status: QR_STATUSES.REPORTED_SUSPICIOUS,
      bannerTitle: 'This destination has suspicious reports',
      warnings,
      decoded: parsed,
      log,
    };
  }

  // Check registered merchant directory for verification or QR replacement mismatch
  const merchantByDest = await Merchant.findOne({
    $or: [
      { smartPayId: destination },
      ...(parsed.qrDestinationId ? [{ qrDestinationId: parsed.qrDestinationId }] : []),
    ],
  });

  const merchantByName = claimedName
    ? await Merchant.findOne({
        businessName: { $regex: `^${claimedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, $options: 'i' },
      })
    : null;

  // Mismatch cases:
  // 1) QR claims a registered merchant name, but destination points to a different account
  // 2) QR includes qrDestinationId belonging to a merchant, but smartPayId destination differs
  if (
    (merchantByName && merchantByName.smartPayId !== destination) ||
    (merchantByDest && parsed.qrDestinationId && merchantByDest.smartPayId !== destination) ||
    (merchantByDest &&
      claimedName &&
      !merchantByDest.businessName.toLowerCase().includes(claimedName.toLowerCase()) &&
      !claimedName.toLowerCase().includes(merchantByDest.businessName.toLowerCase()))
  ) {
    const mismatchMsg =
      'Destination does not match registered merchant details. Possible QR sticker replacement detected.';
    warnings.push(mismatchMsg);

    const log = await QrVerificationLog.create({
      userId,
      rawPayload: String(rawPayload).slice(0, 1000),
      decodedDestination: destination,
      claimedMerchantName: claimedName,
      merchantId: merchantByName?._id || merchantByDest?._id || null,
      status: QR_STATUSES.DESTINATION_MISMATCH,
      warnings,
      amount: parsed.amount,
      scanMethod,
    });

    await createAndDispatchNotification({
      userId,
      type: 'QR_DESTINATION_MISMATCH',
      category: NOTIFICATION_CATEGORIES.SECURITY,
      title: 'QR Destination Mismatch Alert',
      message: `QR Shield detected a mismatch between claimed merchant (${claimedName || 'Unknown'}) and payment destination (${destination}).`,
      relatedEntityId: log._id,
      relatedEntityType: 'SECURITY',
      actionUrl: '/scan-pay',
      isCriticalSecurity: true,
    });

    return {
      status: QR_STATUSES.DESTINATION_MISMATCH,
      bannerTitle: 'Destination does not match registered merchant details',
      warnings,
      decoded: parsed,
      registeredMerchant: merchantByName || merchantByDest,
      log,
    };
  }

  if (merchantByDest && merchantByDest.verificationStatus === MERCHANT_VERIFICATION_STATUSES.VERIFIED) {
    const log = await QrVerificationLog.create({
      userId,
      rawPayload: String(rawPayload).slice(0, 1000),
      decodedDestination: destination,
      claimedMerchantName: merchantByDest.businessName,
      merchantId: merchantByDest._id,
      status: QR_STATUSES.VERIFIED_MERCHANT,
      warnings: [],
      amount: parsed.amount,
      scanMethod,
    });

    return {
      status: QR_STATUSES.VERIFIED_MERCHANT,
      bannerTitle: 'Verified merchant destination',
      warnings: [],
      decoded: parsed,
      registeredMerchant: merchantByDest,
      log,
    };
  }

  // Valid personal or unregistered QR: explicitly do NOT label unknown personal QR as fraudulent
  const registeredUser = await User.findOne({
    $or: [{ smartPayId: destination }, { upiStyleId: destination }],
  }).select('fullName smartPayId isVerified');

  warnings.push(
    registeredUser
      ? `Personal SmartPay account (${registeredUser.fullName}). Not a registered business merchant — confirm recipient identity before paying.`
      : 'Unknown destination: no verified merchant record found in the simulated registry. Do not assume merchant authenticity without checking.'
  );

  const log = await QrVerificationLog.create({
    userId,
    rawPayload: String(rawPayload).slice(0, 1000),
    decodedDestination: destination,
    claimedMerchantName: claimedName || registeredUser?.fullName || '',
    status: QR_STATUSES.UNKNOWN_DESTINATION,
    warnings,
    amount: parsed.amount,
    scanMethod,
  });

  return {
    status: QR_STATUSES.UNKNOWN_DESTINATION,
    bannerTitle: 'Unknown destination',
    warnings,
    decoded: parsed,
    registeredUser: registeredUser || null,
    log,
  };
}

async function generateUserQr(user, { amount = null, note = '' } = {}) {
  const merchant = await Merchant.findOne({ userId: user._id });

  const payloadObj = {
    protocol: 'SMARTPAY_QR_V1',
    destination: user.smartPayId,
    name: merchant ? merchant.businessName : user.fullName,
    type: merchant ? 'MERCHANT' : 'PERSONAL',
    ...(merchant ? { qrDestinationId: merchant.qrDestinationId } : {}),
    ...(amount ? { amount: Number(amount) } : {}),
    ...(note ? { note } : {}),
  };

  const payloadString = JSON.stringify(payloadObj);
  const qrDataUrl = await QRCode.toDataURL(payloadString, {
    width: 300,
    margin: 2,
    color: { dark: '#17233C', light: '#FFFFFF' },
  });

  return { payload: payloadObj, payloadString, qrDataUrl };
}

module.exports = {
  parseQrPayload,
  decodeQrImageBase64,
  verifyQrPayload,
  generateUserQr,
};
