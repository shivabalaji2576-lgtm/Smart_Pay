const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');

/**
 * Module 6: File Handling & Asynchronous Operations
 * Demonstrates synchronous fs ops, callback-based fs ops, Promise/async-await ops,
 * and explicit Node.js Buffer manipulation with proper async error handling.
 */

function ensureDirSync(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
  return dirPath;
}

function readFileWithCallback(filePath, callback) {
  fs.readFile(filePath, (err, buffer) => {
    if (err) return callback(err, null);
    return callback(null, buffer);
  });
}

function readFileCallbackPromise(filePath) {
  return new Promise((resolve, reject) => {
    readFileWithCallback(filePath, (err, data) => {
      if (err) return reject(err);
      resolve(data);
    });
  });
}

async function writeBufferFileAsync(dirPath, fileName, buffer) {
  await fsp.mkdir(dirPath, { recursive: true });
  const targetPath = path.join(dirPath, fileName);
  await fsp.writeFile(targetPath, buffer);
  return targetPath;
}

async function appendTextFileAsync(filePath, lineText) {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  await fsp.appendFile(filePath, `${lineText}\n`, 'utf8');
}

async function readFileAsync(filePath) {
  return fsp.readFile(filePath);
}

async function deleteFileAsync(filePath) {
  try {
    await fsp.unlink(filePath);
    return true;
  } catch (err) {
    if (err && err.code === 'ENOENT') return false;
    throw err;
  }
}

function decodeBase64ToBuffer(base64Input) {
  const cleaned = String(base64Input || '')
    .replace(/^data:[^;]+;base64,/i, '')
    .trim();
  return Buffer.from(cleaned, 'base64');
}

function hasMagicHeader(buffer, expectedBytes = []) {
  if (!Buffer.isBuffer(buffer) || buffer.length < expectedBytes.length) {
    return false;
  }
  const headerSlice = buffer.subarray(0, expectedBytes.length);
  const expectedBuffer = Buffer.from(expectedBytes);
  return Buffer.compare(headerSlice, expectedBuffer) === 0;
}

function combineBuffers(chunks) {
  return Buffer.concat(chunks.map((chunk) => (Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))));
}

module.exports = {
  ensureDirSync,
  readFileWithCallback,
  readFileCallbackPromise,
  writeBufferFileAsync,
  appendTextFileAsync,
  readFileAsync,
  deleteFileAsync,
  decodeBase64ToBuffer,
  hasMagicHeader,
  combineBuffers,
};
