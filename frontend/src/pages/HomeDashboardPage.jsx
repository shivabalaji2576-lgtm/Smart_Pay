import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import toast from 'react-hot-toast';
import {
  Send,
  Download,
  QrCode,
  Smartphone,
  Tv,
  Lightbulb,
  Droplets,
  Flame,
  Wifi,
  Car,
  GraduationCap,
  Receipt,
  PlusCircle,
  Repeat,
  ShieldAlert,
  Bell,
  Sparkles,
  ArrowUpRight,
  ArrowDownLeft,
  Landmark,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import api from '../services/api';
import { fetchWallet } from '../store/slices/walletSlice';
import { useSmartPayTheme } from '../hooks/useSmartPayTheme';
import { playPaymentSuccessSound, unlockPaymentAudio } from '../utils/paymentSound';
import { Card, Badge, SkeletonCard } from '../components/common/UI';
import {
  AnimatedAmount,
  MotionButton,
  StaggerContainer,
  StaggerItem,
} from '../components/common/MotionPrimitives';
import AdCarousel from '../components/ads/AdCarousel';
import { BANK_DIRECTORY } from '../utils/banks';
import { formatINR, formatDate } from '../utils/format';

const QUICK_ACTIONS = [
  { label: 'Mobile Recharge', icon: Smartphone, to: '/recharge-bills?tab=MOBILE_PREPAID', color: 'text-indigo-600 bg-[var(--sp-primary-soft)] dark:bg-[var(--sp-primary-soft)]' },
  { label: 'DTH Recharge', icon: Tv, to: '/recharge-bills?tab=DTH', color: 'text-teal-600 bg-teal-50 dark:bg-teal-950/50' },
  { label: 'Electricity', icon: Lightbulb, to: '/recharge-bills?tab=ELECTRICITY', color: 'text-amber-600 bg-amber-50 dark:bg-amber-950/50' },
  { label: 'Water', icon: Droplets, to: '/recharge-bills?tab=WATER', color: 'text-sky-600 bg-sky-50 dark:bg-sky-950/50' },
  { label: 'Gas', icon: Flame, to: '/recharge-bills?tab=GAS_LPG', color: 'text-orange-600 bg-orange-50 dark:bg-orange-950/50' },
  { label: 'Broadband', icon: Wifi, to: '/recharge-bills?tab=BROADBAND', color: 'text-purple-600 bg-purple-50 dark:bg-purple-950/50' },
  { label: 'FASTag', icon: Car, to: '/recharge-bills?tab=FASTAG', color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/50' },
  { label: 'Education Fees', icon: GraduationCap, to: '/recharge-bills?tab=EDUCATION', color: 'text-blue-600 bg-blue-50 dark:bg-blue-950/50' },
  { label: 'Send Money', icon: Send, to: '/send-money', color: 'text-[var(--sp-primary-ink)] bg-[var(--sp-primary-soft)] dark:bg-[var(--sp-primary-soft)]' },
  { label: 'Receive Money', icon: Download, to: '/receive-money', color: 'text-[var(--sp-accent-ink)] bg-teal-50 dark:bg-teal-950/50' },
  { label: 'Scan QR', icon: QrCode, to: '/scan-pay', color: 'text-slate-700 bg-slate-100 dark:text-slate-200 dark:bg-slate-800' },
  { label: 'Transactions', icon: Receipt, to: '/transactions', color: 'text-rose-600 bg-rose-50 dark:bg-rose-950/50' },
];

export default function HomeDashboardPage() {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const reduced = useReducedMotion();
  const { paletteMeta, isDark } = useSmartPayTheme();
  const { user } = useSelector((s) => s.auth);
  const { wallet, linkedBanks } = useSelector((s) => s.wallet);
  const { unreadCount, items: notifications } = useSelector((s) => s.notifications);

  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState(null);
  const [recentTxns, setRecentTxns] = useState([]);
  const [reminders, setReminders] = useState([]);
  const [subscriptions, setSubscriptions] = useState([]);
  const [addMoneyAmount, setAddMoneyAmount] = useState('1000');
  const [showAddModal, setShowAddModal] = useState(false);
  const [showBankModal, setShowBankModal] = useState(false);
  const [selectedBankOption, setSelectedBankOption] = useState(BANK_DIRECTORY[0].name);
  const [bankForm, setBankForm] = useState({
    bankName: BANK_DIRECTORY[0].name,
    ifscCode: BANK_DIRECTORY[0].ifsc,
    accountNumber: '',
  });

  async function loadDashboard() {
    setLoading(true);
    try {
      const [ovRes, txnRes, remRes, subRes] = await Promise.all([
        api.get('/analytics/overview'),
        api.get('/transactions', { params: { limit: 5 } }),
        api.get('/bills/reminders'),
        api.get('/subscriptions'),
      ]);
      setOverview(ovRes.data.data);
      setRecentTxns(txnRes.data.data.transactions || []);
      setReminders(remRes.data.data.reminders || []);
      setSubscriptions(subRes.data.data.subscriptions || []);
    } catch {
      toast.error('Failed to load some dashboard widgets');
    } finally {
      setLoading(false);
    }
  }

  const userId = user?.id || user?._id;
  useEffect(() => {
    if (userId) loadDashboard();
  }, [userId]);

  async function handleAddMoney(e) {
    e.preventDefault();
    unlockPaymentAudio();
    try {
      const res = await api.post('/wallet/add-money', {
        amount: Number(addMoneyAmount),
        method: 'SIMULATED_BANK_TRANSFER',
        idempotencyKey: `TOPUP-${Date.now()}`,
      });
      const txn = res.data?.data?.transaction;
      setShowAddModal(false);
      dispatch(fetchWallet());
      navigate('/payment-success', {
        state: {
          title: 'Payment Successful',
          subtitle: `Added ${formatINR(addMoneyAmount)} to your SmartPay Wallet`,
          amount: Number(addMoneyAmount),
          recipient: 'SmartPay Wallet',
          category: 'Wallet Top-Up',
          transactionId: txn?._id,
          referenceId: txn?.referenceId,
          timestamp: txn?.createdAt,
          soundKey: `topup:${txn?._id || Date.now()}`,
          returnTo: '/',
          returnLabel: 'Back to Dashboard',
        },
      });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Top-up failed');
    }
  }

  async function handleLinkBank(e) {
    e.preventDefault();
    try {
      const res = await api.post('/wallet/banks', {
        bankName: bankForm.bankName,
        ifscCode: bankForm.ifscCode,
      });
      const bank = res.data.data.bank;
      toast.success(
        `Opened ${bank.bankName} A/C ••••${bank.accountLast4}. Use Check Bank Balance to verify PIN and view balance.`
      );
      setShowBankModal(false);
      dispatch(fetchWallet());
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not link bank');
    }
  }

  const securityAlerts = notifications.filter((n) => n.category === 'SECURITY' && !n.isRead);

  return (
    <StaggerContainer className="space-y-6">
      {!user?.hasTransactionPin && (
        <StaggerItem>
          <div
            className="sp-surface flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-xs text-[var(--sp-text)]"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--sp-warning) 18%, var(--sp-surface))',
              borderColor: 'color-mix(in srgb, var(--sp-warning) 45%, transparent)',
            }}
          >
            <span>
              <strong>Action Recommended:</strong> Set your simulated 4-digit SmartPay Transaction PIN to authorize Send Money transfers.
            </span>
            <MotionButton
              onClick={() => navigate('/profile')}
              className="rounded-xl px-3 py-1.5 text-xs font-bold"
            >
              Set SmartPay PIN →
            </MotionButton>
          </div>
        </StaggerItem>
      )}

      {/* Welcome & Wallet Hero */}
      <StaggerItem>
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="sp-balance-card relative min-w-0 overflow-hidden rounded-2xl p-5 sm:p-6 text-white lg:col-span-2">
            {/* Subtle theme accent orbs */}
            <div
              className="pointer-events-none absolute -right-10 -top-12 h-44 w-44 rounded-full opacity-35 blur-2xl"
              style={{ backgroundColor: 'var(--sp-accent)' }}
            />
            <div className="pointer-events-none absolute -bottom-12 left-10 h-36 w-36 rounded-full bg-white/15 blur-2xl" />

            <div className="relative flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium uppercase tracking-wider text-white/85">
                  Welcome back, {user?.fullName}
                </p>
                <p className="mt-2 flex items-center gap-3 text-3xl font-extrabold sm:text-4xl">
                  <span>₹ •••••</span>
                  <MotionButton
                    variant="ghost"
                    onClick={() => navigate('/bank-balance')}
                    className="rounded-xl bg-white/20 px-3 py-1 text-xs font-bold text-white backdrop-blur-xs hover:bg-white/30"
                  >
                    Check Balance →
                  </MotionButton>
                </p>
                <p className="mt-1 text-xs text-white/85">
                  Simulated Balance Hidden • Tap Check Balance & enter SmartPay PIN to view • ID: {user?.smartPayId}
                </p>
              </div>
              <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
                <MotionButton
                  variant="ghost"
                  onClick={() => setShowAddModal(true)}
                  className="flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-bold shadow-sm hover:bg-slate-50"
                  style={{ color: paletteMeta.primary }}
                >
                  <PlusCircle className="h-4 w-4" />
                  Add Money
                </MotionButton>
                <MotionButton
                  variant="ghost"
                  onClick={() => navigate('/send-money')}
                  className="flex items-center gap-1.5 rounded-xl bg-white/20 px-3.5 py-2 text-xs font-bold text-white backdrop-blur-xs hover:bg-white/30"
                >
                  <Send className="h-4 w-4" />
                  Send
                </MotionButton>
                <MotionButton
                  variant="ghost"
                  onClick={() => navigate('/scan-pay')}
                  className="flex items-center gap-1.5 rounded-xl bg-white/20 px-3.5 py-2 text-xs font-bold text-white backdrop-blur-xs hover:bg-white/30"
                >
                  <QrCode className="h-4 w-4" />
                  Scan QR
                </MotionButton>
                <MotionButton
                  variant="ghost"
                  onClick={() => navigate('/bank-balance')}
                  className="flex items-center gap-1.5 rounded-xl bg-white/20 px-3.5 py-2 text-xs font-bold text-white backdrop-blur-xs hover:bg-white/30"
                >
                  <Landmark className="h-4 w-4" />
                  Check Bank Balance
                </MotionButton>
              </div>
            </div>

            <div className="relative mt-5 grid grid-cols-3 gap-2 rounded-xl bg-black/25 p-3 text-[11px] backdrop-blur-xs sm:mt-6 sm:gap-3 sm:p-3.5 sm:text-xs">
              <div className="min-w-0">
                <p className="truncate text-white/80">Monthly Spending</p>
                <p className="mt-0.5 truncate text-sm font-bold sm:text-base">
                  {overview ? <AnimatedAmount value={overview.totalMonthlySpending} /> : '—'}
                </p>
              </div>
              <div className="min-w-0">
                <p className="truncate text-white/80">Money Received</p>
                <p className="mt-0.5 truncate text-sm font-bold sm:text-base">
                  {overview ? <AnimatedAmount value={overview.totalIncoming} /> : '—'}
                </p>
              </div>
              <div className="min-w-0">
                <p className="truncate text-white/80">
                  {linkedBanks?.[0] ? `Bank ••••${linkedBanks[0].accountLast4}` : 'Unread Alerts'}
                </p>
                {linkedBanks?.[0] ? (
                  <button
                    type="button"
                    onClick={() => navigate(`/bank-balance?bank=${encodeURIComponent(linkedBanks[0]._id)}`)}
                    className="mt-0.5 text-xs font-bold text-white underline-offset-2 hover:underline sm:text-sm"
                  >
                    <span className="hidden sm:inline">Check Balance →</span>
                    <span className="sm:hidden">Check →</span>
                  </button>
                ) : (
                  <p className="mt-0.5 text-sm font-bold sm:text-base">{unreadCount}</p>
                )}
              </div>
            </div>
          </div>

          {/* AI Assistant & Security Summary Card */}
          <Card className="flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--sp-muted)]">
                  Security & AI Pulse
                </span>
                <Badge tone={securityAlerts.length ? 'error' : 'success'}>
                  {securityAlerts.length ? `${securityAlerts.length} Alert(s)` : 'Protected'}
                </Badge>
              </div>
              <div className="mt-3 space-y-2.5">
                <MotionButton
                  variant="ghost"
                  onClick={() => navigate('/assistant')}
                  className="sp-surface flex w-full items-center gap-3 rounded-xl p-3 text-left"
                  style={{ backgroundColor: 'var(--sp-primary-soft)' }}
                >
                  <div
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white"
                    style={{ background: 'var(--sp-btn-gradient)' }}
                  >
                    <Sparkles className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-[var(--sp-text)]">Ask SmartPay Assistant</p>
                    <p className="text-[11px] text-[var(--sp-muted)]">“How much did I spend this month?”</p>
                  </div>
                </MotionButton>

                <MotionButton
                  variant="ghost"
                  onClick={() => navigate('/security')}
                  className="sp-surface flex w-full items-center gap-3 rounded-xl border border-[var(--sp-border)] p-3 text-left hover:border-[var(--sp-primary)]"
                >
                  <ShieldAlert className="h-5 w-5 shrink-0" style={{ color: 'var(--sp-accent-ink)' }} />
                  <div>
                    <p className="text-xs font-bold text-[var(--sp-text)]">Recipient Trust & QR Shield</p>
                    <p className="text-[11px] text-[var(--sp-muted)]">Verify recipients & scan merchant QRs safely</p>
                  </div>
                </MotionButton>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate('/notifications')}
              className="mt-3 flex items-center justify-between rounded-xl bg-[var(--sp-surface-muted)] px-3 py-2 text-xs font-semibold"
              style={{ color: 'var(--sp-primary-ink)' }}
            >
              <span className="flex items-center gap-1.5">
                <Bell className="h-3.5 w-3.5" /> Notification Centre
              </span>
              <span>{unreadCount} unread →</span>
            </button>
          </Card>
        </div>
      </StaggerItem>

      {/* Linked Simulated Bank Accounts */}
      <StaggerItem>
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Landmark className="h-5 w-5" style={{ color: 'var(--sp-primary-ink)' }} />
              <div>
                <h2 className="text-sm font-bold">Linked Bank Accounts (Simulated Link)</h2>
                <p className="text-[11px] text-[var(--sp-muted)]">
                  Masked account references only — click Check Balance to authenticate via the UPI balance enquiry flow
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <MotionButton
                variant="secondary"
                onClick={() => navigate('/bank-balance')}
                className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold"
              >
                <Landmark className="h-3.5 w-3.5" /> Check Bank Balance
              </MotionButton>
              <MotionButton
                onClick={() => setShowBankModal(true)}
                className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold"
              >
                <PlusCircle className="h-3.5 w-3.5" /> Link Bank Account
              </MotionButton>
            </div>
          </div>
          {linkedBanks && linkedBanks.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-3">
              {linkedBanks.map((bank) => (
                <div
                  key={bank._id}
                  className="sp-surface flex w-full items-center justify-between gap-3 rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-3.5 py-2 text-xs sm:w-auto sm:gap-4"
                >
                  <div className="min-w-0">
                    <p className="truncate font-bold">{bank.bankName}</p>
                    <p className="truncate font-mono text-[11px] text-[var(--sp-muted)]">
                      A/C ••••{bank.accountLast4} • {bank.ifscCode}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate(`/bank-balance?bank=${encodeURIComponent(bank._id)}`)}
                    className="shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-bold"
                    style={{ backgroundColor: 'var(--sp-primary-soft)', color: 'var(--sp-primary-ink)' }}
                  >
                    Check Balance →
                  </button>
                </div>
              ))}
            </div>
          )}
        </Card>
      </StaggerItem>

      {/* Promotional Homepage Banner Carousel */}
      <StaggerItem>
        <AdCarousel carousel heading="Featured Offers & Campaigns" />
      </StaggerItem>

      {/* Quick Actions Grid (12 items) */}
      <StaggerItem>
        <Card>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-bold">Quick Actions — Recharges, Bills & Transfers</h2>
            <span className="text-xs text-[var(--sp-muted)]">Simulated Services</span>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:gap-3 sm:grid-cols-4 md:grid-cols-6">
            {QUICK_ACTIONS.map((action) => {
              const Icon = action.icon;
              return (
                <motion.button
                  key={action.label}
                  type="button"
                  onClick={() => navigate(action.to)}
                  whileHover={reduced ? undefined : { y: -3, scale: 1.03 }}
                  whileTap={reduced ? undefined : { scale: 0.96 }}
                  transition={{ type: 'spring', stiffness: 450, damping: 24 }}
                  className="sp-surface group flex flex-col items-center rounded-2xl border border-[var(--sp-border)] p-2.5 text-center hover:border-[var(--sp-primary)] hover:shadow-md sm:p-3"
                >
                  <div className={`flex h-9 w-9 items-center justify-center rounded-xl sm:h-10 sm:w-10 ${action.color}`}>
                    <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
                  </div>
                  <span className="mt-1.5 text-[11px] font-semibold leading-tight text-[var(--sp-text)] sm:mt-2 sm:text-xs">{action.label}</span>
                </motion.button>
              );
            })}
          </div>
        </Card>
      </StaggerItem>

      {/* Charts + Upcoming Bills + AutoPay */}
      <StaggerItem>
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold">7-Day Spending Overview</h2>
                <p className="text-xs text-[var(--sp-muted)]">Calculated from your backend transaction ledger</p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/analytics')}
                className="text-xs font-semibold hover:underline"
                style={{ color: 'var(--sp-primary-ink)' }}
              >
                Full Analytics →
              </button>
            </div>
            {loading ? (
              <SkeletonCard lines={4} />
            ) : (
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={overview?.weeklyTrend || []}>
                    <defs>
                      <linearGradient id="spAreaTheme" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={paletteMeta.primary} stopOpacity={0.42} />
                        <stop offset="95%" stopColor={paletteMeta.secondary} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(9, 9, 11, 0.14)'} opacity={0.7} />
                    <XAxis dataKey="day" tick={{ fontSize: 12, fill: isDark ? '#D4D4D8' : '#27272A' }} />
                    <YAxis tick={{ fontSize: 12, fill: isDark ? '#D4D4D8' : '#27272A' }} />
                    <Tooltip
                      formatter={(v) => formatINR(v)}
                      contentStyle={{
                        backgroundColor: 'var(--sp-surface)',
                        borderColor: 'var(--sp-border)',
                        borderRadius: '12px',
                        color: 'var(--sp-text)',
                        fontSize: '12px',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="spending"
                      stroke={paletteMeta.primary}
                      strokeWidth={2.5}
                      fill="url(#spAreaTheme)"
                      isAnimationActive={!reduced}
                      animationDuration={750}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

        <div className="space-y-5">
          <Card>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold">Upcoming Bill Reminders</h3>
              <button
                type="button"
                onClick={() => navigate('/recharge-bills')}
                className="text-xs font-semibold text-[var(--sp-primary-ink)]"
              >
                Pay Bills
              </button>
            </div>
            {reminders.length === 0 ? (
              <p className="text-xs text-[var(--sp-muted)]">No upcoming due bills.</p>
            ) : (
              <div className="space-y-2.5">
                {reminders.slice(0, 3).map((b) => (
                  <div
                    key={b._id}
                    className="flex items-center justify-between rounded-xl bg-slate-50 p-2.5 text-xs dark:bg-slate-800/60"
                  >
                    <div>
                      <p className="font-semibold">{b.providerName}</p>
                      <p className="text-[11px] text-[var(--sp-muted)]">Due {formatDate(b.dueDate)}</p>
                    </div>
                    <span className="font-bold text-[var(--sp-error-ink)]">{formatINR(b.amount)}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-sm font-bold">
                <Repeat className="h-4 w-4 text-[var(--sp-accent-ink)]" /> Smart AutoPay Status
              </h3>
              <button
                type="button"
                onClick={() => navigate('/autopay')}
                className="text-xs font-semibold text-[var(--sp-primary-ink)]"
              >
                Manage
              </button>
            </div>
            {subscriptions.length === 0 ? (
              <div className="flex items-center justify-between gap-2 text-xs text-[var(--sp-muted)]">
                <span>No subscriptions configured yet.</span>
                <button
                  type="button"
                  onClick={() => navigate('/autopay')}
                  className="shrink-0 font-bold text-[var(--sp-primary-ink)] hover:underline dark:text-[var(--sp-accent-ink)]"
                >
                  Browse Plans →
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {subscriptions.slice(0, 3).map((sub) => (
                  <div key={sub._id} className="flex items-center justify-between text-xs">
                    <span className="truncate font-medium">{sub.name}</span>
                    <Badge status={sub.status}>{sub.status}</Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      {/* Close Charts + Reminders + AutoPay wrapper cleanly & wrap lower sections */}
      </div>
      </StaggerItem>

      {/* Recent Transactions */}
      <StaggerItem>
      <Card>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-bold">Recent Simulated Transactions</h2>
          <button
            type="button"
            onClick={() => navigate('/transactions')}
            className="text-xs font-semibold hover:underline"
            style={{ color: 'var(--sp-primary-ink)' }}
          >
            View All →
          </button>
        </div>
        {loading ? (
          <SkeletonCard lines={4} />
        ) : recentTxns.length === 0 ? (
          <p className="py-4 text-xs text-[var(--sp-muted)]">
            No transactions yet. Send money, pay a bill, or scan a QR to see your ledger activity here.
          </p>
        ) : (
          <div className="divide-y divide-[var(--sp-border)]">
            {recentTxns.map((t) => (
              <div key={t._id} className="flex items-center justify-between gap-2.5 py-3">
                <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
                  <div
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                    style={
                      t.direction === 'CREDIT'
                        ? { backgroundColor: 'var(--sp-success-soft)', color: 'var(--sp-success-ink)' }
                        : { backgroundColor: 'var(--sp-primary-soft)', color: 'var(--sp-primary-ink)' }
                    }
                  >
                    {t.direction === 'CREDIT' ? (
                      <ArrowDownLeft className="h-4 w-4" />
                    ) : (
                      <ArrowUpRight className="h-4 w-4" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-[var(--sp-text)]">{t.recipientName || t.description}</p>
                    <p className="truncate text-xs text-[var(--sp-muted)]">
                      {t.referenceId} • {formatDate(t.createdAt)}
                    </p>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <p
                    className="text-sm font-bold"
                    style={{
                      color: t.direction === 'CREDIT' ? 'var(--sp-success-ink)' : 'var(--sp-text)',
                    }}
                  >
                    {t.direction === 'CREDIT' ? '+' : '-'}
                    {formatINR(t.amount)}
                  </p>
                  <Badge status={t.status}>{t.status}</Badge>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
      </StaggerItem>

      {/* Rewards & Partner Service Placements */}
      <StaggerItem>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <AdCarousel placement="REWARDS_REFERRAL" heading="Rewards & Referrals" compact />
        <AdCarousel placement="PARTNER_SERVICES" heading="Partner Services" compact />
      </div>
      </StaggerItem>

      {/* Add Money Modal */}
      <AnimatePresence>
      {showAddModal && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
        >
          <Card className="sp-popover w-full max-w-sm" animateIn>
            <h3 className="text-base font-bold">Add Simulated Money to Wallet</h3>
            <p className="mt-1 text-xs text-[var(--sp-muted)]">
              Credits your simulated SmartPay wallet using double-entry ledger accounting.
            </p>
            <form onSubmit={handleAddMoney} className="mt-4 space-y-3">
              <input
                type="number"
                min="1"
                max="100000"
                required
                value={addMoneyAmount}
                onChange={(e) => setAddMoneyAmount(e.target.value)}
                className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-3 py-2 text-sm text-[var(--sp-text)]"
              />
              <div className="flex gap-2">
                {[500, 1000, 2500, 5000].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setAddMoneyAmount(String(amt))}
                    className="rounded-lg px-2.5 py-1 text-xs font-semibold"
                    style={{ backgroundColor: 'var(--sp-primary-soft)', color: 'var(--sp-primary-ink)' }}
                  >
                    +₹{amt}
                  </button>
                ))}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="rounded-xl border border-[var(--sp-border)] px-4 py-2 text-xs font-semibold text-[var(--sp-text)]"
                >
                  Cancel
                </button>
                <MotionButton type="submit" className="rounded-xl px-4 py-2 text-xs font-semibold">
                  Add Simulated Funds
                </MotionButton>
              </div>
            </form>
          </Card>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Link Bank Modal */}
      <AnimatePresence>
      {showBankModal && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
        >
          <Card className="sp-popover w-full max-w-sm" animateIn>
            <h3 className="text-base font-bold">Link Bank Account (Simulated)</h3>
            <p className="mt-1 text-xs text-[var(--sp-muted)]">
              Select your bank or enter a custom bank name. Never enter real banking passwords or PINs.
            </p>
            <form onSubmit={handleLinkBank} className="mt-4 space-y-3">
              <select
                value={selectedBankOption}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedBankOption(val);
                  if (val === 'OTHER') {
                    setBankForm({ ...bankForm, bankName: '', ifscCode: '' });
                  } else {
                    const bank = BANK_DIRECTORY.find((b) => b.name === val);
                    setBankForm({
                      ...bankForm,
                      bankName: val,
                      ifscCode: bank ? bank.ifsc : bankForm.ifscCode,
                    });
                  }
                }}
                className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-3 py-2 text-xs text-[var(--sp-text)]"
              >
                {BANK_DIRECTORY.map((b) => (
                  <option key={b.name} value={b.name}>
                    {b.name}
                  </option>
                ))}
                <option value="OTHER">Other Bank (Custom Name)</option>
              </select>

              {selectedBankOption === 'OTHER' && (
                <input
                  type="text"
                  required
                  value={bankForm.bankName}
                  onChange={(e) => setBankForm({ ...bankForm, bankName: e.target.value })}
                  placeholder="Enter bank name"
                  className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-3 py-2 text-xs text-[var(--sp-text)]"
                />
              )}

              <input
                type="text"
                value={bankForm.ifscCode}
                onChange={(e) => setBankForm({ ...bankForm, ifscCode: e.target.value.toUpperCase() })}
                placeholder="IFSC Code (optional — auto-assigned if blank)"
                className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-3 py-2 text-xs uppercase text-[var(--sp-text)]"
              />

              <p
                className="rounded-xl px-3 py-2 text-[11px]"
                style={{ backgroundColor: 'var(--sp-accent-soft)', color: 'var(--sp-text)' }}
              >
                A unique 12-digit simulated account number will be automatically generated for this bank.
              </p>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowBankModal(false)}
                  className="rounded-xl border border-[var(--sp-border)] px-4 py-2 text-xs font-semibold text-[var(--sp-text)]"
                >
                  Cancel
                </button>
                <MotionButton type="submit" className="rounded-xl px-4 py-2 text-xs font-bold">
                  Link Account
                </MotionButton>
              </div>
            </form>
          </Card>
        </motion.div>
      )}
      </AnimatePresence>
    </StaggerContainer>
  );
}
