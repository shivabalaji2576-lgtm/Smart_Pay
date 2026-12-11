const fs = require('fs');
const path = require('path');
const env = require('./env');

/**
 * Module 2: SQLite & Relational Database Operations
 * Provides relational tables with Primary Keys, Foreign Keys, CHECK/UNIQUE constraints,
 * parameterized SQL queries, JOIN queries, and full CRUD helpers using Node's built-in node:sqlite.
 */
let sqliteDb = null;

function loadSqliteModule() {
  try {
    return require('node:sqlite');
  } catch {
    return null;
  }
}

function resolveDbLocation() {
  if (env.nodeEnv === 'test' && !process.env.SQLITE_TEST_FILE) {
    return ':memory:';
  }
  const configured = env.sqliteDbPath || path.resolve(__dirname, '../../.smartpay-data/smartpay.sqlite');
  const dir = path.dirname(configured);
  fs.mkdirSync(dir, { recursive: true });
  return configured;
}

function initSqliteDatabase(customPath = null) {
  if (sqliteDb) {
    return sqliteDb;
  }

  const sqliteMod = loadSqliteModule();
  if (!sqliteMod || !sqliteMod.DatabaseSync) {
    throw new Error('Built-in node:sqlite requires Node.js v22.5.0 or newer.');
  }

  const dbLocation = customPath || resolveDbLocation();
  sqliteDb = new sqliteMod.DatabaseSync(dbLocation);

  sqliteDb.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS sql_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mongo_id TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL,
      mobile TEXT DEFAULT '',
      smart_pay_id TEXT UNIQUE NOT NULL,
      role TEXT NOT NULL DEFAULT 'CUSTOMER',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sql_wallets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE NOT NULL,
      balance REAL NOT NULL DEFAULT 0 CHECK (balance >= 0),
      currency TEXT NOT NULL DEFAULT 'INR',
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES sql_users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sql_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reference_id TEXT UNIQUE NOT NULL,
      user_id INTEGER NOT NULL,
      amount REAL NOT NULL CHECK (amount > 0),
      direction TEXT NOT NULL CHECK (direction IN ('DEBIT', 'CREDIT')),
      category TEXT NOT NULL,
      status TEXT NOT NULL,
      recipient_name TEXT DEFAULT '',
      description TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES sql_users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sql_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id INTEGER,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT DEFAULT '',
      target_id TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'SUCCESS',
      created_at TEXT NOT NULL,
      FOREIGN KEY (actor_user_id) REFERENCES sql_users(id) ON DELETE SET NULL
    );
  `);

  return sqliteDb;
}

function getSqliteDb() {
  return sqliteDb || initSqliteDatabase();
}

function closeSqliteDatabase() {
  if (sqliteDb) {
    sqliteDb.close();
    sqliteDb = null;
  }
}

function syncUserAndWalletToSqlite({
  mongoId,
  fullName,
  email,
  mobile = '',
  smartPayId,
  role = 'CUSTOMER',
  balance = 0,
  currency = 'INR',
}) {
  if (!mongoId || !smartPayId) return null;
  try {
    const db = getSqliteDb();
    const nowIso = new Date().toISOString();
    const cleanMongoId = String(mongoId);
    const cleanSmartPayId = String(smartPayId).toLowerCase();

    // Remove any stale row holding the same smart_pay_id for a previous Mongo _id (e.g. after force re-seed)
    db.prepare('DELETE FROM sql_users WHERE smart_pay_id = ? AND mongo_id != ?').run(
      cleanSmartPayId,
      cleanMongoId
    );

    db.prepare(
      `INSERT INTO sql_users (mongo_id, full_name, email, mobile, smart_pay_id, role, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(mongo_id) DO UPDATE SET
         full_name = excluded.full_name,
         email = excluded.email,
         mobile = excluded.mobile,
         smart_pay_id = excluded.smart_pay_id,
         role = excluded.role`
    ).run(
      cleanMongoId,
      String(fullName || 'SmartPay User'),
      String(email || '').toLowerCase(),
      String(mobile || ''),
      cleanSmartPayId,
      String(role || 'CUSTOMER'),
      nowIso
    );

    const userRow = db.prepare('SELECT id FROM sql_users WHERE mongo_id = ?').get(cleanMongoId);
    if (!userRow) return null;

    db.prepare(
      `INSERT INTO sql_wallets (user_id, balance, currency, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         balance = excluded.balance,
         currency = excluded.currency,
         updated_at = excluded.updated_at`
    ).run(userRow.id, Math.max(0, Number(balance) || 0), String(currency || 'INR'), nowIso);

    return { sqlUserId: userRow.id };
  } catch {
    return null;
  }
}

function recordSqlTransaction({
  referenceId,
  userMongoId,
  amount,
  direction,
  category = 'TRANSFER',
  status = 'SUCCESS',
  recipientName = '',
  description = '',
  createdAt = null,
}) {
  if (!referenceId || !userMongoId) return null;
  const cleanAmount = Number(amount);
  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) return null;

  try {
    const db = getSqliteDb();
    const userRow = db.prepare('SELECT id FROM sql_users WHERE mongo_id = ?').get(String(userMongoId));
    if (!userRow) return null;

    db.prepare(
      `INSERT OR IGNORE INTO sql_transactions
       (reference_id, user_id, amount, direction, category, status, recipient_name, description, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      String(referenceId),
      userRow.id,
      cleanAmount,
      direction === 'CREDIT' ? 'CREDIT' : 'DEBIT',
      String(category || 'TRANSFER'),
      String(status || 'SUCCESS'),
      String(recipientName || ''),
      String(description || ''),
      createdAt ? new Date(createdAt).toISOString() : new Date().toISOString()
    );

    return { referenceId };
  } catch {
    return null;
  }
}

