const QRCode = require('qrcode');
const jsQR = require('jsqr');
const { Jimp } = require('jimp');
const {
  RGBLuminanceSource,
  BinaryBitmap,
  HybridBinarizer,
  QRCodeReader,
  DecodeHintType,
} = require('@zxing/library');
const User = require('../models/User');
const { Merchant } = require('../models/Merchant');
const { QrVerificationLog, KnownRiskIdentifier, FraudReport, GeneratedQr } = require('../models/FraudAndQr');
const {
  QR_STATUSES,
  MERCHANT_VERIFICATION_STATUSES,
  FRAUD_REPORT_STATUSES,
  NOTIFICATION_CATEGORIES,
} = require('../constants');
const ApiError = require('../utils/ApiError');
const { generateReference } = require('../utils/helpers');
const { createAndDispatchNotification } = require('./notificationService');
const { emitToUser } = require('../sockets/socketManager');

function getParamCI(searchParams, names) {
  for (const name of names) {
    const direct = searchParams.get(name);
    if (direct !== null) return direct;
  }
  const lowerTargets = new Set(names.map((n) => n.toLowerCase()));
  for (const [key, val] of searchParams.entries()) {
    if (lowerTargets.has(String(key).toLowerCase())) {
      return val;
    }
  }
  return null;
}

function parseEmvTlv(raw) {
  const tags = {};
  let i = 0;
  while (i + 4 <= raw.length) {
    const tag = raw.slice(i, i + 2);
    const lenStr = raw.slice(i + 2, i + 4);
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lenStr)) {
      return null;
    }
    const len = parseInt(lenStr, 10);
    const start = i + 4;
    const end = start + len;
    if (end > raw.length) return null;
    tags[tag] = raw.slice(start, end);
    i = end;
  }
  return i === raw.length ? tags : null;
}

function parseEmvCoQr(trimmed) {
  if (!trimmed.startsWith('000201')) return null;
  const rootTags = parseEmvTlv(trimmed);
  if (!rootTags || rootTags['00'] !== '01') return null;

  let vpaOrId = '';
  let gui = '';
  for (let code = 26; code <= 51; code++) {
    const key = String(code).padStart(2, '0');
    if (!rootTags[key]) continue;
    const subTags = parseEmvTlv(rootTags[key]);
    if (subTags) {
      gui = gui || subTags['00'] || '';
      vpaOrId = subTags['01'] || subTags['02'] || subTags['03'] || vpaOrId;
    } else if (!vpaOrId) {
      vpaOrId = rootTags[key];
    }
    if (vpaOrId) break;
  }

  const merchantName = String(rootTags['59'] || '').trim();
  const amount = rootTags['54'] ? Number(rootTags['54']) : null;
  if (rootTags['54'] && (!Number.isFinite(amount) || amount <= 0)) {
    return null;
  }
  const mcc = String(rootTags['52'] || '').trim();
  if (rootTags['53'] && rootTags['53'] !== '356') return null;
  if (rootTags['58'] && rootTags['58'].toUpperCase() !== 'IN') return null;
  if (rootTags['63'] && !/^[0-9A-Fa-f]{4}$/.test(rootTags['63'])) return null;
  const currency = rootTags['53'] === '356' ? 'INR' : 'INR';
  const addData = rootTags['62'] ? parseEmvTlv(rootTags['62']) : null;
  const refId = String(addData?.['01'] || addData?.['05'] || '').trim();

  const destination = String(vpaOrId || (merchantName ? merchantName.toLowerCase().replace(/\s+/g, '.') + '@bharatqr' : '')).trim().toLowerCase();
  if (!destination || destination.length < 3) return null;

  const hasValidNpciOrHandle =
    gui.toLowerCase().includes('npci') ||
    (VPA_REGEX.test(destination) && isAuthorizedUpiHandle(destination));
  if (!hasValidNpciOrHandle) return null;

  return {
    valid: true,
    destination,
    upiId: destination,
    claimedMerchantName: merchantName,
    qrDestinationId: mcc,
    merchantCategory: mcc,
    amount: Number.isFinite(amount) && amount > 0 ? amount : null,
    isFixedAmount: Boolean(Number.isFinite(amount) && amount > 0),
    currency,
    transactionNote: refId,
    transactionReference: refId,
    note: refId,
    qrToken: null,
    isCentralAuthorized: true,
    schemeLabel: gui.includes('npci') || destination.includes('@')
      ? 'NPCI / BharatQR Authorized Payment QR'
      : 'EMVCo / Central Authorized Merchant QR',
    type: 'BHARAT_EMV_QR',
  };
}

