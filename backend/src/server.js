const http = require('http');
const env = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const { logger } = require('./config/logger');
const { initSocketServer } = require('./sockets/socketManager');
const { startScheduler, stopScheduler } = require('./jobs/backgroundScheduler');
const { seedDatabase } = require('./seeds/seedData');
const app = require('./app');

let server;

async function startServer() {
  try {
    await connectDB();

    if (env.useMemoryDb || env.autoSeedIfEmpty) {
      const seedRes = await seedDatabase({ force: false });
      logger.info('Database auto-seed check', seedRes);
    }

    server = http.createServer(app);
    initSocketServer(server);
    startScheduler();

    server.listen(env.port, '0.0.0.0', () => {
      logger.info(`SmartPay backend listening on port ${env.port} (${env.nodeEnv})`);
    });
  } catch (err) {
    logger.error('Failed to start SmartPay server', { error: err.message });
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
