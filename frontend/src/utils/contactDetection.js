/**
 * SmartPay Client Device & Contact Picker Utilities
 * - Distinguishes mobile browsers vs desktop/laptop browsers using capability + UA signals
 * - Wraps the Web Contact Picker API safely when available and user-initiated
 * - Normalizes phone numbers consistently without storing or uploading contact lists
 */

export function normalizePhoneNumber(raw) {
  const input = String(raw || '').trim();
  if (!input) return '';

  const withoutTel = input.replace(/^tel:/i, '').trim();
  if (/[a-zA-Z@]/.test(withoutTel)) {
    return '';
  }

  const startsPlus = withoutTel.startsWith('+');
  let digits = withoutTel.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) {
    return '';
  }

  if (digits.startsWith('00') && digits.length >= 12) {
    digits = digits.slice(2);
  }

  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  if (digits.length === 10) {
    return digits;
  }

  return startsPlus ? `+${digits}` : `+${digits}`;
}

export function arePhoneNumbersEqual(phoneA, phoneB) {
  const normA = normalizePhoneNumber(phoneA);
  const normB = normalizePhoneNumber(phoneB);
  return Boolean(normA && normB && normA === normB);
}

/**
 * Capability-based mobile vs desktop detection (never relies solely on viewport width).
 */
export function detectClientDevice(env = typeof window !== 'undefined' ? window : null) {
  const nav = env?.navigator;
  if (!nav) {
    return { deviceType: 'DESKTOP', isMobile: false, source: 'ssr-fallback' };
  }

  const ua = String(nav.userAgent || '');
  const hasUserAgentDataMobile = typeof nav.userAgentData?.mobile === 'boolean';
  const chMobile = nav.userAgentData?.mobile === true;
  const uaMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(ua);
  const isIpadDesktopMode =
    nav.platform === 'MacIntel' && Number(nav.maxTouchPoints || 0) > 1;

  const hasMatchMedia = typeof env.matchMedia === 'function';
  const coarsePointer = hasMatchMedia ? env.matchMedia('(pointer: coarse)').matches : false;
  const anyFinePointer = hasMatchMedia ? env.matchMedia('(any-pointer: fine)').matches : false;
  const touchCapable = Number(nav.maxTouchPoints || 0) > 0;

  // Distinguish touchscreen laptops (fine pointer / userAgentData.mobile === false) from actual mobile devices
  const capabilityOnlyMobile =
    !hasUserAgentDataMobile &&
    !ua.includes('Windows') &&
    !ua.includes('Macintosh') &&
    !ua.includes('X11') &&
    coarsePointer &&
    !anyFinePointer &&
    touchCapable;

  const isMobile = Boolean(chMobile || uaMobile || isIpadDesktopMode || capabilityOnlyMobile);

  return {
    deviceType: isMobile ? 'MOBILE' : 'DESKTOP',
    isMobile,
    coarsePointer,
    touchCapable,
    source: chMobile
      ? 'user-agent-client-hints'
      : uaMobile || isIpadDesktopMode
      ? 'mobile-platform-ua'
      : capabilityOnlyMobile
      ? 'coarse-touch-hardware'
      : 'desktop-browser',
  };
}

/**
 * Verifies Web Contact Picker API availability ONLY for mobile devices.
 */
export async function checkContactPickerSupport(isMobile, env = typeof navigator !== 'undefined' ? navigator : null) {
  if (!isMobile) {
    return { supported: false, reason: 'DESKTOP_DEVICE' };
  }
  if (!env || !('contacts' in env) || typeof env.contacts?.select !== 'function') {
    return { supported: false, reason: 'API_UNAVAILABLE' };
  }

  try {
    if (typeof env.contacts.getProperties === 'function') {
      const props = await env.contacts.getProperties();
      const supportsTel = Array.isArray(props) && props.includes('tel');
      const supportsName = Array.isArray(props) && props.includes('name');
      if (!supportsTel) {
        return { supported: false, reason: 'TEL_NOT_SUPPORTED', supportsName, supportsTel };
      }
      return { supported: true, reason: 'SUPPORTED', supportsName, supportsTel };
    }
    return { supported: true, reason: 'SUPPORTED', supportsName: true, supportsTel: true };
  } catch {
    return { supported: false, reason: 'CAPABILITY_CHECK_FAILED' };
  }
}

function parseSelectedNavigatorContacts(selected = []) {
  const parsed = [];
  for (const contact of selected) {
    const contactName =
      Array.isArray(contact?.name) && contact.name[0]
        ? String(contact.name[0]).trim()
        : 'Selected Contact';
    const rawTels = Array.isArray(contact?.tel) ? contact.tel : [];
    const usablePhones = rawTels
      .map((raw) => ({
        raw: String(raw || '').trim(),
        normalized: normalizePhoneNumber(raw),
      }))
      .filter((item) => Boolean(item.normalized));

    if (usablePhones.length > 0) {
      parsed.push({
        name: contactName,
        rawPhone: usablePhones[0].raw,
        normalizedPhone: usablePhones[0].normalized,
        allPhones: usablePhones,
        source: 'contact-picker',
      });
    }
  }
  return parsed;
}

/**
 * Invokes browser Contact Picker API (single or multi/Select-All via { multiple: true }).
 * Strictly keeps contact data client-side and only requests name & tel.
 */
