import test from 'node:test';
import assert from 'node:assert/strict';
import {
  arePhoneNumbersEqual,
  checkContactPickerSupport,
  detectClientDevice,
  findMatchingPhoneContact,
  normalizePhoneNumber,
  pickMobilePhoneContact,
} from '../src/utils/contactDetection.js';
import {
  fetchAllGoogleContacts,
  parseGooglePeopleConnections,
} from '../src/utils/googleContactsSync.js';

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

test('Supports multi-select All mode inside Choose Contact and matches typed numbers', async () => {
  let passedOpts = null;
  const multiNav = {
    contacts: {
      getProperties: async () => ['name', 'tel'],
      select: async (_props, opts) => {
        passedOpts = opts;
        return [
          { name: ['Priya Sharma'], tel: ['+91 98765 43211'] },
          { name: ['Kiran Patel'], tel: ['09822233344'] },
        ];
      },
    },
  };

  const multiRes = await pickMobilePhoneContact(multiNav, { multiple: true });
  assert.deepEqual(passedOpts, { multiple: true });
  assert.equal(multiRes.status, 'MULTI_SELECTED');
  assert.equal(multiRes.contacts.length, 2);
  assert.equal(multiRes.contacts[0].normalizedPhone, '9876543211');
  assert.equal(multiRes.contacts[1].normalizedPhone, '9822233344');

  const matchCheck = findMatchingPhoneContact('9822233344', multiRes.contacts, []);
  assert.equal(matchCheck.inAnyContactList, true);
  assert.equal(matchCheck.matchedDeviceContact?.name, 'Kiran Patel');

  const missCheck = findMatchingPhoneContact('9900112233', multiRes.contacts, []);
  assert.equal(missCheck.inAnyContactList, false);
});

test('Normalizes paginated Google People API contacts into client lookup list', async () => {
  const sampleParsed = parseGooglePeopleConnections([
    {
      names: [{ displayName: 'Neha Google' }],
      phoneNumbers: [{ value: '+91 98123 45678' }, { value: '09812345678' }],
    },
    {
      names: [{ displayName: 'Email Only' }],
      phoneNumbers: [],
    },
  ]);
  assert.equal(sampleParsed.length, 1);
  assert.equal(sampleParsed[0].name, 'Neha Google');
  assert.equal(sampleParsed[0].allPhones.length, 1);
  assert.equal(sampleParsed[0].source, 'google-contacts');

  let calls = 0;
  const mockFetch = async (url) => {
    calls += 1;
    if (calls === 1) {
      assert.equal(url.includes('personFields=names%2CphoneNumbers'), true);
      return {
        ok: true,
        json: async () => ({
          connections: [{ names: [{ displayName: 'Page One User' }], phoneNumbers: [{ value: '9876500001' }] }],
          nextPageToken: 'PAGE_2',
        }),
      };
    }
    assert.equal(url.includes('pageToken=PAGE_2'), true);
    return {
      ok: true,
      json: async () => ({
        connections: [{ names: [{ displayName: 'Page Two User' }], phoneNumbers: [{ value: '+91 98765 00002' }] }],
      }),
    };
  };

  const fetched = await fetchAllGoogleContacts('mock_google_token', mockFetch);
  assert.equal(calls, 2);
  assert.equal(fetched.contacts.length, 2);
  assert.equal(fetched.contacts[1].normalizedPhone, '9876500002');
  assert.equal(fetched.contacts[1].source, 'google-contacts');
});
