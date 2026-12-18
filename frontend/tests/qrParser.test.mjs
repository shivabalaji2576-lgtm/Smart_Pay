import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePaymentQrClient } from '../src/utils/qrParser.js';

test('Extracts all UPI fields (pa, pn, am, cu, tn, tr, mc) with URL decoding', () => {
  const parsed = parsePaymentQrClient(
    'upi://pay?pa=coffee.house@okicici&pn=Coffee%20House&am=245.50&cu=INR&tn=Latte%20Bill&tr=TX9001&mc=5812'
  );
  assert.equal(parsed.valid, true);
  assert.equal(parsed.pa, 'coffee.house@okicici');
  assert.equal(parsed.pn, 'Coffee House');
  assert.equal(parsed.am, 245.5);
  assert.equal(parsed.isFixedAmount, true);
  assert.equal(parsed.cu, 'INR');
  assert.equal(parsed.tn, 'Latte Bill');
  assert.equal(parsed.tr, 'TX9001');
  assert.equal(parsed.mc, '5812');
});

test('Supports PhonePe, GPay, Paytm, BHIM schemes with payee metadata without fixed amount', () => {
  for (const uri of [
    'phonepe://pay?pa=shop@ybl&pn=Shop',
    'tez://upi/pay?pa=cafe@okaxis&pn=Cafe',
    'paytmmp://pay?pa=mart@paytm&pn=Paytm%20Mart',
    'bhim://pay?pa=store@upi&pn=BHIM%20Store',
  ]) {
    const parsed = parsePaymentQrClient(uri);
    assert.equal(parsed.valid, true);
    assert.equal(parsed.isFixedAmount, false);
    assert.equal(parsed.am, null);
  }

  // Bare UPI QRs lacking payee/merchant metadata must be blocked as unverified
  const bareParsed = parsePaymentQrClient('upi://pay?pa=barefake@ybl');
  assert.equal(bareParsed.valid, false);
  assert.equal(bareParsed.errorCode, 'UNVERIFIED_QR');
});

test('Rejects unsupported non-payment QRs with exact copy', () => {
  for (const raw of [
    'https://google.com',
    'WIFI:S:OfficeWifi;T:WPA;P:secret123;;',
    'BEGIN:VCARD\nVERSION:3.0\nFN:Test\nEND:VCARD',
    'Random text banner',
  ]) {
    const parsed = parsePaymentQrClient(raw);
    assert.equal(parsed.valid, false);
    assert.equal(parsed.errorMessage, 'This QR code is not a supported payment QR.');
  }
});

test('Rejects malformed UPI or JSON payment QRs with exact copy', () => {
  for (const raw of [
    'upi://pay?pn=MissingPayee',
    'upi://pay?pa=bad-no-at&am=50',
    'upi://pay?pa=ok@upi&am=-10',
    '{bad-json',
    '000201badtlv',
  ]) {
    const parsed = parsePaymentQrClient(raw);
    assert.equal(parsed.valid, false);
    assert.equal(parsed.errorMessage, 'Invalid QR code. Please scan again.');
  }
});
