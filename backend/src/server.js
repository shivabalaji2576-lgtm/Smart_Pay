const http = require('http');
const env = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const { logger } = require('./config/logger');
const { initSocketServer } = require('./sockets/socketManager');
const { startScheduler, stopScheduler } = require('./jobs/backgroundScheduler');
const { seedDatabase } = require('./seeds/seedData');
const User = require('./models/User');
const Wallet = require('./models/Wallet');
const { LinkedBankAccount } = require('./models/OnboardingAndBank');
const app = require('./app');

let server;

async function syncExistingNonDemoPrimaryBanks() {
  try {
    const customUsers = await User.find({
      email: { $not: /@smartpay\.demo$/i },
    }).select('_id');

    for (const u of customUsers) {
      const bank = await LinkedBankAccount.findOne({ userId: u._id, isPrimary: true });
      if (bank && !bank.syncWithWallet) {
        const wallet = await Wallet.findOne({ userId: u._id });
        const targetBal = wallet ? Number(wallet.balance) : 1000;
        await LinkedBankAccount.updateOne(
          { _id: bank._id },
          { $set: { simulatedBankBalance: targetBal, syncWithWallet: true } }
        );
      }
    }
  } catch (err) {
    logger.warn('Non-demo primary bank sync check skipped', { error: err.message });
  }
}

async function startServer() {
  try {
    if (env.nodeEnv === 'production' && !process.env.CORS_ORIGIN) {
      logger.warn(
        'CORS_ORIGIN environment variable is not set in production; requests from deployed frontend origins will be denied.'
      );
    }

    await connectDB();

    if (env.useMemoryDb || env.autoSeedIfEmpty) {
      const seedRes = await seedDatabase({ force: false });
      logger.info('Database auto-seed check', seedRes);
    }

    await syncExistingNonDemoPrimaryBanks();

    server = http.createServer(app);
    initSocketServer(server);
    startScheduler();

    server.listen(env.port, '0.0.0.0', () => {
      logger.info(`SmartPay backend listening on port ${env.port} (${env.nodeEnv})`);
    });
  } catch (err) {
    logger.error('Failed to start SmartPay server', {
      error: err.message,
      hint: 'Verify MONGODB_URI (and MongoDB Atlas IP Access List 0.0.0.0/0), JWT secrets, and PORT configuration.',
    });
    process.exit(1);
  }
}

async function shutdown(signal) {
  logger.info(`Received ${signal}. Gracefully shutting down SmartPay server...`);
  stopScheduler();
  if (server) {
    server.close(async () => {
      await disconnectDB();
      logger.info('SmartPay server closed cleanly.');
      process.exit(0);
    });
  } else {
    await disconnectDB();
    process.exit(0);
  }
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

startServer();