const VPA_REGEX = /^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9.-]{2,}$/;
const SUPPORTED_UPI_SCHEMES = new Set([
  'upi',
  'phonepe',
  'tez',
  'gpay',
  'paytmmp',
  'bhim',
  'amazonpay',
  'cred',
]);
const AUTHORIZED_UPI_HANDLES = new Set([
  'ybl', 'ibl', 'axl',
  'okaxis', 'okhdfcbank', 'okicici', 'oksbi',
  'paytm', 'ptsbi', 'pthdfc', 'ptaxis', 'ptyes', 'ptybl',
  'apl', 'yapl', 'rapl',
  'upi', 'bhim', 'bharatpe', 'bharatqr', 'bqr', 'cred', 'credbank',
  'freecharge', 'ikwik', 'mobikwik', 'fam', 'fampay', 'superyes',
  'slice', 'sliceaxis', 'naviaxis', 'navi', 'jupiteraxis', 'fi', 'epifi',
  'groww', 'growwpay', 'pingpay', 'payzapp', 'whatsapp',
  'waaxis', 'wahdfcbank', 'waicici', 'wasbi', 'payu', 'razorpay', 'cashfree',
  'pine', 'pinelabs', 'bajaj', 'bajajfinserv', 'fkaxis',
  'sbi', 'sbmb', 'icici', 'icicibank', 'myicici', 'pockets', 'eazypay',
  'hdfc', 'hdfcbank', 'axis', 'axisbank', 'axb',
  'kotak', 'kotakbank', 'kmbl', 'kaypay', 'kmb',
  'indus', 'indusind', 'yesbank', 'yesbankltd', 'yespay',
  'barodampay', 'bob', 'federal', 'fbl', 'aubank', 'sib', 'southindianbank',
  'kvb', 'karurvysya', 'tmb', 'citi', 'hsbc', 'sc',
  'idfc', 'idfcbank', 'idfcfirst', 'idbi', 'idbibank', 'rbl', 'bandhan', 'bandhanbank',
  'pnb', 'boi', 'unionbank', 'uboi', 'cnrb', 'canara', 'mahb', 'bom',
  'indianbank', 'iob', 'uco', 'cbi', 'psb', 'kbl', 'karb', 'dcb', 'csb',
  'cub', 'cityunionbank', 'jkbank', 'jkb', 'ujjivan', 'equitas', 'jana', 'nsdl',
  'airtel', 'airtelpaymentsbank', 'jio', 'jiopay', 'postbank', 'ippb', 'dbs',
  'suryoday', 'utkarsh', 'esaf', 'nkgsb', 'tjsb', 'cosmos', 'saraswat', 'abhyudaya',
  'smartpay', 'spay',
]);

function isAuthorizedUpiHandle(vpa) {
  const parts = String(vpa || '').trim().toLowerCase().split('@');
  if (parts.length !== 2) return false;
  const handle = parts[1];
  if (!handle) return false;
  if (handle.endsWith('.ifsc.npci')) return true;
  return AUTHORIZED_UPI_HANDLES.has(handle);
}

