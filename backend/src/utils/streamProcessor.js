const fs = require('fs');
const path = require('path');
const { Readable, Writable, Duplex, Transform } = require('stream');
const { pipeline } = require('stream/promises');

/**
 * Module 7: Streams & Data Processing
 * Implements Readable, Writable, Duplex, and Transform streams alongside
 * fs file streams, Buffer chunk processing, stream piping, and stream error handling.
 */

function createRecordsReadable(records = []) {
  let index = 0;
  return new Readable({
    objectMode: true,
    read() {
      if (index < records.length) {
        this.push(records[index]);
        index += 1;
      } else {
        this.push(null);
      }
    },
  });
}

function escapeCsvCell(value) {
  const text = String(value === undefined || value === null ? '' : value);
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

class TransactionCsvTransform extends Transform {
  constructor() {
    super({ writableObjectMode: true });
    this.sentHeader = false;
  }

  _transform(txn, _encoding, callback) {
    try {
      const parts = [];
      if (!this.sentHeader) {
        parts.push(
          Buffer.from('ReferenceId,Date,Direction,Type,Category,AmountINR,Status,Recipient,Description\n', 'utf8')
        );
        this.sentHeader = true;
      }
      const row = [
        txn.referenceId,
        txn.createdAt ? new Date(txn.createdAt).toISOString() : '',
        txn.direction,
        txn.type,
        txn.category,
        Number(txn.amount || 0).toFixed(2),
        txn.status,
        txn.recipientName || txn.recipientIdentifier || 'N/A',
        txn.description || '',
      ]
        .map(escapeCsvCell)
        .join(',');

      parts.push(Buffer.from(`${row}\n`, 'utf8'));
      callback(null, Buffer.concat(parts));
    } catch (err) {
      callback(err);
    }
  }

  _flush(callback) {
    if (!this.sentHeader) {
      this.push(
        Buffer.from('ReferenceId,Date,Direction,Type,Category,AmountINR,Status,Recipient,Description\n', 'utf8')
      );
      this.sentHeader = true;
    }
    callback();
  }
}

class ByteCounterDuplex extends Duplex {
  constructor() {
    super();
    this.bytesProcessed = 0;
  }

  _write(chunk, encoding, callback) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding);
    this.bytesProcessed += buf.length;
    this.push(buf);
    callback();
  }

  _final(callback) {
    this.push(null);
    callback();
  }

  _read() {}
}

function createFileWritableStream(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  return fs.createWriteStream(filePath, { flags: 'a', encoding: 'utf8' });
}

function createCollectWritableStream(onFinish) {
  const chunks = [];
  const writable = new Writable({
    write(chunk, encoding, callback) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      callback();
    },
    final(callback) {
      if (typeof onFinish === 'function') {
        onFinish(Buffer.concat(chunks));
      }
      callback();
    },
  });
  writable.getBuffer = () => Buffer.concat(chunks);
  return writable;
}

async function pipeTransactionsCsvToStream(records, destinationStream) {
  const readable = createRecordsReadable(records);
  const csvTransform = new TransactionCsvTransform();
  const byteCounter = new ByteCounterDuplex();

  await pipeline(readable, csvTransform, byteCounter, destinationStream);
  return { bytesProcessed: byteCounter.bytesProcessed };
}

async function pipeBufferToStream(buffer, destinationStream) {
  const readable = Readable.from([buffer]);
  const counter = new ByteCounterDuplex();
  await pipeline(readable, counter, destinationStream);
  return { bytesProcessed: counter.bytesProcessed };
}

module.exports = {
  createRecordsReadable,
  TransactionCsvTransform,
  ByteCounterDuplex,
  createFileWritableStream,
  createCollectWritableStream,
  pipeTransactionsCsvToStream,
  pipeBufferToStream,
};
