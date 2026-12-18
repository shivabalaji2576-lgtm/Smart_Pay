import React, { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ShieldCheck, Laptop, KeyRound, LogOut, Trash2, UserPlus, Volume2, VolumeX } from 'lucide-react';
import api from '../services/api';
import { fetchCurrentUser, logoutUser } from '../store/slices/authSlice';
import { setTheme } from '../store/slices/themeSlice';
import { ThemePickerPanel } from '../components/common/ThemeSwitcher';
import { Card, Badge } from '../components/common/UI';
import { MotionButton } from '../components/common/MotionPrimitives';
import { formatDateTime } from '../utils/format';
import {
  isPaymentSoundEnabled,
  playPaymentSuccessSound,
  setPaymentSoundEnabled,
  unlockPaymentAudio,
} from '../utils/paymentSound';

export default function ProfilePage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { user, devSimulatedOtp } = useSelector((s) => s.auth);

  const [fullName, setFullName] = useState(user?.fullName || '');
  const [themePref, setThemePref] = useState(user?.themePreference || 'light');
  const [paymentSoundOn, setPaymentSoundOn] = useState(() => isPaymentSoundEnabled());
  const [otpInput, setOtpInput] = useState(devSimulatedOtp || '');
  const [devices, setDevices] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [loginHistory, setLoginHistory] = useState([]);
  const [beneficiaries, setBeneficiaries] = useState([]);
  const [benForm, setBenForm] = useState({ name: '', identifier: '' });
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '' });
  const [pinForm, setPinForm] = useState({ pin: '', currentPin: '' });
  const [savingPin, setSavingPin] = useState(false);
  const [deletePw, setDeletePw] = useState('');

  async function loadSecurityData() {
    try {
      const [dev, ses, lh, ben] = await Promise.all([
        api.get('/users/devices'),
        api.get('/users/sessions'),
        api.get('/users/login-history'),
        api.get('/users/beneficiaries'),
      ]);
      setDevices(dev.data.data.devices || []);
      setSessions(ses.data.data.sessions || []);
      setLoginHistory(lh.data.data.history || []);
      setBeneficiaries(ben.data.data.beneficiaries || []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    if (user?.fullName) {
      setFullName(user.fullName);
    }
  }, [user?.id, user?._id, user?.fullName]);

  useEffect(() => {
    loadSecurityData();
  }, []);

  async function handleUpdateProfile(e) {
    e.preventDefault();
    try {
      const apiTheme = themePref === 'dark' ? 'dark' : 'light';
      await api.put('/users/update', { fullName, themePreference: apiTheme });
      dispatch(setTheme(themePref));
      dispatch(fetchCurrentUser());
      toast.success('Profile updated!');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Update failed');
    }
  }

  async function handleVerifyOtp(e) {
    e.preventDefault();
    try {
      await api.post('/auth/verify', { identifier: user.email, otp: otpInput });
      toast.success('Account verified!');
      dispatch(fetchCurrentUser());
    } catch (err) {
      toast.error(err.response?.data?.message || 'OTP verification failed');
    }
  }

  async function handleResendOtp() {
    try {
      const res = await api.post('/auth/resend-otp', { identifier: user.email });
      const devOtp = res.data.data.devSimulatedOtp;
      if (devOtp) setOtpInput(devOtp);
      toast.success(devOtp ? `Simulated OTP: ${devOtp}` : 'OTP sent');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to resend OTP');
    }
  }

  async function handleChangePassword(e) {
    e.preventDefault();
    try {
      await api.post('/auth/change-password', pwForm);
      toast.success('Password updated!');
      setPwForm({ currentPassword: '', newPassword: '' });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Password change failed');
    }
  }

  async function handleSaveTransactionPin(e) {
    e.preventDefault();
    if (!/^\d{4}$/.test(pinForm.pin)) {
      toast.error('Simulated SmartPay transaction PIN must be 4 digits');
      return;
    }
    setSavingPin(true);
    try {
      const res = await api.post('/users/transaction-pin', pinForm);
      if (res.data?.data?.user) {
        await dispatch(fetchCurrentUser());
      }
      toast.success('Simulated 4-digit SmartPay transaction PIN saved');
      setPinForm({ pin: '', currentPin: '' });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to update transaction PIN');
    } finally {
      setSavingPin(false);
    }
  }

  async function handleAddBeneficiary(e) {
    e.preventDefault();
    try {
      await api.post('/users/beneficiaries', benForm);
      toast.success('Beneficiary saved');
      setBenForm({ name: '', identifier: '' });
      loadSecurityData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save beneficiary');
    }
  }

  async function handleLogoutAll() {
    await api.post('/auth/logout-all');
    await dispatch(logoutUser());
    toast.success('Signed out from all devices');
    navigate('/login');
  }

  async function handleDeleteAccount(e) {
    e.preventDefault();
    try {
      await api.post('/users/delete-account', { password: deletePw });
      await dispatch(logoutUser());
      toast.success('Account deletion processed');
      navigate('/login');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Verification failed');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-extrabold">Profile, Security & Account Settings</h1>
        <p className="text-xs text-[var(--sp-muted)]">Manage personal details, beneficiaries, devices, sessions, and passwords</p>
      </div>

      {!user?.isVerified && (
        <Card className="border-amber-300 bg-amber-50/80 dark:border-amber-900 dark:bg-amber-950/30">
          <h2 className="text-sm font-bold text-[var(--sp-warning-ink)]">Verify Your Account (Simulated OTP Provider)</h2>
          <form onSubmit={handleVerifyOtp} className="mt-3 flex flex-wrap gap-2">
            <input
              type="text"
              required
              value={otpInput}
              onChange={(e) => setOtpInput(e.target.value)}
              placeholder="6-digit OTP"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
            <button type="submit" className="rounded-xl sp-btn-primary bg-[var(--sp-primary)] px-4 py-2 text-xs font-bold text-white">
              Verify OTP
            </button>
            <button type="button" onClick={handleResendOtp} className="rounded-xl border px-3 py-2 text-xs font-semibold">
              Generate Dev OTP
            </button>
          </form>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">Account Information</h2>
            <Badge status={user?.isVerified ? 'VERIFIED' : 'PENDING'}>
              {user?.isVerified ? 'Verified' : 'Unverified'}
            </Badge>
          </div>
          <div className="grid grid-cols-1 gap-2.5 rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/60 sm:grid-cols-2">
            <div className="min-w-0"><span className="text-[var(--sp-muted)]">Email:</span> <p className="break-all font-semibold">{user?.email}</p></div>
            <div className="min-w-0"><span className="text-[var(--sp-muted)]">Mobile:</span> <p className="font-semibold">{user?.mobile}</p></div>
            <div className="min-w-0"><span className="text-[var(--sp-muted)]">SmartPay ID:</span> <p className="break-all font-semibold">{user?.smartPayId}</p></div>
            <div className="min-w-0"><span className="text-[var(--sp-muted)]">Role:</span> <p className="font-semibold">{user?.role}</p></div>
          </div>

          <form onSubmit={handleUpdateProfile} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold">Full Name</label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-3 py-2 text-sm text-[var(--sp-text)]"
              />
            </div>

            <ThemePickerPanel onModeChange={(nextMode) => setThemePref(nextMode === 'dark' ? 'dark' : 'light')} />

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-3 py-2.5 text-xs">
              <div className="flex items-center gap-2">
                {paymentSoundOn ? (
                  <Volume2 className="h-4 w-4 text-[var(--sp-primary-ink)]" />
                ) : (
                  <VolumeX className="h-4 w-4 text-[var(--sp-muted)]" />
                )}
                <div>
                  <p className="font-bold text-[var(--sp-text)]">Payment Completion Sound</p>
                  <p className="text-[11px] text-[var(--sp-muted)]">
                    Play chime when transfers, QR payments, or bills complete
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    unlockPaymentAudio();
                    playPaymentSuccessSound({ force: true });
                  }}
                  className="rounded-lg border border-[var(--sp-border)] bg-[var(--sp-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--sp-text)] hover:border-[var(--sp-primary)]"
                >
                  Test Sound
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = setPaymentSoundEnabled(!paymentSoundOn);
                    setPaymentSoundOn(next);
                    if (next) {
                      unlockPaymentAudio();
                      playPaymentSuccessSound({ force: true });
                    }
                    toast.success(next ? 'Payment completion sound enabled' : 'Payment completion sound muted');
                  }}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                    paymentSoundOn
                      ? 'bg-[var(--sp-primary)] text-white'
                      : 'border border-[var(--sp-border)] bg-[var(--sp-surface)] text-[var(--sp-muted)]'
                  }`}
                >
                  {paymentSoundOn ? 'On' : 'Muted'}
                </button>
              </div>
            </div>

            <MotionButton type="submit" className="rounded-xl px-4 py-2 text-xs font-bold">
              Save Profile Settings
            </MotionButton>
          </form>
        </Card>

        <Card className="space-y-4">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <KeyRound className="h-4 w-4 text-[var(--sp-primary-ink)]" /> Password & Session Control
          </h2>
          <form onSubmit={handleChangePassword} className="space-y-3">
            <input
              type="password"
              required
              placeholder="Current password"
              value={pwForm.currentPassword}
              onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
            <input
              type="password"
              required
              placeholder="New password (8+ chars, upper, lower, number)"
              value={pwForm.newPassword}
              onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
            <div className="flex flex-wrap gap-2">
              <button type="submit" className="rounded-xl bg-[var(--sp-secondary)] px-4 py-2 text-xs font-bold text-white">
                Change Password
              </button>
              <button
                type="button"
                onClick={handleLogoutAll}
                className="flex items-center gap-1 rounded-xl border border-red-200 px-3 py-2 text-xs font-bold text-[var(--sp-error-ink)]"
              >
                <LogOut className="h-3.5 w-3.5" /> Logout All Devices
              </button>
            </div>
          </form>

          <form onSubmit={handleSaveTransactionPin} className="space-y-2.5 border-t border-slate-200 pt-3 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold">Simulated 4-Digit SmartPay Transaction PIN</p>
              <Badge status={user?.hasTransactionPin ? 'VERIFIED' : 'PENDING'}>
                {user?.hasTransactionPin ? 'PIN Configured' : 'Not Set'}
              </Badge>
            </div>
            <p className="text-[11px] text-[var(--sp-muted)]">
              Used on the dedicated PIN Verification screen during Send Money. Never enter a real bank UPI PIN.
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {user?.hasTransactionPin && (
                <input
                  type="password"
                  inputMode="numeric"
                  pattern="\d{4}"
                  maxLength={4}
                  required
                  placeholder="Current 4-digit PIN"
                  value={pinForm.currentPin}
                  onChange={(e) => setPinForm({ ...pinForm, currentPin: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-center text-xs font-bold tracking-[0.35em] dark:border-slate-700 dark:bg-slate-900"
                />
              )}
              <input
                type="password"
                inputMode="numeric"
                pattern="\d{4}"
                maxLength={4}
                required
                placeholder={user?.hasTransactionPin ? 'New 4-digit PIN' : 'Create 4-digit PIN'}
                value={pinForm.pin}
                onChange={(e) => setPinForm({ ...pinForm, pin: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-center text-xs font-bold tracking-[0.35em] dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <button
              type="submit"
              disabled={savingPin}
              className="rounded-xl sp-btn-primary bg-[var(--sp-primary)] px-4 py-2 text-xs font-bold text-white hover:opacity-90 disabled:opacity-60"
            >
              {savingPin ? 'Saving PIN...' : user?.hasTransactionPin ? 'Update Transaction PIN' : 'Set Transaction PIN'}
            </button>
          </form>

          <form onSubmit={handleDeleteAccount} className="border-t border-slate-200 pt-3 dark:border-slate-800">
            <p className="mb-2 text-xs font-bold text-[var(--sp-error-ink)]">Delete Account (Requires Password Reauthentication)</p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="password"
                required
                value={deletePw}
                onChange={(e) => setDeletePw(e.target.value)}
                placeholder="Confirm password"
                className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
              <button type="submit" className="shrink-0 rounded-xl bg-[var(--sp-error)] px-3 py-2 text-xs font-bold text-white">
                Delete Account
              </button>
            </div>
          </form>
        </Card>
      </div>

      {/* Beneficiaries & Devices */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="space-y-3">
          <h3 className="flex items-center gap-2 text-sm font-bold">
            <UserPlus className="h-4 w-4 text-[var(--sp-accent-ink)]" /> Saved Beneficiaries
          </h3>
          <form onSubmit={handleAddBeneficiary} className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              required
              placeholder="Name"
              value={benForm.name}
              onChange={(e) => setBenForm({ ...benForm, name: e.target.value })}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 sm:w-1/3"
            />
            <input
              type="text"
              required
              placeholder="SmartPay ID or Mobile"
              value={benForm.identifier}
              onChange={(e) => setBenForm({ ...benForm, identifier: e.target.value })}
              className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
            <button type="submit" className="shrink-0 rounded-xl sp-btn-primary bg-[var(--sp-primary)] px-4 py-2 text-xs font-bold text-white">
              Add
            </button>
          </form>
          <div className="space-y-2">
            {beneficiaries.map((b) => (
              <div key={b._id} className="flex items-center justify-between rounded-xl bg-slate-50 p-2.5 text-xs dark:bg-slate-800">
                <div>
                  <p className="font-bold">{b.name}</p>
                  <p className="text-[11px] text-[var(--sp-muted)]">{b.smartPayId || b.mobile}</p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await api.delete(`/users/beneficiaries/${b._id}`);
                    loadSecurityData();
                  }}
                  className="text-[var(--sp-error-ink)]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </Card>

        <Card className="space-y-3">
          <h3 className="flex items-center gap-2 text-sm font-bold">
            <Laptop className="h-4 w-4 text-[var(--sp-primary-ink)]" /> Registered Devices & Login Activity
          </h3>
          <div className="space-y-2">
            {devices.map((d) => (
              <div key={d._id} className="flex items-center justify-between rounded-xl bg-slate-50 p-2.5 text-xs dark:bg-slate-800">
                <div>
                  <p className="font-bold">{d.deviceName}</p>
                  <p className="text-[10px] text-[var(--sp-muted)]">Last active: {formatDateTime(d.lastActiveAt)}</p>
                </div>
                <Badge tone={d.isTrusted ? 'success' : 'warning'}>{d.isTrusted ? 'Trusted' : 'Unfamiliar'}</Badge>
              </div>
            ))}
          </div>

          <h4 className="pt-2 text-xs font-bold uppercase text-[var(--sp-muted)]">Recent Login History</h4>
          <div className="max-h-40 space-y-1.5 overflow-y-auto text-xs">
            {loginHistory.slice(0, 8).map((l) => (
              <div key={l._id} className="flex items-center justify-between border-b border-slate-100 py-1.5 dark:border-slate-800">
                <span>{l.deviceName} ({formatDateTime(l.createdAt)})</span>
                <Badge tone={l.success ? 'success' : 'error'}>{l.success ? 'Success' : 'Failed'}</Badge>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
