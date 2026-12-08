/**
 * Phone number normalization & privacy-preserving digest helpers.
 * Normalizes spacing, punctuation, trunk zero, and common country prefixes (+91)
 * without persisting raw contact numbers on backend models.
 */
function normalizePhoneNumber(raw) {
  const input = String(raw || '').trim();
  if (!input) return '';

  // Reject email/UPI handles and alphanumeric strings containing letters (other than optional tel: prefix)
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

  // Normalize domestic 10-digit Indian numbers across +91 / 91 / 0 prefixes
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  if (digits.length === 10) {
    return digits;
  }

  // Preserve non-91 international country prefixes cleanly so cross-country numbers never collide
  return startsPlus ? `+${digits}` : `+${digits}`;
}

function buildPhoneLookupCandidates(raw) {
  const input = String(raw || '').trim();
  if (!input) return [];
  const candidates = [input];
  const digits = input.replace(/\D/g, '');
  if (digits && /^[+\d\s().-]+$/.test(input.replace(/^tel:/i, ''))) {
    candidates.push(digits);
    const normalized = normalizePhoneNumber(input);
    if (normalized) {
      candidates.push(normalized);
      if (normalized.length === 10) {
        candidates.push(`91${normalized}`, `+91${normalized}`, `0${normalized}`);
      }
    }
    if (digits.length >= 10) {
      candidates.push(digits.slice(-10));
    }
  }
  return Array.from(new Set(candidates.filter(Boolean)));
}

function arePhoneNumbersEqual(phoneA, phoneB) {
  const normA = normalizePhoneNumber(phoneA);
  const normB = normalizePhoneNumber(phoneB);
  return Boolean(normA && normB && normA === normB);
}

module.exports = {
  normalizePhoneNumber,
  buildPhoneLookupCandidates,
  arePhoneNumbersEqual,
};
