/**
 * Modules 6 & 7: Buffer Management & Stream-Ready PDF Receipt Generator
 * Builds a valid single-page PDF 1.4 receipt directly using Node.js Buffers (zero external PDF dependencies).
 */

function escapePdfText(value) {
  return String(value || '')
    .replace(/₹/g, 'INR ')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function buildReceiptPdfContentStream(transaction, user) {
  const lines = [];

  // Top dark indigo header band
  lines.push('0.318 0.275 0.898 rg');
  lines.push('0 745 595 97 re f');

  // Header brand text
  lines.push('BT');
  lines.push('/F2 22 Tf');
  lines.push('1 1 1 rg');
  lines.push('50 800 Td');
  lines.push('(SmartPay) Tj');
  lines.push('/F1 10 Tf');
  lines.push('0 -22 Td');
  lines.push('(Simulated Digital Payment Receipt - Educational Prototype) Tj');
  lines.push('ET');

  // Section heading
  lines.push('BT');
  lines.push('/F2 16 Tf');
  lines.push('0.09 0.137 0.235 rg');
  lines.push('50 705 Td');
  lines.push('(Transaction Receipt) Tj');
  lines.push('/F1 10 Tf');
  lines.push('0.44 0.50 0.59 rg');
  lines.push('0 -18 Td');
  lines.push(`(Generated on ${escapePdfText(new Date().toLocaleString('en-IN'))}) Tj`);
  lines.push('ET');

  // Divider line
  lines.push('0.88 0.91 0.94 RG 1 w 50 672 m 545 672 l S');

  const rows = [
    ['Transaction Reference', transaction.referenceId],
    ['Status', transaction.status],
    ['Amount', `INR ${Number(transaction.amount).toFixed(2)}`],
    ['Direction', transaction.direction],
    ['Type', transaction.type],
    ['Category', transaction.category],
    ['Account Holder', `${user.fullName} (${user.smartPayId})`],
    ['Counterparty / Biller', transaction.recipientName || transaction.recipientIdentifier || 'N/A'],
    ['Identifier', transaction.recipientIdentifier || 'N/A'],
    ['Payment Method', transaction.paymentMethod || 'SMARTPAY_WALLET'],
    ['Description', transaction.description || 'N/A'],
    ['Transaction Date', new Date(transaction.createdAt).toLocaleString('en-IN')],
  ];

  let y = 645;
  rows.forEach(([label, val], idx) => {
    if (idx % 2 === 0) {
      lines.push('0.968 0.973 0.988 rg');
      lines.push(`50 ${y - 6} 495 22 re f`);
    }
    lines.push('BT');
    lines.push('/F2 10 Tf 0.40 0.46 0.55 rg');
    lines.push(`58 ${y} Td (${escapePdfText(label)}) Tj`);
    lines.push('ET');

    lines.push('BT');
    lines.push('/F1 10 Tf 0.09 0.137 0.235 rg');
    lines.push(`220 ${y} Td (${escapePdfText(String(val).slice(0, 56))}) Tj`);
    lines.push('ET');
    y -= 26;
  });

  // Footer disclaimer
  lines.push(`0.88 0.91 0.94 RG 1 w 50 ${y - 4} m 545 ${y - 4} l S`);
  lines.push('BT');
  lines.push('/F1 9 Tf 0.44 0.50 0.59 rg');
  lines.push(`50 ${y - 22} Td`);
  lines.push('(Disclaimer: SmartPay is an educational prototype. All balances and transactions are simulated.) Tj');
  lines.push('ET');

  return Buffer.from(lines.join('\n'), 'latin1');
}

function generateTransactionReceiptPdfBuffer(transaction, user) {
  const contentStream = buildReceiptPdfContentStream(transaction, user);

  const objects = [
    Buffer.from('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n', 'latin1'),
    Buffer.from('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n', 'latin1'),
    Buffer.from(
      '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R ' +
        '/Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n',
      'latin1'
    ),
    Buffer.concat([
      Buffer.from(`4 0 obj\n<< /Length ${contentStream.length} >>\nstream\n`, 'latin1'),
      contentStream,
      Buffer.from('\nendstream\nendobj\n', 'latin1'),
    ]),
    Buffer.from('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n', 'latin1'),
    Buffer.from('6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n', 'latin1'),
  ];

  const header = Buffer.from('%PDF-1.4\n', 'latin1');
  const offsets = [0];
  let cursor = header.length;

  for (const obj of objects) {
    offsets.push(cursor);
    cursor += obj.length;
  }

  const xrefLines = [
    `xref\n0 ${objects.length + 1}\n`,
    '0000000000 65535 f \n',
    ...offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`),
  ];

  const trailer = Buffer.from(
    `${xrefLines.join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${cursor}\n%%EOF\n`,
    'latin1'
  );

  return Buffer.concat([header, ...objects, trailer]);
}

async function generateTransactionReceiptPdf(transaction, user) {
  return generateTransactionReceiptPdfBuffer(transaction, user);
}

module.exports = {
  generateTransactionReceiptPdf,
  generateTransactionReceiptPdfBuffer,
};
