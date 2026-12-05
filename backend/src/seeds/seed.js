const { connectDB, disconnectDB } = require('../config/db');
const { seedDatabase } = require('./seedData');
const { logger } = require('../config/logger');

async function runSeed() {
  try {
    await connectDB();
    const result = await seedDatabase({ force: false });
    logger.info('Seed completed', result);
    console.log(JSON.stringify(result, null, 2));
    await disconnectDB();
    process.exit(0);
  } catch (err) {
    logger.error('Seed failed', { error: err.message });
    console.error(err);
    process.exit(1);
  }
}

runSeed();
