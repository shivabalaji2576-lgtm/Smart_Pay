import { normalizePhoneNumber } from './contactDetection.js';

export const GOOGLE_CONTACTS_SCOPE = 'https://www.googleapis.com/auth/contacts.readonly';
const GOOGLE_CLIENT_ID_STORAGE_KEY = 'smartpay_google_client_id';
const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

let gisLoadPromise = null;

export function getSavedGoogleClientIdOverride() {
  if (typeof localStorage === 'undefined') return '';
  try {
    return String(localStorage.getItem(GOOGLE_CLIENT_ID_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function saveGoogleClientIdOverride(clientId) {
  if (typeof localStorage === 'undefined') return;
  try {
    const clean = String(clientId || '').trim();
    if (clean) localStorage.setItem(GOOGLE_CLIENT_ID_STORAGE_KEY, clean);
    else localStorage.removeItem(GOOGLE_CLIENT_ID_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function resolveGoogleClientId() {
  const envId = String(import.meta?.env?.VITE_GOOGLE_CLIENT_ID || '').trim();
  return envId || getSavedGoogleClientIdOverride();
}

export function isEnvGoogleClientIdConfigured() {
  return Boolean(String(import.meta?.env?.VITE_GOOGLE_CLIENT_ID || '').trim());
}

export function loadGoogleIdentityScript() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Google sign-in requires a browser window.'));
  }
  if (window.google?.accounts?.oauth2?.initTokenClient) {
    return Promise.resolve(window.google);
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${GIS_SCRIPT_SRC}"]`);
    if (existing) {
      if (window.google?.accounts?.oauth2?.initTokenClient) {
        resolve(window.google);
        return;
      }
      // Remove stale or previously failed script tag so we can load cleanly
      existing.remove();
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_SRC;
    script.async = true;
    script.defer = true;

    const timeoutId = setTimeout(() => {
      gisLoadPromise = null;
      reject(new Error('Timed out loading Google Sign-In. Check your internet connection or ad-blocker.'));
    }, 12000);

    script.onload = () => {
      clearTimeout(timeoutId);
      if (window.google?.accounts?.oauth2?.initTokenClient) {
        resolve(window.google);
      } else {
        gisLoadPromise = null;
        reject(new Error('Google Identity OAuth client did not initialize.'));
      }
    };
    script.onerror = () => {
      clearTimeout(timeoutId);
      gisLoadPromise = null;
      reject(new Error('Could not load accounts.google.com/gsi/client. Check internet connection.'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

/**
 * Converts Google People API connections into normalized SmartPay device-local contacts.
 */
export function parseGooglePeopleConnections(connections = []) {
  const parsed = [];
  for (const person of connections || []) {
    const name =
      person?.names?.[0]?.displayName ||
      person?.names?.[0]?.unstructuredName ||
      'Google Contact';

    const phoneMap = new Map();
    for (const phoneEntry of person?.phoneNumbers || []) {
      const raw = String(phoneEntry?.value || phoneEntry?.canonicalForm || '').trim();
      const normalized = normalizePhoneNumber(raw);
      if (normalized && !phoneMap.has(normalized)) {
        phoneMap.set(normalized, { raw, normalized });
      }
    }

    const phones = Array.from(phoneMap.values());
    if (phones.length === 0) continue;

    parsed.push({
      name: String(name).trim() || 'Google Contact',
      rawPhone: phones[0].raw,
      normalizedPhone: phones[0].normalized,
      allPhones: phones,
      source: 'google-contacts',
    });
  }
  return parsed;
}

/**
 * Fetches all pages of the signed-in user's Google Contacts directly from Google People API v1
 * into browser memory without uploading the address book to SmartPay's server.
 */
export async function fetchAllGoogleContacts(accessToken, fetchImpl = fetch) {
  if (!accessToken) {
    throw new Error('Missing Google OAuth access token.');
  }

  const allConnections = [];
  let nextPageToken = '';
  let pageCount = 0;

  do {
    const params = new URLSearchParams({
      personFields: 'names,phoneNumbers',
      pageSize: '1000',
      sortOrder: 'FIRST_NAME_ASCENDING',
    });
    if (nextPageToken) params.set('pageToken', nextPageToken);

    const res = await fetchImpl(
      `https://people.googleapis.com/v1/people/me/connections?${params.toString()}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      }
    );

    if (!res.ok) {
      let apiMsg = `Google Contacts request failed (${res.status})`;
      try {
        const errBody = await res.json();
        if (errBody?.error?.message) {
          apiMsg = errBody.error.message;
        }
      } catch {
        // ignore JSON parse failure
      }
      throw new Error(apiMsg);
    }

    const data = await res.json();
    if (Array.isArray(data?.connections)) {
      allConnections.push(...data.connections);
    }
    nextPageToken = data?.nextPageToken || '';
    pageCount += 1;
  } while (nextPageToken && pageCount < 10);

  return {
    contacts: parseGooglePeopleConnections(allConnections),
    totalConnections: allConnections.length,
  };
}

/**
 * Prompts Google consent in browser via GIS OAuth Token Client and fetches all Google Contacts.
 */
export async function syncGoogleContactsWithOAuth({ clientId } = {}) {
  const resolvedId = String(clientId || resolveGoogleClientId() || '').trim();
  if (!resolvedId) {
    return { status: 'UNCONFIGURED', contacts: [] };
  }

  const googleObj = await loadGoogleIdentityScript();

  const tokenResult = await new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const tokenClient = googleObj.accounts.oauth2.initTokenClient({
      client_id: resolvedId,
      scope: GOOGLE_CONTACTS_SCOPE,
      callback: (response) => {
        if (response?.error) {
          if (response.error === 'access_denied') {
            finish({ status: 'DENIED', error: 'Google Contacts permission was denied.' });
          } else {
            finish({ status: 'ERROR', error: response.error_description || response.error });
          }
          return;
        }
        if (!response?.access_token) {
          finish({ status: 'CANCELLED' });
          return;
        }
        finish({ status: 'TOKEN', accessToken: response.access_token });
      },
      error_callback: (err) => {
        if (err?.type === 'popup_closed') {
          finish({ status: 'CANCELLED' });
        } else if (err?.type === 'popup_failed_to_open') {
          finish({
            status: 'ERROR',
            error: 'Google sign-in popup was blocked by your browser. Please allow popups for this site and try again.',
          });
        } else {
          finish({
            status: 'ERROR',
            error: err?.message || 'Google sign-in popup failed to open.',
          });
        }
      },
    });

    tokenClient.requestAccessToken({ prompt: 'select_account consent' });
  });

  if (tokenResult.status !== 'TOKEN') {
    return { status: tokenResult.status, contacts: [], error: tokenResult.error };
  }

  const { contacts, totalConnections } = await fetchAllGoogleContacts(tokenResult.accessToken);
  return {
    status: contacts.length > 0 ? 'SYNCED' : 'NO_CONTACTS',
    contacts,
    totalConnections,
  };
}
