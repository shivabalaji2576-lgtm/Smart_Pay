const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const env = require('./env');
const { logger } = require('./logger');

let memoryServer = null;
let memoryReplSet = null;
let transactionsSupported = false;

async function detectReplicaSetSupport() {
  try {
    const admin = mongoose.connection.db.admin();
    const status = await admin.command({ hello: 1 }).catch(() => admin.command({ isMaster: 1 }));
    transactionsSupported = Boolean(status && (status.setName || status.msg === 'isdbgrid'));
  } catch {
    transactionsSupported = false;
  }
  return transactionsSupported;
}

async function connectDB() {
  let uri = env.mongodbUri;

  if (env.useMemoryDb) {
    let MongoMemoryServer;
    try {
      ({ MongoMemoryServer } = require('mongodb-memory-server'));
    } catch {
      throw new Error(
        'USE_MEMORY_DB=true requires mongodb-memory-server (devDependency). For production deployment on Render, set USE_MEMORY_DB=false and configure MONGODB_URI.'
      );
    }
    const dbPath =
      process.env.SMARTPAY_DB_PATH || path.resolve(__dirname, '../../.smartpay-data/mongo');
    fs.mkdirSync(dbPath, { recursive: true });

    memoryServer = await MongoMemoryServer.create({
      instance: {
        dbPath,
        storageEngine: 'wiredTiger',
        dbName: 'smartpay',
      },
    });
    uri = memoryServer.getUri('smartpay');
    logger.info('Connected using persistent local WiredTiger MongoDB storage', { dbPath });
  }

  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: env.nodeEnv === 'test' ? 10000 : 20000,
  });

  await detectReplicaSetSupport();
  logger.info('MongoDB connected', {
    host: mongoose.connection.host,
    name: mongoose.connection.name,
    transactionsSupported,
  });

  return mongoose.connection;
}

async function disconnectDB() {
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop({ doCleanup: false });
    memoryServer = null;
  }
  if (memoryReplSet) {
    await memoryReplSet.stop({ doCleanup: false });
    memoryReplSet = null;
  }
}

function isTransactionsSupported() {
  return transactionsSupported;
}

/**
 * Executes a financial unit of work inside a MongoDB ACID transaction when supported
 * (replica set / sharded cluster). Falls back cleanly in standalone dev instances
 * while preserving atomic conditional updates.
 */
async function withOptionalTransaction(fn) {
  if (!transactionsSupported) {
    return fn(null);
  }
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

module.exports = {
  connectDB,
  disconnectDB,
  isTransactionsSupported,
  withOptionalTransaction,
  detectReplicaSetSupport,
};
