const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { detectReplicaSetSupport } = require('../src/config/db');
const { initSqliteDatabase, closeSqliteDatabase } = require('../src/config/sqliteDb');
const { seedDatabase } = require('../src/seeds/seedData');

let replSet;

async function setupTestDb() {
  process.env.NODE_ENV = 'test';
  initSqliteDatabase();
  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  await mongoose.connect(replSet.getUri('smartpay_test'));
  await detectReplicaSetSupport();
  await seedDatabase({ force: true });
}

async function teardownTestDb() {
  closeSqliteDatabase();
  await mongoose.disconnect();
  if (replSet) {
    await replSet.stop();
  }
}

module.exports = { setupTestDb, teardownTestDb };
