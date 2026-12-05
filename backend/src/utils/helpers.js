const crypto = require('crypto');

function generateReference(prefix = 'TXN') {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `${prefix}-${ts}-${rand}`;
}

function generateSmartPayId(fullName, mobile) {
  const cleanName = String(fullName || 'user')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 10) || 'user';
  const suffix = String(mobile || crypto.randomInt(1000, 9999)).slice(-4);
  return `${cleanName}${suffix}@smartpay`;
}

function generateOtp() {
  return String(crypto.randomInt(100000, 999999));
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function parsePagination(query = {}) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
  const skip = (page - 1) * limit;
  return { page, limit, skip };
}

function formatMoney(paiseOrRupees) {
  return Math.round(Number(paiseOrRupees) * 100) / 100;
}

module.exports = {
  generateReference,
  generateSmartPayId,
  generateOtp,
  hashToken,
  parsePagination,
  formatMoney,
};
