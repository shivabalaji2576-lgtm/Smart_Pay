const nodemailer = require('nodemailer');
const env = require('../config/env');
const { logger } = require('../config/logger');

let transporter = null;

function getTransporter() {
  if (transporter) return transporter;
  if (env.smtpHost && env.smtpUser) {
    transporter = nodemailer.createTransport({
      host: env.smtpHost,
      port: env.smtpPort,
      secure: env.smtpSecure,
      auth: {
        user: env.smtpUser,
        pass: env.smtpPass,
      },
    });
  }
  return transporter;
}

async function sendEmail({ to, subject, text, html }) {
  const mailer = getTransporter();
  if (!mailer) {
    // Development / simulated mode: do not expose secrets/OTPs in logs
    logger.info('Simulated email dispatched (no SMTP configured)', {
      to: to ? `${to.slice(0, 3)}***` : 'unknown',
      subject,
    });
    return { simulated: true, delivered: true };
  }

  const info = await mailer.sendMail({
    from: env.emailFrom,
    to,
    subject,
    text,
    html,
  });
  return { simulated: false, delivered: true, messageId: info.messageId };
}

module.exports = { sendEmail };
