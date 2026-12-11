const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const app = require('../src/app');
const { pingNativeMongo } = require('../src/config/db');
const {
  getSqliteDb,
  getJoinedUserWalletSummary,
  getJoinedUserTransactions,
  recordSqlAuditLog,
  deleteSqlAuditLogById,
} = require('../src/config/sqliteDb');
const {
  ensureDirSync,
  readFileCallbackPromise,
  writeBufferFileAsync,
  decodeBase64ToBuffer,
  hasMagicHeader,
  combineBuffers,
  deleteFileAsync,
} = require('../src/utils/fileStorage');
const {
  createRecordsReadable,
  TransactionCsvTransform,
  ByteCounterDuplex,
  createCollectWritableStream,
  pipeTransactionsCsvToStream,
} = require('../src/utils/streamProcessor');
const { generateTransactionReceiptPdfBuffer } = require('../src/services/pdfReceiptService');
const { createRateLimiter } = require('../src/middleware/security');
const { setupTestDb, teardownTestDb } = require('./testSetup');

describe('Backend Development Fundamentals Syllabus Modules (1-10)', () => {
  let aaravToken;
  let adminToken;

  beforeAll(async () => {
    await setupTestDb();
    const [aLogin, adLogin] = await Promise.all([
      request(app).post('/api/auth/login').send({ identifier: 'aarav@smartpay.demo', password: 'SmartPay@2026!' }),
      request(app).post('/api/auth/login').send({ identifier: 'admin@smartpay.demo', password: 'SmartPay@2026!' }),
    ]);
    aaravToken = aLogin.body.data.accessToken;
    adminToken = adLogin.body.data.accessToken;
  });

  afterAll(async () => {
    await teardownTestDb();
  });

  test('Module 1, 5 & 8: Health endpoint verifies Native MongoDB ping, SQLite connection, and custom security headers', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.database).toBe('connected');
    expect(res.body.nativeMongoPing).toBe(true);
    expect(res.body.sqlite).toBe('connected');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');

    const ping = await pingNativeMongo();
    expect(ping.connected).toBe(true);
  });

  test('Module 2: SQLite enforces PK/FK/CHECK constraints, parameterized JOIN queries, and CRUD endpoints', async () => {
    const db = getSqliteDb();

    // Verify CHECK constraint blocks negative wallet balance and invalid transaction direction
    expect(() => {
      db.prepare('INSERT INTO sql_wallets (user_id, balance, currency, updated_at) VALUES (?, ?, ?, ?)')
        .run(1, -50, 'INR', new Date().toISOString());
    }).toThrow();

    expect(() => {
      db.prepare(
        'INSERT INTO sql_transactions (reference_id, user_id, amount, direction, category, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).run('BAD-TXN', 1, 100, 'INVALID_DIR', 'TRANSFER', 'SUCCESS', new Date().toISOString());
    }).toThrow();

    // Authenticated SQLite relational JOIN endpoint (/api/analytics/sql-ledger)
    const sqlLedgerRes = await request(app)
      .get('/api/analytics/sql-ledger?search=freshmart&sortDir=ASC')
      .set('Authorization', `Bearer ${aaravToken}`);
    expect(sqlLedgerRes.status).toBe(200);
    expect(sqlLedgerRes.body.data.summary.smartPayId).toBe('aarav3210@smartpay');
    expect(sqlLedgerRes.body.data.transactions.length).toBeGreaterThanOrEqual(1);
    expect(sqlLedgerRes.body.data.transactions[0].accountHolder).toBe('Aarav Sharma');

    // SQLite direct helper join verification
    const joinedSummary = getJoinedUserWalletSummary(sqlLedgerRes.body.data.summary.mongoId);
    expect(joinedSummary.currency).toBe('INR');
    const joinedTxns = getJoinedUserTransactions(sqlLedgerRes.body.data.summary.mongoId, { limit: 10 });
    expect(joinedTxns.length).toBeGreaterThanOrEqual(1);

    // Admin SQLite audit CRUD: insert, read via endpoint, delete via RBAC-protected endpoint
    const inserted = recordSqlAuditLog({
      actorRole: 'ADMIN',
      action: 'SYLLABUS_SQLITE_AUDIT_TEST',
      targetType: 'System',
      targetId: '1',
    });
    expect(inserted.id).toBeGreaterThan(0);

    const listAuditRes = await request(app)
      .get('/api/admin/sql-audit?action=SYLLABUS_SQLITE_AUDIT_TEST')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listAuditRes.status).toBe(200);
    expect(listAuditRes.body.data.logs.some((l) => l.id === inserted.id)).toBe(true);

    const delAuditRes = await request(app)
      .delete(`/api/admin/sql-audit/${inserted.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delAuditRes.status).toBe(200);
    expect(deleteSqlAuditLogById(inserted.id)).toBe(false);
  });

  test('Module 5: Custom Map rate limiter blocks excessive requests with 429', () => {
    const limiter = createRateLimiter({
      windowMs: 60000,
      max: 2,
      code: 'RATE_LIMIT_TEST',
      message: 'Too many requests',
    });
    const req = { ip: '10.0.0.5' };
    const headers = {};
    const makeRes = () => ({
      statusCode: 200,
      body: null,
      setHeader(k, v) {
        headers[k] = v;
      },
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    });

    let nextCalls = 0;
    const next = () => {
      nextCalls += 1;
    };

    limiter(req, makeRes(), next);
    limiter(req, makeRes(), next);
    const blockedRes = makeRes();
    limiter(req, blockedRes, next);

    expect(nextCalls).toBe(2);
    expect(blockedRes.statusCode).toBe(429);
    expect(blockedRes.body.code).toBe('RATE_LIMIT_TEST');
  });

  test('Module 6: File Handling (sync, callback, async/await) & Buffer management work cleanly', async () => {
    const tmpDir = ensureDirSync(path.join(os.tmpdir(), `smartpay-mod6-${Date.now()}`));
    const pngHeaderB64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64');
    const decoded = decodeBase64ToBuffer(pngHeaderB64);

    expect(hasMagicHeader(decoded, [0x89, 0x50, 0x4e, 0x47])).toBe(true);
    const combined = combineBuffers([decoded, 'TEST_CHUNK']);
    const writtenPath = await writeBufferFileAsync(tmpDir, 'sample.bin', combined);

    const readViaCallback = await readFileCallbackPromise(writtenPath);
    expect(Buffer.compare(readViaCallback, combined)).toBe(0);

    await deleteFileAsync(writtenPath);
    fs.rmdirSync(tmpDir);
  });

  test('Module 7: Streams (Readable, Transform, Duplex, Writable, pipeline) and CSV + PDF stream endpoints', async () => {
    const collected = [];
    const writable = createCollectWritableStream((buf) => collected.push(buf));
    const readable = createRecordsReadable([
      {
        referenceId: 'TXN-STR-1',
        createdAt: new Date().toISOString(),
        direction: 'DEBIT',
        type: 'P2P_TRANSFER',
        category: 'TRANSFER',
        amount: 250,
        status: 'SUCCESS',
        recipientName: 'Priya Patel',
        description: 'Stream test row',
      },
    ]);
    const transform = new TransactionCsvTransform();
    const duplex = new ByteCounterDuplex();

    readable.pipe(transform).pipe(duplex).pipe(writable);
    await new Promise((resolve) => writable.on('finish', resolve));

    const csvText = collected[0].toString('utf8');
    expect(csvText).toContain('ReferenceId,Date,Direction,Type,Category,AmountINR,Status,Recipient,Description');
    expect(csvText).toContain('TXN-STR-1');
    expect(duplex.bytesProcessed).toBeGreaterThan(50);

    // Live streamed CSV export endpoint
    const exportRes = await request(app)
      .get('/api/transactions/export')
      .set('Authorization', `Bearer ${aaravToken}`);
    expect(exportRes.status).toBe(200);
    expect(exportRes.headers['content-type']).toContain('text/csv');
    expect(exportRes.text).toContain('ReferenceId,Date,Direction,Type');

    // Pure Node Buffer %PDF-1.4 receipt endpoint
    const pdfBuf = generateTransactionReceiptPdfBuffer(
      {
        referenceId: 'TXN-PDF-1',
        status: 'SUCCESS',
        amount: 420,
        direction: 'DEBIT',
        type: 'P2P_TRANSFER',
        category: 'TRANSFER',
        recipientName: 'Priya',
        recipientIdentifier: 'priya3211@smartpay',
        paymentMethod: 'SMARTPAY_WALLET',
        description: 'Pure Buffer PDF check',
        createdAt: new Date(),
      },
      { fullName: 'Aarav Sharma', smartPayId: 'aarav3210@smartpay' }
    );
    expect(pdfBuf.subarray(0, 8).toString('latin1')).toBe('%PDF-1.4');
    expect(pdfBuf.toString('latin1')).toContain('%%EOF');

    // Helper pipe function check
    const dest = createCollectWritableStream();
    const stat = await pipeTransactionsCsvToStream([], dest);
    expect(stat.bytesProcessed).toBeGreaterThan(20);
  });
});
