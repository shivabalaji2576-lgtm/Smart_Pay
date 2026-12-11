const { logger } = require('../config/logger');

/**
 * Simulated SMS / OTP Helper (No third-party SMS gateway APIs)
 * Educational prototype returns simulated OTP directly in non-live mode.
 */
async function sendSms({ to, message }) {
  logger.debug('Simulated SMS OTP prepared', {
    toMasked: to ? `***${String(to).slice(-4)}` : 'unknown',
    length: message ? message.length : 0,
  });
  return {
    configured: false,
    delivered: false,
    simulated: true,
    reason: 'Simulated local OTP mode active',
  };
}

module.exports = { sendSms };
