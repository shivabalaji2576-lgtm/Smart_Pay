const PDFDocument = require('pdfkit');

function generateTransactionReceiptPdf(transaction, user) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', margin: 50 });
      const buffers = [];

      doc.on('data', (chunk) => buffers.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(buffers)));
      doc.on('error', reject);

      // Header bar
      doc.rect(0, 0, doc.page.width, 95).fill('#5146E5');
      doc
        .fillColor('#FFFFFF')
        .fontSize(22)
        .font('Helvetica-Bold')
        .text('SmartPay', 50, 32);
      doc
        .fontSize(10)
        .font('Helvetica')
        .text('Simulated Digital Payment Receipt (Educational Prototype)', 50, 62);

      // Body
      doc.fillColor('#17233C').moveDown(3);
      doc.fontSize(16).font('Helvetica-Bold').text('Transaction Receipt', 50, 120);
      doc
        .fontSize(10)
        .font('Helvetica')
        .fillColor('#718096')
        .text(`Generated on ${new Date().toLocaleString('en-IN')}`, 50, 142);

      doc.moveTo(50, 165).lineTo(545, 165).strokeColor('#E2E8F0').stroke();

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
        ['Payment Method', transaction.paymentMethod],
        ['Description', transaction.description || 'N/A'],
        ['Transaction Date', new Date(transaction.createdAt).toLocaleString('en-IN')],
      ];

      let y = 185;
      rows.forEach(([label, value], idx) => {
        if (idx % 2 === 0) {
          doc.rect(50, y - 5, 495, 24).fill('#F7F8FC');
        }
        doc.fillColor('#718096').font('Helvetica-Bold').fontSize(10).text(label, 60, y);
        doc.fillColor('#17233C').font('Helvetica').fontSize(10).text(String(value), 230, y, { width: 305 });
        y += 26;
      });

      doc.moveTo(50, y + 10).lineTo(545, y + 10).strokeColor('#E2E8F0').stroke();
      doc
        .fillColor('#718096')
        .fontSize(9)
        .text(
          'Disclaimer: SmartPay is an educational portfolio prototype. All balances and transactions shown are simulated.',
          50,
          y + 25,
          { width: 495 }
        );

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

module.exports = { generateTransactionReceiptPdf };
