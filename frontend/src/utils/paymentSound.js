const SOUND_PREFERENCE_KEY = 'smartpay_payment_sound_enabled';
const PLAYED_KEYS_STORAGE_KEY = 'smartpay_played_payment_sounds';
const MAX_STORED_KEYS = 50;

// Ascending F Major chime (F5 -> A5 -> C6): crisp on mobile speakers and gentle on desktop
const PAYMENT_SUCCESS_NOTES = [
  { frequency: 698.46, delay: 0.0, duration: 0.22, gain: 0.16 },
  { frequency: 880.0, delay: 0.09, duration: 0.24, gain: 0.18 },
  { frequency: 1046.5, delay: 0.19, duration: 0.42, gain: 0.22 },
];

let sharedAudioContext = null;
let audioHardwarePrimed = false;
let listenersInstalled = false;
const playedKeysInMemory = new Set();

function safeGetStorage(type) {
  try {
    if (typeof window !== 'undefined' && window[type]) {
      return window[type];
    }
    if (typeof globalThis !== 'undefined' && globalThis[type]) {
      return globalThis[type];
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
  return null;
}

export function isPaymentSoundEnabled(storage = safeGetStorage('localStorage')) {
  try {
    if (!storage) return true;
    const raw = storage.getItem(SOUND_PREFERENCE_KEY);
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function setPaymentSoundEnabled(enabled, storage = safeGetStorage('localStorage')) {
  const next = Boolean(enabled);
  try {
    storage?.setItem(SOUND_PREFERENCE_KEY, next ? 'true' : 'false');
  } catch {
    // Ignore storage write errors
  }
  return next;
}

function readStoredPlayedKeys(storage = safeGetStorage('sessionStorage')) {
  try {
    const raw = storage?.getItem(PLAYED_KEYS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function hasPlayedPaymentSoundKey(key, storage = safeGetStorage('sessionStorage')) {
  if (!key) return false;
  if (playedKeysInMemory.has(key)) return true;
  return readStoredPlayedKeys(storage).includes(key);
}

function markPlayedPaymentSoundKey(key, storage = safeGetStorage('sessionStorage')) {
  if (!key) return;
  playedKeysInMemory.add(key);
  try {
    if (!storage) return;
    const existing = readStoredPlayedKeys(storage).filter((k) => k !== key);
    existing.push(key);
    const trimmed = existing.slice(-MAX_STORED_KEYS);
    storage.setItem(PLAYED_KEYS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore sessionStorage errors
  }
}

function resolveAudioContextConstructor(customCtor) {
  if (customCtor) return customCtor;
  if (typeof window !== 'undefined') {
    return window.AudioContext || window.webkitAudioContext || null;
  }
  if (typeof globalThis !== 'undefined') {
    return globalThis.AudioContext || globalThis.webkitAudioContext || null;
  }
  return null;
}

function getOrCreateAudioContext(customCtor) {
  if (sharedAudioContext && sharedAudioContext.state !== 'closed') {
    return sharedAudioContext;
  }
  const AudioCtx = resolveAudioContextConstructor(customCtor);
  if (!AudioCtx) return null;
  try {
    sharedAudioContext = new AudioCtx();
    audioHardwarePrimed = false;
    return sharedAudioContext;
  } catch {
    return null;
  }
}

/**
 * Unlocks Web Audio synchronously inside a user interaction (tap/click/submit)
 * so chimes triggered after async API requests still play on mobile Chrome & Safari.
 */
export function unlockPaymentAudio({ AudioContextClass } = {}) {
  const ctx = getOrCreateAudioContext(AudioContextClass);
  if (!ctx) return false;
  try {
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      Promise.resolve(ctx.resume()).catch(() => {});
    }
    if (!audioHardwarePrimed && typeof ctx.createBuffer === 'function' && typeof ctx.createBufferSource === 'function') {
      const buffer = ctx.createBuffer(1, 1, ctx.sampleRate || 22050);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      if (typeof source.start === 'function') {
        source.start(0);
      }
      audioHardwarePrimed = true;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Installs passive global interaction listeners so the first user tap/key press
 * prepares AudioContext for any subsequent payment completion chime.
 */
export function installPaymentAudioUnlockListeners() {
  if (listenersInstalled || typeof window === 'undefined') {
    return () => {};
  }
  listenersInstalled = true;
  const onFirstGesture = () => {
    unlockPaymentAudio();
  };
  window.addEventListener('pointerdown', onFirstGesture, { passive: true, capture: true });
  window.addEventListener('keydown', onFirstGesture, { passive: true, capture: true });

  return () => {
    window.removeEventListener('pointerdown', onFirstGesture, { capture: true });
    window.removeEventListener('keydown', onFirstGesture, { capture: true });
    listenersInstalled = false;
  };
}

function scheduleChimeNotes(ctx) {
  const baseTime = Number(ctx.currentTime || 0) + 0.015;
  for (const note of PAYMENT_SUCCESS_NOTES) {
    const osc = ctx.createOscillator();
    const harmonic = ctx.createOscillator();
    const gainNode = ctx.createGain();
    const harmonicGain = ctx.createGain();

    const startTime = baseTime + note.delay;
    const attackEnd = startTime + 0.014;
    const stopTime = startTime + note.duration;

    osc.type = 'sine';
    osc.frequency.setValueAtTime(note.frequency, startTime);

    // Subtle soft octave harmonic adds chime clarity on mobile speakers
    harmonic.type = 'sine';
    harmonic.frequency.setValueAtTime(note.frequency * 2, startTime);

    gainNode.gain.setValueAtTime(0.0001, startTime);
    gainNode.gain.linearRampToValueAtTime(note.gain, attackEnd);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, stopTime);

    harmonicGain.gain.setValueAtTime(0.0001, startTime);
    harmonicGain.gain.linearRampToValueAtTime(note.gain * 0.18, attackEnd);
    harmonicGain.gain.exponentialRampToValueAtTime(0.0001, stopTime);

    osc.connect(gainNode);
    harmonic.connect(harmonicGain);
    gainNode.connect(ctx.destination);
    harmonicGain.connect(ctx.destination);

    osc.start(startTime);
    harmonic.start(startTime);
    osc.stop(stopTime + 0.02);
    harmonic.stop(stopTime + 0.02);

    osc.onended = () => {
      try {
        osc.disconnect();
        gainNode.disconnect();
      } catch {
        // Ignore cleanup errors
      }
    };
    harmonic.onended = () => {
      try {
        harmonic.disconnect();
        harmonicGain.disconnect();
      } catch {
        // Ignore cleanup errors
      }
    };
  }
}

/**
 * Plays a pleasant ascending payment completion chime once per unique `key`.
 */
export async function playPaymentSuccessSound(input) {
  const options = typeof input === 'string' ? { key: input } : input || {};
  const {
    key = null,
    force = false,
    audioContext = null,
    AudioContextClass = null,
    localStorageOverride = undefined,
    sessionStorageOverride = undefined,
  } = options;

  const localStore = localStorageOverride !== undefined ? localStorageOverride : safeGetStorage('localStorage');
  const sessionStore = sessionStorageOverride !== undefined ? sessionStorageOverride : safeGetStorage('sessionStorage');

  if (!force && !isPaymentSoundEnabled(localStore)) {
    return false;
  }

  if (key && hasPlayedPaymentSoundKey(key, sessionStore)) {
    return false;
  }

  const ctx = audioContext || getOrCreateAudioContext(AudioContextClass);
  if (!ctx || ctx.state === 'closed') {
    return false;
  }

  if (key) {
    markPlayedPaymentSoundKey(key, sessionStore);
  }

  try {
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      await ctx.resume();
    }
    scheduleChimeNotes(ctx);
    return true;
  } catch {
    return false;
  }
}

export function __resetPaymentSoundForTests() {
  sharedAudioContext = null;
  audioHardwarePrimed = false;
  listenersInstalled = false;
  playedKeysInMemory.clear();
}

export { PAYMENT_SUCCESS_NOTES, SOUND_PREFERENCE_KEY, PLAYED_KEYS_STORAGE_KEY };
