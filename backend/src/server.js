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
    const [users, wallets, primaryBanks] = await Promise.all([
      User.find({ status: { $ne: 'DELETED' } })
        .select('fullName email mobile smartPayId role')
        .lean(),
      Wallet.find({}).select('userId balance currency').lean(),
      LinkedBankAccount.find({ isPrimary: true })
        .select('_id userId syncWithWallet')
        .lean(),
    ]);

    const walletByUser = new Map(wallets.map((w) => [String(w.userId), w]));
    const bankByUser = new Map(primaryBanks.map((b) => [String(b.userId), b]));
    const bankBulkOps = [];

    for (const u of users) {
      const uid = String(u._id);
      const wallet = walletByUser.get(uid);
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
        const bank = bankByUser.get(uid);
        if (bank && !bank.syncWithWallet) {
          bankBulkOps.push({
            updateOne: {
              filter: { _id: bank._id },
              update: { $set: { simulatedBankBalance: balance, syncWithWallet: true } },
            },
          });
        }
      }
    }

    if (bankBulkOps.length > 0) {
      await LinkedBankAccount.bulkWrite(bankBulkOps, { ordered: false });
    }
  } catch (err) {
    logger.warn('Startup local sync skipped', { error: err.message });
  }
}

async function runPostStartupMaintenance() {
  try {
    if (env.useMemoryDb || env.autoSeedIfEmpty) {
      const userCount = await User.estimatedDocumentCount();
      if (userCount === 0) {
        const seedRes = await seedDatabase({ force: false });
        logger.info('Database auto-seed check', seedRes);
      }
    }
    await syncExistingUsersToLocalStores();
  } catch (err) {
    logger.warn('Post-startup maintenance warning', { error: err.message });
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

    server = http.createServer(app);
    initSocketServer(server);

    server.listen(env.port, '0.0.0.0', () => {
      logger.info(`SmartPay backend listening on port ${env.port} (${env.nodeEnv})`);
      // Run seed check & SQLite/bank sync asynchronously so health checks & API requests are never blocked on boot
      setImmediate(() => {
        runPostStartupMaintenance().catch(() => {});
      });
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
