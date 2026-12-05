import React, { useEffect, useState } from 'react';
import { useDispatch } from 'react-redux';
import toast from 'react-hot-toast';
import { Repeat, PauseCircle, XCircle, CheckCircle2, PlayCircle, Plus } from 'lucide-react';
import api from '../services/api';
import { fetchWallet } from '../store/slices/walletSlice';
import { Card, Badge } from '../components/common/UI';
import { formatINR, formatDate } from '../utils/format';

const SAMPLE_SUBSCRIPTIONS = [
  {
    name: 'StreamFlix Ultra HD',
    serviceProvider: 'StreamFlix India (Simulated)',
    category: 'STREAMING',
    amount: 649,
    billingFrequency: 'MONTHLY',
  },
  {
    name: 'CloudVault 2TB Storage',
    serviceProvider: 'CloudVault Inc (Simulated)',
    category: 'CLOUD_STORAGE',
    amount: 299,
    billingFrequency: 'MONTHLY',
  },
  {
    name: 'FitPulse Pro Gym Pass',
    serviceProvider: 'FitPulse Wellness (Simulated)',
    category: 'FITNESS',
    amount: 1299,
    billingFrequency: 'MONTHLY',
  },
];

export default function AutoPayPage() {
  const dispatch = useDispatch();
  const [subscriptions, setSubscriptions] = useState([]);
  const [payments, setPayments] = useState([]);
  const [postRenewalSub, setPostRenewalSub] = useState(null);
  const [showNew, setShowNew] = useState(false);
  const [form, setForm] = useState({
    name: '',
    serviceProvider: '',
    amount: '',
    billingFrequency: 'MONTHLY',
  });

  async function loadData() {
    try {
      const res = await api.get('/subscriptions');
      setSubscriptions(res.data.data.subscriptions || []);
      setPayments(res.data.data.payments || []);
    } catch {
      toast.error('Failed to load subscriptions');
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function runAction(subId, actionPath, successText) {
    try {
      const res = await api.post(`/subscriptions/${subId}/${actionPath}`);
      toast.success(successText);
      dispatch(fetchWallet());
      await loadData();
      if (actionPath === 'simulate-renewal' && res.data?.data?.subscription) {
        setPostRenewalSub(res.data.data.subscription);
      } else {
        setPostRenewalSub(null);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Action failed');
    }
  }

  async function handleCreate(e) {
    e.preventDefault();
    try {
      await api.post('/subscriptions', { ...form, amount: Number(form.amount) });
      toast.success('Simulated AutoPay subscription added!');
      setShowNew(false);
      setForm({ name: '', serviceProvider: '', amount: '', billingFrequency: 'MONTHLY' });
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to add subscription');
    }
  }

  async function handleQuickAddSample(plan) {
    try {
      await api.post('/subscriptions', plan);
      toast.success(`Added ${plan.name} AutoPay mandate`);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to add subscription');
    }
  }

  async function handleLoadAllSamples() {
    try {
      await Promise.all(SAMPLE_SUBSCRIPTIONS.map((plan) => api.post('/subscriptions', plan)));
      toast.success('Loaded 3 sample Smart AutoPay subscriptions!');
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load sample subscriptions');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold">Smart AutoPay & Subscription Control</h1>
          <p className="text-xs text-[var(--sp-muted)]">
            Separates payment mandate control from merchant service confirmation — never shows PAUSED or CANCELLED until simulated provider confirms.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowNew(!showNew)}
          className="flex items-center gap-1.5 rounded-xl sp-btn-primary bg-[var(--sp-primary)] px-4 py-2 text-xs font-bold text-white"
        >
          <Plus className="h-4 w-4" /> Add AutoPay Mandate
        </button>
      </div>

      {showNew && (
        <Card>
          <h2 className="mb-3 text-sm font-bold">New Simulated Subscription Mandate</h2>
          <form onSubmit={handleCreate} className="grid gap-3 sm:grid-cols-4">
            <input
              type="text"
              required
              placeholder="Subscription Name (e.g. MusicPlus)"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
            <input
              type="text"
              required
              placeholder="Provider (e.g. MusicPlus India)"
              value={form.serviceProvider}
              onChange={(e) => setForm({ ...form, serviceProvider: e.target.value })}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
            <input
              type="number"
              min="1"
              required
              placeholder="Amount (₹)"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
            <div className="flex gap-2">
              <select
                value={form.billingFrequency}
                onChange={(e) => setForm({ ...form, billingFrequency: e.target.value })}
                className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
              >
                <option value="WEEKLY">Weekly</option>
                <option value="MONTHLY">Monthly</option>
                <option value="QUARTERLY">Quarterly</option>
                <option value="YEARLY">Yearly</option>
              </select>
              <button type="submit" className="rounded-xl bg-[var(--sp-secondary)] px-4 py-2 text-xs font-bold text-white">
                Save
              </button>
            </div>
          </form>
        </Card>
      )}

      {subscriptions.length === 0 && (
        <Card className="space-y-4 border-dashed border-indigo-200 dark:border-indigo-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[var(--sp-text)] dark:text-white">
                No Active AutoPay Subscriptions Configured Yet
              </h2>
              <p className="mt-0.5 text-xs text-[var(--sp-muted)]">
                New accounts start with zero subscriptions. Add a custom mandate above or enable simulated sample subscriptions below to test pause, cancel, and renewal flows (or sign in as Aarav demo user).
              </p>
            </div>
            <button
              type="button"
              onClick={handleLoadAllSamples}
              className="rounded-xl bg-[var(--sp-secondary)] px-4 py-2 text-xs font-bold text-white hover:bg-teal-600"
            >
              Load All 3 Sample Subscriptions
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {SAMPLE_SUBSCRIPTIONS.map((plan) => (
              <div
                key={plan.name}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-900/60"
              >
                <div>
                  <p className="font-bold">{plan.name}</p>
                  <p className="text-[11px] text-[var(--sp-muted)]">{plan.serviceProvider}</p>
                  <p className="mt-1.5 text-sm font-extrabold text-[var(--sp-primary-ink)] dark:text-[var(--sp-accent-ink)]">
                    {formatINR(plan.amount)} / mo
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleQuickAddSample(plan)}
                  className="mt-3 rounded-lg sp-btn-primary bg-[var(--sp-primary)] px-3 py-1.5 text-[11px] font-bold text-white hover:opacity-90"
                >
                  + Add Demo Subscription
                </button>
              </div>
            ))}
          </div>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {subscriptions.map((sub) => (
          <Card key={sub._id} className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold">{sub.name}</h3>
                <p className="text-xs text-[var(--sp-muted)]">{sub.serviceProvider}</p>
              </div>
              <div className="flex flex-col items-end gap-1">
                <Badge status={sub.status}>{sub.status}</Badge>
                <span className="text-[10px] font-semibold text-[var(--sp-muted)]">
                  Mandate: {sub.mandateStatus}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 text-xs sm:grid-cols-4 dark:bg-slate-800/70">
              <div>
                <p className="text-[var(--sp-muted)]">Amount</p>
                <p className="font-bold">{formatINR(sub.amount)}</p>
              </div>
              <div>
                <p className="text-[var(--sp-muted)]">Frequency</p>
                <p className="font-bold">{sub.billingFrequency}</p>
              </div>
              <div>
                <p className="text-[var(--sp-muted)]">Next Renewal</p>
                <p className="font-bold">{formatDate(sub.nextRenewalDate)}</p>
              </div>
              <div>
                <p className="text-[var(--sp-muted)]">Payment Method</p>
                <p className="truncate font-bold">{sub.paymentMethod}</p>
              </div>
            </div>

            {sub.providerNotes && (
              <p className="text-xs italic text-[var(--sp-muted)]">{sub.providerNotes}</p>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              {sub.status === 'ACTIVE' && (
                <>
                  <button
                    type="button"
                    onClick={() => runAction(sub._id, 'keep-active', 'Confirmed Keep Active')}
                    className="flex items-center gap-1 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-bold text-[var(--sp-success-ink)] dark:bg-emerald-950/50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Keep Active
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      runAction(sub._id, 'pause', 'Mandate paused — awaiting simulated provider confirmation')
                    }
                    className="flex items-center gap-1 rounded-xl bg-amber-50 px-3 py-1.5 text-xs font-bold text-[var(--sp-warning-ink)] dark:bg-amber-950/50"
                  >
                    <PauseCircle className="h-3.5 w-3.5" /> Pause Immediately
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      runAction(sub._id, 'cancel', 'Mandate revoked — awaiting simulated cancellation confirmation')
                    }
                    className="flex items-center gap-1 rounded-xl bg-red-50 px-3 py-1.5 text-xs font-bold text-[var(--sp-error-ink)] dark:bg-red-950/50"
                  >
                    <XCircle className="h-3.5 w-3.5" /> Stop / Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => runAction(sub._id, 'simulate-renewal', 'Simulated renewal processed!')}
                    className="flex items-center gap-1 rounded-xl border border-indigo-200 px-3 py-1.5 text-xs font-bold text-[var(--sp-primary-ink)]"
                  >
                    <Repeat className="h-3.5 w-3.5" /> Simulate Renewal
                  </button>
                </>
              )}

              {sub.status === 'PAUSE_PENDING' && (
                <button
                  type="button"
                  onClick={() =>
                    runAction(sub._id, 'confirm-pause', 'Simulated provider confirmed PAUSED state!')
                  }
                  className="rounded-xl bg-[var(--sp-secondary)] px-3 py-1.5 text-xs font-bold text-white"
                >
                  Simulate Provider Confirm Pause →
                </button>
              )}

              {sub.status === 'CANCEL_PENDING' && (
                <button
                  type="button"
                  onClick={() =>
                    runAction(sub._id, 'confirm-cancel', 'Simulated provider confirmed CANCELLED state!')
                  }
                  className="rounded-xl bg-[var(--sp-error)] px-3 py-1.5 text-xs font-bold text-white"
                >
                  Simulate Provider Confirm Cancel →
                </button>
              )}

              {['PAUSED', 'PAUSE_PENDING', 'PAYMENT_FAILED'].includes(sub.status) && (
                <button
                  type="button"
                  onClick={() => runAction(sub._id, 'resume', 'Subscription resumed!')}
                  className="flex items-center gap-1 rounded-xl sp-btn-primary bg-[var(--sp-primary)] px-3 py-1.5 text-xs font-bold text-white"
                >
                  <PlayCircle className="h-3.5 w-3.5" /> Resume Subscription
                </button>
              )}
            </div>
          </Card>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-sm font-bold">Upcoming Renewals</h2>
          <div className="space-y-2">
            {subscriptions.filter((s) => s.status === 'ACTIVE').length === 0 ? (
              <p className="text-xs text-[var(--sp-muted)]">No active upcoming renewals.</p>
            ) : (
              subscriptions
                .filter((s) => s.status === 'ACTIVE')
                .map((s) => (
                  <div
                    key={s._id}
                    className="flex items-center justify-between rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/60"
                  >
                    <div>
                      <p className="font-bold">{s.name}</p>
                      <p className="text-[11px] text-[var(--sp-muted)]">
                        {s.serviceProvider} • Due {formatDate(s.nextRenewalDate)}
                      </p>
                    </div>
                    <span className="font-extrabold text-[var(--sp-primary-ink)]">{formatINR(s.amount)}</span>
                  </div>
                ))
            )}
          </div>
        </Card>

        <Card>
          <h2 className="mb-3 text-sm font-bold">Previous AutoPay Payments</h2>
          <div className="space-y-2">
            {payments.length === 0 ? (
              <p className="text-xs text-[var(--sp-muted)]">No renewal payments recorded yet.</p>
            ) : (
              payments.map((p) => (
                <div
                  key={p._id}
                  className="flex items-center justify-between rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/60"
                >
                  <div>
                    <p className="font-semibold">Cycle: {formatDate(p.billingCycleDate)}</p>
                    {p.userDecision && p.userDecision !== 'NONE' && (
                      <p className="text-[10px] font-semibold text-[var(--sp-primary-ink)]">Choice: {p.userDecision}</p>
                    )}
                    {p.failureReason && <p className="text-[11px] text-[var(--sp-error-ink)]">{p.failureReason}</p>}
                  </div>
                  <div className="text-right">
                    <p className="font-bold">{formatINR(p.amount)}</p>
                    <Badge status={p.status}>{p.status}</Badge>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      {/* Post-Renewal Control Prompt */}
      {postRenewalSub && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <Card className="w-full max-w-md space-y-4">
            <h3 className="text-base font-bold">Renewal Paid: {postRenewalSub.name}</h3>
            <p className="text-xs text-[var(--sp-muted)]">
              ₹{postRenewalSub.amount} was processed for {postRenewalSub.serviceProvider}. Choose how you want to manage future renewals:
            </p>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => runAction(postRenewalSub._id, 'keep-active', 'Kept subscription active')}
                className="flex w-full items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-left text-xs font-bold text-[var(--sp-success-ink)]"
              >
                <span>Keep Active</span>
                <span>Allow future renewals</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  runAction(
                    postRenewalSub._id,
                    'pause',
                    'Mandate paused — awaiting simulated provider confirmation (PAUSE_PENDING)'
                  )
                }
                className="flex w-full items-center justify-between rounded-xl border border-amber-200 bg-amber-50 p-3 text-left text-xs font-bold text-[var(--sp-warning-ink)]"
              >
                <span>Pause Immediately</span>
                <span>Pauses mandate & waits for provider confirmation</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  runAction(
                    postRenewalSub._id,
                    'cancel',
                    'Mandate revoked — awaiting simulated provider cancellation (CANCEL_PENDING)'
                  )
                }
                className="flex w-full items-center justify-between rounded-xl border border-red-200 bg-red-50 p-3 text-left text-xs font-bold text-[var(--sp-error-ink)]"
              >
                <span>Stop / Cancel</span>
                <span>Requests cancellation & awaits confirmation</span>
              </button>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setPostRenewalSub(null)}
                className="rounded-xl border px-3 py-1.5 text-xs font-semibold"
              >
                Dismiss
              </button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