function recordSqlAuditLog({
  actorMongoId = null,
  actorRole = 'SYSTEM',
  action,
  targetType = '',
  targetId = '',
  status = 'SUCCESS',
}) {
  if (!action) return null;
  try {
    const db = getSqliteDb();
    let actorSqlId = null;
    if (actorMongoId) {
      const userRow = db.prepare('SELECT id FROM sql_users WHERE mongo_id = ?').get(String(actorMongoId));
      actorSqlId = userRow ? userRow.id : null;
    }

    const info = db.prepare(
      `INSERT INTO sql_audit_logs (actor_user_id, actor_role, action, target_type, target_id, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      actorSqlId,
      String(actorRole || 'SYSTEM'),
      String(action),
      String(targetType || ''),
      String(targetId || ''),
      String(status || 'SUCCESS'),
      new Date().toISOString()
    );

    return { id: Number(info.lastInsertRowid) };
  } catch {
    return null;
  }
}

function getJoinedUserWalletSummary(userMongoId) {
  const db = getSqliteDb();
  const row = db
    .prepare(
      `SELECT u.id AS sqlUserId, u.mongo_id AS mongoId, u.full_name AS fullName,
              u.email, u.smart_pay_id AS smartPayId, u.role,
              w.balance, w.currency, w.updated_at AS walletUpdatedAt
       FROM sql_users u
       LEFT JOIN sql_wallets w ON w.user_id = u.id
       WHERE u.mongo_id = ?`
    )
    .get(String(userMongoId));

  return row ? { ...row } : null;
}

function getJoinedUserTransactions(userMongoId, { category = '', search = '', sortDir = 'DESC', limit = 25 } = {}) {
  const db = getSqliteDb();
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
  const orderDirection = String(sortDir).toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  const conditions = ['u.mongo_id = ?'];
  const params = [String(userMongoId)];

  if (category) {
    conditions.push('t.category = ?');
    params.push(String(category));
  }
  if (search) {
    const pattern = `%${String(search).trim()}%`;
    conditions.push('(t.reference_id LIKE ? COLLATE NOCASE OR t.recipient_name LIKE ? COLLATE NOCASE OR t.description LIKE ? COLLATE NOCASE)');
    params.push(pattern, pattern, pattern);
  }

  params.push(safeLimit);

  const sql = `
    SELECT t.id, t.reference_id AS referenceId, t.amount, t.direction, t.category,
           t.status, t.recipient_name AS recipientName, t.description, t.created_at AS createdAt,
           u.full_name AS accountHolder, u.smart_pay_id AS smartPayId
    FROM sql_transactions t
    INNER JOIN sql_users u ON u.id = t.user_id
    WHERE ${conditions.join(' AND ')}
    ORDER BY t.created_at ${orderDirection}, t.id ${orderDirection}
    LIMIT ?
  `;

  return db.prepare(sql).all(...params).map((r) => ({ ...r }));
}

function getSqlAuditLogs({ action = '', limit = 50 } = {}) {
  const db = getSqliteDb();
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
  const params = [];
  let whereSql = '';

  if (action) {
    whereSql = 'WHERE a.action LIKE ? COLLATE NOCASE';
    params.push(`%${String(action).trim()}%`);
  }
  params.push(safeLimit);

  const rows = db
    .prepare(
      `SELECT a.id, a.actor_role AS actorRole, a.action, a.target_type AS targetType,
              a.target_id AS targetId, a.status, a.created_at AS createdAt,
              u.full_name AS actorName, u.smart_pay_id AS actorSmartPayId
       FROM sql_audit_logs a
       LEFT JOIN sql_users u ON u.id = a.actor_user_id
       ${whereSql}
       ORDER BY a.id DESC
       LIMIT ?`
    )
    .all(...params);

  return rows.map((r) => ({ ...r }));
}

function deleteSqlAuditLogById(logId) {
  const db = getSqliteDb();
  const result = db.prepare('DELETE FROM sql_audit_logs WHERE id = ?').run(Number(logId));
  return result.changes > 0;
}

module.exports = {
  initSqliteDatabase,
  getSqliteDb,
  closeSqliteDatabase,
  syncUserAndWalletToSqlite,
  recordSqlTransaction,
  recordSqlAuditLog,
  getJoinedUserWalletSummary,
  getJoinedUserTransactions,
  getSqlAuditLogs,
  deleteSqlAuditLogById,
};
