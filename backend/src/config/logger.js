const fs = require('fs');
const path = require('path');
const env = require('./env');

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'token',
  'accesstoken',
  'refreshtoken',
  'otp',
  'pin',
  'secret',
  'authorization',
  'cookie',
  'apikey',
]);

function redactSensitive(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(redactSensitive);
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SENSITIVE_KEYS.has(k.toLowerCase())) {
      out[k] = '[REDACTED]';
    } else if (v && typeof v === 'object') {
      out[k] = redactSensitive(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

let appLogStream = null;
let errorLogStream = null;

function getLogStreams() {
  if (env.nodeEnv === 'test') {
    return { appLogStream: null, errorLogStream: null };
  }
  if (!appLogStream) {
    const logsDir = path.resolve(process.cwd(), 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    appLogStream = fs.createWriteStream(path.join(logsDir, 'app.log'), { flags: 'a', encoding: 'utf8' });
    errorLogStream = fs.createWriteStream(path.join(logsDir, 'error.log'), { flags: 'a', encoding: 'utf8' });
    appLogStream.on('error', () => { });
    errorLogStream.on('error', () => { });
  }
  return { appLogStream, errorLogStream };
}

function writeLog(level, message, meta = {}) {
  const cleanMeta = redactSensitive(meta);
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...(cleanMeta && Object.keys(cleanMeta).length ? { details: cleanMeta } : {}),
  };

  if (env.nodeEnv === 'test' && level !== 'error') {
    return;
  }

  const line = JSON.stringify(entry);
  const streams = getLogStreams();
  if (streams.appLogStream) {
    streams.appLogStream.write(`${line}\n`);
  }
  if (level === 'error' && streams.errorLogStream) {
    streams.errorLogStream.write(`${line}\n`);
  }

  if (level === 'error') {
    console.error(`[${entry.timestamp}] ERROR: ${message}`, Object.keys(cleanMeta || {}).length ? cleanMeta : '');
  } else if (level === 'warn') {
    console.warn(`[${entry.timestamp}] WARN: ${message}`, Object.keys(cleanMeta || {}).length ? cleanMeta : '');
  } else if (env.nodeEnv !== 'test') {
    console.log(`[${entry.timestamp}] ${level.toUpperCase()}: ${message}`, Object.keys(cleanMeta || {}).length ? cleanMeta : '');
  }
}

const logger = {
  info: (msg, meta) => writeLog('info', msg, meta),
  warn: (msg, meta) => writeLog('warn', msg, meta),
  error: (msg, meta) => writeLog('error', msg, meta),
  debug: (msg, meta) => {
    if (env.nodeEnv === 'development') writeLog('debug', msg, meta);
  },
};

module.exports = { logger, redactSensitive };
