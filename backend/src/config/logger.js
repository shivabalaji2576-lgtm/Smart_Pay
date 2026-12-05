const winston = require('winston');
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

const redactFormat = winston.format((info) => {
  const cloned = { ...info };
  if (cloned.meta) cloned.meta = redactSensitive(cloned.meta);
  if (cloned.details) cloned.details = redactSensitive(cloned.details);
  return cloned;
});

const logger = winston.createLogger({
  level: env.nodeEnv === 'test' ? 'error' : env.nodeEnv === 'production' ? 'info' : 'debug',
  format: winston.format.combine(
    winston.format.timestamp(),
    redactFormat(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  transports: [
    new winston.transports.Console({
      format:
        env.nodeEnv === 'production'
          ? winston.format.json()
          : winston.format.combine(
              winston.format.colorize(),
              winston.format.printf(({ timestamp, level, message, ...rest }) => {
                const extra = Object.keys(rest).length ? ` ${JSON.stringify(redactSensitive(rest))}` : '';
                return `[${timestamp}] ${level}: ${message}${extra}`;
              })
            ),
    }),
  ],
});

module.exports = { logger, redactSensitive };
