const SOUND_PREFERENCE_KEY = 'smartpay_payment_sound_enabled';
const PLAYED_KEYS_STORAGE_KEY = 'smartpay_played_payment_sounds';
const MAX_STORED_KEYS = 50;

// 5-second celebratory ascending chime & warm resolving chord shimmer
const PAYMENT_SUCCESS_NOTES = [
  // Opening bright arpeggio
  { frequency: 523.25, delay: 0.0, duration: 0.45, gain: 0.42 },   // C5
  { frequency: 659.25, delay: 0.16, duration: 0.45, gain: 0.44 },  // E5
  { frequency: 783.99, delay: 0.32, duration: 0.50, gain: 0.46 },  // G5
  { frequency: 1046.50, delay: 0.50, duration: 0.85, gain: 0.50 }, // C6
  // Uplifting second phrase
  { frequency: 783.99, delay: 1.35, duration: 0.40, gain: 0.42 },  // G5
  { frequency: 880.00, delay: 1.52, duration: 0.40, gain: 0.44 },  // A5
  { frequency: 987.77, delay: 1.70, duration: 0.45, gain: 0.46 },  // B5
  { frequency: 1318.51, delay: 1.90, duration: 0.95, gain: 0.50 }, // E6
  // Warm resolving final chord (sustains to 5.0 seconds)
  { frequency: 523.25, delay: 2.85, duration: 2.15, gain: 0.34 },  // C5
  { frequency: 783.99, delay: 2.95, duration: 2.05, gain: 0.34 },  // G5
  { frequency: 1046.50, delay: 3.05, duration: 1.95, gain: 0.42 }, // C6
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
  // Ensure any previously saved mute flag is cleared since the mute toggle was removed
  setPaymentSoundEnabled(true);
  const onFirstGesture = () => {
    unlockPaymentAudio();
  };
  window.addEventListener('pointerdown', onFirstGesture, { passive: true, capture: true });
  window.addEventListener('touchend', onFirstGesture, { passive: true, capture: true });
  window.addEventListener('click', onFirstGesture, { passive: true, capture: true });
  window.addEventListener('keydown', onFirstGesture, { passive: true, capture: true });

  return () => {
    window.removeEventListener('pointerdown', onFirstGesture, { capture: true });
    window.removeEventListener('touchend', onFirstGesture, { capture: true });
    window.removeEventListener('click', onFirstGesture, { capture: true });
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

let cachedWavUrl = null;

function buildChimeWavDataUrl() {
  if (cachedWavUrl) return cachedWavUrl;
  if (typeof btoa !== 'function') return null;
  const sampleRate = 22050;
  const totalDuration = 5.0;
  const numSamples = Math.floor(sampleRate * totalDuration);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  for (let i = 0; i < numSamples; i += 1) {
    const t = i / sampleRate;
    let sample = 0;
    for (const note of PAYMENT_SUCCESS_NOTES) {
      const nt = t - note.delay;
      if (nt >= 0 && nt <= note.duration) {
        const env = Math.min(1, nt / 0.014) * Math.exp((-4.5 * nt) / note.duration);
        sample +=
          (Math.sin(2 * Math.PI * note.frequency * nt) +
            0.18 * Math.sin(2 * Math.PI * note.frequency * 2 * nt)) *
          note.gain *
          env;
      }
    }
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + i * 2, Math.floor(clamped * 32767), true);
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  cachedWavUrl = `data:audio/wav;base64,${btoa(binary)}`;
  return cachedWavUrl;
}

async function playFallbackWavChime() {
  if (typeof Audio !== 'function') return false;
  try {
    const url = buildChimeWavDataUrl();
    if (!url) return false;
    const audio = new Audio(url);
    audio.volume = 0.85;
    await audio.play();
    return true;
  } catch {
    return false;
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
    const playedFallback = !audioContext && !AudioContextClass ? await playFallbackWavChime() : false;
    if (playedFallback && key) {
      markPlayedPaymentSoundKey(key, sessionStore);
    }
    return playedFallback;
  }

  if (key) {
    markPlayedPaymentSoundKey(key, sessionStore);
  }

  try {
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      await ctx.resume();
    }
    if (ctx.state === 'suspended' && !audioContext && !AudioContextClass) {
      return await playFallbackWavChime();
    }
    scheduleChimeNotes(ctx);
    return true;
  } catch {
    if (!audioContext && !AudioContextClass) {
      return await playFallbackWavChime();
    }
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
