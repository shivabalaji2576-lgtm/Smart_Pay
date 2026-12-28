const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const env = require('./env');
const { logger } = require('./logger');

/**
 * Module 8: MongoDB & Node.js Integration
 * Supports Mongoose ODM alongside direct Native MongoDB Driver database access.
 */
let memoryServer = null;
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
        'USE_MEMORY_DB=true requires mongodb-memory-server. Set USE_MEMORY_DB=false and configure MONGODB_URI.'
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
    maxPoolSize: 20,
    minPoolSize: 2,
    maxIdleTimeMS: 30000,
    connectTimeoutMS: 10000,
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
}

function getNativeDatabase() {
  if (mongoose.connection.readyState !== 1) return null;
  return mongoose.connection.getClient().db();
}

async function pingNativeMongo() {
  const nativeDb = getNativeDatabase();
  if (!nativeDb) return { connected: false };
  const result = await nativeDb.command({ ping: 1 });
  return { connected: result.ok === 1, dbName: nativeDb.databaseName };
}

function isTransactionsSupported() {
  return transactionsSupported;
}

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
  getNativeDatabase,
  pingNativeMongo,
  isTransactionsSupported,
  withOptionalTransaction,
  detectReplicaSetSupport,
};