function extractUpiFieldsFromUrl(url, scheme = 'upi') {
  const paRaw = getParamCI(url.searchParams, ['pa', 'vpa', 'upi', 'to']);
  const pa = paRaw ? paRaw.trim().toLowerCase() : '';
  if (!pa || !VPA_REGEX.test(pa)) {
    return {
      valid: false,
      errorCode: 'MALFORMED_QR',
      reason: 'Invalid QR code. Please scan again.',
    };
  }
  if (!isAuthorizedUpiHandle(pa)) {
    return {
      valid: false,
      errorCode: 'UNVERIFIED_QR',
      reason:
        'Unverified QR code blocked. Only verified bank, UPI app (PhonePe, GPay, Paytm, BHIM), BharatQR, or SmartPay payment QRs are allowed.',
    };
  }

  const rawAmount = getParamCI(url.searchParams, ['am', 'amount']);
  let amount = null;
  if (rawAmount !== null && rawAmount.trim() !== '') {
    const parsedAmt = Number(rawAmount.trim());
    if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
      return {
        valid: false,
        errorCode: 'MALFORMED_QR',
        reason: 'Invalid QR code. Please scan again.',
      };
    }
    amount = Number(parsedAmt.toFixed(2));
  }

  const pn = (getParamCI(url.searchParams, ['pn', 'name']) || '').trim();
  const cuRaw = (getParamCI(url.searchParams, ['cu', 'currency']) || 'INR').trim().toUpperCase();
  const cu = /^[A-Z]{3}$/.test(cuRaw) ? cuRaw : 'INR';
  const tn = (getParamCI(url.searchParams, ['tn', 'note']) || '').trim();
  const tr = (getParamCI(url.searchParams, ['tr', 'ref']) || '').trim();
  const mc = (getParamCI(url.searchParams, ['mc']) || '').trim();
  const mode = (getParamCI(url.searchParams, ['mode']) || '').trim();
  const aid = (getParamCI(url.searchParams, ['aid']) || '').trim();
  const orgId = (getParamCI(url.searchParams, ['orgid']) || '').trim();
  const sign = (getParamCI(url.searchParams, ['sign']) || '').trim();
  const qrToken = getParamCI(url.searchParams, ['qrToken']) ? getParamCI(url.searchParams, ['qrToken']).trim() : null;
  const hasCentralSig = Boolean(sign || orgId || mc);
  const hasPaymentQrMetadata = Boolean(pn || mc || mode || aid || orgId || sign || tr || qrToken);

  if (!hasPaymentQrMetadata) {
    return {
      valid: false,
      errorCode: 'UNVERIFIED_QR',
      reason:
        'Unverified or self-created QR code blocked. Only verified Merchant, Bank Account, PhonePe, GPay, Paytm, BHIM, or BharatQR payment QRs are allowed.',
    };
  }

  return {
    valid: true,
    destination: pa,
    upiId: pa,
    claimedMerchantName: pn,
    qrDestinationId: mc,
    merchantCategory: mc,
    amount,
    isFixedAmount: Boolean(amount && amount > 0),
    currency: cu,
    transactionNote: tn,
    transactionReference: tr,
    note: tn || tr,
    qrToken,
    appScheme: scheme,
    isCentralAuthorized: true,
    schemeLabel: hasCentralSig ? 'NPCI / Central Authorized UPI QR' : 'Standard UPI Payment QR',
    type: scheme === 'http' || scheme === 'https' ? 'WEB_PAYMENT_QR' : 'UPI_STYLE',
  };
}

