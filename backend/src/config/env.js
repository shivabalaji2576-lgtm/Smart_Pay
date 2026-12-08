const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

const nodeEnv = process.env.NODE_ENV || 'development';
const smsProvider = process.env.SMS_PROVIDER || 'mock';
const useMemoryDb = process.env.USE_MEMORY_DB === 'true';

function parseDurationMs(value, fallbackMs) {
  const match = /^(\d+)\s*(ms|s|m|h|d)$/i.exec(String(value || '').trim());
  if (!match) return fallbackMs;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multipliers = {
    ms: 1,
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };
  return amount * (multipliers[unit] || fallbackMs);
}

const DEFAULT_REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const jwtRefreshExpiresIn = process.env.JWT_REFRESH_EXPIRES_IN || '30d';

const env = {
  nodeEnv,
  port: parseInt(process.env.PORT || '5000', 10),
  mongodbUri: process.env.MONGODB_URI || 'mongodb://localhost:27017/smartpay',
  useMemoryDb,
  autoSeedIfEmpty: process.env.AUTO_SEED_IF_EMPTY === 'true',
  jwtAccessSecret:
    process.env.JWT_ACCESS_SECRET ||
    'smartpay_dev_only_access_secret_change_in_production_64chars_minimum',
  jwtRefreshSecret:
    process.env.JWT_REFRESH_SECRET ||
    'smartpay_dev_only_refresh_secret_change_in_production_64chars_minimum',
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
  jwtRefreshExpiresIn,
  sessionTtlMs: parseDurationMs(jwtRefreshExpiresIn, DEFAULT_REFRESH_TTL_MS),
  corsOrigin: (process.env.CORS_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean),
  cookieSecure:
    process.env.COOKIE_SECURE !== undefined
      ? process.env.COOKIE_SECURE === 'true'
      : nodeEnv === 'production',
  cookieSameSite:
    process.env.COOKIE_SAME_SITE || (nodeEnv === 'production' ? 'none' : 'lax'),
  exposeSimulatedOtp:
    process.env.EXPOSE_SIMULATED_OTP !== undefined
      ? process.env.EXPOSE_SIMULATED_OTP === 'true'
      : nodeEnv !== 'production' || smsProvider.toLowerCase() === 'mock',
  enableRedisQueue: process.env.ENABLE_REDIS_QUEUE === 'true',
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
  aiProvider: process.env.AI_PROVIDER || 'openai',
  aiApiKey: process.env.AI_API_KEY || '',
  aiModel: process.env.AI_MODEL || 'gpt-4o-mini',
  aiApiBaseUrl: process.env.AI_API_BASE_URL || 'https://api.openai.com/v1',
  smtpHost: process.env.SMTP_HOST || '',
  smtpPort: parseInt(process.env.SMTP_PORT || '587', 10),
  smtpSecure: process.env.SMTP_SECURE === 'true',
  smtpUser: process.env.SMTP_USER || '',
  smtpPass: process.env.SMTP_PASS || '',
  emailFrom: process.env.EMAIL_FROM || 'no-reply@smartpay.local',
  smsProvider,
  smsApiKey: process.env.SMS_API_KEY || '',
  smsAccountSid: process.env.SMS_ACCOUNT_SID || '',
  smsFromNumber: process.env.SMS_FROM_NUMBER || '',
  smsTemplateId: process.env.SMS_TEMPLATE_ID || '',
  maxUploadSizeMb: parseInt(process.env.MAX_UPLOAD_SIZE_MB || '5', 10),
  uploadDir: process.env.UPLOAD_DIR || 'uploads',
  upiProviderMode: (process.env.UPI_PROVIDER_MODE || 'SIMULATED').toUpperCase(),
  upiProviderName: process.env.UPI_PROVIDER_NAME || 'Simulated Authorised UPI Gateway (Demo)',
  upiProviderTimeoutMs: parseInt(process.env.UPI_PROVIDER_TIMEOUT_MS || '300000', 10),
  upiProviderAuthUrl: process.env.UPI_PROVIDER_AUTH_URL || '',
};

env.isCorsOriginAllowed = (origin) => {
  if (!origin) return true;
  if (env.corsOrigin.includes('*')) return true;
  const cleanOrigin = String(origin).trim().replace(/\/+$/, '');
  if (env.corsOrigin.includes(cleanOrigin)) return true;
  if (
    env.nodeEnv === 'development' &&
    /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|([a-z0-9-]+\.)+(lhr\.life|localhost\.run|trycloudflare\.com|pinggy\.link|loca\.lt|ngrok-free\.app|ngrok\.io))(:\d+)?$/i.test(
      cleanOrigin
    )
  ) {
    return true;
  }
  return false;
};

if (env.nodeEnv === 'production') {
  if (!process.env.JWT_ACCESS_SECRET || !process.env.JWT_REFRESH_SECRET) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be set in production');
  }
  if (!env.useMemoryDb && !process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI must be set in production (or set USE_MEMORY_DB=true for ephemeral demo mode)');
  }
}

module.exports = env;
