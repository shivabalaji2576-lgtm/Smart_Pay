import test from 'node:test';
import assert from 'node:assert/strict';
import {
  arePhoneNumbersEqual,
  checkContactPickerSupport,
  detectClientDevice,
  findMatchingPhoneContact,
  normalizePhoneNumber,
  parseVCardContacts,
  pickMobilePhoneContact,
} from '../src/utils/contactDetection.js';

test('Normalizes phone numbers across country codes, spaces, dashes, and parentheses', () => {
  assert.equal(normalizePhoneNumber('+91 98765 43210'), '9876543210');
  assert.equal(normalizePhoneNumber('098765-43210'), '9876543210');
  assert.equal(normalizePhoneNumber('(987) 654-3210'), '9876543210');
  assert.equal(normalizePhoneNumber('00919876543210'), '9876543210');
  assert.equal(normalizePhoneNumber('rahul3212@smartpay'), '');

  assert.equal(arePhoneNumbersEqual('+91 98765 43210', '09876543210'), true);
  assert.equal(arePhoneNumbersEqual('+449876543210', '+919876543210'), false);
});

test('Detects mobile vs desktop browsers using capabilities rather than viewport width', () => {
  const desktopWin = detectClientDevice({
    navigator: {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0',
      platform: 'Win32',
      maxTouchPoints: 10, // touchscreen laptop should stay DESKTOP
      userAgentData: { mobile: false },
    },
    matchMedia: (q) => ({ matches: q === '(any-pointer: fine)' }),
    innerWidth: 420, // narrow window on desktop must NOT spoof mobile
  });
  assert.equal(desktopWin.deviceType, 'DESKTOP');
  assert.equal(desktopWin.isMobile, false);

  const androidPhone = detectClientDevice({
    navigator: {
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile Safari/537.36',
      platform: 'Linux armv8l',
      maxTouchPoints: 5,
      userAgentData: { mobile: true },
    },
    matchMedia: (q) => ({ matches: q === '(pointer: coarse)' }),
    innerWidth: 412,
  });
  assert.equal(androidPhone.deviceType, 'MOBILE');
  assert.equal(androidPhone.isMobile, true);
});

test('Checks Contact Picker API safely per platform and handles permission denial / unsupported browsers', async () => {
  // Desktop never accesses navigator.contacts even if shimmed
  let contactsTouchedOnDesktop = false;
  const desktopCheck = await checkContactPickerSupport(false, {
    get contacts() {
      contactsTouchedOnDesktop = true;
      return {};
    },
  });
  assert.equal(desktopCheck.supported, false);
  assert.equal(desktopCheck.reason, 'DESKTOP_DEVICE');
  assert.equal(contactsTouchedOnDesktop, false);

  // Mobile without navigator.contacts (e.g. iOS Safari)
  const unsupportedMobile = await checkContactPickerSupport(true, {});
  assert.equal(unsupportedMobile.supported, false);
  assert.equal(unsupportedMobile.reason, 'API_UNAVAILABLE');

  // Mobile with Contact Picker API -> requests ONLY name and tel, single contact
  let lastPropsRequested = null;
  let lastOpts = null;
  const mockMobileNav = {
    contacts: {
      getProperties: async () => ['name', 'tel'],
      select: async (props, opts) => {
        lastPropsRequested = props;
        lastOpts = opts;
        return [{ name: ['Rahul'], tel: ['+91 98765 43212'] }];
      },
    },
  };
  const supported = await checkContactPickerSupport(true, mockMobileNav);
  assert.equal(supported.supported, true);

  const picked = await pickMobilePhoneContact(mockMobileNav);
  assert.deepEqual(lastPropsRequested, ['name', 'tel']);
  assert.deepEqual(lastOpts, { multiple: false });
  assert.equal(picked.status, 'SELECTED');
  assert.equal(picked.name, 'Rahul');
  assert.equal(picked.normalizedPhone, '9876543212');

  // Permission denied cleanly handled
  const deniedNav = {
    contacts: {
      select: async () => {
        const err = new Error('Permission denied');
        err.name = 'NotAllowedError';
        throw err;
      },
    },
  };
  const denied = await pickMobilePhoneContact(deniedNav);
  assert.equal(denied.status, 'PERMISSION_DENIED');

  // Contact without usable phone number handled cleanly
  const noPhoneNav = {
    contacts: {
      select: async () => [{ name: ['No Phone'], tel: [] }],
    },
  };
  const noPhone = await pickMobilePhoneContact(noPhoneNav);
  assert.equal(noPhone.status, 'NO_USABLE_PHONE');
});

test('Parses multi-contact .vcf (vCard) exports locally and matches typed phone numbers cleanly', () => {
  const sampleVcf = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    'FN:Priya Sharma',
    'TEL;TYPE=CELL:+91 98765 43211',
    'TEL;TYPE=HOME:09811122233',
    'END:VCARD',
    'BEGIN:VCARD',
    'VERSION:2.1',
    'N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:Patel;Kiran;;;',
    'TEL;CELL;PREF:tel:+91-98222-33344',
    'END:VCARD',
    'BEGIN:VCARD',
    'VERSION:3.0',
    'FN:Empty Contact',
    'END:VCARD',
  ].join('\r\n');

  const parsed = parseVCardContacts(sampleVcf);
  assert.equal(parsed.totalCards, 3);
  assert.equal(parsed.contacts.length, 2);
  assert.equal(parsed.contacts[0].name, 'Priya Sharma');
  assert.equal(parsed.contacts[0].allPhones.length, 2);
  assert.equal(parsed.contacts[1].name, 'Kiran Patel');
  assert.equal(parsed.contacts[1].normalizedPhone, '9822233344');

  const matchHome = findMatchingPhoneContact('9811122233', parsed.contacts, []);
  assert.equal(matchHome.inAnyContactList, true);
  assert.equal(matchHome.matchedDeviceContact?.name, 'Priya Sharma');

  const miss = findMatchingPhoneContact('9900112233', parsed.contacts, []);
  assert.equal(miss.inAnyContactList, false);
});
