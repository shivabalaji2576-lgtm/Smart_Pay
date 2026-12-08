import axios from 'axios';
import { resolveApiBaseUrl } from '../utils/runtimeUrls';

const API_BASE_URL = resolveApiBaseUrl();

const ACCESS_TOKEN_KEY = 'smartpay_access_token';
const REFRESH_TOKEN_KEY = 'smartpay_refresh_token';
const AUTH_USER_KEY = 'smartpay_auth_user';
const DEVICE_FINGERPRINT_KEY = 'smartpay_device_fingerprint';

let onTokensSyncedListener = null;

export function registerAuthTokensListener(listener) {
  onTokensSyncedListener = typeof listener === 'function' ? listener : null;
  return () => {
    if (onTokensSyncedListener === listener) {
      onTokensSyncedListener = null;
    }
  };
}

export function decodeJwtPayload(token) {
  try {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    return JSON.parse(atob(padded));
  } catch {
    return null;
  }
}

export function isJwtExpired(token, bufferMs = 10000) {
  const payload = decodeJwtPayload(token);
  if (!payload || typeof payload.exp !== 'number') return false;
  return payload.exp * 1000 <= Date.now() + bufferMs;
}

function readStorageItem(storage, key) {
  try {
    return storage.getItem(key) || null;
  } catch {
    return null;
  }
}

function writeStorageItem(storage, key, value) {
  try {
    if (value === null || value === undefined) {
      storage.removeItem(key);
    } else {
      storage.setItem(key, value);
    }
  } catch {
    // ignore storage quota/privacy errors
  }
}

function removeStorageItem(storage, key) {
  try {
    storage.removeItem(key);
  } catch {
    // ignore storage errors
  }
}

function hydrateSessionFromLocalIfEmpty() {
  const tabAccess = readStorageItem(sessionStorage, ACCESS_TOKEN_KEY);
  const tabRefresh = readStorageItem(sessionStorage, REFRESH_TOKEN_KEY);
  if (tabAccess || tabRefresh) return;

  const localAccess = readStorageItem(localStorage, ACCESS_TOKEN_KEY);
  const localRefresh = readStorageItem(localStorage, REFRESH_TOKEN_KEY);
  const localUser = readStorageItem(localStorage, AUTH_USER_KEY);

  if (localAccess) writeStorageItem(sessionStorage, ACCESS_TOKEN_KEY, localAccess);
  if (localRefresh) writeStorageItem(sessionStorage, REFRESH_TOKEN_KEY, localRefresh);
  if (localUser) writeStorageItem(sessionStorage, AUTH_USER_KEY, localUser);
}

/**
 * Resolve auth tokens with persistent device storage (localStorage) plus per-tab
 * sessionStorage sync:
 * - Reopening the app or opening a new tab on a phone automatically restores
 *   the saved session without prompting for login again.
 * - Multiple tabs belonging to the same session stay synced on refresh rotation
 *   so rotating refresh tokens never trigger false token-reuse revocation.
 */
export function getTabAccessToken() {
  hydrateSessionFromLocalIfEmpty();
  const tabAccess = readStorageItem(sessionStorage, ACCESS_TOKEN_KEY);
  const localAccess = readStorageItem(localStorage, ACCESS_TOKEN_KEY);
  if (!tabAccess) return localAccess;
  if (!localAccess) return tabAccess;

  const tabMeta = decodeJwtPayload(tabAccess);
  const localMeta = decodeJwtPayload(localAccess);
  if (tabMeta?.sid && localMeta?.sid && tabMeta.sid === localMeta.sid) {
    if ((localMeta.exp || 0) >= (tabMeta.exp || 0) && localAccess !== tabAccess) {
      writeStorageItem(sessionStorage, ACCESS_TOKEN_KEY, localAccess);
      return localAccess;
    }
  }
  return tabAccess;
}

