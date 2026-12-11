import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import {
  ArrowRight,
  UserCheck,
  Download,
  AlertCircle,
  QrCode,
  ShieldCheck,
  Smartphone,
  Monitor,
  Contact,
  Phone,
  X,
  CheckCircle2,
  UserPlus,
  Search,
  RefreshCw,
  Copy,
} from 'lucide-react';
import api from '../services/api';
import { Card, CheckoutStage } from '../components/common/UI';
import PaymentProgressBar from '../components/payments/PaymentProgressBar';
import {
  arePhoneNumbersEqual,
  checkContactPickerSupport,
  clearSyncedDeviceContacts,
  detectClientDevice,
  findMatchingPhoneContact,
  isPartialPhoneNumberInput,
  loadSyncedDeviceContacts,
  mergeAndSaveSyncedDeviceContacts,
  pickMobilePhoneContact,
} from '../utils/contactDetection';
import {
  getSavedGoogleClientIdOverride,
  saveGoogleClientIdOverride,
  syncGoogleContactsWithOAuth,
} from '../utils/googleContactsSync';
import { formatINR } from '../utils/format';

/**
 * STEP 1 – SEND MONEY FORM
 * Collects recipient identifier/name, amount, and optional description.
 * Validates recipient & amount through backend and navigates to Step 2 (/send-money/review).
 * Never runs payment, PIN, or trust checks on this screen.
 */
