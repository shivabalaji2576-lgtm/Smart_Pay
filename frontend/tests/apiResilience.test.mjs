import test from 'node:test';
import assert from 'node:assert/strict';
import axios from 'axios';

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
}

function makeFakeJwt(payload) {
  const encode = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.sig`;
}

globalThis.sessionStorage = createMemoryStorage();
globalThis.localStorage = createMemoryStorage();

const {
  default: api,
  clearTabTokens,
  getTabAccessToken,
  getTabRefreshToken,
  refreshAuthSession,
  registerAuthClearedListener,
  setTabTokens,
} = await import('../src/services/api.js');

test('Concurrent refreshAuthSession calls share one single-flight refresh request', async () => {
  globalThis.sessionStorage.clear();
  globalThis.localStorage.clear();

  const expiredAccess = makeFakeJwt({ sub: 'u1', sid: 's1', exp: Math.floor(Date.now() / 1000) - 60 });
  const initialRefresh = makeFakeJwt({ sub: 'u1', sid: 's1', fid: 'f1', jti: 'j1' });
  const nextAccess = makeFakeJwt({ sub: 'u1', sid: 's1', exp: Math.floor(Date.now() / 1000) + 900 });
  const nextRefresh = makeFakeJwt({ sub: 'u1', sid: 's1', fid: 'f1', jti: 'j2' });
  setTabTokens(expiredAccess, initialRefresh, { _id: 'u1', fullName: 'Test User' });

  let refreshCalls = 0;
  const origAxiosAdapter = axios.defaults.adapter;
  axios.defaults.adapter = async (config) => {
    refreshCalls += 1;
    assert.match(config.url, /\/auth\/refresh$/);
    await new Promise((r) => setTimeout(r, 25));
    return {
      data: {
        success: true,
        data: {
          accessToken: nextAccess,
          refreshToken: nextRefresh,
          user: { _id: 'u1', fullName: 'Test User' },
        },
      },
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    };
  };

  try {
    const [r1, r2, r3] = await Promise.all([
      refreshAuthSession(),
      refreshAuthSession(),
      refreshAuthSession(),
    ]);
    assert.equal(refreshCalls, 1);
    assert.equal(r1.accessToken, nextAccess);
    assert.equal(r2.accessToken, nextAccess);
    assert.equal(r3.refreshToken, nextRefresh);
    assert.equal(getTabAccessToken(), nextAccess);
    assert.equal(getTabRefreshToken(), nextRefresh);
  } finally {
    axios.defaults.adapter = origAxiosAdapter;
  }
});

test('Safe GET requests automatically retry on Render 503 wake-up without logging out', async () => {
  globalThis.sessionStorage.clear();
  globalThis.localStorage.clear();

  const validAccess = makeFakeJwt({ sub: 'u1', sid: 's1', exp: Math.floor(Date.now() / 1000) + 900 });
  const validRefresh = makeFakeJwt({ sub: 'u1', sid: 's1', fid: 'f1', jti: 'j1' });
  setTabTokens(validAccess, validRefresh, { _id: 'u1', fullName: 'Test User' });

  let attempts = 0;
  const origApiAdapter = api.defaults.adapter;
  api.defaults.adapter = async (config) => {
    attempts += 1;
    if (attempts === 1) {
      const err = new Error('Service Unavailable');
      err.response = { status: 503, data: { message: 'Application loading' }, config };
      err.config = config;
      throw err;
    }
    return {
      data: { success: true, data: { ok: true } },
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    };
  };

  try {
    const res = await api.get('/wallet');
    assert.equal(attempts, 2);
    assert.equal(res.status, 200);
    assert.equal(res.data.data.ok, true);
    assert.equal(getTabAccessToken(), validAccess);
  } finally {
    api.defaults.adapter = origApiAdapter;
  }
});

test('clearTabTokens invokes auth cleared listener cleanly via microtask when notify is true', async () => {
  globalThis.sessionStorage.clear();
  globalThis.localStorage.clear();

  const access = makeFakeJwt({ sub: 'u1', sid: 's1', exp: Math.floor(Date.now() / 1000) + 900 });
  const refresh = makeFakeJwt({ sub: 'u1', sid: 's1', fid: 'f1', jti: 'j1' });
  setTabTokens(access, refresh, { _id: 'u1' });

  let clearedCount = 0;
  const unsub = registerAuthClearedListener(() => {
    clearedCount += 1;
  });

  try {
    clearTabTokens({ notify: false });
    await Promise.resolve();
    assert.equal(clearedCount, 0);

    setTabTokens(access, refresh, { _id: 'u1' });
    clearTabTokens();
    await Promise.resolve();
    assert.equal(clearedCount, 1);
  } finally {
    unsub();
  }
});
