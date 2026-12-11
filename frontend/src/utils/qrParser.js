/**
 * SmartPay Client-Side QR Payment Parser & Validator
 * Aligned with backend qrService parsing rules for instant scanner feedback.
 */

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

function getParamCI(searchParams, names) {
  for (const name of names) {
    const direct = searchParams.get(name);
    if (direct !== null) return direct;
  }
  const targets = new Set(names.map((n) => n.toLowerCase()));
  for (const [key, val] of searchParams.entries()) {
    if (targets.has(String(key).toLowerCase())) {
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
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lenStr)) return null;
    const len = parseInt(lenStr, 10);
    const start = i + 4;
    const end = start + len;
    if (end > raw.length) return null;
    tags[tag] = raw.slice(start, end);
    i = end;
  }
  return i === raw.length ? tags : null;
}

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
  const addData = rootTags['62'] ? parseEmvTlv(rootTags['62']) : null;
  const refId = String(addData?.['01'] || addData?.['05'] || '').trim();
  const destination = String(
    vpaOrId || (merchantName ? `${merchantName.toLowerCase().replace(/\s+/g, '.')}@bharatqr` : '')
  )
    .trim()
    .toLowerCase();

  if (!destination || destination.length < 3) return null;

  const hasValidNpciOrHandle =
    gui.toLowerCase().includes('npci') ||
    (VPA_REGEX.test(destination) && isAuthorizedUpiHandle(destination));
  if (!hasValidNpciOrHandle) return null;

  return {
    valid: true,
    pa: destination,
    pn: merchantName,
    am: Number.isFinite(amount) && amount > 0 ? Number(amount.toFixed(2)) : null,
    isFixedAmount: Boolean(Number.isFinite(amount) && amount > 0),
    cu: 'INR',
    tn: refId,
    tr: refId,
    mc: mcc,
    scheme: 'bharatqr',
  };
}

function extractUpiUrlFields(url, scheme = 'upi') {
  const paRaw = getParamCI(url.searchParams, ['pa', 'vpa', 'upi', 'to']);
  const pa = paRaw ? paRaw.trim().toLowerCase() : '';
  if (!pa || !VPA_REGEX.test(pa)) {
    return {
      valid: false,
      errorCode: 'MALFORMED_QR',
      errorMessage: 'Invalid QR code. Please scan again.',
    };
  }
  if (!isAuthorizedUpiHandle(pa)) {
    return {
      valid: false,
      errorCode: 'UNVERIFIED_QR',
      errorMessage:
        'Unverified QR code blocked. Only verified Bank, UPI app (PhonePe, GPay, Paytm, BHIM), BharatQR, or SmartPay payment QRs are allowed.',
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
        errorMessage: 'Invalid QR code. Please scan again.',
      };
    }
    amount = Number(parsedAmt.toFixed(2));
  }

  const cuRaw = (getParamCI(url.searchParams, ['cu', 'currency']) || 'INR').trim().toUpperCase();
  const cu = /^[A-Z]{3}$/.test(cuRaw) ? cuRaw : 'INR';
  const pn = (getParamCI(url.searchParams, ['pn', 'name']) || '').trim();
  const tn = (getParamCI(url.searchParams, ['tn', 'note']) || '').trim();
  const tr = (getParamCI(url.searchParams, ['tr', 'ref']) || '').trim();
  const mc = (getParamCI(url.searchParams, ['mc']) || '').trim();
  const mode = (getParamCI(url.searchParams, ['mode']) || '').trim();
  const aid = (getParamCI(url.searchParams, ['aid']) || '').trim();
  const orgId = (getParamCI(url.searchParams, ['orgid']) || '').trim();
  const sign = (getParamCI(url.searchParams, ['sign']) || '').trim();

  if (!pn && !mc && !mode && !aid && !orgId && !sign && !tr) {
    return {
      valid: false,
      errorCode: 'UNVERIFIED_QR',
      errorMessage:
        'Unverified or self-created QR code blocked. Only verified Bank, UPI app (PhonePe, GPay, Paytm, BHIM), BharatQR, or SmartPay payment QRs are allowed.',
    };
  }

  return {
    valid: true,
    pa,
    pn,
    am: amount,
    isFixedAmount: Boolean(amount && amount > 0),
    cu,
    tn,
    tr,
    mc,
    scheme,
  };
}