export default function SendMoneyPage() {
  const [searchParams] = useSearchParams();
  const editIntentId = searchParams.get('edit');
  const qrToken = searchParams.get('qrToken') || null;
  const qrPayeeName = searchParams.get('name') || '';
  const qrScheme = searchParams.get('scheme') || '';
  const isQrScan = searchParams.get('source') === 'qr' || Boolean(qrToken);
  const navigate = useNavigate();
  const { user } = useSelector((s) => s.auth);
  const userId = user?.id || user?._id || '';
  const { wallet } = useSelector((s) => s.wallet);

  const [beneficiaries, setBeneficiaries] = useState([]);
  const [recentContacts, setRecentContacts] = useState([]);
  const [syncedContacts, setSyncedContacts] = useState(() => loadSyncedDeviceContacts(user?.id || user?._id));
  const [recipientIdentifier, setRecipientIdentifier] = useState(searchParams.get('to') || '');
  const [selectedBeneficiary, setSelectedBeneficiary] = useState(null);
  const [deviceInfo] = useState(() => detectClientDevice());
  const [contactPickerSupport, setContactPickerSupport] = useState({ supported: false, reason: 'CHECKING' });
  const [selectedContact, setSelectedContact] = useState(null);
  const [resolvedContactTarget, setResolvedContactTarget] = useState(null);
  const [resolvingTypedRecipient, setResolvingTypedRecipient] = useState(false);
  const [typedResolvedTarget, setTypedResolvedTarget] = useState(null);
  const [contactFeedback, setContactFeedback] = useState('');
  const [pickingContact, setPickingContact] = useState(false);
  const [syncingGoogle, setSyncingGoogle] = useState(false);
  const [showGoogleSetupModal, setShowGoogleSetupModal] = useState(false);
  const [googleClientIdInput, setGoogleClientIdInput] = useState(() => getSavedGoogleClientIdOverride());
  const [showSyncedPickerModal, setShowSyncedPickerModal] = useState(false);
  const [syncedSearchQuery, setSyncedSearchQuery] = useState('');
  const [showSaveContactForm, setShowSaveContactForm] = useState(false);
  const [newContactName, setNewContactName] = useState('');
  const [savingContact, setSavingContact] = useState(false);
  const [amount, setAmount] = useState(searchParams.get('amount') || '');
  const [description, setDescription] = useState(searchParams.get('note') || '');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setSyncedContacts(loadSyncedDeviceContacts(userId));
  }, [userId]);

  useEffect(() => {
    let active = true;
    checkContactPickerSupport(deviceInfo.isMobile).then((res) => {
      if (active) setContactPickerSupport(res);
    });
    return () => {
      active = false;
    };
  }, [deviceInfo.isMobile]);

  useEffect(() => {
    if (searchParams.get('tab') === 'receive') {
      navigate('/receive-money', { replace: true });
      return;
    }

    api
      .get('/users/beneficiaries', { params: { includeRecent: 'true' } })
      .then((r) => {
        setBeneficiaries(r.data.data.beneficiaries || []);
        setRecentContacts(r.data.data.recentContacts || []);
      })
      .catch(() => {});

    if (!editIntentId) {
      const toParam = searchParams.get('to');
      const amtParam = searchParams.get('amount');
      const noteParam = searchParams.get('note');
      if (toParam !== null) setRecipientIdentifier(toParam);
      if (amtParam !== null) setAmount(amtParam);
      if (noteParam !== null) setDescription(noteParam);
    }

    if (editIntentId) {
      api
        .get(`/payments/intents/${encodeURIComponent(editIntentId)}`)
        .then((res) => {
          const intent = res.data.data.intent;
          if (['DRAFT', 'REVIEWED'].includes(intent.workflowStatus)) {
            setRecipientIdentifier(intent.recipientIdentifier);
            setAmount(String(intent.amount));
            setDescription(intent.description || '');
          }
        })
        .catch(() => {});
    }
  }, [searchParams, editIntentId, navigate]);

  async function lookupContactRecipient(phoneNumber) {
    try {
      const res = await api.get('/wallet/resolve-recipient', {
        params: { identifier: phoneNumber },
      });
      setResolvedContactTarget(res.data?.data || null);
    } catch {
      setResolvedContactTarget(null);
    }
  }

  async function handleChooseFromContacts() {
    if (!deviceInfo.isMobile) return;
    setFormError('');
    setContactFeedback('');

    if (!contactPickerSupport.supported) {
      setSelectedContact(null);
      setResolvedContactTarget(null);
      const msg =
        'Contact Picker is not supported in this mobile browser. Enter the phone number manually (Trust verification will be requested after PIN).';
      setContactFeedback(msg);
      toast(msg, { icon: 'ℹ️' });
      return;
    }

    setPickingContact(true);
    try {
      // Request multiple: true so Android Chrome's native Contact Picker displays "Select All"
      // right inside Choose Contact instead of requiring a separate Sync button or file upload.
      const res = await pickMobilePhoneContact(undefined, { multiple: true });
      if (res.status === 'SELECTED') {
        const contactObj = {
          name: res.name,
          rawPhone: res.rawPhone,
          normalizedPhone: res.normalizedPhone,
          allPhones: res.allPhones || [],
          source: 'contact-picker',
        };
        setSelectedContact(contactObj);
        setSelectedBeneficiary(null);
        setRecipientIdentifier(res.normalizedPhone);
        if (userId) {
          setSyncedContacts(mergeAndSaveSyncedDeviceContacts(userId, [contactObj]));
        }
        await lookupContactRecipient(res.normalizedPhone);
        toast.success(`Selected ${res.name} (${res.normalizedPhone})`);
      } else if (res.status === 'MULTI_SELECTED') {
        const merged = userId
          ? mergeAndSaveSyncedDeviceContacts(userId, res.contacts)
          : res.contacts;
        setSyncedContacts(merged);
        setSyncedSearchQuery('');
        setShowSyncedPickerModal(true);
        toast.success(
          `Synced ${res.contacts.length} contact(s)! Tap a recipient or close to enter a number.`
        );
      } else if (res.status === 'PERMISSION_DENIED') {
        setSelectedContact(null);
        setResolvedContactTarget(null);
        const msg =
          'Phone contacts permission denied. Enter the recipient number manually (Trust verification will apply).';
        setContactFeedback(msg);
        toast.error(msg);
      } else if (res.status === 'NO_USABLE_PHONE') {
        setSelectedContact(null);
        setResolvedContactTarget(null);
        const msg =
          'Selected contact has no usable phone number. Enter the phone number manually.';
        setContactFeedback(msg);
        toast.error(msg);
      } else if (res.status === 'CANCELLED') {
        // Keep current state intact if user dismissed picker
      } else {
        setSelectedContact(null);
        setResolvedContactTarget(null);
        const msg =
          'Browser Contact Picker is unavailable here. Please enter the mobile number manually.';
        setContactFeedback(msg);
        toast.error(msg);
      }
    } finally {
      setPickingContact(false);
    }
  }

  const liveContactCheck = useMemo(
    () => findMatchingPhoneContact(recipientIdentifier, syncedContacts, beneficiaries, recentContacts),
    [recipientIdentifier, syncedContacts, beneficiaries, recentContacts]
  );

  const isPartialPhone = useMemo(
    () => isPartialPhoneNumberInput(recipientIdentifier),
    [recipientIdentifier]
  );

  const partialPhoneSuggestions = useMemo(() => {
    if (!isPartialPhone) return [];
    const digits = String(recipientIdentifier || '').replace(/\D/g, '');
    if (digits.length < 3) return [];

    const combined = [];
    const seenPhones = new Set();

    for (const c of syncedContacts) {
      const norm = c?.normalizedPhone || '';
      if (!norm || !norm.includes(digits) || seenPhones.has(norm)) continue;
      seenPhones.add(norm);
      combined.push({ key: `dev-${norm}`, name: c.name, phone: norm, source: 'Phone Contact' });
    }
    for (const b of beneficiaries) {
      const mobileDigits = String(b?.mobile || '').replace(/\D/g, '');
      const cleanMobile = mobileDigits.length > 10 ? mobileDigits.slice(-10) : mobileDigits;
      if (!cleanMobile || !cleanMobile.includes(digits) || seenPhones.has(cleanMobile)) continue;
      seenPhones.add(cleanMobile);
      combined.push({ key: `ben-${b._id}`, name: b.name, phone: cleanMobile, source: 'Saved Contact', ben: b });
    }
    for (const rc of recentContacts) {
      const norm = rc?.mobile || '';
      if (!norm || !norm.includes(digits) || seenPhones.has(norm)) continue;
      seenPhones.add(norm);
      combined.push({ key: `rec-${rc.id || norm}`, name: rc.name, phone: norm, source: 'Recent Transfer' });
    }
    return combined.slice(0, 5);
  }, [isPartialPhone, recipientIdentifier, syncedContacts, beneficiaries, recentContacts]);

  useEffect(() => {
    const phone = liveContactCheck.normalizedPhone;
    if (!phone) {
      setTypedResolvedTarget(null);
      setResolvingTypedRecipient(false);
      return undefined;
    }

    let cancelled = false;
    setResolvingTypedRecipient(true);
    const timer = setTimeout(async () => {
      try {
        const res = await api.get('/wallet/resolve-recipient', {
          params: { identifier: phone },
        });
        if (!cancelled) {
          setTypedResolvedTarget(res.data?.data || null);
        }
      } catch {
        if (!cancelled) {
          setTypedResolvedTarget(null);
        }
      } finally {
        if (!cancelled) {
          setResolvingTypedRecipient(false);
        }
      }
    }, 240);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [liveContactCheck.normalizedPhone]);

  useEffect(() => {
    setShowSaveContactForm(false);
    setNewContactName('');
  }, [liveContactCheck.normalizedPhone]);

  async function handleSelectFromSyncedList(contactObj) {
    setSelectedContact(contactObj || null);
    setSelectedBeneficiary(null);
    setRecipientIdentifier(contactObj.normalizedPhone);
    setShowSyncedPickerModal(false);
    setFormError('');
    await lookupContactRecipient(contactObj.normalizedPhone);
  }

  async function handleSyncGoogleContacts(overrideId) {
    setFormError('');
    setContactFeedback('');
    setSyncingGoogle(true);
    try {
      const res = await syncGoogleContactsWithOAuth({ clientId: overrideId });
      if (res.status === 'UNCONFIGURED') {
        setShowGoogleSetupModal(true);
        return;
      }
      if (res.status === 'SYNCED') {
        const merged = userId
          ? mergeAndSaveSyncedDeviceContacts(userId, res.contacts)
          : res.contacts;
        setSyncedContacts(merged);
        setShowGoogleSetupModal(false);
        setSyncedSearchQuery('');
        setShowSyncedPickerModal(true);
        toast.success(`Synced all ${res.contacts.length} Google contact(s) locally on this device!`);
      } else if (res.status === 'NO_CONTACTS') {
        toast('Google account connected, but no contacts with phone numbers were found.', { icon: 'ℹ️' });
      } else if (res.status === 'CANCELLED') {
        // User closed Google consent dialog
      } else if (res.status === 'DENIED' || res.status === 'ERROR') {
        const msg = res.error || 'Could not sync Google Contacts.';
        setContactFeedback(msg);
        toast.error(msg);
      }
    } catch (err) {
      const msg = err?.message || 'Unable to sync Google Contacts.';
      setContactFeedback(msg);
      toast.error(msg);
    } finally {
      setSyncingGoogle(false);
    }
  }

  async function handleQuickSaveContact(e) {
    e.preventDefault();
    const targetPhone = liveContactCheck.normalizedPhone || recipientIdentifier.trim();
    const cleanName = newContactName.trim();
    if (!targetPhone || cleanName.length < 2) {
      toast.error('Enter a contact name (min 2 characters).');
      return;
    }
    setSavingContact(true);
    try {
      const res = await api.post('/users/beneficiaries', {
        name: cleanName,
        identifier: targetPhone,
      });
      const listRes = await api.get('/users/beneficiaries');
      setBeneficiaries(listRes.data?.data?.beneficiaries || []);
      setShowSaveContactForm(false);
      setNewContactName('');
      toast.success(
        res.data?.data?.alreadySaved
          ? `${cleanName} updated in your contact list.`
          : `Saved ${cleanName} (${targetPhone}) to your contact list.`
      );
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to save contact.');
    } finally {
      setSavingContact(false);
    }
  }

  const isSelectedContactMatch = Boolean(
    deviceInfo.isMobile &&
      selectedContact &&
      arePhoneNumbersEqual(selectedContact.rawPhone, recipientIdentifier)
  );

  const matchedMobileDevicePhone =
    deviceInfo.isMobile && isSelectedContactMatch
      ? selectedContact.rawPhone || selectedContact.normalizedPhone
      : deviceInfo.isMobile && liveContactCheck.matchedDeviceContact
      ? liveContactCheck.matchedDeviceContact.rawPhone ||
        liveContactCheck.matchedDeviceContact.normalizedPhone
      : deviceInfo.isMobile && liveContactCheck.matchedSavedContact?.mobile
      ? liveContactCheck.matchedSavedContact.mobile
      : null;

  async function handleContinue(e) {
    e.preventDefault();
    setFormError('');

    const trimmedRecipient = recipientIdentifier.trim();
    const numericAmount = Number(amount);

    if (!trimmedRecipient || trimmedRecipient.length < 3) {
      setFormError('Please enter a valid mobile number, UPI ID, SmartPay ID, or recipient identifier (min 3 characters).');
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setFormError('Please enter a valid positive amount greater than ₹0.');
      return;
    }
    if (wallet && numericAmount > wallet.balance) {
      setFormError('Insufficient wallet balance for this payment amount.');
      return;
    }

    const intentPayload = {
      recipientIdentifier: trimmedRecipient,
      amount: numericAmount,
      description: description.trim(),
      deviceType: deviceInfo.deviceType,
      selectedFromContacts: Boolean(matchedMobileDevicePhone || (deviceInfo.isMobile && selectedContact)),
      selectedContactPhone:
        matchedMobileDevicePhone || (deviceInfo.isMobile && selectedContact ? selectedContact.rawPhone : null),
      ...(qrToken ? { qrToken } : {}),
    };

    setSubmitting(true);
    try {
      const res = editIntentId
        ? await api.put(`/payments/intents/${encodeURIComponent(editIntentId)}`, intentPayload)
        : await api.post('/payments/intents', intentPayload);

      const intent = res.data.data.intent;
      navigate(`/send-money/review?intent=${encodeURIComponent(intent.id)}`);
    } catch (err) {
      const message = err.response?.data?.message || 'Unable to validate recipient or payment amount.';
      setFormError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <CheckoutStage>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-[var(--sp-text)]">Send Money</h1>
          <p className="text-xs text-[var(--sp-muted)]">
            Step 1 of Payment — Send to any mobile number, UPI ID, bank handle, or SmartPay customer
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/receive-money')}
          className="sp-glass-pill flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-[var(--sp-text)] transition hover:border-[var(--sp-accent)]"
        >
          <Download className="h-3.5 w-3.5 text-[var(--sp-accent-ink)]" />
          Receive Money
        </button>
      </div>

      <PaymentProgressBar currentStep={1} />

      <Card variant="glass" className="mx-auto max-w-2xl space-y-5">
        <div className="sp-glass-summary flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--sp-muted)]">
            {deviceInfo.isMobile ? (
              <>
                <Smartphone className="h-3.5 w-3.5 text-emerald-500" />
                Mobile Browser Mode
              </>
            ) : (
              <>
                <Monitor className="h-3.5 w-3.5 text-indigo-400" />
                Desktop / Laptop Mode (Trust Check Active)
              </>
            )}
          </span>
          <span className="text-xs font-bold text-[var(--sp-accent-ink)]">
            Available Balance: ₹ ••••• (Shown at Review)
          </span>
        </div>

        {isQrScan && (
          <div
            className="flex items-start justify-between gap-3 rounded-2xl border p-3.5 text-xs"
            style={{
              backgroundColor: 'var(--sp-primary-soft)',
              borderColor: 'color-mix(in srgb, var(--sp-primary) 30%, transparent)',
            }}
          >
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              <QrCode className="mt-0.5 h-5 w-5 shrink-0" style={{ color: 'var(--sp-primary-ink)' }} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-extrabold text-[var(--sp-text)]">
                  {qrPayeeName ? `Paying via QR: ${qrPayeeName}` : 'Scanned Payment QR Ready'}
                </p>
                <p className="mt-0.5 break-all font-mono text-[11px] text-[var(--sp-muted)]">
                  {recipientIdentifier}
                </p>
                {qrScheme && (
                  <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-bold text-[var(--sp-primary-ink)] dark:bg-slate-900/70">
                    <ShieldCheck className="h-3 w-3" />
                    {qrScheme}
                  </span>
                )}
              </div>
            </div>
            {qrToken && (
              <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
                Single-Use QR
              </span>
            )}
          </div>
        )}

        {/* Saved Recipient Details Quick Pick */}
        {beneficiaries.length > 0 && (
          <div>
            <p className="mb-2 text-xs font-semibold text-[var(--sp-muted)]">Saved Recipients</p>
            <div className="flex flex-wrap gap-2">
              {beneficiaries.map((b) => (
                <button
                  key={b._id}
                  type="button"
                  onClick={() => {
                    setRecipientIdentifier(b.mobile || b.smartPayId || b.upiStyleId);
                    setSelectedBeneficiary(b);
                    setFormError('');
                  }}
                  className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                    selectedBeneficiary?._id === b._id
                      ? 'border-[var(--sp-primary)] bg-[var(--sp-primary-soft)] text-[var(--sp-primary-ink)] dark:bg-[var(--sp-primary-soft)]'
                      : 'border-slate-200 bg-slate-50 hover:border-[var(--sp-primary)] dark:border-slate-700 dark:bg-slate-800'
                  }`}
                >
                  <UserCheck className="h-3.5 w-3.5 text-[var(--sp-accent-ink)]" />
                  <span>{b.name}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {formError && (
          <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-[var(--sp-error-ink)] dark:border-red-900 dark:bg-red-950/40">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        <form onSubmit={handleContinue} className="space-y-4">
          {selectedBeneficiary && (
            <div className="rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/70">
              <p className="font-bold text-[var(--sp-text)] dark:text-white">
                Recipient Name: {selectedBeneficiary.name}
              </p>
              <p className="text-[var(--sp-muted)]">
                {selectedBeneficiary.smartPayId || selectedBeneficiary.upiStyleId || selectedBeneficiary.mobile}
              </p>
            </div>
          )}

          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-semibold">
                Recipient (Any Mobile Number, UPI ID, Bank Handle, or SmartPay ID)
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                {deviceInfo.isMobile && (
                  <button
                    type="button"
                    disabled={pickingContact || submitting}
                    onClick={handleChooseFromContacts}
                    className="sp-glass-emerald-pill inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition hover:brightness-105 disabled:opacity-50"
                  >
                    <Contact className="h-3.5 w-3.5" />
                    <span>{pickingContact ? 'Opening...' : 'Choose Contact'}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={syncingGoogle || submitting}
                  onClick={() => handleSyncGoogleContacts()}
                  className="sp-glass-pill inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold text-[var(--sp-text)] transition hover:border-[var(--sp-primary)] disabled:opacity-50"
                  title="Sign in with Google once to sync all Google Contacts"
                >
                  <RefreshCw className={`h-3 w-3 text-[var(--sp-primary-ink)] ${syncingGoogle ? 'animate-spin' : ''}`} />
                  <span>{syncingGoogle ? 'Syncing Google...' : 'Sync Google'}</span>
                </button>
                {syncedContacts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSyncedSearchQuery('');
                      setShowSyncedPickerModal(true);
                    }}
                    className="sp-glass-pill inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold text-[var(--sp-text)] transition hover:border-[var(--sp-primary)]"
                  >
                    <UserCheck className="h-3 w-3 text-emerald-500" />
                    <span>Contacts ({syncedContacts.length})</span>
                  </button>
                )}
              </div>
            </div>

            <input
              type="text"
              required
              value={recipientIdentifier}
              onChange={(e) => {
                setRecipientIdentifier(e.target.value);
                setSelectedBeneficiary(null);
                setFormError('');
              }}
              placeholder="e.g. 9876501234, friend@okaxis, store@ybl, or priya3211@smartpay"
              className="sp-glass-input w-full rounded-xl px-3.5 py-2.5 text-sm outline-none"
            />

            {/* Partial digit autocomplete suggestions while entering a phone number */}
            {isPartialPhone && !selectedContact && (
              <div className="mt-2 rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] p-2.5 text-[11px]">
                <p className="font-medium text-[var(--sp-muted)]">
                  Keep entering digits (10 digits) to verify whether this number is in your contact list.
                </p>
                {partialPhoneSuggestions.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {partialPhoneSuggestions.map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => {
                          setRecipientIdentifier(item.phone);
                          if (item.ben) setSelectedBeneficiary(item.ben);
                          setFormError('');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[var(--sp-primary)]/40 bg-[var(--sp-primary-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--sp-primary-ink)]"
                      >
                        <UserCheck className="h-3 w-3" />
                        <span>{item.name}</span>
                        <span className="font-mono opacity-80">{item.phone}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Live Contact-List Check Result when a complete phone number is entered directly */}
            {liveContactCheck.isPhoneNumber && !isSelectedContactMatch && (
              <div
                className={`mt-2.5 space-y-2 rounded-xl border p-3 text-xs ${
                  liveContactCheck.inAnyContactList
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
                    : 'border-amber-500/35 bg-amber-500/10 text-amber-950 dark:text-amber-200'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    {liveContactCheck.matchedDeviceContact ? (
                      <>
                        <p className="flex items-center gap-1.5 font-extrabold">
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          <span>
                            {liveContactCheck.matchedDeviceContact.source === 'google-contacts'
                              ? `Found in Google Contacts: ${liveContactCheck.matchedDeviceContact.name}`
                              : `Found in Phone Contacts: ${liveContactCheck.matchedDeviceContact.name}`}
                          </span>
                        </p>
                        <p className="font-mono text-[11px] opacity-90">
                          Number: {liveContactCheck.normalizedPhone} •{' '}
                          {liveContactCheck.matchedDeviceContact.source === 'google-contacts'
                            ? 'Synced from Google Contacts'
                            : 'Verified from phone Contact Picker'}
                        </p>
                      </>
                    ) : liveContactCheck.matchedSavedContact ? (
                      <>
                        <p className="flex items-center gap-1.5 font-extrabold">
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          <span>Found in Saved Contact List: {liveContactCheck.matchedSavedContact.name}</span>
                        </p>
                        <p className="font-mono text-[11px] opacity-90">
                          Number: {liveContactCheck.normalizedPhone} • Saved SmartPay contact
                        </p>
                      </>
                    ) : liveContactCheck.matchedRecentContact ? (
                      <>
                        <p className="flex items-center gap-1.5 font-extrabold">
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          <span>Found in Recent Transfers: {liveContactCheck.matchedRecentContact.name}</span>
                        </p>
                        <p className="font-mono text-[11px] opacity-90">
                          Number: {liveContactCheck.normalizedPhone} • Auto-synced from previous SmartPay payments
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="flex items-center gap-1.5 font-extrabold">
                          <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                          <span>Number Not Found in Contact List</span>
                        </p>
                        <p className="text-[11px] opacity-90">
                          <span className="font-mono font-semibold">{liveContactCheck.normalizedPhone}</span> was not found in{' '}
                          {syncedContacts.length > 0
                            ? `your ${syncedContacts.length} synced phone contact(s), ${beneficiaries.length} saved contact(s), or ${recentContacts.length} recent transfer(s).`
                            : `your ${beneficiaries.length} saved contact(s) or ${recentContacts.length} recent transfer(s).`}
                        </p>
                      </>
                    )}

                    {resolvingTypedRecipient ? (
                      <p className="text-[11px] opacity-75">Checking SmartPay directory...</p>
                    ) : typedResolvedTarget ? (
                      <p className="text-[11px] font-semibold">
                        {typedResolvedTarget.isExternal
                          ? `External Mobile Recipient (${typedResolvedTarget.displayName})`
                          : `SmartPay User: ${typedResolvedTarget.displayName} (${typedResolvedTarget.identifier})`}
                      </p>
                    ) : null}
                  </div>

                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                      liveContactCheck.matchedDeviceContact
                        ? 'bg-emerald-600 text-white'
                        : liveContactCheck.matchedSavedContact || liveContactCheck.matchedRecentContact
                        ? 'bg-teal-600 text-white'
                        : 'bg-amber-600 text-white'
                    }`}
                  >
                    {liveContactCheck.matchedDeviceContact
                      ? liveContactCheck.matchedDeviceContact.source === 'google-contacts'
                        ? 'In Google Contacts'
                        : 'In Phone Contacts'
                      : liveContactCheck.matchedSavedContact
                      ? 'In Contact List'
                      : liveContactCheck.matchedRecentContact
                      ? 'Recent Contact'
                      : 'Not Saved'}
                  </span>
                </div>

                {/* Quick actions: Sync Google Contacts, Choose Contact, or Save into Contact List */}
                {!liveContactCheck.inAnyContactList && (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      disabled={syncingGoogle}
                      onClick={() => handleSyncGoogleContacts()}
                      className="inline-flex items-center gap-1 rounded-lg bg-white/80 px-2.5 py-1 text-[11px] font-bold text-slate-900 shadow-xs transition hover:bg-white dark:bg-zinc-800 dark:text-white"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 text-teal-600 dark:text-teal-400 ${syncingGoogle ? 'animate-spin' : ''}`} />
                      <span>{syncingGoogle ? 'Syncing Google...' : 'Sync Google Contacts'}</span>
                    </button>
                    {deviceInfo.isMobile && contactPickerSupport.supported && (
                      <button
                        type="button"
                        disabled={pickingContact}
                        onClick={handleChooseFromContacts}
                        className="inline-flex items-center gap-1 rounded-lg bg-white/80 px-2.5 py-1 text-[11px] font-bold text-slate-900 shadow-xs transition hover:bg-white dark:bg-zinc-800 dark:text-white"
                      >
                        <Contact className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                        <span>Choose Contact (Pick / Select All)</span>
                      </button>
                    )}
                    {!showSaveContactForm && (
                      <button
                        type="button"
                        onClick={() => {
                          const defaultName =
                            typedResolvedTarget && !typedResolvedTarget.isExternal
                              ? typedResolvedTarget.displayName
                              : '';
                          setNewContactName(defaultName || '');
                          setShowSaveContactForm(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-white/80 px-2.5 py-1 text-[11px] font-bold text-slate-900 shadow-xs transition hover:bg-white dark:bg-zinc-800 dark:text-white"
                      >
                        <UserPlus className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>Save to Contact List</span>
                      </button>
                    )}
                  </div>
                )}

                {showSaveContactForm && !liveContactCheck.inAnyContactList && (
                  <div className="flex flex-col gap-2 rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface)] p-2.5 sm:flex-row sm:items-center">
                    <input
                      type="text"
                      value={newContactName}
                      onChange={(e) => setNewContactName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleQuickSaveContact(e);
                        }
                      }}
                      placeholder="Contact name (e.g. Rahul)"
                      className="min-w-0 flex-1 rounded-lg border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-2.5 py-1.5 text-xs text-[var(--sp-text)] outline-none focus:border-[var(--sp-primary)]"
                    />
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        disabled={savingContact || newContactName.trim().length < 2}
                        onClick={handleQuickSaveContact}
                        className="sp-btn-primary !min-h-0 rounded-lg px-3 py-1.5 text-[11px] font-bold disabled:opacity-50"
                      >
                        {savingContact ? 'Saving...' : 'Save'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowSaveContactForm(false)}
                        className="rounded-lg border border-[var(--sp-border)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--sp-text)]"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {deviceInfo.isMobile && liveContactCheck.matchedDeviceContact && (
                  <p className="text-[11px] opacity-85">
                    {liveContactCheck.matchedDeviceContact.source === 'google-contacts'
                      ? 'Matched your synced Google Contact — Trust check is skipped and money debits immediately after entering your PIN.'
                      : 'Matched your synced phone contact — Trust check is skipped and money debits immediately after entering your PIN.'}
                  </p>
                )}
              </div>
            )}

            {syncedContacts.length > 0 && !selectedContact && (
              <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-[var(--sp-muted)]">
                <span>Checking against {syncedContacts.length} synced contact(s) locally on this device.</span>
                <div className="flex shrink-0 items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSyncedSearchQuery('');
                      setShowSyncedPickerModal(true);
                    }}
                    className="font-semibold underline hover:text-[var(--sp-text)]"
                  >
                    Browse ({syncedContacts.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clearSyncedDeviceContacts(userId);
                      setSyncedContacts([]);
                      toast.success('Cleared synced contacts from this device.');
                    }}
                    className="font-semibold underline hover:text-[var(--sp-text)]"
                  >
                    Clear Cache
                  </button>
                </div>
              </div>
            )}

            {deviceInfo.isMobile && selectedContact && (
              <div
                className={`mt-2.5 space-y-1.5 rounded-xl border p-3 text-xs ${
                  isSelectedContactMatch
                    ? 'border-emerald-400/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                    : 'border-amber-400/40 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold">
                      {isSelectedContactMatch ? (
                        <>Contact Selected: {selectedContact.name}</>
                      ) : (
                        <>Number Modified (Differs from {selectedContact.name})</>
                      )}
                    </p>
                    <p className="font-mono text-[11px] opacity-90">
                      Phone: {selectedContact.rawPhone} (Normalized: {selectedContact.normalizedPhone})
                    </p>
                    {isSelectedContactMatch && resolvedContactTarget && (
                      <p className="mt-0.5 text-[11px] font-semibold">
                        Recipient Lookup: {resolvedContactTarget.displayName} (
                        {resolvedContactTarget.isExternal
                          ? 'Simulated External Mobile'
                          : resolvedContactTarget.identifier}
                        )
                      </p>
                    )}
                    <p className="mt-0.5 text-[11px]">
                      {isSelectedContactMatch
                        ? 'Matches synced contact — Trust check is skipped and money debits directly after PIN verification.'
                        : 'Edited number does not match selected contact — Trust confirmation will appear after PIN.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Clear selected contact"
                    onClick={() => {
                      setSelectedContact(null);
                      setResolvedContactTarget(null);
                    }}
                    className="rounded-lg p-1 opacity-75 hover:bg-black/10 hover:opacity-100"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {selectedContact.allPhones?.length > 1 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {selectedContact.allPhones.map((ph) => (
                      <button
                        key={ph.normalized}
                        type="button"
                        onClick={() => {
                          setSelectedContact((prev) => ({
                            ...prev,
                            rawPhone: ph.raw,
                            normalizedPhone: ph.normalized,
                          }));
                          setRecipientIdentifier(ph.normalized);
                          lookupContactRecipient(ph.normalized);
                        }}
                        className="inline-flex items-center gap-1 rounded-full bg-white/60 px-2.5 py-0.5 text-[10px] font-bold text-slate-900 dark:bg-black/30 dark:text-white"
                      >
                        <Phone className="h-2.5 w-2.5" />
                        {ph.raw}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {contactFeedback && (
              <p className="mt-1.5 rounded-lg border border-amber-400/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-200">
                {contactFeedback}
              </p>
            )}

            {deviceInfo.isMobile && !selectedContact && !contactFeedback && !contactPickerSupport.supported && (
              <p className="mt-1.5 text-[11px] text-[var(--sp-muted)]">
                Contact Picker is unavailable on this browser; manual numbers remain unverified until Trust review.
              </p>
            )}

            {!deviceInfo.isMobile && (
              <p className="mt-1.5 text-[11px] text-[var(--sp-muted)]">
                Desktop / laptop transfers always show the Trust verification screen after PIN entry.
              </p>
            )}

            <p className="mt-1 text-[11px] text-[var(--sp-muted)]">
              Supports both SmartPay customers and any external customer mobile/UPI handle (simulated clearing).
            </p>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">Amount (₹)</label>
            <input
              type="number"
              min="1"
              max="100000"
              step="any"
              required
              autoFocus={isQrScan && !searchParams.get('amount')}
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                setFormError('');
              }}
              placeholder="500"
              className="sp-glass-input w-full rounded-xl px-3.5 py-2.5 text-sm font-bold tabular-nums outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">Payment Description (Optional)</label>
            <input
              type="text"
              maxLength={250}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Dinner split, groceries, rent, etc."
              className="sp-glass-input w-full rounded-xl px-3.5 py-2.5 text-sm outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            style={{ background: 'linear-gradient(135deg, #0F766E 0%, #0D9488 58%, #14B8A6 100%)' }}
            className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold text-white shadow-md transition hover:brightness-105 disabled:opacity-50"
          >
            <span>{submitting ? 'Validating Details...' : 'Pay'}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      </Card>

      {/* Searchable In-App Synced Contacts Modal after selecting All / multiple in Choose Contact */}
      {showSyncedPickerModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[90] flex items-end justify-center bg-slate-950/60 p-3 backdrop-blur-md sm:items-center sm:p-4">
            <Card variant="glass" className="flex max-h-[82dvh] w-full max-w-md flex-col space-y-3" padding="p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--sp-border)] pb-2.5">
                <div>
                  <h3 className="text-sm font-extrabold text-[var(--sp-text)]">
                    Synced Phone Contacts ({syncedContacts.length})
                  </h3>
                  <p className="text-[11px] text-[var(--sp-muted)]">
                    Tap a contact to select for payment, or close to type any number manually.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSyncedPickerModal(false)}
                  aria-label="Close contacts modal"
                  className="rounded-lg p-1.5 text-[var(--sp-muted)] hover:bg-[var(--sp-surface-muted)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[var(--sp-muted)]" />
                <input
                  type="text"
                  autoFocus
                  value={syncedSearchQuery}
                  onChange={(e) => setSyncedSearchQuery(e.target.value)}
                  placeholder="Search name or mobile number..."
                  className="w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] py-2 pl-8 pr-3 text-xs text-[var(--sp-text)] outline-none focus:border-[var(--sp-primary)]"
                />
              </div>

              <div className="flex-1 space-y-1.5 overflow-y-auto pr-0.5">
                {syncedContacts
                  .filter((c) => {
                    const q = syncedSearchQuery.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      (c.name || '').toLowerCase().includes(q) ||
                      (c.normalizedPhone || '').includes(q) ||
                      (c.rawPhone || '').toLowerCase().includes(q)
                    );
                  })
                  .map((c) => (
                    <button
                      key={c.normalizedPhone}
                      type="button"
                      onClick={() => handleSelectFromSyncedList(c)}
                      className="flex w-full items-center justify-between gap-2 rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface)] px-3 py-2 text-left transition hover:border-[var(--sp-primary)] hover:bg-[var(--sp-primary-soft)]"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-bold text-[var(--sp-text)]">{c.name}</p>
                        <p className="font-mono text-[11px] text-[var(--sp-muted)]">{c.normalizedPhone}</p>
                      </div>
                      <span className="shrink-0 text-[11px] font-bold text-[var(--sp-primary-ink)]">
                        Select →
                      </span>
                    </button>
                  ))}
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-[var(--sp-border)] pt-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  {deviceInfo.isMobile && (
                    <button
                      type="button"
                      onClick={async () => {
                        setShowSyncedPickerModal(false);
                        await handleChooseFromContacts();
                      }}
                      className="font-bold text-[var(--sp-primary-ink)] hover:underline"
                    >
                      Phone Picker
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setShowSyncedPickerModal(false);
                      handleSyncGoogleContacts();
                    }}
                    className="font-bold text-[var(--sp-primary-ink)] hover:underline"
                  >
                    Sync Google
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSyncedPickerModal(false)}
                  className="rounded-xl border border-[var(--sp-border)] px-3 py-1.5 font-semibold text-[var(--sp-text)]"
                >
                  Done
                </button>
              </div>
            </Card>
          </div>,
          document.body
        )}

      {/* One-time Google OAuth Client ID Setup Modal when VITE_GOOGLE_CLIENT_ID is not yet set */}
      {showGoogleSetupModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-md sm:p-4">
            <Card variant="glass" className="max-h-[88dvh] w-full max-w-md space-y-3.5 overflow-y-auto" padding="p-4 sm:p-5">
              <div className="flex items-start justify-between gap-2 border-b border-[var(--sp-border)] pb-2.5">
                <div>
                  <h3 className="text-sm font-extrabold text-[var(--sp-text)]">
                    Connect Google Contacts (One-Time Setup)
                  </h3>
                  <p className="text-[11px] text-[var(--sp-muted)]">
                    Add your free Google OAuth 2.0 Web Client ID to pull all Google Contacts in 1 tap.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGoogleSetupModal(false)}
                  aria-label="Close Google setup modal"
                  className="rounded-lg p-1.5 text-[var(--sp-muted)] hover:bg-[var(--sp-surface-muted)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <ol className="list-decimal space-y-1.5 pl-4 text-[11px] text-[var(--sp-muted)]">
                <li>
                  Open <strong className="text-[var(--sp-text)]">console.cloud.google.com</strong> → Enable{' '}
                  <strong className="text-[var(--sp-text)]">Google People API</strong>.
                </li>
                <li>
                  Configure <strong className="text-[var(--sp-text)]">OAuth consent screen</strong> (External → add your Gmail as a Test User) with scope{' '}
                  <code className="rounded bg-[var(--sp-surface-muted)] px-1 font-mono text-[10px]">
                    contacts.readonly
                  </code>.
                </li>
                <li>
                  Create <strong className="text-[var(--sp-text)]">Credentials → OAuth client ID → Web application</strong> and add this exact{' '}
                  <strong className="text-[var(--sp-text)]">Authorized JavaScript origin</strong>:
                  <div className="mt-1 flex items-center justify-between gap-2 rounded-lg border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-2.5 py-1.5">
                    <code className="truncate font-mono text-[11px] font-bold text-[var(--sp-text)]">
                      {typeof window !== 'undefined' ? window.location.origin : 'https://smart-pay-sand.vercel.app'}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        const origin = typeof window !== 'undefined' ? window.location.origin : '';
                        if (origin && navigator.clipboard) {
                          navigator.clipboard.writeText(origin);
                          toast.success('Copied site origin URL!');
                        }
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded bg-[var(--sp-surface)] px-2 py-0.5 text-[10px] font-bold text-[var(--sp-primary-ink)]"
                    >
                      <Copy className="h-3 w-3" /> Copy
                    </button>
                  </div>
                </li>
                <li>
                  Paste the Web Client ID below to test immediately, or set{' '}
                  <code className="rounded bg-[var(--sp-surface-muted)] px-1 font-mono text-[10px]">
                    VITE_GOOGLE_CLIENT_ID
                  </code>{' '}
                  in Vercel Environment Variables for everyone.
                </li>
              </ol>

              <div className="space-y-2 pt-1 text-xs">
                <label className="block font-semibold text-[var(--sp-text)]">
                  Google OAuth Web Client ID
                </label>
                <input
                  type="text"
                  value={googleClientIdInput}
                  onChange={(e) => setGoogleClientIdInput(e.target.value)}
                  placeholder="1234567890-xxxxx.apps.googleusercontent.com"
                  className="w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-3 py-2 font-mono text-[11px] text-[var(--sp-text)] outline-none focus:border-[var(--sp-primary)]"
                />
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowGoogleSetupModal(false)}
                    className="rounded-xl border border-[var(--sp-border)] px-3 py-1.5 font-semibold text-[var(--sp-text)]"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    disabled={!googleClientIdInput.trim() || syncingGoogle}
                    onClick={() => {
                      const clean = googleClientIdInput.trim();
                      saveGoogleClientIdOverride(clean);
                      handleSyncGoogleContacts(clean);
                    }}
                    className="sp-btn-primary rounded-xl px-4 py-1.5 font-bold disabled:opacity-50"
                  >
                    Save &amp; Sync Google
                  </button>
                </div>
              </div>
            </Card>
          </div>,
          document.body
        )}
    </CheckoutStage>
  );
}
