const path = require('path');
const env = require('../config/env');
const { logger } = require('../config/logger');
const { appendTextFileAsync } = require('../utils/fileStorage');

/**
 * Simulated Email Dispatch Helper (No external SMTP library required)
 * Records simulated notifications safely in app logs / local dev log file.
 */
async function sendEmail({ to, subject, text }) {
  const maskedRecipient = to ? `${String(to).slice(0, 3)}***` : 'unknown';

  if (env.nodeEnv !== 'test') {
    const outboxPath = path.resolve(process.cwd(), 'logs', 'simulated-emails.log');
    await appendTextFileAsync(
      outboxPath,
      JSON.stringify({ timestamp: new Date().toISOString(), to: maskedRecipient, subject, preview: String(text || '').slice(0, 120) })
    ).catch(() => {});
  }

  logger.info('Simulated email logged locally', {
    to: maskedRecipient,
    subject,
  });

  return { simulated: true, delivered: true };
}

module.exports = { sendEmail };