function parseQrPayload(rawPayload) {
  const trimmed = String(rawPayload || '').trim();
  if (!trimmed || trimmed.length < 3) {
    return {
      valid: false,
      errorCode: 'MALFORMED_QR',
      reason: 'Invalid QR code. Please scan again.',
    };
  }

  // 1. SmartPay JSON QR format (strictly requires SMARTPAY_QR_V1 protocol)
  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed);
      if (obj.protocol !== 'SMARTPAY_QR_V1') {
        return {
          valid: false,
          errorCode: 'UNVERIFIED_QR',
          reason:
            'Unverified or self-created QR code blocked. Only verified bank, UPI app, BharatQR, or SmartPay payment QRs can be scanned.',
        };
      }
      const rawDest = obj.destination || obj.smartPayId || obj.upiId || obj.vpa || obj.pa;
      if (!rawDest || typeof rawDest !== 'string') {
        return {
          valid: false,
          errorCode: 'MALFORMED_QR',
          reason: 'Invalid QR code. Please scan again.',
        };
      }
      let amount = null;
      if (obj.amount !== undefined && obj.amount !== null && String(obj.amount).trim() !== '') {
        const parsedAmt = Number(obj.amount);
        if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
          return {
            valid: false,
            errorCode: 'MALFORMED_QR',
            reason: 'Invalid QR code. Please scan again.',
          };
        }
        amount = Number(parsedAmt.toFixed(2));
      }
      const dest = String(rawDest).trim().toLowerCase();
      const tn = String(obj.note || obj.tn || '').trim();
      const tr = String(obj.tr || obj.reference || '').trim();
      const mc = String(obj.mc || '').trim();
      return {
        valid: true,
        destination: dest,
        upiId: dest.includes('@') ? dest : '',
        claimedMerchantName: String(obj.merchantName || obj.name || obj.pn || '').trim(),
        qrDestinationId: obj.qrDestinationId ? String(obj.qrDestinationId).trim() : mc,
        merchantCategory: mc,
        amount,
        isFixedAmount: Boolean(amount && amount > 0),
        currency: String(obj.cu || obj.currency || 'INR').trim().toUpperCase(),
        transactionNote: tn,
        transactionReference: tr,
        note: tn || tr,
        qrToken: obj.qrToken ? String(obj.qrToken).trim() : null,
        isCentralAuthorized: Boolean(obj.qrToken),
        schemeLabel: obj.qrToken ? 'Verified SmartPay Payment QR (Single-Use)' : 'SmartPay Merchant QR',
        type: 'SMARTPAY_JSON',
      };
    } catch {
      return {
        valid: false,
        errorCode: 'MALFORMED_QR',
        reason: 'Invalid QR code. Please scan again.',
      };
    }
  }

  // 2. Central Authorized UPI / NPCI / BHIM / GPay / PhonePe / Paytm deep-link QR
  const schemeMatch = trimmed.match(/^([a-z0-9+.-]+):\/\//i);
  const schemeLower = schemeMatch ? schemeMatch[1].toLowerCase() : '';
  if (
    SUPPORTED_UPI_SCHEMES.has(schemeLower) ||
    /^[a-z0-9+.-]+:\/\/(?:upi\/)?(?:pay|mandate|collect)\b/i.test(trimmed)
  ) {
    try {
      const normalizedUri = trimmed.replace(/^[a-z0-9+.-]+:\/\//i, 'https://dummy.local/');
      const url = new URL(normalizedUri);
      const result = extractUpiFieldsFromUrl(url, schemeLower || 'upi');
      return result;
    } catch {
      return {
        valid: false,
        errorCode: 'MALFORMED_QR',
        reason: 'Invalid QR code. Please scan again.',
      };
    }
  }

  // 3. EMVCo / BharatQR / Central Merchant Presented QR (starts with 000201)
  if (trimmed.startsWith('000201')) {
    const emv = parseEmvCoQr(trimmed);
    if (emv) {
      return emv;
    }
    return {
      valid: false,
      errorCode: 'MALFORMED_QR',
      reason: 'Invalid QR code. Please scan again.',
    };
  }

  // 4. Reject generic web URLs (bank/UPI QRs never use plain http/https website URLs)
  if (/^https?:\/\//i.test(trimmed)) {
    return {
      valid: false,
      errorCode: 'UNSUPPORTED_QR',
      reason: 'This QR code is not a supported payment QR.',
    };
  }

  // 5. Direct SmartPay/UPI identifier string, tel: URI, or 10-digit mobile number
  if (VPA_REGEX.test(trimmed)) {
    const dest = trimmed.toLowerCase();
    return {
      valid: true,
      destination: dest,
      upiId: dest,
      claimedMerchantName: '',
      qrDestinationId: '',
      merchantCategory: '',
      amount: null,
      isFixedAmount: false,
      currency: 'INR',
      transactionNote: '',
      transactionReference: '',
      note: '',
      qrToken: null,
      isCentralAuthorized: false,
      schemeLabel: 'Direct UPI / SmartPay ID',
      type: 'DIRECT_ID',
    };
  }

  const telClean = trimmed.replace(/^tel:/i, '').replace(/[\s()-]/g, '');
  if (/^(?:\+?91)?[6-9]\d{9}$/.test(telClean)) {
    const mobile10 = telClean.slice(-10);
    return {
      valid: true,
      destination: mobile10,
      upiId: '',
      claimedMerchantName: '',
      qrDestinationId: '',
      merchantCategory: '',
      amount: null,
      isFixedAmount: false,
      currency: 'INR',
      transactionNote: '',
      transactionReference: '',
      note: '',
      qrToken: null,
      isCentralAuthorized: false,
      schemeLabel: 'Mobile Number QR',
      type: 'DIRECT_MOBILE',
    };
  }

  return {
    valid: false,
    errorCode: 'UNSUPPORTED_QR',
    reason: 'This QR code is not a supported payment QR.',
  };
}

function tryDecodeBitmapWithEngines(width, height, rgbaData) {
  const jsQrHit = jsQR(new Uint8ClampedArray(rgbaData), width, height, {
    inversionAttempts: 'attemptBoth',
  });
  if (jsQrHit && jsQrHit.data) {
    return jsQrHit.data;
  }

  try {
    const luminances = new Uint8ClampedArray(width * height);
    for (let i = 0; i < width * height; i++) {
      const idx = i * 4;
      luminances[i] = Math.round(
        0.299 * rgbaData[idx] + 0.587 * rgbaData[idx + 1] + 0.114 * rgbaData[idx + 2]
      );
    }
    const source = new RGBLuminanceSource(luminances, width, height);
    const bitmap = new BinaryBitmap(new HybridBinarizer(source));
    const hints = new Map([[DecodeHintType.TRY_HARDER, true]]);
    const reader = new QRCodeReader();
    const zxingRes = reader.decode(bitmap, hints);
    if (zxingRes && typeof zxingRes.getText === 'function') {
      return zxingRes.getText();
    }
  } catch {
    // fallback passes continue
  }
  return null;
}

async function decodeQrImageBase64(imageBase64) {
  if (!imageBase64 || typeof imageBase64 !== 'string') {
    throw new ApiError(400, 'QR image data is required.', 'IMAGE_REQUIRED');
  }
  const base64Body = imageBase64.replace(/^data:image\/[^;]+;base64,/i, '');
  const buffer = Buffer.from(base64Body, 'base64');
  if (!buffer.length) {
    throw new ApiError(400, 'Uploaded QR image appears empty.', 'IMAGE_EMPTY');
  }

  let image;
  try {
    image = await Jimp.read(buffer);
  } catch {
    throw new ApiError(
      400,
      'Unsupported or corrupted image file. Upload a valid PNG, JPEG, or BMP QR image.',
      'INVALID_IMAGE_FORMAT'
    );
  }

  const maxDim = 1400;
  if (image.bitmap.width > maxDim || image.bitmap.height > maxDim) {
    image.scaleToFit({ w: maxDim, h: maxDim });
  }

  const variants = [image];
  if (Math.min(image.bitmap.width, image.bitmap.height) < 360) {
    const upscaled = image.clone().scale(2);
    variants.push(upscaled);
  }
  const normalized = image.clone().greyscale().normalize();
  variants.push(normalized);

  for (const variant of variants) {
    const { width, height, data } = variant.bitmap;
    const decoded = tryDecodeBitmapWithEngines(width, height, data);
    if (decoded) {
      return decoded;
    }
  }

  throw new ApiError(
    400,
    'Could not detect a valid QR code in the uploaded image. Try cropping closer to the QR square.',
    'QR_DECODE_FAILED'
  );
}

async function verifyQrPayload({ userId, rawPayload, expectedMerchantName = '', scanMethod = 'MANUAL_PAYLOAD' }) {
  const parsed = parseQrPayload(rawPayload);
  const warnings = [];

  if (!parsed.valid) {
    const msg = parsed.reason || 'This QR code is not a supported payment QR.';
    warnings.push(msg);
    const log = await QrVerificationLog.create({
      userId,
      rawPayload: String(rawPayload || '').slice(0, 1000),
      status: QR_STATUSES.INVALID_QR,
      warnings,
      scanMethod,
    });
    return {
      status: QR_STATUSES.INVALID_QR,
      isVerifiedPaymentQr: false,
      errorCode: parsed.errorCode || 'UNSUPPORTED_QR',
      bannerTitle: msg,
      message: msg,
      warnings,
      decoded: null,
      log,
    };
  }

  const destination = parsed.destination;
  const claimedName = (expectedMerchantName || parsed.claimedMerchantName || '').trim();

  // Single-use created QR check: reject QRs that have already been paid or invalidated
  if (parsed.qrToken) {
    const genQr = await GeneratedQr.findOne({ qrToken: parsed.qrToken });
    if (!genQr || genQr.status !== 'ACTIVE' || (genQr.expiresAt && genQr.expiresAt < new Date())) {
      const invalidMsg =
        'This created QR code has already been paid or expired and is now invalid. Ask the recipient to generate a fresh QR.';
      warnings.push(invalidMsg);
      const log = await QrVerificationLog.create({
        userId,
        rawPayload: String(rawPayload).slice(0, 1000),
        decodedDestination: destination,
        claimedMerchantName: claimedName,
        status: QR_STATUSES.INVALID_QR,
        warnings,
        amount: parsed.amount,
        scanMethod,
      });
      return {
        status: QR_STATUSES.INVALID_QR,
        isVerifiedPaymentQr: false,
        isInvalidated: true,
        bannerTitle: 'QR Code Invalid (Already Used)',
        warnings,
        decoded: parsed,
        log,
      };
    }
  }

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
      isVerifiedPaymentQr: false,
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
      isVerifiedPaymentQr: false,
      bannerTitle: 'Destination does not match registered merchant details',
      warnings,
      decoded: parsed,
      registeredMerchant: merchantByName || merchantByDest,
      log,
    };
  }

  // Resolve SmartPay user account if destination targets SmartPay
  const registeredUser = await User.findOne({
    $or: [{ smartPayId: destination }, { upiStyleId: destination }, { mobile: destination }],
  }).select('fullName smartPayId upiStyleId mobile isVerified');

  const isSelfQr = Boolean(registeredUser && registeredUser._id.equals(userId));
  if (isSelfQr) {
    const selfMsg = 'You cannot scan or pay your own QR code.';
    warnings.push(selfMsg);
    const log = await QrVerificationLog.create({
      userId,
      rawPayload: String(rawPayload).slice(0, 1000),
      decodedDestination: destination,
      claimedMerchantName: claimedName || registeredUser.fullName || '',
      status: QR_STATUSES.INVALID_QR,
      warnings,
      amount: parsed.amount,
      scanMethod,
    });

    return {
      status: QR_STATUSES.INVALID_QR,
      isSelfQr: true,
      isVerifiedPaymentQr: false,
      errorCode: 'SELF_TRANSFER_DISALLOWED',
      bannerTitle: selfMsg,
      message: selfMsg,
      warnings,
      decoded: parsed,
      registeredUser,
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
      isVerifiedPaymentQr: true,
      bannerTitle: 'Verified merchant destination',
      warnings: [],
      decoded: parsed,
      registeredMerchant: merchantByDest,
      log,
    };
  }

  // Block unsigned / manually crafted SmartPay JSON QRs that have neither verified merchant nor server-issued qrToken
  if (parsed.type === 'SMARTPAY_JSON' && !parsed.qrToken) {
    const unsignedMsg =
      'Unverified or self-created SmartPay QR blocked. Personal SmartPay QRs must contain an active server-issued payment QR token.';
    warnings.push(unsignedMsg);
    const log = await QrVerificationLog.create({
      userId,
      rawPayload: String(rawPayload).slice(0, 1000),
      decodedDestination: destination,
      claimedMerchantName: claimedName || registeredUser?.fullName || '',
      status: QR_STATUSES.INVALID_QR,
      warnings,
      amount: parsed.amount,
      scanMethod,
    });

    return {
      status: QR_STATUSES.INVALID_QR,
      isVerifiedPaymentQr: false,
      errorCode: 'UNVERIFIED_QR',
      bannerTitle: 'Unverified QR Code Blocked',
      message: unsignedMsg,
      warnings,
      decoded: parsed,
      registeredUser: registeredUser || null,
      log,
    };
  }

  // If destination uses @smartpay/@spay inside a UPI URI, require an actual registered SmartPay account
  if (
    (destination.endsWith('@smartpay') || destination.endsWith('@spay')) &&
    !registeredUser
  ) {
    const unregMsg = 'Unverified SmartPay handle: no registered account or verified merchant exists.';
    warnings.push(unregMsg);
    const log = await QrVerificationLog.create({
      userId,
      rawPayload: String(rawPayload).slice(0, 1000),
      decodedDestination: destination,
      claimedMerchantName: claimedName,
      status: QR_STATUSES.INVALID_QR,
      warnings,
      amount: parsed.amount,
      scanMethod,
    });

    return {
      status: QR_STATUSES.INVALID_QR,
      isVerifiedPaymentQr: false,
      errorCode: 'UNVERIFIED_QR',
      bannerTitle: 'Unverified QR Code Blocked',
      message: unregMsg,
      warnings,
      decoded: parsed,
      log,
    };
  }

  // Bare string IDs or raw mobile numbers are NOT verified payment QRs
  if (!parsed.isCentralAuthorized) {
    warnings.push(
      'Unverified QR (plain ID or mobile number): only verified Bank Account, UPI app (PhonePe/GPay/Paytm/BHIM), BharatQR, or verified SmartPay QRs can be scanned to pay.'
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
      isVerifiedPaymentQr: false,
      errorCode: 'UNVERIFIED_QR',
      bannerTitle: 'Unverified QR Blocked — Not a Payment QR',
      warnings,
      decoded: parsed,
      registeredUser: registeredUser || null,
      log,
    };
  }

  // Verified Bank / UPI Payment App QR (PhonePe, GPay, Paytm, BHIM, BharatQR) or server-issued SmartPay QR
  const log = await QrVerificationLog.create({
    userId,
    rawPayload: String(rawPayload).slice(0, 1000),
    decodedDestination: destination,
    claimedMerchantName: claimedName || registeredUser?.fullName || '',
    status: QR_STATUSES.VERIFIED_PAYMENT_QR,
    warnings: [],
    amount: parsed.amount,
    scanMethod,
  });

  return {
    status: QR_STATUSES.VERIFIED_PAYMENT_QR,
    isVerifiedPaymentQr: true,
    bannerTitle: parsed.qrToken
      ? 'Verified SmartPay Payment QR (Single-Use)'
      : parsed.schemeLabel || 'Verified Bank / UPI Payment QR',
    warnings: [],
    decoded: parsed,
    registeredUser: registeredUser || null,
    log,
  };
}

