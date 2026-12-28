import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import toast from 'react-hot-toast';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Phone,
  ShieldCheck,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  UserPlus,
  User,
  Store,
  Mail,
  Landmark,
  Copy,
  Eye,
  EyeOff,
  Lock,
  QrCode,
  Repeat,
  Zap,
  Sparkles,
} from 'lucide-react';
import { setAuthSession } from '../store/slices/authSlice';
import { SmartPayLogo, Card } from '../components/common/UI';
import { MotionButton } from '../components/common/MotionPrimitives';
import {
  InlineMobileThemeBar,
  ThemeSwitcher,
} from '../components/common/ThemeSwitcher';
import { useSmartPayTheme } from '../hooks/useSmartPayTheme';
import { BANK_DIRECTORY } from '../utils/banks';
import api, { getOrCreateDeviceMetadata } from '../services/api';

const HERO_HIGHLIGHTS = [
  {
    code: '01',
    icon: QrCode,
    title: 'SCAN & PAY',
    desc: 'Universal QR & UPI checkout',
  },
  {
    code: '02',
    icon: Repeat,
    title: 'AUTO-PAY',
    desc: 'Plans & PIN mandates',
  },
  {
    code: '03',
    icon: ShieldCheck,
    title: 'QR SHIELD',
    desc: 'Fraud & risk telemetry',
  },
  {
    code: '04',
    icon: Zap,
    title: 'INSTANT RAILS',
    desc: 'Bills, top-ups & ledger',
  },
];

const SIGNUP_STEPS = [
  { num: 1, label: 'Mobile OTP' },
  { num: 2, label: 'Account' },
  { num: 3, label: 'Bank A/C' },
  { num: 4, label: 'Create PIN' },
];

function formatAccountNumber(acc) {
  return String(acc || '').replace(/(\d{4})(?=\d)/g, '$1 ');
}

/**
 * Checks whether a 10-digit mobile number already has a stored SmartPay account.
 */
