const express = require('express');
const path = require('path');
const zlib = require('zlib');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const mongoose = require('mongoose');
const env = require('./config/env');
const { pingNativeMongo } = require('./config/db');
const { getSqliteDb } = require('./config/sqliteDb');
const { ensureDirSync } = require('./utils/fileStorage');
const ApiError = require('./utils/ApiError');
const {
  securityHeaders,
  sanitizeRequest,
  apiRateLimiter,
  notFoundHandler,
  errorHandler,
} = require('./middleware/security');

const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const walletRoutes = require('./routes/walletRoutes');
const bankBalanceRoutes = require('./routes/bankBalanceRoutes');
const paymentIntentRoutes = require('./routes/paymentIntentRoutes');
const transactionRoutes = require('./routes/transactionRoutes');
const subscriptionRoutes = require('./routes/subscriptionRoutes');
const fraudRoutes = require('./routes/fraudRoutes');
const qrRoutes = require('./routes/qrRoutes');
const rechargeRoutes = require('./routes/rechargeRoutes');
const billRoutes = require('./routes/billRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const aiRoutes = require('./routes/aiRoutes');
const analyticsRoutes = require('./routes/analyticsRoutes');
const merchantRoutes = require('./routes/merchantRoutes');
const supportRoutes = require('./routes/supportRoutes');
const adminRoutes = require('./routes/adminRoutes');

const app = express();

app.set('trust proxy', 1);

// Module 1 & 5: Built-in and custom Express middleware
app.use(securityHeaders);
app.use(
  cors({
    origin: (origin, callback) => {
      if (env.isCorsOriginAllowed(origin)) {
        return callback(null, true);
      }
      return callback(new ApiError(403, `CORS origin denied: ${origin}`, 'CORS_ORIGIN_DENIED'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-CSRF-Token'],
  })
);
app.use(express.json({ limit: '6mb' }));
app.use(express.urlencoded({ extended: true, limit: '6mb' }));
app.use(cookieParser());
app.use(sanitizeRequest);

// Lightweight gzip compression for JSON payloads > 1KB
app.use((req, res, next) => {
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (!acceptEncoding.includes('gzip')) return next();

  const originalJson = res.json.bind(res);
  res.json = (data) => {
    if (res.headersSent) return originalJson(data);
    try {
      const jsonStr = JSON.stringify(data);
      if (Buffer.byteLength(jsonStr) > 1024) {
        const compressed = zlib.gzipSync(jsonStr);
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.send(compressed);
      }
    } catch {
      // Fallback to uncompressed JSON on serialization edge cases
    }
    return originalJson(data);
  };
  next();
});

// Module 6: Sync upload folder initialization + static file serving
const uploadsRoot = ensureDirSync(path.resolve(process.cwd(), env.uploadDir || 'uploads'));
app.use('/uploads', express.static(uploadsRoot));
app.use('/api', apiRateLimiter);

app.get('/', (_req, res) => {
  res.status(200).json({
    success: true,
    service: 'SmartPay API',
    health: '/api/health',
  });
});

app.get('/favicon.ico', (_req, res) => res.status(204).end());

app.get('/api/health', async (_req, res) => {
  const dbReady = mongoose.connection.readyState === 1;
  const nativePing = dbReady ? await pingNativeMongo().catch(() => ({ connected: false })) : { connected: false };
  let sqliteReady = false;
  try {
    getSqliteDb().prepare('SELECT 1 AS ok').get();
    sqliteReady = true;
  } catch {
    sqliteReady = false;
  }

  res.status(dbReady ? 200 : 503).json({
    success: dbReady,
    service: 'SmartPay API',
    environment: env.nodeEnv,
    database: dbReady ? 'connected' : 'disconnected',
    nativeMongoPing: nativePing.connected,
    sqlite: sqliteReady ? 'connected' : 'disconnected',
    simulatedDisclaimer:
      'SmartPay operates with simulated balances, transfers, recharges, and billers for educational/portfolio purposes.',
    timestamp: new Date().toISOString(),
  });
});

// Module 1 & 3: Modular Express routing
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/bank-balance', bankBalanceRoutes);
app.use('/api/payments', paymentIntentRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/subscriptions', subscriptionRoutes);
app.use('/api/fraud', fraudRoutes);
app.use('/api/qr', qrRoutes);
app.use('/api/recharges', rechargeRoutes);
app.use('/api/bills', billRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/merchant', merchantRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/admin', adminRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
