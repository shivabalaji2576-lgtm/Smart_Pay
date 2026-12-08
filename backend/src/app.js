const express = require('express');
const fs = require('fs');
const path = require('path');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const mongoose = require('mongoose');
const env = require('./config/env');
const ApiError = require('./utils/ApiError');
const {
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
const refundRoutes = require('./routes/refundRoutes');
const disputeRoutes = require('./routes/disputeRoutes');
const merchantRoutes = require('./routes/merchantRoutes');
const supportRoutes = require('./routes/supportRoutes');
const adminRoutes = require('./routes/adminRoutes');
const advertisementRoutes = require('./routes/advertisementRoutes');

const app = express();

app.set('trust proxy', 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);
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
const uploadsRoot = path.resolve(process.cwd(), env.uploadDir || 'uploads');
fs.mkdirSync(uploadsRoot, { recursive: true });
app.use('/uploads', express.static(uploadsRoot));
app.use('/api', apiRateLimiter);

app.get('/', (_req, res) => {
  res.status(200).json({
    success: true,
    service: 'SmartPay API',
    health: '/api/health',
  });
});

app.get('/api/health', (_req, res) => {
  const dbReady = mongoose.connection.readyState === 1;
  res.status(dbReady ? 200 : 503).json({
    success: dbReady,
    service: 'SmartPay API',
    environment: env.nodeEnv,
    database: dbReady ? 'connected' : 'disconnected',
    simulatedDisclaimer:
      'SmartPay operates with simulated balances, transfers, recharges, and billers for educational/portfolio purposes.',
    timestamp: new Date().toISOString(),
  });
});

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
app.use('/api/refunds', refundRoutes);
app.use('/api/disputes', disputeRoutes);
app.use('/api/merchant', merchantRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/ads', advertisementRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
