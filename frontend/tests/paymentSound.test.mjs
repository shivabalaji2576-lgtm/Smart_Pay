import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PAYMENT_SUCCESS_NOTES,
  __resetPaymentSoundForTests,
  hasPlayedPaymentSoundKey,
  isPaymentSoundEnabled,
  playPaymentSuccessSound,
  setPaymentSoundEnabled,
  unlockPaymentAudio,
} from '../src/utils/paymentSound.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

function createFakeAudioContext({ initialState = 'running' } = {}) {
  const frequencies = [];
  const startedOscillators = [];
  const bufferSources = [];
  let resumed = false;

  const ctx = {
    state: initialState,
    sampleRate: 44100,
    currentTime: 10,
    destination: { id: 'dest' },
    async resume() {
      resumed = true;
      ctx.state = 'running';
    },
    createBuffer(channels, length, sampleRate) {
      return { channels, length, sampleRate };
    },
    createBufferSource() {
      const src = {
        buffer: null,
        connect() {},
        start(t) {
          bufferSources.push(t);
        },
      };
      return src;
    },
    createOscillator() {
      const osc = {
        type: 'sine',
        frequency: {
          setValueAtTime(freq) {
            frequencies.push(freq);
          },
        },
        onended: null,
        connect() {},
        disconnect() {},
        start(t) {
          startedOscillators.push(t);
        },
        stop() {},
      };
      return osc;
    },
    createGain() {
      return {
        gain: {
          setValueAtTime() {},
          linearRampToValueAtTime() {},
          exponentialRampToValueAtTime() {},
        },
        connect() {},
        disconnect() {},
      };
    },
    get _frequencies() {
      return frequencies;
    },
    get _startedCount() {
      return startedOscillators.length;
    },
    get _bufferSources() {
      return bufferSources;
    },
    get _resumed() {
      return resumed;
    },
  };

  return ctx;
}

test('Payment sound preference defaults to enabled and persists mute toggles', () => {
  const local = createMemoryStorage();
  assert.equal(isPaymentSoundEnabled(local), true);

  assert.equal(setPaymentSoundEnabled(false, local), false);
  assert.equal(isPaymentSoundEnabled(local), false);

  assert.equal(setPaymentSoundEnabled(true, local), true);
  assert.equal(isPaymentSoundEnabled(local), true);
});

test('unlockPaymentAudio resumes suspended context and primes silent hardware buffer', () => {
  __resetPaymentSoundForTests();
  const fakeCtx = createFakeAudioContext({ initialState: 'suspended' });
  class FakeAudioContext {
    constructor() {
      return fakeCtx;
    }
  }

  const ok = unlockPaymentAudio({ AudioContextClass: FakeAudioContext });
  assert.equal(ok, true);
  assert.equal(fakeCtx._resumed, true);
  assert.equal(fakeCtx._bufferSources.length, 1);
});

test('playPaymentSuccessSound schedules ascending chime and resumes suspended AudioContext', async () => {
  __resetPaymentSoundForTests();
  const local = createMemoryStorage();
  const session = createMemoryStorage();
  const fakeCtx = createFakeAudioContext({ initialState: 'suspended' });

  const played = await playPaymentSuccessSound({
    key: 'txn:abc123',
    audioContext: fakeCtx,
    localStorageOverride: local,
    sessionStorageOverride: session,
  });

  assert.equal(played, true);
  assert.equal(fakeCtx._resumed, true);
  // 3 primary notes + 3 octave harmonics = 6 oscillators
  assert.equal(fakeCtx._startedCount, PAYMENT_SUCCESS_NOTES.length * 2);
  for (const note of PAYMENT_SUCCESS_NOTES) {
    assert.ok(fakeCtx._frequencies.includes(note.frequency));
    assert.ok(fakeCtx._frequencies.includes(note.frequency * 2));
  }
});

test('Deduplicates played keys in memory and sessionStorage across page reloads, while allowing new payments', async () => {
  __resetPaymentSoundForTests();
  const local = createMemoryStorage();
  const session = createMemoryStorage();
  const ctx1 = createFakeAudioContext();

  assert.equal(
    await playPaymentSuccessSound({
      key: 'txn:same',
      audioContext: ctx1,
      localStorageOverride: local,
      sessionStorageOverride: session,
    }),
    true
  );

  // Repeat call for same transaction key is skipped
  assert.equal(
    await playPaymentSuccessSound({
      key: 'txn:same',
      audioContext: ctx1,
      localStorageOverride: local,
      sessionStorageOverride: session,
    }),
    false
  );

  // Simulate browser refresh (in-memory Set reset, sessionStorage retained)
  __resetPaymentSoundForTests();
  assert.equal(hasPlayedPaymentSoundKey('txn:same', session), true);
  assert.equal(
    await playPaymentSuccessSound({
      key: 'txn:same',
      audioContext: ctx1,
      localStorageOverride: local,
      sessionStorageOverride: session,
    }),
    false
  );

  // New payment key plays normally
  assert.equal(
    await playPaymentSuccessSound({
      key: 'txn:next',
      audioContext: ctx1,
      localStorageOverride: local,
      sessionStorageOverride: session,
    }),
    true
  );
  assert.equal(ctx1._startedCount, PAYMENT_SUCCESS_NOTES.length * 4);
});

test('Respects muted preference unless force=true is explicitly passed', async () => {
  __resetPaymentSoundForTests();
  const local = createMemoryStorage();
  const session = createMemoryStorage();
  setPaymentSoundEnabled(false, local);
  const fakeCtx = createFakeAudioContext();

  assert.equal(
    await playPaymentSuccessSound({
      key: 'txn:muted',
      audioContext: fakeCtx,
      localStorageOverride: local,
      sessionStorageOverride: session,
    }),
    false
  );
  assert.equal(fakeCtx._startedCount, 0);

  assert.equal(
    await playPaymentSuccessSound({
      force: true,
      audioContext: fakeCtx,
      localStorageOverride: local,
      sessionStorageOverride: session,
    }),
    true
  );
  assert.equal(fakeCtx._startedCount, PAYMENT_SUCCESS_NOTES.length * 2);
});
