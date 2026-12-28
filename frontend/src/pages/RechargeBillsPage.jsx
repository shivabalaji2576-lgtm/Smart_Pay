import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import toast from 'react-hot-toast';
import {
  Smartphone,
  Tv,
  Lightbulb,
  Droplets,
  Wifi,
  Flame,
  Car,
  GraduationCap,
  Shield,
  Landmark,
  Search,
  Star,
  Download,
} from 'lucide-react';
import api from '../services/api';
import { fetchWallet } from '../store/slices/walletSlice';
import { Card, Badge } from '../components/common/UI';
import {
  FailureShakeEffect,
  FailureStatusIcon,
  MotionButton,
  StaggerContainer,
  StaggerItem,
  SuccessCheckWithConfetti,
} from '../components/common/MotionPrimitives';
import AdCarousel from '../components/ads/AdCarousel';
import TransactionPinModal from '../components/common/TransactionPinModal';
import { formatINR, formatDate } from '../utils/format';
import { playPaymentSuccessSound, unlockPaymentAudio } from '../utils/paymentSound';

const CATEGORIES = [
  { key: 'MOBILE_PREPAID', label: 'Mobile Prepaid', icon: Smartphone, isRecharge: true },
  { key: 'DTH', label: 'DTH Recharge', icon: Tv, isRecharge: true },
  { key: 'ELECTRICITY', label: 'Electricity', icon: Lightbulb, isRecharge: false },
  { key: 'WATER', label: 'Water', icon: Droplets, isRecharge: false },
  { key: 'BROADBAND', label: 'Broadband / Wi-Fi', icon: Wifi, isRecharge: false },
  { key: 'GAS_LPG', label: 'LPG Gas', icon: Flame, isRecharge: false },
  { key: 'GAS_PIPELINE', label: 'Piped Gas', icon: Flame, isRecharge: false },
  { key: 'FASTAG', label: 'FASTag', icon: Car, isRecharge: true },
  { key: 'EDUCATION', label: 'Education Fees', icon: GraduationCap, isRecharge: false },
  { key: 'INSURANCE', label: 'Insurance', icon: Shield, isRecharge: false },
  { key: 'LOAN_REPAYMENT', label: 'Loan EMI', icon: Landmark, isRecharge: false },
];

