const http = require('http');
const env = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const { initSqliteDatabase, closeSqliteDatabase, syncUserAndWalletToSqlite } = require('./config/sqliteDb');
const { logger } = require('./config/logger');
const { initSocketServer } = require('./sockets/socketManager');
const { seedDatabase } = require('./seeds/seedData');
const User = require('./models/User');
const Wallet = require('./models/Wallet');
const { LinkedBankAccount } = require('./models/OnboardingAndBank');
const app = require('./app');

/**
 * Module 1: Node.js HTTP Server Setup & Modular Express Bootstrap
 * Initializes MongoDB (Module 8), SQLite (Module 2), and HTTP Server (Module 1).
 */
let server;

async function syncExistingUsersToLocalStores() {
  try {
    const users = await User.find({ status: { $ne: 'DELETED' } }).select('fullName email mobile smartPayId role');
    for (const u of users) {
      const wallet = await Wallet.findOne({ userId: u._id });
      const balance = wallet ? Number(wallet.balance) : 1000;

      syncUserAndWalletToSqlite({
        mongoId: u._id,
        fullName: u.fullName,
        email: u.email,
        mobile: u.mobile,
        smartPayId: u.smartPayId,
        role: u.role,
        balance,
        currency: wallet?.currency || 'INR',
      });

      if (!/@smartpay\.demo$/i.test(String(u.email || ''))) {
        const bank = await LinkedBankAccount.findOne({ userId: u._id, isPrimary: true });
        if (bank && !bank.syncWithWallet) {
          await LinkedBankAccount.updateOne(
            { _id: bank._id },
            { $set: { simulatedBankBalance: balance, syncWithWallet: true } }
          );
        }
      }
    }
  } catch (err) {
    logger.warn('Startup local sync skipped', { error: err.message });
  }
}

async function startServer() {
  try {
    if (env.nodeEnv === 'production' && !process.env.CORS_ORIGIN) {
      logger.warn(
        'CORS_ORIGIN environment variable is not set in production; requests from deployed frontend origins will be denied.'
      );
    }

    try {
      initSqliteDatabase();
    } catch (sqliteErr) {
      logger.warn('SQLite initialization skipped on this runtime', { error: sqliteErr.message });
    }
    await connectDB();

    if (env.useMemoryDb || env.autoSeedIfEmpty) {
      const seedRes = await seedDatabase({ force: false });
      logger.info('Database auto-seed check', seedRes);
    }

    await syncExistingUsersToLocalStores();

    server = http.createServer(app);
    initSocketServer(server);

    server.listen(env.port, '0.0.0.0', () => {
      logger.info(`SmartPay backend listening on port ${env.port} (${env.nodeEnv})`);
    });
  } catch (err) {
    logger.error('Failed to start SmartPay server', {
      error: err.message,
      hint: 'Verify MONGODB_URI, SQLITE_DB_PATH, JWT secrets, and PORT configuration.',
    });
    process.exit(1);
  }
}

async function shutdown(signal) {
  logger.info(`Received ${signal}. Gracefully shutting down SmartPay server...`);
  if (server) {
    server.close(async () => {
      closeSqliteDatabase();
      await disconnectDB();
      logger.info('SmartPay server closed cleanly.');
      process.exit(0);
    });
  } else {
    closeSqliteDatabase();
    await disconnectDB();
    process.exit(0);
  }
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

startServer();
