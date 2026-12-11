const { AuditLog } = require('../models/SupportAndGovernance');
const { recordSqlAuditLog } = require('../config/sqliteDb');
const { redactSensitive, logger } = require('../config/logger');

async function logAudit({
  actorId = null,
  actorRole = 'SYSTEM',
  action,
  targetType = '',
  targetId = '',
  ipAddress = '',
  status = 'SUCCESS',
  metadata = {},
}) {
  try {
    await AuditLog.create({
      actorId,
      actorRole,
      action,
      targetType,
      targetId: targetId ? String(targetId) : '',
      ipAddress,
      status,
      metadata: redactSensitive(metadata),
    });

    recordSqlAuditLog({
      actorMongoId: actorId,
      actorRole,
      action,
      targetType,
      targetId: targetId ? String(targetId) : '',
      status,
    });
  } catch (err) {
    logger.error('Failed to write audit log', { action, error: err.message });
  }
}

module.exports = { logAudit };