async function generateUserQr(user, { amount = null, note = '' } = {}) {
  const merchant = await Merchant.findOne({ userId: user._id });
  const recipientName = merchant ? merchant.businessName : user.fullName;
  const cleanAmt = amount && Number(amount) > 0 ? Number(amount) : null;
  const cleanNote = String(note || '').trim();
  const qrToken = generateReference('QRT');

  await GeneratedQr.create({
    qrToken,
    userId: user._id,
    destination: user.smartPayId,
    recipientName,
    amount: cleanAmt,
    note: cleanNote,
    status: 'ACTIVE',
  });

  const payloadObj = {
    protocol: 'SMARTPAY_QR_V1',
    qrToken,
    destination: user.smartPayId,
    name: recipientName,
    type: merchant ? 'MERCHANT' : 'PERSONAL',
    ...(merchant ? { qrDestinationId: merchant.qrDestinationId } : {}),
    ...(cleanAmt ? { amount: cleanAmt } : {}),
    ...(cleanNote ? { note: cleanNote } : {}),
  };

  const payloadString = JSON.stringify(payloadObj);
  const qrDataUrl = await QRCode.toDataURL(payloadString, {
    width: 300,
    margin: 2,
    color: { dark: '#17233C', light: '#FFFFFF' },
  });

  return { payload: payloadObj, payloadString, qrDataUrl, qrToken, status: 'ACTIVE' };
}