export function parsePaymentQrClient(rawPayload) {
  const trimmed = String(rawPayload || '').trim();
  if (!trimmed || trimmed.length < 3) {
    return {
      valid: false,
      errorCode: 'MALFORMED_QR',
      errorMessage: 'Invalid QR code. Please scan again.',
    };
  }

  // 1. SmartPay JSON QR (strictly requires SMARTPAY_QR_V1)
  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed);
      if (obj.protocol !== 'SMARTPAY_QR_V1') {
        return {
          valid: false,
          errorCode: 'UNVERIFIED_QR',
          errorMessage:
            'Unverified or self-created QR code blocked. Only verified Bank, UPI app, BharatQR, or SmartPay payment QRs can be scanned.',
        };
      }
      const rawDest = obj.destination || obj.smartPayId || obj.upiId || obj.vpa || obj.pa;
      if (!rawDest || typeof rawDest !== 'string') {
        return {
          valid: false,
          errorCode: 'MALFORMED_QR',
          errorMessage: 'Invalid QR code. Please scan again.',
        };
      }
      let amount = null;
      if (obj.amount !== undefined && obj.amount !== null && String(obj.amount).trim() !== '') {
        const parsedAmt = Number(obj.amount);
        if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
          return {
            valid: false,
            errorCode: 'MALFORMED_QR',
            errorMessage: 'Invalid QR code. Please scan again.',
          };
        }
        amount = Number(parsedAmt.toFixed(2));
      }
      return {
        valid: true,
        pa: String(rawDest).trim().toLowerCase(),
        pn: String(obj.merchantName || obj.name || obj.pn || '').trim(),
        am: amount,
        isFixedAmount: Boolean(amount && amount > 0),
        cu: String(obj.cu || obj.currency || 'INR').trim().toUpperCase(),
        tn: String(obj.note || obj.tn || '').trim(),
        tr: String(obj.tr || obj.reference || '').trim(),
        mc: String(obj.mc || '').trim(),
        qrToken: obj.qrToken ? String(obj.qrToken).trim() : null,
        scheme: 'smartpay',
      };
    } catch {
      return {
        valid: false,
        errorCode: 'MALFORMED_QR',
        errorMessage: 'Invalid QR code. Please scan again.',
      };
    }
  }

  // 2. UPI & Payment App Deep-Links (upi://, phonepe://, tez://, gpay://, paytmmp://, bhim://)
  const schemeMatch = trimmed.match(/^([a-z0-9+.-]+):\/\//i);
  const schemeLower = schemeMatch ? schemeMatch[1].toLowerCase() : '';
  if (
    SUPPORTED_UPI_SCHEMES.has(schemeLower) ||
    /^[a-z0-9+.-]+:\/\/(?:upi\/)?(?:pay|mandate|collect)\b/i.test(trimmed)
  ) {
    try {
      const normalized = trimmed.replace(/^[a-z0-9+.-]+:\/\//i, 'https://dummy.local/');
      const url = new URL(normalized);
      return extractUpiUrlFields(url, schemeLower || 'upi');
    } catch {
      return {
        valid: false,
        errorCode: 'MALFORMED_QR',
        errorMessage: 'Invalid QR code. Please scan again.',
      };
    }
  }

  // 3. EMVCo / BharatQR
  if (trimmed.startsWith('000201')) {
    const emv = parseEmvCoQr(trimmed);
    if (emv) return emv;
    return {
      valid: false,
      errorCode: 'MALFORMED_QR',
      errorMessage: 'Invalid QR code. Please scan again.',
    };
  }

  // 4. Reject generic web URLs (bank/UPI QRs never use http/https URLs)
  if (/^https?:\/\//i.test(trimmed)) {
    return {
      valid: false,
      errorCode: 'UNSUPPORTED_QR',
      errorMessage: 'This QR code is not a supported payment QR.',
    };
  }

  // 5. Reject plain text UPI/email IDs or raw mobile numbers (not verified payment QRs)
  const telClean = trimmed.replace(/^tel:/i, '').replace(/[\s()-]/g, '');
  if (VPA_REGEX.test(trimmed) || /^(?:\+?91)?[6-9]\d{9}$/.test(telClean)) {
    return {
      valid: false,
      errorCode: 'UNVERIFIED_QR',
      errorMessage:
        'Unverified QR (plain ID/number) blocked. Only verified Bank Account, UPI app (PhonePe, GPay, Paytm, BHIM), BharatQR, or SmartPay payment QRs can be scanned.',
    };
  }

  return {
    valid: false,
    errorCode: 'UNSUPPORTED_QR',
    errorMessage: 'This QR code is not a supported payment QR.',
  };
}
