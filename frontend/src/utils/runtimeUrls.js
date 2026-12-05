function isLocalHostName(host) {
  return host === 'localhost' || host === '127.0.0.1';
}

function isLocalUrl(url) {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(String(url || '').trim());
}

function isLanDevProxySession(configuredUrl) {
  if (!import.meta.env?.DEV || typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return Boolean(host && !isLocalHostName(host) && (!configuredUrl || isLocalUrl(configuredUrl)));
}

export function resolveApiBaseUrl() {
  const configured = String(import.meta.env?.VITE_API_URL || '').trim().replace(/\/+$/, '');
  if (isLanDevProxySession(configured)) {
    return '/api';
  }
  if (configured) {
    return configured;
  }
  if (import.meta.env?.PROD) {
    return '/api';
  }
  return 'http://localhost:5000/api';
}

export function resolveBackendOrigin() {
  const apiBase = resolveApiBaseUrl();
  if (apiBase.startsWith('/')) {
    return typeof window !== 'undefined' ? window.location.origin : '';
  }
  return apiBase.replace(/\/api\/?$/, '');
}

export function resolveSocketUrl() {
  const configured = String(import.meta.env?.VITE_SOCKET_URL || '').trim().replace(/\/+$/, '');
  if (isLanDevProxySession(configured)) {
    return window.location.origin;
  }
  if (configured) {
    return configured;
  }
  return resolveBackendOrigin() || 'http://localhost:5000';
}