function useMobileAccountStatus(mobile, enabled = true) {
  const [statusInfo, setStatusInfo] = useState(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    const clean = String(mobile || '').trim();
    if (!enabled || clean.length !== 10) {
      setStatusInfo(null);
      setChecking(false);
      return undefined;
    }

    let cancelled = false;
    setChecking(true);
    const timer = setTimeout(async () => {
      try {
        const res = await api.get('/auth/signup/status', { params: { mobile: clean } });
        if (!cancelled) {
          setStatusInfo(res.data?.data || null);
        }
      } catch {
        if (!cancelled) {
          setStatusInfo(null);
        }
      } finally {
        if (!cancelled) {
          setChecking(false);
        }
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mobile, enabled]);

  return { statusInfo, checking };
}

export function LoginPage() {
  const [searchParams] = useSearchParams();
  const [mobile, setMobile] = useState(() => (searchParams.get('mobile') || '').replace(/\D/g, '').slice(0, 10));
  const [otp, setOtp] = useState('');
  const [otpRequested, setOtpRequested] = useState(false);
  const [otpStatus, setOtpStatus] = useState(null);
  const [unregisteredPrompt, setUnregisteredPrompt] = useState(false);
  const [otpLoading, setOtpLoading] = useState(false);

  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { isPhoneUI } = useSmartPayTheme();
  const { statusInfo: mobileAccountStatus, checking: checkingStatus } = useMobileAccountStatus(
    mobile,
    !otpRequested && !unregisteredPrompt
  );

  async function handleRequestOtp(e) {
    if (e) e.preventDefault();
    const cleanMobile = mobile.trim();
    if (!/^\d{10}$/.test(cleanMobile)) {
      toast.error('Mobile number must be 10 numbers only (no more than 10 numbers).');
      return;
    }
    setOtpLoading(true);
    setUnregisteredPrompt(false);
    try {
      const res = await api.post('/auth/login-otp/start', { mobile: cleanMobile });
      setOtpStatus(res.data.data);
      setOtpRequested(true);
      toast.success(
        res.data.data.smsDelivered
          ? `Unique OTP sent via SMS to ${cleanMobile}`
          : 'Unique login OTP generated (Simulated Dev Mode)'
      );
    } catch (err) {
      if (err.response?.status === 404 || err.response?.data?.code === 'USER_NOT_FOUND') {
        setOtpRequested(false);
        setUnregisteredPrompt(true);
      } else {
        toast.error(err.response?.data?.message || 'Unable to send OTP');
      }
    } finally {
      setOtpLoading(false);
    }
  }

  async function handleVerifyOtpLogin(e) {
    e.preventDefault();
    const cleanMobile = mobile.trim();
    if (!/^\d{10}$/.test(cleanMobile)) {
      toast.error('Mobile number must be 10 numbers only (no more than 10 numbers).');
      return;
    }
    setOtpLoading(true);
    try {
      const deviceMeta = getOrCreateDeviceMetadata();
      const res = await api.post('/auth/login-otp/verify', {
        mobile: cleanMobile,
        otp: otp.trim(),
        ...deviceMeta,
      });
      dispatch(setAuthSession(res.data.data));
      toast.success('Signed in via mobile OTP!');
      navigate('/');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Invalid OTP');
    } finally {
      setOtpLoading(false);
    }
  }

  return (
    <div className={`relative flex min-h-screen flex-col items-center justify-center ${isPhoneUI ? 'p-3 py-5' : 'p-4'}`}>
      <div className="mb-3 flex w-full max-w-4xl items-center justify-between gap-2 md:justify-end">
        <div className="flex-1 md:hidden">
          <InlineMobileThemeBar compact />
        </div>
        <div className="hidden items-center gap-2 md:flex">
          <ThemeSwitcher />
        </div>
      </div>

      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        className="sp-surface grid w-full max-w-4xl grid-cols-1 overflow-hidden rounded-3xl border border-[var(--sp-border)] bg-[var(--sp-surface)] shadow-2xl md:grid-cols-2"
      >
        <div className={`sp-retro-hero relative flex flex-col justify-between overflow-hidden text-white ${isPhoneUI ? 'p-5' : 'p-8'}`}>
          {/* Retro-Futurism Horizon Sun & Perspective Grid Backdrop */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-24 flex justify-center overflow-hidden"
          >
            <div className="sp-retro-sun h-36 w-36 rounded-full opacity-45" />
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-24 h-px bg-gradient-to-r from-transparent via-cyan-300/70 to-transparent"
          />
          <div
            aria-hidden="true"
            className="sp-retro-grid pointer-events-none absolute inset-x-0 bottom-0 h-28 opacity-45"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -left-10 -top-10 h-40 w-40 rounded-full bg-fuchsia-500/25 blur-2xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-10 top-12 h-36 w-36 rounded-full bg-cyan-400/20 blur-2xl"
          />

          <div className="relative">
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-black/30 px-3 py-1 font-mono text-[11px] font-semibold tracking-wider text-cyan-200 backdrop-blur-xs">
              <span className="h-2 w-2 rounded-full bg-cyan-300 shadow-[0_0_8px_#22d3ee]" />
              SMARTPAY // RETRO-FUTURE RAIL
            </div>
            <h1 className={`mt-4 font-extrabold leading-tight tracking-tight ${isPhoneUI ? 'text-xl' : 'mt-6 text-3xl'}`}>
              Next-Era{' '}
              <span className="bg-gradient-to-r from-cyan-200 via-white to-fuchsia-200 bg-clip-text text-transparent">
                Digital Payments
              </span>
            </h1>
            {!isPhoneUI && (
              <p className="mt-3 text-sm leading-relaxed text-slate-200/90">
                Sign in securely via mobile OTP, or launch your account with a linked bank and 4-digit PIN protection.
              </p>
            )}
          </div>

          <div className={`relative rounded-2xl border border-cyan-300/25 bg-black/35 p-3.5 text-xs backdrop-blur-md ${isPhoneUI ? 'mt-4' : 'mt-8 p-4'}`}>
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 font-mono text-[11px] font-bold tracking-wider text-cyan-200">
                <Sparkles className="h-3.5 w-3.5 text-fuchsia-300" />
                CORE SYSTEMS // ONLINE
              </p>
              <span className="rounded-full border border-fuchsia-300/35 bg-fuchsia-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-fuchsia-200">
                PIN ARMED
              </span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {HERO_HIGHLIGHTS.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="sp-retro-hud-card rounded-xl p-2.5 transition"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="flex items-center gap-1.5 font-mono text-[11px] font-bold tracking-wide text-cyan-100">
                        <Icon className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
                        <span className="truncate">{item.title}</span>
                      </span>
                      <span className="font-mono text-[9px] text-fuchsia-300/80">{item.code}</span>
                    </div>
                    {!isPhoneUI && (
                      <p className="mt-1 text-[11px] leading-snug text-slate-200/80">
                        {item.desc}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="mt-3 flex items-center justify-center gap-2 border-t border-cyan-300/20 pt-2.5 font-mono text-[10px] tracking-wider text-cyan-100/80">
              <Lock className="h-3 w-3 shrink-0 text-fuchsia-300" />
              256-BIT SESSION • PIN SHIELD • REAL-TIME LEDGER
            </p>
          </div>
        </div>

        <div className="p-5 sm:p-8">
          <SmartPayLogo animateLogo />
          <div className="mt-5">
            <h2 className="text-xl font-bold text-[var(--sp-text)]">
              Sign In with Mobile Number
            </h2>
            <p className="mt-0.5 text-xs text-[var(--sp-muted)]">
              Existing users sign in with OTP • New numbers are guided to Create Account
            </p>
          </div>

          <div className="mt-5 space-y-4">
            {unregisteredPrompt ? (
              <motion.div
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                className="space-y-4 rounded-2xl border p-4"
                style={{
                  backgroundColor: 'var(--sp-primary-soft)',
                  borderColor: 'color-mix(in srgb, var(--sp-primary) 32%, transparent)',
                }}
              >
                <div className="flex items-start gap-3">
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white"
                    style={{ background: 'var(--sp-btn-gradient)' }}
                  >
                    <UserPlus className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[var(--sp-text)]">
                      No Account Found for {mobile}
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--sp-muted)]">
                      This mobile number has not been created on SmartPay yet. Create your account, select your bank to receive your own simulated bank account number, and set your 4-digit PIN.
                    </p>
                  </div>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <MotionButton
                    type="button"
                    onClick={() => navigate(`/register?mobile=${encodeURIComponent(mobile.trim())}`)}
                    className="flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold"
                  >
                    <span>Create Account</span>
                    <ArrowRight className="h-4 w-4" />
                  </MotionButton>
                  <button
                    type="button"
                    onClick={() => setUnregisteredPrompt(false)}
                    className="rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface)] px-4 py-2.5 text-xs font-semibold text-[var(--sp-text)] hover:bg-[var(--sp-surface-muted)]"
                  >
                    Change Number
                  </button>
                </div>
              </motion.div>
            ) : !otpRequested ? (
              <form onSubmit={handleRequestOtp} className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[var(--sp-text)]">
                    Mobile Number
                  </label>
                  <div className="relative">
                    <Phone className="absolute left-3 top-3 h-4 w-4 text-[var(--sp-muted)]" />
                    <input
                      type="tel"
                      inputMode="numeric"
                      required
                      value={mobile}
                      onChange={(e) => setMobile(e.target.value.replace(/\D/g, ''))}
                      className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] py-2.5 pl-10 pr-3 text-sm text-[var(--sp-text)] outline-none focus:border-[var(--sp-primary)]"
                      placeholder="Enter 10-digit mobile number"
                    />
                  </div>
                  {mobile.length > 10 && (
                    <p className="mt-1 text-[11px] font-semibold" style={{ color: 'var(--sp-error-ink)' }}>
                      Only 10 numbers allowed — no more than 10 numbers ({mobile.length}/10).
                    </p>
                  )}
                  {mobile.length > 0 && mobile.length < 10 && (
                    <p className="mt-1 text-[11px] text-[var(--sp-muted)]">
                      Enter a 10-digit mobile number ({mobile.length}/10)
                    </p>
                  )}
                  {mobile.trim().length === 10 && !checkingStatus && mobileAccountStatus && (
                    <div
                      className="mt-2 flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                      style={
                        mobileAccountStatus.alreadyCreated
                          ? {
                              backgroundColor: 'var(--sp-success-soft)',
                              borderColor: 'color-mix(in srgb, var(--sp-success) 35%, transparent)',
                              color: 'var(--sp-success-ink)',
                            }
                          : {
                              backgroundColor: 'var(--sp-surface-muted)',
                              borderColor: 'var(--sp-border)',
                              color: 'var(--sp-muted)',
                            }
                      }
                    >
                      <span className="flex items-center gap-1.5 font-semibold">
                        {mobileAccountStatus.alreadyCreated && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
                        {mobileAccountStatus.alreadyCreated
                          ? `Account Already Created (${mobileAccountStatus.account?.fullName || mobileAccountStatus.account?.smartPayId})`
                          : 'No account found yet — tap Continue to Create Account'}
                      </span>
                    </div>
                  )}
                </div>
                <MotionButton
                  type="submit"
                  disabled={otpLoading || mobile.trim().length !== 10}
                  className="flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold disabled:opacity-60"
                >
                  <span>{otpLoading ? 'Checking number...' : 'Continue with OTP'}</span>
                  <ArrowRight className="h-4 w-4" />
                </MotionButton>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtpLogin} className="space-y-3.5">
                <div className="rounded-xl bg-[var(--sp-surface-muted)] px-3 py-2 text-xs text-[var(--sp-muted)]">
                  Mobile Number: <strong className="text-[var(--sp-text)]">{mobile}</strong>{' '}
                  •{' '}
                  <span className="font-semibold" style={{ color: 'var(--sp-success-ink)' }}>
                    ✓ Account Already Created
                    {otpStatus?.account?.fullName ? ` (${otpStatus.account.fullName})` : ''}
                  </span>
                </div>

                {otpStatus?.devSimulatedOtp && (
                  <div
                    className="rounded-xl border p-3 text-xs"
                    style={{
                      backgroundColor: 'var(--sp-warning-soft)',
                      borderColor: 'color-mix(in srgb, var(--sp-warning) 40%, transparent)',
                      color: 'var(--sp-text)',
                    }}
                  >
                    <p className="font-bold">Simulated Dev SMS (No SMS Gateway Configured)</p>
                    <p className="mt-1">
                      Unique OTP:{' '}
                      <code className="rounded bg-[var(--sp-surface)] px-2 py-0.5 font-extrabold tracking-widest">
                        {otpStatus.devSimulatedOtp}
                      </code>
                    </p>
                    {otpStatus.smsError && (
                      <p className="mt-1 text-[10px]" style={{ color: 'var(--sp-error-ink)' }}>
                        {otpStatus.smsError}
                      </p>
                    )}
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-semibold">Enter 6-Digit OTP</label>
                  <input
                    type="text"
                    required
                    inputMode="numeric"
                    maxLength={6}
                    autoFocus
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="••••••"
                    className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-3 py-2.5 text-center text-lg font-bold tracking-widest text-[var(--sp-text)] outline-none focus:border-[var(--sp-primary)]"
                  />
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setOtpRequested(false);
                      setOtp('');
                    }}
                    className="rounded-xl border border-[var(--sp-border)] px-3 py-2 text-xs font-semibold text-[var(--sp-text)]"
                  >
                    Change No.
                  </button>
                  <button
                    type="button"
                    onClick={handleRequestOtp}
                    disabled={otpLoading}
                    className="rounded-xl border border-[var(--sp-border)] px-3 py-2 text-xs font-semibold text-[var(--sp-text)]"
                  >
                    Resend
                  </button>
                  <MotionButton
                    type="submit"
                    disabled={otpLoading || otp.length !== 6}
                    className="flex-1 rounded-xl py-2.5 text-sm font-bold disabled:opacity-60"
                  >
                    {otpLoading ? 'Verifying...' : 'Verify OTP & Login'}
                  </MotionButton>
                </div>
              </form>
            )}
          </div>

          <p className="mt-6 text-center text-xs text-[var(--sp-muted)]">
            New to SmartPay?{' '}
            <Link to="/register" className="font-semibold hover:underline" style={{ color: 'var(--sp-primary-ink)' }}>
              Create Account
            </Link>
          </p>
        </div>
      </motion.div>
    </div>
  );
}

/**
 * 4-Step Sequential Account Onboarding:
 * Step 1: Mobile Number + OTP Verification
 * Step 2: Create SmartPay Account Profile
 * Step 3: Select Bank -> Create Bank Account -> Display Own Generated Bank Account Number
 * Step 4: Create 4-Digit Simulated SmartPay PIN -> Home Page (/)
 */
export function RegisterPage() {
  const [searchParams] = useSearchParams();
  const [step, setStep] = useState(1);

  // Step 1: Mobile + OTP
  const [mobile, setMobile] = useState(() => (searchParams.get('mobile') || '').replace(/\D/g, '').slice(0, 10));
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState('');
  const [smsStatus, setSmsStatus] = useState(null);
  const [mobileAlreadyExists, setMobileAlreadyExists] = useState(false);
  const [existingAccountInfo, setExistingAccountInfo] = useState(null);
  const [step2DuplicateInfo, setStep2DuplicateInfo] = useState(null);
  const [onboardingToken, setOnboardingToken] = useState('');

  // Step 2: Create Account
  const [accountType, setAccountType] = useState('CUSTOMER');
  const [fullName, setFullName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [email, setEmail] = useState('');

  // Step 3: Select Bank & View Own Account Number
  const [selectedBankName, setSelectedBankName] = useState(BANK_DIRECTORY[0].name);
  const [customBankName, setCustomBankName] = useState('');
  const [ifscCode, setIfscCode] = useState(BANK_DIRECTORY[0].ifsc);
  const [createdBank, setCreatedBank] = useState(null);

  // Step 4: Create 4-Digit Simulated SmartPay PIN
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPin, setShowPin] = useState(false);

  const [submitting, setSubmitting] = useState(false);

  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { isPhoneUI } = useSmartPayTheme();
  const { statusInfo: mobileSignupStatus } = useMobileAccountStatus(mobile, step === 1 && !otpSent);

  const isAlreadyCreated = Boolean(mobileAlreadyExists || mobileSignupStatus?.alreadyCreated);
  const resolvedExistingAccount = existingAccountInfo || mobileSignupStatus?.account || null;

  function handleOnboardingError(err, fallbackMsg) {
    if (err.response?.data?.code === 'ONBOARDING_EXPIRED') {
      toast.error(err.response.data.message);
      setStep(1);
      setOtpSent(false);
      setOtp('');
      setOnboardingToken('');
      setCreatedBank(null);
      setStep2DuplicateInfo(null);
      return;
    }
    if (err.response?.status === 409 || err.response?.data?.code === 'ACCOUNT_EXISTS') {
      setStep2DuplicateInfo(err.response?.data?.details || { alreadyCreated: true });
    }
    toast.error(err.response?.data?.message || fallbackMsg);
  }

  async function handleSendSignupOtp(e) {
    if (e) e.preventDefault();
    if (isAlreadyCreated) return;
    const cleanMobile = mobile.trim();
    if (!/^\d{10}$/.test(cleanMobile)) {
      toast.error('Mobile number must be 10 numbers only (no more than 10 numbers).');
      return;
    }
    setSubmitting(true);
    setMobileAlreadyExists(false);
    setExistingAccountInfo(null);
    try {
      const res = await api.post('/auth/signup/start', { mobile: cleanMobile });
      setSmsStatus(res.data.data);
      setOtpSent(true);
      toast.success(
        res.data.data.smsDelivered
          ? `Verification OTP sent to ${mobile}`
          : 'Unique OTP generated (Simulated Dev Mode)'
      );
    } catch (err) {
      if (err.response?.data?.code === 'MOBILE_EXISTS' || err.response?.status === 409) {
        setMobileAlreadyExists(true);
        setExistingAccountInfo(err.response?.data?.details || null);
      }
      toast.error(err.response?.data?.message || 'Unable to generate verification OTP');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifySignupOtp(e) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await api.post('/auth/signup/verify-otp', {
        mobile: mobile.trim(),
        otp: otp.trim(),
      });
      setOnboardingToken(res.data.data.onboardingToken);
      toast.success('Mobile verified! Now create your SmartPay account.');
      setStep(2);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Invalid OTP');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateAccount(e) {
    e.preventDefault();
    setSubmitting(true);
    setStep2DuplicateInfo(null);
    try {
      await api.post('/auth/signup/account', {
        onboardingToken,
        fullName: fullName.trim(),
        email: email.trim(),
        accountType,
        businessName: accountType === 'MERCHANT' ? businessName.trim() : '',
      });
      toast.success('Account created! Now select a bank to generate your account number.');
      setStep(3);
    } catch (err) {
      handleOnboardingError(err, 'Unable to save account details');
    } finally {
      setSubmitting(false);
    }
  }

  function selectDirectoryBank(bank) {
    setSelectedBankName(bank.name);
    setIfscCode(bank.ifsc);
  }

  async function handleCreateBankAccount(e) {
    e.preventDefault();
    const resolvedBankName = selectedBankName === 'OTHER' ? customBankName.trim() : selectedBankName;
    if (!resolvedBankName || resolvedBankName.length < 2) {
      toast.error('Please enter or select your bank name');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.post('/auth/signup/bank', {
        onboardingToken,
        bankName: resolvedBankName,
        ifscCode: ifscCode.trim().toUpperCase(),
      });
      setCreatedBank(res.data.data);
      toast.success('Simulated bank account created!');
    } catch (err) {
      handleOnboardingError(err, 'Unable to create simulated bank account');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreatePinAndFinish(e) {
    e.preventDefault();
    if (!/^\d{4}$/.test(pin)) {
      toast.error('Enter a valid 4-digit PIN');
      return;
    }
    if (pin !== confirmPin) {
      toast.error('PIN and Confirm PIN do not match');
      return;
    }
    if (pin === '0000') {
      toast.error('Please choose a personal 4-digit PIN other than 0000');
      return;
    }

    setSubmitting(true);
    try {
      const deviceMeta = getOrCreateDeviceMetadata();
      const res = await api.post('/auth/signup/complete', {
        onboardingToken,
        transactionPin: pin,
        ...deviceMeta,
      });
      dispatch(setAuthSession(res.data.data));
      toast.success('Account, bank & PIN ready! Welcome to SmartPay.');
      navigate('/');
    } catch (err) {
      handleOnboardingError(err, 'Unable to complete SmartPay setup');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className={`relative flex min-h-screen flex-col items-center justify-center ${isPhoneUI ? 'p-3 py-5' : 'p-4'}`}>
      <div className="mb-3 flex w-full max-w-lg items-center justify-between gap-2 md:justify-end">
        <div className="flex-1 md:hidden">
          <InlineMobileThemeBar compact />
        </div>
        <div className="hidden items-center gap-2 md:flex">
          <ThemeSwitcher />
        </div>
      </div>

      <Card className="w-full max-w-lg" padding="p-5 sm:p-8" animateIn>
        <SmartPayLogo animateLogo />

        {/* 4-Step Stepper */}
        <div className="mt-5 grid grid-cols-4 gap-1 border-b border-[var(--sp-border)] pb-4">
          {SIGNUP_STEPS.map((s) => {
            const active = step === s.num;
            const completed = step > s.num;
            return (
              <div key={s.num} className="flex flex-col items-center gap-1 text-center">
                <span
                  style={
                    active || completed
                      ? { background: 'var(--sp-btn-gradient)', color: '#FFFFFF' }
                      : undefined
                  }
                  className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                    active || completed
                      ? 'shadow-xs'
                      : 'bg-[var(--sp-surface-muted)] text-[var(--sp-muted)]'
                  }`}
                >
                  {completed ? <CheckCircle2 className="h-4 w-4" /> : s.num}
                </span>
                <span
                  style={active || completed ? { color: 'var(--sp-primary-ink)' } : undefined}
                  className={`text-[11px] font-semibold ${
                    active || completed ? '' : 'text-[var(--sp-muted)]'
                  }`}
                >
                  {s.label}
                </span>
              </div>
            );
          })}
        </div>

        {/* STEP 1: MOBILE NUMBER + OTP */}
        {step === 1 && (
          <motion.div
            key="reg-step-1"
            initial={{ opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            className="mt-5"
          >
            {!otpSent ? (
              <>
                <h2 className="text-xl font-bold text-[var(--sp-text)]">Create Your Account</h2>
                <p className="mt-1 text-xs text-[var(--sp-muted)]">
                  Step 1 of 4: Verify your 10-digit mobile number with an OTP.
                </p>

                {isAlreadyCreated && (
                  <div
                    className="mt-3 rounded-xl border p-3.5 text-xs text-[var(--sp-text)]"
                    style={{
                      backgroundColor: 'var(--sp-success-soft)',
                      borderColor: 'color-mix(in srgb, var(--sp-success) 35%, transparent)',
                    }}
                  >
                    <div className="flex items-center gap-2 font-bold" style={{ color: 'var(--sp-success-ink)' }}>
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>Account Already Created</span>
                    </div>
                    <p className="mt-1 text-[var(--sp-text)]">
                      An account for <strong>{mobile}</strong>
                      {resolvedExistingAccount?.fullName
                        ? ` (${resolvedExistingAccount.fullName} • ${resolvedExistingAccount.smartPayId})`
                        : ''}{' '}
                      is already created and stored in SmartPay.
                    </p>
                    <MotionButton
                      type="button"
                      onClick={() => navigate(`/login?mobile=${encodeURIComponent(mobile.trim())}`)}
                      className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold"
                    >
                      <span>Sign In with Existing Account</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </MotionButton>
                  </div>
                )}

                <form onSubmit={handleSendSignupOtp} className="mt-4 space-y-4">
                  <div>
                    <label className="mb-1 block text-xs font-semibold">Mobile Number</label>
                    <div className="relative">
                      <Phone className="absolute left-3 top-2.5 h-4 w-4 text-[var(--sp-muted)]" />
                      <input
                        type="tel"
                        inputMode="numeric"
                        required
                        value={mobile}
                        onChange={(e) => {
                          setMobile(e.target.value.replace(/\D/g, ''));
                          setMobileAlreadyExists(false);
                          setExistingAccountInfo(null);
                        }}
                        className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] py-2.5 pl-9 pr-3 text-sm text-[var(--sp-text)] outline-none focus:border-[var(--sp-primary)]"
                        placeholder="9876501234"
                      />
                    </div>
                    {mobile.length > 10 && (
                      <p className="mt-1 text-[11px] font-semibold" style={{ color: 'var(--sp-error-ink)' }}>
                        Only 10 numbers allowed — no more than 10 numbers ({mobile.length}/10).
                      </p>
                    )}
                    {mobile.length > 0 && mobile.length < 10 && (
                      <p className="mt-1 text-[11px] text-[var(--sp-muted)]">
                        Enter a 10-digit mobile number ({mobile.length}/10)
                      </p>
                    )}
                  </div>
                  <MotionButton
                    type="submit"
                    disabled={submitting || mobile.trim().length !== 10 || isAlreadyCreated}
                    className="flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold disabled:opacity-60"
                  >
                    <span>
                      {isAlreadyCreated
                        ? 'Account Already Created — Use Sign In Above'
                        : submitting
                        ? 'Generating OTP...'
                        : 'Send Verification OTP'}
                    </span>
                    {!isAlreadyCreated && <ArrowRight className="h-4 w-4" />}
                  </MotionButton>
                </form>
              </>
            ) : (
              <>
                <h2 className="text-xl font-bold text-[var(--sp-text)]">Verify Mobile Number</h2>
                <p className="mt-1 text-xs text-[var(--sp-muted)]">
                  Enter the 6-digit OTP generated for <strong>{mobile}</strong>.
                </p>

                {smsStatus?.devSimulatedOtp && (
                  <div
                    className="mt-3 rounded-xl border p-3 text-xs text-[var(--sp-text)]"
                    style={{
                      backgroundColor: 'var(--sp-warning-soft)',
                      borderColor: 'color-mix(in srgb, var(--sp-warning) 35%, transparent)',
                    }}
                  >
                    <p className="font-bold">Simulated Dev SMS Preview (No SMS gateway configured)</p>
                    <p className="mt-1">
                      Verification OTP:{' '}
                      <code className="rounded bg-[var(--sp-surface)] px-2 py-0.5 text-sm font-extrabold tracking-widest">
                        {smsStatus.devSimulatedOtp}
                      </code>
                    </p>
                  </div>
                )}

                <form onSubmit={handleVerifySignupOtp} className="mt-4 space-y-4">
                  <div>
                    <label className="mb-1 block text-xs font-semibold">6-Digit OTP</label>
                    <input
                      type="text"
                      required
                      inputMode="numeric"
                      maxLength={6}
                      autoFocus
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="••••••"
                      className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-3 py-2.5 text-center text-lg font-bold tracking-widest text-[var(--sp-text)] outline-none focus:border-[var(--sp-primary)]"
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setOtpSent(false);
                        setOtp('');
                      }}
                      className="rounded-xl border border-[var(--sp-border)] px-3 py-2.5 text-xs font-semibold text-[var(--sp-text)]"
                    >
                      Change No.
                    </button>
                    <button
                      type="button"
                      onClick={handleSendSignupOtp}
                      disabled={submitting}
                      className="rounded-xl border border-[var(--sp-border)] px-3 py-2.5 text-xs font-semibold text-[var(--sp-text)]"
                    >
                      Resend
                    </button>
                    <MotionButton
                      type="submit"
                      disabled={submitting || otp.length !== 6}
                      className="flex-1 rounded-xl py-2.5 text-sm font-bold disabled:opacity-60"
                    >
                      {submitting ? 'Verifying...' : 'Verify OTP & Continue'}
                    </MotionButton>
                  </div>
                </form>
              </>
            )}
          </motion.div>
        )}

        {/* STEP 2: CREATE ACCOUNT PROFILE */}
        {step === 2 && (
          <motion.div
            key="reg-step-2"
            initial={{ opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            className="mt-5"
          >
            <h2 className="text-xl font-bold text-[var(--sp-text)]">Create Your Account</h2>
            <p className="mt-1 text-xs text-[var(--sp-muted)]">
              Step 2 of 4: Verified mobile <strong>{mobile}</strong>. Enter your profile details.
            </p>

            {step2DuplicateInfo && (
              <div
                className="mt-3 rounded-xl border p-3.5 text-xs text-[var(--sp-text)]"
                style={{
                  backgroundColor: 'var(--sp-success-soft)',
                  borderColor: 'color-mix(in srgb, var(--sp-success) 35%, transparent)',
                }}
              >
                <div className="flex items-center gap-2 font-bold" style={{ color: 'var(--sp-success-ink)' }}>
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>Account Already Created</span>
                </div>
                <p className="mt-1">
                  This mobile number or email already belongs to a saved SmartPay account
                  {step2DuplicateInfo.smartPayId ? ` (${step2DuplicateInfo.smartPayId})` : ''}.
                </p>
                <button
                  type="button"
                  onClick={() => navigate(`/login?mobile=${encodeURIComponent(mobile.trim())}`)}
                  className="mt-2 inline-flex items-center gap-1 font-bold hover:underline"
                  style={{ color: 'var(--sp-success-ink)' }}
                >
                  Sign In with Existing Account <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <form onSubmit={handleCreateAccount} className="mt-4 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold">Account Type</label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { value: 'CUSTOMER', label: 'Personal Customer', icon: User },
                    { value: 'MERCHANT', label: 'Merchant Business', icon: Store },
                  ].map((opt) => {
                    const Icon = opt.icon;
                    const active = accountType === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setAccountType(opt.value)}
                        style={
                          active
                            ? {
                                backgroundColor: 'var(--sp-primary-soft)',
                                borderColor: 'var(--sp-primary)',
                                color: 'var(--sp-primary-ink)',
                              }
                            : undefined
                        }
                        className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                          active ? '' : 'border-[var(--sp-border)] text-[var(--sp-muted)]'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold">Full Name</label>
                <div className="relative">
                  <User className="absolute left-3 top-2.5 h-4 w-4 text-[var(--sp-muted)]" />
                  <input
                    type="text"
                    required
                    minLength={2}
                    autoFocus
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Enter your full name"
                    className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] py-2.5 pl-9 pr-3 text-sm text-[var(--sp-text)] outline-none focus:border-[var(--sp-primary)]"
                  />
                </div>
              </div>

              {accountType === 'MERCHANT' && (
                <div>
                  <label className="mb-1 block text-xs font-semibold">Business Name</label>
                  <div className="relative">
                    <Store className="absolute left-3 top-2.5 h-4 w-4 text-[var(--sp-muted)]" />
                    <input
                      type="text"
                      required
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      placeholder="e.g. Sharma Kirana Store"
                      className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] py-2.5 pl-9 pr-3 text-sm text-[var(--sp-text)] outline-none focus:border-[var(--sp-primary)]"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold">
                  Email Address <span className="font-normal text-[var(--sp-muted)]">(Optional)</span>
                </label>
                <div className="relative">
                  <Mail className="absolute left-3 top-2.5 h-4 w-4 text-[var(--sp-muted)]" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] py-2.5 pl-9 pr-3 text-sm text-[var(--sp-text)] outline-none focus:border-[var(--sp-primary)]"
                  />
                </div>
              </div>

              <MotionButton
                type="submit"
                disabled={submitting || fullName.trim().length < 2}
                className="flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold disabled:opacity-60"
              >
                <span>{submitting ? 'Creating Account...' : 'Create Account'}</span>
                <ArrowRight className="h-4 w-4" />
              </MotionButton>
            </form>
          </motion.div>
        )}

        {/* STEP 3: SELECT BANK -> CREATE BANK ACCOUNT -> SHOW OWN GENERATED ACCOUNT NUMBER */}
        {step === 3 && (
          <motion.div
            key="reg-step-3"
            initial={{ opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            className="mt-5"
          >
            {!createdBank ? (
              <>
                <h2 className="text-xl font-bold text-[var(--sp-text)]">Select Your Bank</h2>
                <p className="mt-1 text-xs text-[var(--sp-muted)]">
                  Step 3 of 4: Choose your bank to open & link your own simulated bank account number.
                </p>

                <form onSubmit={handleCreateBankAccount} className="mt-4 space-y-4">
                  <div className="grid max-h-52 grid-cols-2 gap-2 overflow-y-auto pr-1">
                    {BANK_DIRECTORY.map((bank) => {
                      const active = selectedBankName === bank.name;
                      return (
                        <button
                          key={bank.name}
                          type="button"
                          onClick={() => selectDirectoryBank(bank)}
                          style={
                            active
                              ? {
                                  backgroundColor: 'var(--sp-primary-soft)',
                                  borderColor: 'var(--sp-primary)',
                                  color: 'var(--sp-primary-ink)',
                                }
                              : undefined
                          }
                          className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                            active ? '' : 'border-[var(--sp-border)] text-[var(--sp-text)] hover:border-[var(--sp-primary)]/40'
                          }`}
                        >
                          <Landmark className="h-4 w-4 shrink-0" />
                          <span className="truncate font-semibold">{bank.name}</span>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedBankName('OTHER');
                        setIfscCode('');
                      }}
                      style={
                        selectedBankName === 'OTHER'
                          ? {
                              backgroundColor: 'var(--sp-primary-soft)',
                              borderColor: 'var(--sp-primary)',
                              color: 'var(--sp-primary-ink)',
                            }
                          : undefined
                      }
                      className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                        selectedBankName === 'OTHER'
                          ? ''
                          : 'border-[var(--sp-border)] text-[var(--sp-text)] hover:border-[var(--sp-primary)]/40'
                      }`}
                    >
                      <Landmark className="h-4 w-4 shrink-0" />
                      <span className="font-semibold">Other Bank</span>
                    </button>
                  </div>

                  {selectedBankName === 'OTHER' && (
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Custom Bank Name</label>
                      <input
                        type="text"
                        required
                        value={customBankName}
                        onChange={(e) => setCustomBankName(e.target.value)}
                        placeholder="Enter bank name"
                        className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-3 py-2.5 text-sm text-[var(--sp-text)] outline-none focus:border-[var(--sp-primary)]"
                      />
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-xs font-semibold">
                      IFSC Code <span className="font-normal text-[var(--sp-muted)]">(Auto-generated if left blank)</span>
                    </label>
                    <input
                      type="text"
                      value={ifscCode}
                      onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                      placeholder="e.g. SBIN0001024"
                      className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-3 py-2 text-sm uppercase text-[var(--sp-text)] outline-none focus:border-[var(--sp-primary)]"
                    />
                  </div>

                  <MotionButton
                    type="submit"
                    disabled={submitting}
                    className="flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold disabled:opacity-60"
                  >
                    <span>{submitting ? 'Creating Bank Account...' : 'Create Bank Account'}</span>
                    <ArrowRight className="h-4 w-4" />
                  </MotionButton>
                </form>
              </>
            ) : (
              <motion.div
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                className="space-y-4"
              >
                <div
                  className="rounded-2xl border p-5"
                  style={{
                    backgroundColor: 'var(--sp-success-soft)',
                    borderColor: 'color-mix(in srgb, var(--sp-success) 35%, transparent)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--sp-success-ink)' }}>
                      <CheckCircle2 className="h-4 w-4" /> Bank Account Created
                    </span>
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                      style={{ backgroundColor: 'var(--sp-warning-soft)', color: 'var(--sp-warning-ink)' }}
                    >
                      SIMULATED BANK A/C
                    </span>
                  </div>

                  <p className="mt-3 text-xs text-[var(--sp-muted)]">Your Bank Account Number</p>
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--sp-surface)] px-3.5 py-2.5 shadow-xs">
                    <span className="break-all font-mono text-base font-extrabold tracking-wider text-[var(--sp-text)] sm:text-lg">
                      {formatAccountNumber(createdBank.simulatedAccountNumber)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(createdBank.simulatedAccountNumber);
                        toast.success('Bank account number copied');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[var(--sp-surface-muted)] px-2.5 py-1 text-[11px] font-semibold text-[var(--sp-text)]"
                    >
                      <Copy className="h-3 w-3" /> Copy
                    </button>
                  </div>

                  <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <dt className="text-[var(--sp-muted)]">Bank Name</dt>
                      <dd className="font-bold text-[var(--sp-text)]">{createdBank.bankName}</dd>
                    </div>
                    <div>
                      <dt className="text-[var(--sp-muted)]">IFSC Code</dt>
                      <dd className="font-mono font-bold text-[var(--sp-text)]">{createdBank.ifscCode}</dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-[var(--sp-muted)]">Account Holder</dt>
                      <dd className="font-bold text-[var(--sp-text)]">{createdBank.accountHolderName}</dd>
                    </div>
                  </dl>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setCreatedBank(null)}
                    className="rounded-xl border border-[var(--sp-border)] px-3.5 py-2.5 text-xs font-semibold text-[var(--sp-text)]"
                  >
                    Change Bank
                  </button>
                  <MotionButton
                    onClick={() => setStep(4)}
                    className="flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold"
                  >
                    <span>Continue to Create PIN</span>
                    <ArrowRight className="h-4 w-4" />
                  </MotionButton>
                </div>
              </motion.div>
            )}
          </motion.div>
        )}

        {/* STEP 4: CREATE 4-DIGIT SIMULATED SMARTPAY PIN -> HOME PAGE */}
        {step === 4 && (
          <motion.div
            key="reg-step-4"
            initial={{ opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            className="mt-5"
          >
            <h2 className="text-xl font-bold text-[var(--sp-text)]">Create Your SmartPay PIN</h2>
            <p className="mt-1 text-xs text-[var(--sp-muted)]">
              Step 4 of 4: Set your personal 4-digit PIN for{' '}
              <strong>
                {createdBank?.bankName} (••••{createdBank?.accountLast4})
              </strong>
              .
            </p>

            <form onSubmit={handleCreatePinAndFinish} className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold">Create 4-Digit PIN</label>
                <div className="relative">
                  <Lock className="absolute left-3 top-2.5 h-4 w-4 text-[var(--sp-muted)]" />
                  <input
                    type={showPin ? 'text' : 'password'}
                    required
                    inputMode="numeric"
                    maxLength={4}
                    autoFocus
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="••••"
                    className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] py-2.5 pl-9 pr-10 text-center text-lg font-bold tracking-[0.4em] text-[var(--sp-text)] outline-none focus:border-[var(--sp-primary)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin((v) => !v)}
                    className="absolute right-3 top-2.5 text-[var(--sp-muted)]"
                    aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                  >
                    {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold">Confirm 4-Digit PIN</label>
                <input
                  type={showPin ? 'text' : 'password'}
                  required
                  inputMode="numeric"
                  maxLength={4}
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="••••"
                  className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-3 py-2.5 text-center text-lg font-bold tracking-[0.4em] text-[var(--sp-text)] outline-none focus:border-[var(--sp-primary)]"
                />
                {confirmPin.length === 4 && pin !== confirmPin && (
                  <p className="mt-1 text-xs font-semibold" style={{ color: 'var(--sp-error-ink)' }}>
                    PIN entries do not match
                  </p>
                )}
              </div>

              <MotionButton
                type="submit"
                disabled={submitting || pin.length !== 4 || pin !== confirmPin}
                className="flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold disabled:opacity-60"
              >
                <KeyRound className="h-4 w-4" />
                <span>{submitting ? 'Finalizing Account...' : 'Create PIN & Open Home Page'}</span>
              </MotionButton>
            </form>
          </motion.div>
        )}

        <p className="mt-6 text-center text-xs text-[var(--sp-muted)]">
          Already registered?{' '}
          <Link to="/login" className="font-semibold hover:underline" style={{ color: 'var(--sp-primary-ink)' }}>
            Sign in with Mobile OTP
          </Link>
        </p>
      </Card>
    </div>
  );
}

export function ForgotPasswordPage() {
  const [identifier, setIdentifier] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [step, setStep] = useState('request');
  const navigate = useNavigate();
  const { isPhoneUI } = useSmartPayTheme();

  async function handleRequest(e) {
    e.preventDefault();
    try {
      const res = await api.post('/auth/forgot-password', { identifier });
      toast.success(res.data.data.message);
      if (res.data.data.devSimulatedResetToken) {
        setResetToken(res.data.data.devSimulatedResetToken);
      }
      setStep('reset');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Request failed');
    }
  }

  async function handleReset(e) {
    e.preventDefault();
    try {
      await api.post('/auth/reset-password', { token: resetToken, newPassword });
      toast.success('Password reset successfully! Please sign in.');
      navigate('/login');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Reset failed');
    }
  }

  return (
    <div className={`relative flex min-h-screen flex-col items-center justify-center ${isPhoneUI ? 'p-3 py-5' : 'p-4'}`}>
      <div className="mb-3 flex w-full max-w-md items-center justify-between gap-2 md:justify-end">
        <div className="flex-1 md:hidden">
          <InlineMobileThemeBar compact />
        </div>
        <div className="hidden items-center gap-2 md:flex">
          <ThemeSwitcher />
        </div>
      </div>
      <Card className="w-full max-w-md" padding="p-5 sm:p-8" animateIn>
        <SmartPayLogo animateLogo />
        <h2 className="mt-5 text-xl font-bold text-[var(--sp-text)]">
          {step === 'request' ? 'Forgot Password' : 'Reset Your Password'}
        </h2>
        {step === 'request' ? (
          <form onSubmit={handleRequest} className="mt-4 space-y-4">
            <input
              type="text"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="Enter email or mobile number"
              className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-3 py-2.5 text-sm text-[var(--sp-text)] outline-none focus:border-[var(--sp-primary)]"
            />
            <MotionButton type="submit" className="w-full rounded-xl py-2.5 text-sm font-semibold">
              Request Reset Token
            </MotionButton>
          </form>
        ) : (
          <form onSubmit={handleReset} className="mt-4 space-y-4">
            <input
              type="text"
              required
              value={resetToken}
              onChange={(e) => setResetToken(e.target.value)}
              placeholder="Reset token"
              className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-3 py-2.5 text-xs text-[var(--sp-text)] outline-none"
            />
            <input
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New strong password"
              className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-3 py-2.5 text-sm text-[var(--sp-text)] outline-none"
            />
            <MotionButton type="submit" className="w-full rounded-xl py-2.5 text-sm font-semibold">
              Reset Password
            </MotionButton>
          </form>
        )}
        <p className="mt-5 text-center text-xs">
          <Link to="/login" className="font-semibold hover:underline" style={{ color: 'var(--sp-primary-ink)' }}>
            Back to Sign In
          </Link>
        </p>
      </Card>
    </div>
  );
}