async function getOrCreateActiveUserQr(user) {
  const existingActive = await GeneratedQr.findOne({
    userId: user._id,
    status: 'ACTIVE',
    amount: null,
  }).sort({ createdAt: -1 });

  if (existingActive) {
    const merchant = await Merchant.findOne({ userId: user._id });
    const payloadObj = {
      protocol: 'SMARTPAY_QR_V1',
      qrToken: existingActive.qrToken,
      destination: existingActive.destination,
      name: existingActive.recipientName || (merchant ? merchant.businessName : user.fullName),
      type: merchant ? 'MERCHANT' : 'PERSONAL',
      ...(merchant ? { qrDestinationId: merchant.qrDestinationId } : {}),
    };
    return {
      payload: payloadObj,
      payloadString: JSON.stringify(payloadObj),
      qrToken: existingActive.qrToken,
      status: existingActive.status,
    };
  }

  return generateUserQr(user);
}

async function ensureQrTokenPayable(qrToken) {
  if (!qrToken) return null;
  const record = await GeneratedQr.findOne({ qrToken: String(qrToken).trim() });
  if (!record) {
    throw new ApiError(404, 'Created QR code not found or no longer valid.', 'QR_INVALIDATED');
  }
  if (record.status !== 'ACTIVE' || (record.expiresAt && record.expiresAt < new Date())) {
    throw new ApiError(
      400,
      'This created QR code has already been paid and is now invalid.',
      'QR_INVALIDATED'
    );
  }
  return record;
}

async function invalidateQrTokenInsideTx({ qrToken, paidTransactionId, paidByUserId, session = null }) {
  if (!qrToken) return null;
  const updated = await GeneratedQr.findOneAndUpdate(
    { qrToken: String(qrToken).trim(), status: 'ACTIVE' },
    {
      $set: {
        status: 'INVALIDATED',
        usedAt: new Date(),
        paidTransactionId,
        paidByUserId,
      },
    },
    { new: true, session }
  );
  if (!updated) {
    throw new ApiError(
      409,
      'This created QR code was already paid and is now invalid.',
      'QR_ALREADY_USED'
    );
  }
  return updated;
}

function notifyQrInvalidated(updatedQr) {
  if (!updatedQr) return;
  emitToUser(updatedQr.userId, 'qr:invalidated', {
    qrToken: updatedQr.qrToken,
    status: updatedQr.status,
    usedAt: updatedQr.usedAt,
    paidTransactionId: updatedQr.paidTransactionId,
  });
}

module.exports = {
  parseQrPayload,
  decodeQrImageBase64,
  verifyQrPayload,
  generateUserQr,
  getOrCreateActiveUserQr,
  ensureQrTokenPayable,
  invalidateQrTokenInsideTx,
  notifyQrInvalidated,
};