export function getTabRefreshToken() {
  hydrateSessionFromLocalIfEmpty();
  const tabRefresh = readStorageItem(sessionStorage, REFRESH_TOKEN_KEY);
  const localRefresh = readStorageItem(localStorage, REFRESH_TOKEN_KEY);
  if (!tabRefresh) return localRefresh;
  if (!localRefresh) return tabRefresh;

  const tabMeta = decodeJwtPayload(tabRefresh);
  const localMeta = decodeJwtPayload(localRefresh);
  if (tabMeta?.sid && localMeta?.sid && tabMeta.sid === localMeta.sid) {
    if (localRefresh !== tabRefresh) {
      writeStorageItem(sessionStorage, REFRESH_TOKEN_KEY, localRefresh);
    }
    return localRefresh;
  }
  return tabRefresh;
}

export function getTabStoredUser() {
  hydrateSessionFromLocalIfEmpty();
  const raw =
    readStorageItem(sessionStorage, AUTH_USER_KEY) ||
    readStorageItem(localStorage, AUTH_USER_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    const tokenMeta = decodeJwtPayload(getTabAccessToken() || getTabRefreshToken());
    const userId = String(parsed?._id || parsed?.id || '');
    if (tokenMeta?.sub && userId && String(tokenMeta.sub) !== userId) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function setTabStoredUser(user) {
  if (!user) return;
  try {
    const serialized = JSON.stringify(user);
    writeStorageItem(sessionStorage, AUTH_USER_KEY, serialized);
    const tabSid = decodeJwtPayload(
      readStorageItem(sessionStorage, ACCESS_TOKEN_KEY) ||
        readStorageItem(sessionStorage, REFRESH_TOKEN_KEY)
    )?.sid;
    const localSid = decodeJwtPayload(
      readStorageItem(localStorage, ACCESS_TOKEN_KEY) ||
        readStorageItem(localStorage, REFRESH_TOKEN_KEY)
    )?.sid;
    if (!tabSid || !localSid || tabSid === localSid) {
      writeStorageItem(localStorage, AUTH_USER_KEY, serialized);
    }
  } catch {
    // ignore serialization errors
  }
}

export function setTabTokens(accessToken, refreshToken, user = null, options = {}) {
  const { updatePersistent = true } = options;
  if (accessToken) writeStorageItem(sessionStorage, ACCESS_TOKEN_KEY, accessToken);
  if (refreshToken) writeStorageItem(sessionStorage, REFRESH_TOKEN_KEY, refreshToken);

  if (updatePersistent) {
    if (accessToken) writeStorageItem(localStorage, ACCESS_TOKEN_KEY, accessToken);
    if (refreshToken) writeStorageItem(localStorage, REFRESH_TOKEN_KEY, refreshToken);
  }
  if (user) {
    setTabStoredUser(user);
  }
}

export function clearTabTokens() {
  const tabSid = decodeJwtPayload(
    readStorageItem(sessionStorage, ACCESS_TOKEN_KEY) ||
      readStorageItem(sessionStorage, REFRESH_TOKEN_KEY)
  )?.sid;
  const localSid = decodeJwtPayload(
    readStorageItem(localStorage, ACCESS_TOKEN_KEY) ||
      readStorageItem(localStorage, REFRESH_TOKEN_KEY)
  )?.sid;

  removeStorageItem(sessionStorage, ACCESS_TOKEN_KEY);
  removeStorageItem(sessionStorage, REFRESH_TOKEN_KEY);
  removeStorageItem(sessionStorage, AUTH_USER_KEY);

  // Only clear device-wide persistent login when logging out the active persistent session
  if (!tabSid || !localSid || tabSid === localSid) {
    removeStorageItem(localStorage, ACCESS_TOKEN_KEY);
    removeStorageItem(localStorage, REFRESH_TOKEN_KEY);
    removeStorageItem(localStorage, AUTH_USER_KEY);
  }
}

export function getOrCreateDeviceMetadata() {
  let fingerprint = readStorageItem(localStorage, DEVICE_FINGERPRINT_KEY);
  if (!fingerprint) {
    const randomPart =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    fingerprint = `sp-web-${randomPart}`;
    writeStorageItem(localStorage, DEVICE_FINGERPRINT_KEY, fingerprint);
  }

  let deviceName = 'Web Browser';
  if (typeof navigator !== 'undefined') {
    const ua = navigator.userAgent || '';
    if (/iPhone/i.test(ua)) deviceName = 'iPhone Safari/Browser';
    else if (/iPad/i.test(ua)) deviceName = 'iPad Browser';
    else if (/Android/i.test(ua)) deviceName = 'Android Phone Browser';
    else if (/Windows/i.test(ua)) deviceName = 'Windows Browser';
    else if (/Macintosh|Mac OS/i.test(ua)) deviceName = 'Mac Browser';
  }

  return {
    deviceFingerprint: fingerprint.slice(0, 120),
    deviceName,
  };
}

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 65000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

let isRefreshing = false;
let pendingQueue = [];

function processQueue(error, token = null) {
  pendingQueue.forEach((prom) => {
    if (error) prom.reject(error);
    else prom.resolve(token);
  });
  pendingQueue = [];
}

function isAuthInvalidResponse(err) {
  const status = err?.response?.status;
  return status === 401 || status === 403;
}

function isTransientTransportError(err) {
  const status = err?.response?.status;
  return !err?.response || status >= 500 || err?.code === 'ECONNABORTED';
}

export async function refreshAuthSession() {
  const storedRefresh = getTabRefreshToken();
  const payload = storedRefresh ? { refreshToken: storedRefresh } : {};

  let res;
  try {
    res = await axios.post(`${API_BASE_URL}/auth/refresh`, payload, {
      timeout: 65000,
      withCredentials: true,
    });
  } catch (firstErr) {
    if (!isTransientTransportError(firstErr)) {
      throw firstErr;
    }
    // Render free-tier cold-start / brief mobile radio blip: wait 1.5s and retry once
    await new Promise((r) => setTimeout(r, 1500));
    res = await axios.post(`${API_BASE_URL}/auth/refresh`, payload, {
      timeout: 65000,
      withCredentials: true,
    });
  }

  const { accessToken, refreshToken, user } = res.data.data;
  const tabSid = decodeJwtPayload(storedRefresh || readStorageItem(sessionStorage, ACCESS_TOKEN_KEY))?.sid;
  const localSid = decodeJwtPayload(readStorageItem(localStorage, ACCESS_TOKEN_KEY))?.sid;
  const updatePersistent = !tabSid || !localSid || tabSid === localSid;
  setTabTokens(accessToken, refreshToken, user || null, { updatePersistent });

  if (onTokensSyncedListener) {
    onTokensSyncedListener({ accessToken, user: user || null });
  }

  return { accessToken, refreshToken, user: user || null };
}

api.interceptors.request.use((config) => {
  const token = getTabAccessToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    if (
      error.response?.status === 401 &&
      !originalRequest._retry &&
      !originalRequest.url?.includes('/auth/login') &&
      !originalRequest.url?.includes('/auth/signup/') &&
      !originalRequest.url?.includes('/auth/mobile/') &&
      !originalRequest.url?.includes('/auth/refresh')
    ) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          pendingQueue.push({ resolve, reject });
        }).then((newToken) => {
          originalRequest.headers.Authorization = `Bearer ${newToken}`;
          return api(originalRequest);
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const { accessToken } = await refreshAuthSession();
        processQueue(null, accessToken);
        originalRequest.headers.Authorization = `Bearer ${accessToken}`;
        return api(originalRequest);
      } catch (refreshError) {
        processQueue(refreshError, null);
        // Never wipe persisted tokens during temporary 5xx / offline / Render wake-up errors
        if (isAuthInvalidResponse(refreshError)) {
          clearTabTokens();
        }
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }
    return Promise.reject(error);
  }
);

export default api;