export default function RechargeBillsPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const dispatch = useDispatch();
  const initialCat = searchParams.get('tab') || 'MOBILE_PREPAID';
  const [activeCategory, setActiveCategory] = useState(initialCat);
  const [providerSearch, setProviderSearch] = useState('');
  const [providers, setProviders] = useState([]);
  const [selectedProvider, setSelectedProvider] = useState('');
  const [plans, setPlans] = useState([]);
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [customerNumber, setCustomerNumber] = useState('');
  const [amount, setAmount] = useState('');
  const [saveBiller, setSaveBiller] = useState(true);
  const [simulateFailure, setSimulateFailure] = useState(false);
  const [fetchedBill, setFetchedBill] = useState(null);

  const [savedBillers, setSavedBillers] = useState([]);
  const [reminders, setReminders] = useState([]);
  const [rechargeHistory, setRechargeHistory] = useState([]);
  const [billHistory, setBillHistory] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [paymentOutcome, setPaymentOutcome] = useState(null);
  const [pinPrompt, setPinPrompt] = useState(null);

  const catObj = CATEGORIES.find((c) => c.key === activeCategory) || CATEGORIES[0];

  async function loadAllHistory() {
    try {
      const [sb, rem, rh, bh] = await Promise.all([
        api.get('/bills/saved-billers'),
        api.get('/bills/reminders'),
        api.get('/recharges/history'),
        api.get('/bills/history'),
      ]);
      setSavedBillers(sb.data.data.billers || []);
      setReminders(rem.data.data.reminders || []);
      setRechargeHistory(rh.data.data.history || []);
      setBillHistory(bh.data.data.bills || []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadAllHistory();
  }, []);

  useEffect(() => {
    setSelectedPlan(null);
    setFetchedBill(null);
    setAmount('');
    api
      .get('/bills/providers', { params: { category: activeCategory, search: providerSearch } })
      .then((res) => {
        const list = res.data.data.providers || [];
        setProviders(list);
        setSelectedProvider(list[0]?.code || '');
      })
      .catch(() => {});
  }, [activeCategory, providerSearch]);

  useEffect(() => {
    if (catObj.isRecharge && selectedProvider) {
      api
        .get('/recharges/plans', { params: { providerCode: selectedProvider, category: activeCategory } })
        .then((res) => setPlans(res.data.data.plans || []))
        .catch(() => setPlans([]));
    } else {
      setPlans([]);
    }
  }, [selectedProvider, activeCategory, catObj.isRecharge]);

  async function handleFetchBill() {
    if (!selectedProvider || !customerNumber.trim()) {
      toast.error('Select provider and enter consumer number');
      return;
    }
    try {
      const res = await api.post('/bills/fetch', {
        category: activeCategory,
        providerCode: selectedProvider,
        consumerNumber,
      });
      const bill = res.data.data.bill;
      setFetchedBill(bill);
      setAmount(String(bill.amount));
      toast.success('Simulated bill details fetched!');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to fetch bill');
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    unlockPaymentAudio();
    if (activeCategory === 'MOBILE_PREPAID') {
      const cleanNum = customerNumber.trim();
      if (!/^\d{10}$/.test(cleanNum)) {
        toast.error('Only 10 numbers allowed — mobile number must be 10 numbers.');
        return;
      }
    }
    const payableAmount = Number(selectedPlan ? selectedPlan.amount : amount);
    if (!Number.isFinite(payableAmount) || payableAmount <= 0) {
      toast.error('Please enter a valid payment amount.');
      return;
    }
    const idempotencyKey = `RB-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const providerTitle = providers.find((p) => p.code === selectedProvider)?.name || selectedProvider;

    setPinPrompt({
      title: catObj.isRecharge ? 'Authorize Recharge with PIN' : 'Authorize Bill Payment with PIN',
      subtitle: `${providerTitle} • ${customerNumber}`,
      amount: payableAmount,
      amountNote: 'Balance deducts only after PIN verification',
      confirmLabel: `Verify PIN & Pay ${formatINR(payableAmount)}`,
      onConfirmPin: async (pin) => {
        setSubmitting(true);
        setPaymentOutcome(null);
        try {
          if (catObj.isRecharge) {
            const res = await api.post(
              '/recharges/submit',
              {
                category: activeCategory,
                providerCode: selectedProvider,
                customerNumber,
                planId: selectedPlan?._id || null,
                amount: payableAmount,
                simulateFailure,
                saveBiller,
                idempotencyKey,
                transactionPin: pin,
              },
              { headers: { 'Idempotency-Key': idempotencyKey } }
            );
            if (res.data.data?.failed) {
              toast.error(res.data.message);
              setPaymentOutcome({ status: 'failed', message: res.data.message, key: Date.now() });
            } else {
              const txn = res.data?.data?.transaction;
              const soundKey = `recharge:${txn?._id || idempotencyKey}`;
              playPaymentSuccessSound(soundKey);
              setPinPrompt(null);
              dispatch(fetchWallet());
              navigate('/payment-success', {
                state: {
                  title: 'Payment Successful',
                  subtitle: res.data.message,
                  amount: payableAmount,
                  recipient: customerNumber,
                  category: catObj.label,
                  transactionId: txn?._id,
                  referenceId: txn?.referenceId,
                  timestamp: txn?.createdAt,
                  soundKey,
                  returnTo: '/recharge-bills',
                  returnLabel: 'Back to Recharges & Bills',
                },
              });
              return;
            }
          } else {
            const res = await api.post(
              '/bills/pay',
              {
                billId: fetchedBill?._id || null,
                category: activeCategory,
                providerCode: selectedProvider,
                consumerNumber: customerNumber,
                amount: payableAmount,
                saveBiller,
                idempotencyKey,
                transactionPin: pin,
              },
              { headers: { 'Idempotency-Key': idempotencyKey } }
            );
            const txn = res.data?.data?.transaction;
            const soundKey = `bill:${txn?._id || idempotencyKey}`;
            playPaymentSuccessSound(soundKey);
            setFetchedBill(null);
            setPinPrompt(null);
            dispatch(fetchWallet());
            navigate('/payment-success', {
              state: {
                title: 'Payment Successful',
                subtitle: res.data.message,
                amount: payableAmount,
                recipient: customerNumber,
                category: catObj.label,
                transactionId: txn?._id,
                referenceId: txn?.referenceId,
                timestamp: txn?.createdAt,
                soundKey,
                returnTo: '/recharge-bills',
                returnLabel: 'Back to Recharges & Bills',
              },
            });
            return;
          }
          setPinPrompt(null);
          dispatch(fetchWallet());
          loadAllHistory();
        } catch (err) {
          const code = err.response?.data?.code;
          if (
            ['INVALID_TRANSACTION_PIN', 'PIN_REQUIRED', 'INVALID_PIN_FORMAT', 'PIN_LOCKED', 'TRANSACTION_PIN_NOT_SET'].includes(
              code
            )
          ) {
            throw err;
          }
          const msg = err.response?.data?.message || 'Payment failed';
          toast.error(msg);
          setPaymentOutcome({ status: 'failed', message: msg, key: Date.now() });
          setPinPrompt(null);
        } finally {
          setSubmitting(false);
        }
      },
    });
  }

  function handlePayReminder(bill) {
    unlockPaymentAudio();
    setPinPrompt({
      title: 'Authorize Bill Payment with PIN',
      subtitle: `${bill.providerName} • ${bill.consumerNumber}`,
      amount: bill.amount,
      amountNote: 'Balance deducts only after PIN verification',
      confirmLabel: `Verify PIN & Pay ${formatINR(bill.amount)}`,
      onConfirmPin: async (pin) => {
        const idempotencyKey = `REM-${bill._id}-${Date.now()}`;
        const res = await api.post('/bills/pay', {
          billId: bill._id,
          idempotencyKey,
          transactionPin: pin,
        });
        const txn = res.data?.data?.transaction;
        const soundKey = `bill:${txn?._id || idempotencyKey}`;
        playPaymentSuccessSound(soundKey);
        setPinPrompt(null);
        dispatch(fetchWallet());
        navigate('/payment-success', {
          state: {
            title: 'Payment Successful',
            subtitle: `Paid bill ${bill.billNumber}`,
            amount: bill.amount,
            recipient: `${bill.providerName} (${bill.consumerNumber})`,
            category: 'Bill Payment',
            transactionId: txn?._id,
            referenceId: txn?.referenceId,
            timestamp: txn?.createdAt,
            soundKey,
            returnTo: '/recharge-bills',
            returnLabel: 'Back to Recharges & Bills',
          },
        });
      },
    });
  }

  async function downloadReceipt(transactionId) {
    if (!transactionId) return;
    try {
      const res = await api.get(`/transactions/${transactionId}/receipt`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `SmartPay-Receipt-${transactionId}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch {
      toast.error('Failed to download PDF receipt');
    }
  }

  return (
    <StaggerContainer className="space-y-6">
      <StaggerItem>
        <div>
          <h1 className="text-xl font-extrabold text-[var(--sp-text)]">Recharge & Bill Payments (Simulated)</h1>
          <p className="text-xs text-[var(--sp-muted)]">
            All telecom operators, utility boards, and plans are realistic mock providers for portfolio demonstration.
          </p>
        </div>
      </StaggerItem>

      {/* Category Pills */}
      <StaggerItem>
        <div className="flex flex-wrap gap-1.5 sm:gap-2">
          {CATEGORIES.map((c) => {
            const Icon = c.icon;
            const active = activeCategory === c.key;
            return (
              <MotionButton
                key={c.key}
                variant={active ? 'primary' : 'ghost'}
                onClick={() => setActiveCategory(c.key)}
                className={`sp-surface flex !min-h-0 items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold sm:gap-2 sm:px-3.5 sm:py-2 sm:text-xs ${
                  active
                    ? 'border-transparent text-white shadow-sm'
                    : 'border-[var(--sp-border)] bg-[var(--sp-surface)] text-[var(--sp-text)] hover:border-[var(--sp-primary)]/50'
                }`}
              >
                <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                <span>{c.label}</span>
              </MotionButton>
            );
          })}
        </div>
      </StaggerItem>

      {paymentOutcome && (
        <StaggerItem>
          <FailureShakeEffect shakeKey={paymentOutcome.status === 'failed' ? paymentOutcome.key : 0}>
            <Card className="flex items-center gap-4">
              {paymentOutcome.status === 'success' ? (
                <SuccessCheckWithConfetti size={48} />
              ) : (
                <FailureStatusIcon variant="error" />
              )}
              <div className="flex-1">
                <p className="text-sm font-bold text-[var(--sp-text)]">
                  {paymentOutcome.status === 'success' ? 'Simulated Payment Successful' : 'Simulated Payment Failed'}
                </p>
                <p className="text-xs text-[var(--sp-muted)]">{paymentOutcome.message}</p>
              </div>
              <button
                type="button"
                onClick={() => setPaymentOutcome(null)}
                className="text-xs font-semibold text-[var(--sp-muted)] hover:underline"
              >
                Dismiss
              </button>
            </Card>
          </FailureShakeEffect>
        </StaggerItem>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Payment / Recharge Form */}
        <Card className="space-y-4 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold">{catObj.label}</h2>
            <div className="relative w-full sm:w-56">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--sp-muted)]" />
              <input
                type="text"
                value={providerSearch}
                onChange={(e) => setProviderSearch(e.target.value)}
                placeholder="Search mock provider..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold">Mock Service Provider</label>
                <select
                  required
                  value={selectedProvider}
                  onChange={(e) => setSelectedProvider(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-900"
                >
                  {providers.map((p) => (
                    <option key={p._id} value={p.code}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold">
                  {activeCategory === 'FASTAG'
                    ? 'Vehicle Registration Number'
                    : activeCategory === 'EDUCATION'
                    ? 'Student ID / Roll Number'
                    : 'Customer / Consumer Number'}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={customerNumber}
                    onChange={(e) => setCustomerNumber(e.target.value)}
                    placeholder={
                      providers.find((p) => p.code === selectedProvider)?.sampleCustomerFormat ||
                      'Enter ID / Number'
                    }
                    className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-900"
                  />
                  {activeCategory === 'MOBILE_PREPAID' && customerNumber.replace(/\D/g, '').length > 10 && (
                    <p className="mt-1 text-[11px] font-semibold text-red-600 dark:text-red-400">
                      Only 10 numbers allowed — no more than 10 numbers ({customerNumber.replace(/\D/g, '').length}/10).
                    </p>
                  )}
                  {!catObj.isRecharge && (
                    <button
                      type="button"
                      onClick={handleFetchBill}
                      className="shrink-0 rounded-xl bg-[var(--sp-secondary)] px-3 py-2 text-xs font-bold text-white"
                    >
                      Fetch Bill
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Popular Plans for Mobile/DTH/FASTag */}
            {plans.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-bold text-[var(--sp-muted)]">Select Simulated Plan</p>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {plans.map((plan) => {
                    const chosen = selectedPlan?._id === plan._id;
                    return (
                      <button
                        key={plan._id}
                        type="button"
                        onClick={() => {
                          setSelectedPlan(plan);
                          setAmount(String(plan.amount));
                        }}
                        className={`rounded-xl border p-3 text-left transition ${
                          chosen
                            ? 'border-[var(--sp-primary)] bg-[var(--sp-primary-soft)] dark:bg-[var(--sp-primary-soft)]'
                            : 'border-slate-200 hover:border-[var(--sp-primary)]/50 dark:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-base font-extrabold text-[var(--sp-primary-ink)] dark:text-[var(--sp-accent-ink)]">
                            {formatINR(plan.amount)}
                          </span>
                          {plan.isPopular && <Badge tone="teal">Popular</Badge>}
                        </div>
                        <p className="mt-1 text-xs font-bold">{plan.title}</p>
                        <p className="mt-1 text-[11px] text-[var(--sp-muted)]">
                          Validity: {plan.validityDays}d • Data: {plan.dataAllowance}
                        </p>
                        <p className="text-[11px] text-[var(--sp-muted)]">
                          {plan.voiceBenefits} • {plan.smsBenefits}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {fetchedBill && (
              <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3 text-xs dark:border-teal-900 dark:bg-teal-950/40">
                <p className="font-bold">Simulated Bill Fetched: {fetchedBill.billNumber}</p>
                <p>
                  Amount Due: <strong>{formatINR(fetchedBill.amount)}</strong> • Due Date:{' '}
                  {formatDate(fetchedBill.dueDate)}
                </p>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold">Amount (₹)</label>
              <input
                type="number"
                min="1"
                required
                value={amount}
                onChange={(e) => {
                  setSelectedPlan(null);
                  setAmount(e.target.value);
                }}
                placeholder="Enter amount"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-900"
              />
            </div>

            <div className="flex flex-wrap gap-4 text-xs text-[var(--sp-muted)]">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={saveBiller}
                  onChange={(e) => setSaveBiller(e.target.checked)}
                />
                Save as favorite biller
              </label>
              {catObj.isRecharge && (
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={simulateFailure}
                    onChange={(e) => setSimulateFailure(e.target.checked)}
                  />
                  Simulate operator failure (QA test)
                </label>
              )}
            </div>

            <MotionButton
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl py-3 text-sm font-bold disabled:opacity-60"
            >
              {submitting
                ? 'Processing Simulated Payment...'
                : catObj.isRecharge
                ? 'Complete Simulated Recharge'
                : 'Pay Simulated Bill'}
            </MotionButton>
          </form>
        </Card>

        {/* Due Reminders, Offers & Saved Billers */}
        <div className="space-y-5">
          <AdCarousel placement="RECHARGE_BILL_OFFERS" heading="Recharge & Bill Offers" compact />
          <Card>
            <h3 className="text-sm font-bold">Due-Date Reminders</h3>
            <div className="mt-3 space-y-2.5">
              {reminders.length === 0 ? (
                <p className="text-xs text-[var(--sp-muted)]">All caught up! No pending due bills.</p>
              ) : (
                reminders.map((b) => (
                  <div
                    key={b._id}
                    className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs dark:border-amber-900 dark:bg-amber-950/30"
                  >
                    <div>
                      <p className="font-bold">{b.providerName}</p>
                      <p className="text-[11px] text-[var(--sp-muted)]">
                        {b.consumerNumber} • Due {formatDate(b.dueDate)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handlePayReminder(b)}
                      className="rounded-lg sp-btn-primary bg-[var(--sp-primary)] px-2.5 py-1.5 text-[11px] font-bold text-white"
                    >
                      Pay {formatINR(b.amount)}
                    </button>
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card>
            <h3 className="flex items-center gap-1.5 text-sm font-bold">
              <Star className="h-4 w-4 text-amber-500" /> Saved Billers
            </h3>
            <div className="mt-3 space-y-2">
              {savedBillers.length === 0 ? (
                <p className="text-xs text-[var(--sp-muted)]">No saved billers yet.</p>
              ) : (
                savedBillers.map((sb) => (
                  <button
                    key={sb._id}
                    type="button"
                    onClick={() => {
                      setActiveCategory(sb.category);
                      setTimeout(() => {
                        setSelectedProvider(sb.providerCode);
                        setCustomerNumber(sb.customerNumber);
                      }, 150);
                    }}
                    className="flex w-full items-center justify-between rounded-xl border border-slate-100 bg-slate-50 p-2.5 text-left text-xs hover:border-[var(--sp-primary)] dark:border-slate-800 dark:bg-slate-800/60"
                  >
                    <div>
                      <p className="font-semibold">{sb.nickname || sb.providerName}</p>
                      <p className="text-[11px] text-[var(--sp-muted)]">{sb.customerNumber}</p>
                    </div>
                    <Badge tone="indigo">{sb.category}</Badge>
                  </button>
                ))
              )}
            </div>
          </Card>
        </div>
      </div>

      {/* History Tables */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <h3 className="mb-3 text-sm font-bold">Recharge History</h3>
          <div className="space-y-2">
            {rechargeHistory.slice(0, 6).map((r) => (
              <div
                key={r._id}
                className="flex items-center justify-between rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/60"
              >
                <div>
                  <p className="font-bold">
                    {r.providerName} • {r.customerNumber}
                  </p>
                  <p className="text-[11px] text-[var(--sp-muted)]">{r.planSummary}</p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="text-right">
                    <p className="font-bold">{formatINR(r.amount)}</p>
                    <Badge status={r.status}>{r.status}</Badge>
                  </div>
                  {r.transactionId && (
                    <button
                      type="button"
                      onClick={() => downloadReceipt(r.transactionId)}
                      className="rounded-lg p-1.5 text-[var(--sp-primary-ink)] hover:bg-[var(--sp-primary-soft)]"
                      title="Download PDF Receipt"
                    >
                      <Download className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <h3 className="mb-3 text-sm font-bold">Bill Payment History</h3>
          <div className="space-y-2">
            {billHistory.slice(0, 6).map((b) => (
              <div
                key={b._id}
                className="flex items-center justify-between rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/60"
              >
                <div>
                  <p className="font-bold">
                    {b.providerName} • {b.consumerNumber}
                  </p>
                  <p className="text-[11px] text-[var(--sp-muted)]">{b.billNumber}</p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="text-right">
                    <p className="font-bold">{formatINR(b.amount)}</p>
                    <Badge status={b.status}>{b.status}</Badge>
                  </div>
                  {b.transactionId && (
                    <button
                      type="button"
                      onClick={() => downloadReceipt(b.transactionId)}
                      className="rounded-lg p-1.5 text-[var(--sp-primary-ink)] hover:bg-[var(--sp-primary-soft)]"
                      title="Download PDF Receipt"
                    >
                      <Download className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <TransactionPinModal
        open={Boolean(pinPrompt)}
        onClose={() => setPinPrompt(null)}
        title={pinPrompt?.title}
        subtitle={pinPrompt?.subtitle}
        amount={pinPrompt?.amount}
        amountNote={pinPrompt?.amountNote}
        confirmLabel={pinPrompt?.confirmLabel}
        onVerifiedSubmit={pinPrompt?.onConfirmPin}
      />
    </StaggerContainer>
  );
}