export async function pickMobilePhoneContact(
  env = typeof navigator !== 'undefined' ? navigator : null,
  options = {}
) {
  if (!env || !('contacts' in env) || typeof env.contacts?.select !== 'function') {
    return { status: 'UNSUPPORTED' };
  }

  const multiple = Boolean(options?.multiple);

  try {
    const selected = await env.contacts.select(['name', 'tel'], { multiple });
    if (!Array.isArray(selected) || selected.length === 0) {
      return { status: 'CANCELLED' };
    }

    const parsed = parseSelectedNavigatorContacts(selected);
    if (parsed.length === 0) {
      const firstRawName =
        Array.isArray(selected[0]?.name) && selected[0].name[0]
          ? String(selected[0].name[0]).trim()
          : 'Selected Contact';
      return { status: 'NO_USABLE_PHONE', name: firstRawName };
    }

    if (multiple && parsed.length > 1) {
      return {
        status: 'MULTI_SELECTED',
        contacts: parsed,
      };
    }

    const first = parsed[0];
    return {
      status: 'SELECTED',
      name: first.name,
      rawPhone: first.rawPhone,
      normalizedPhone: first.normalizedPhone,
      allPhones: first.allPhones,
      contacts: parsed,
    };
  } catch (err) {
    if (err?.name === 'NotAllowedError' || err?.name === 'SecurityError') {
      return { status: 'PERMISSION_DENIED' };
    }
    if (err?.name === 'InvalidStateError') {
      return { status: 'BUSY' };
    }
    return { status: 'UNAVAILABLE', error: err?.message || '' };
  }
}

export async function syncMobilePhoneContacts(env = typeof navigator !== 'undefined' ? navigator : null) {
  const res = await pickMobilePhoneContact(env, { multiple: true });
  if (res.status === 'SELECTED' || res.status === 'MULTI_SELECTED') {
    return { status: 'SYNCED', contacts: res.contacts || [] };
  }
  return { status: res.status, contacts: [], error: res.error };
}

function getSyncedContactsStorageKey(userId) {
  return `smartpay_device_contacts_${userId || 'anon'}`;
}

export function loadSyncedDeviceContacts(userId) {
  if (typeof localStorage === 'undefined' || !userId) return [];
  try {
    const raw = localStorage.getItem(getSyncedContactsStorageKey(userId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function mergeAndSaveSyncedDeviceContacts(userId, incomingContacts = []) {
  const existing = loadSyncedDeviceContacts(userId);
  const byPhone = new Map();

  for (const item of [...existing, ...incomingContacts]) {
    if (!item?.normalizedPhone) continue;
    const prev = byPhone.get(item.normalizedPhone);
    const resolvedSource =
      item.source === 'contact-picker' || prev?.source === 'contact-picker'
        ? 'contact-picker'
        : item.source || prev?.source || 'contact-picker';
    byPhone.set(item.normalizedPhone, {
      name: item.name || prev?.name || 'Phone Contact',
      rawPhone: item.rawPhone || prev?.rawPhone || item.normalizedPhone,
      normalizedPhone: item.normalizedPhone,
      allPhones: item.allPhones?.length ? item.allPhones : prev?.allPhones || [],
      source: resolvedSource,
    });
  }

  const merged = Array.from(byPhone.values());
  if (typeof localStorage !== 'undefined' && userId) {
    try {
      localStorage.setItem(getSyncedContactsStorageKey(userId), JSON.stringify(merged));
    } catch {
      // ignore quota/storage errors
    }
  }
  return merged;
}

export function clearSyncedDeviceContacts(userId) {
  if (typeof localStorage !== 'undefined' && userId) {
    try {
      localStorage.removeItem(getSyncedContactsStorageKey(userId));
    } catch {
      // ignore
    }
  }
}

export function isPartialPhoneNumberInput(rawInput) {
  const input = String(rawInput || '').replace(/^tel:/i, '').trim();
  if (!input || /[a-zA-Z@]/.test(input)) return false;
  const digits = input.replace(/\D/g, '');
  return digits.length >= 3 && digits.length < 10;
}

/**
 * Matches a complete entered mobile number against device-synced contacts,
 * SmartPay saved contacts, and recent transfer contacts.
 */
export function findMatchingPhoneContact(
  rawInput,
  syncedDeviceContacts = [],
  savedBeneficiaries = [],
  recentContacts = []
) {
  const normalizedPhone = normalizePhoneNumber(rawInput);
  if (!normalizedPhone) {
    return {
      isPhoneNumber: false,
      normalizedPhone: '',
      matchedDeviceContact: null,
      matchedSavedContact: null,
      matchedRecentContact: null,
      inAnyContactList: false,
    };
  }

  const matchedDeviceContact =
    (syncedDeviceContacts || []).find((contact) => {
      if (arePhoneNumbersEqual(contact?.normalizedPhone || contact?.rawPhone, normalizedPhone)) {
        return true;
      }
      return Array.isArray(contact?.allPhones)
        ? contact.allPhones.some((p) => arePhoneNumbersEqual(p?.normalized || p?.raw, normalizedPhone))
        : false;
    }) || null;

  const matchedSavedContact =
    (savedBeneficiaries || []).find((ben) =>
      arePhoneNumbersEqual(ben?.mobile, normalizedPhone) ||
      arePhoneNumbersEqual(ben?.upiStyleId, normalizedPhone) ||
      arePhoneNumbersEqual(ben?.smartPayId, normalizedPhone)
    ) || null;

  const matchedRecentContact =
    (recentContacts || []).find((rc) =>
      arePhoneNumbersEqual(rc?.mobile || rc?.identifier, normalizedPhone)
    ) || null;

  return {
    isPhoneNumber: true,
    normalizedPhone,
    matchedDeviceContact,
    matchedSavedContact,
    matchedRecentContact,
    inAnyContactList: Boolean(matchedDeviceContact || matchedSavedContact || matchedRecentContact),
  };
}
