import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import {
  Repeat,
  PauseCircle,
  XCircle,
  CheckCircle2,
  PlayCircle,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Zap,
  Bell,
  Lock,
  Landmark,
  Check,
  X,
  Trash2,
  Clock,
  RotateCcw,
} from 'lucide-react';
import api from '../services/api';
import { fetchWallet } from '../store/slices/walletSlice';
import { Card, Badge } from '../components/common/UI';
import TransactionPinModal from '../components/common/TransactionPinModal';
import { formatINR, formatDate } from '../utils/format';
import { playPaymentSuccessSound, unlockPaymentAudio } from '../utils/paymentSound';

const CATEGORY_LABELS = {
  ALL: 'All Plans',
  STREAMING: 'Streaming & OTT',
  TELECOM_BROADBAND: 'Telecom & Fiber',
  CLOUD_AI: 'Cloud & AI',
  FITNESS_LIFESTYLE: 'Fitness',
  NEWS_LEARNING: 'News & Reading',
};

const INSTRUCTION_MODE_META = {
  AUTO_EXECUTE: {
    label: 'Auto-Debit Automatically',
    shortLabel: 'Auto-Debit',
    tone: 'success',
    icon: Zap,
  },
  NOTIFY_BEFORE_DEBIT: {
    label: 'Notify Before Debit',
    shortLabel: 'Notify & Debit',
    tone: 'teal',
    icon: Bell,
  },
  MANUAL_APPROVAL: {
    label: 'Manual Approval Required',
    shortLabel: 'Manual Approval',
    tone: 'warning',
    icon: Lock,
  },
};

const POST_VALIDITY_CHOICES = [
  {
    code: 'CONTINUE_AUTOPAY',
    title: 'Continue this AutoPay',
    description: 'Keep AutoPay active to automatically renew when current validity completes.',
    shortLabel: 'Continue AutoPay',
  },
  {
    code: 'PAUSE_AUTOPAY',
    title: 'Pause this AutoPay',
    description: 'Automatically pause AutoPay once current validity completes (can continue, extend pause, or cancel later).',
    shortLabel: 'Pause After Validity',
  },
  {
    code: 'STOP_AFTER_VALIDITY',
    title: 'Cancel AutoPay (stop when validity ends)',
    description:
      'Cancel AutoPay now (₹0 future charges). Your plan stays ACTIVE and working until current validity ends, then stops automatically.',
    shortLabel: 'Ends After Validity',
  },
];

function defaultValidUntilInput() {
  const d = new Date(Date.now() + 365 * 86400000);
  return d.toISOString().slice(0, 10);
}

export default function AutoPayPage() {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const walletBalance = Number(useSelector((s) => s.wallet?.wallet?.balance ?? 0));
  const [plans, setPlans] = useState([]);
  const [instructionModes, setInstructionModes] = useState([]);
  const [categories, setCategories] = useState(['ALL']);
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [planCycles, setPlanCycles] = useState({});

  const [subscriptions, setSubscriptions] = useState([]);
  const [payments, setPayments] = useState([]);
  const [summary, setSummary] = useState({
    totalMandates: 0,
    activeCount: 0,
    awaitingApprovalCount: 0,
    monthlyCommitment: 0,
  });
  const [bankAccounts, setBankAccounts] = useState([]);
  const [postRenewalSub, setPostRenewalSub] = useState(null);
  const [payChoicePrompt, setPayChoicePrompt] = useState(null);
  const [payChoiceSelection, setPayChoiceSelection] = useState('CONTINUE_AUTOPAY');
  const [processingDue, setProcessingDue] = useState(false);
  const [pinPrompt, setPinPrompt] = useState(null);

  // Modal state: null | { mode: 'plan' | 'custom' | 'edit', plan?: obj, subscription?: obj }
  const [modalState, setModalState] = useState(null);
  const [submittingModal, setSubmittingModal] = useState(false);
  const [showAdvancedRules, setShowAdvancedRules] = useState(false);
  const [modalForm, setModalForm] = useState({
    name: '',
    serviceProvider: '',
    category: 'STREAMING',
    amount: '',
    billingFrequency: 'MONTHLY',
    linkedBankAccountId: '',
    instructionMode: 'AUTO_EXECUTE',
    postValidityAction: 'CONTINUE_AUTOPAY',
    maxDebitAmount: '',
    notifyBeforeDays: 2,
    retryOnFailure: true,
    chargeFirstCycle: false,
    validUntil: defaultValidUntilInput(),
    instructionNote: '',
  });

  async function loadAll() {
    try {
      const [subRes, planRes, bankRes] = await Promise.all([
        api.get('/subscriptions'),
        api.get('/subscriptions/plans'),
        api.get('/bank-balance/accounts').catch(() => ({ data: { data: { accounts: [] } } })),
      ]);

      const subData = subRes.data.data || {};
      setSubscriptions(subData.subscriptions || []);
      setPayments(subData.payments || []);
      if (subData.summary) setSummary(subData.summary);

      const planData = planRes.data.data || {};
      const loadedPlans = planData.plans || [];
      setPlans(loadedPlans);
      setInstructionModes(planData.instructionModes || []);
      setCategories(planData.categories || ['ALL']);

      setPlanCycles((prev) => {
        const next = { ...prev };
        for (const p of loadedPlans) {
          if (!next[p.planCode]) {
            next[p.planCode] = Object.keys(p.cycles)[0] || 'MONTHLY';
          }
        }
        return next;
      });

      setBankAccounts(bankRes.data?.data?.accounts || []);
    } catch {
      toast.error('Failed to load AutoPay plans and mandates');
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  function openPlanModal(plan) {
    const cycleKey = planCycles[plan.planCode] || Object.keys(plan.cycles)[0] || 'MONTHLY';
    const cycleInfo = plan.cycles[cycleKey];
    const primaryBank = bankAccounts.find((b) => b.isPrimary) || bankAccounts[0];
    const defaultMode = plan.defaultInstructionMode || 'AUTO_EXECUTE';
    const canPayFirstCycleNow = defaultMode !== 'MANUAL_APPROVAL' && cycleInfo.amount <= walletBalance;
    setShowAdvancedRules(false);
    setModalForm({
      name: plan.name,
      serviceProvider: plan.serviceProvider,
      category: plan.category,
      amount: String(cycleInfo.amount),
      billingFrequency: cycleKey,
      linkedBankAccountId: primaryBank?.id || '',
      instructionMode: defaultMode,
      postValidityAction: 'CONTINUE_AUTOPAY',
      maxDebitAmount: String(cycleInfo.suggestedCap || cycleInfo.amount),
      notifyBeforeDays: 2,
      retryOnFailure: true,
      chargeFirstCycle: canPayFirstCycleNow,
      validUntil: defaultValidUntilInput(),
      instructionNote: '',
    });
    setModalState({ mode: 'plan', plan });
  }

  function openCustomModal() {
    const primaryBank = bankAccounts.find((b) => b.isPrimary) || bankAccounts[0];
    setShowAdvancedRules(false);
    setModalForm({
      name: '',
      serviceProvider: '',
      category: 'SUBSCRIPTION',
      amount: '',
      billingFrequency: 'MONTHLY',
      linkedBankAccountId: primaryBank?.id || '',
      instructionMode: 'AUTO_EXECUTE',
      postValidityAction: 'CONTINUE_AUTOPAY',
      maxDebitAmount: '',
      notifyBeforeDays: 2,
      retryOnFailure: true,
      chargeFirstCycle: false,
      validUntil: defaultValidUntilInput(),
      instructionNote: '',
    });
    setModalState({ mode: 'custom' });
  }

  function openEditInstructionsModal(sub) {
    setShowAdvancedRules(true);
    setModalForm({
      name: sub.name,
      serviceProvider: sub.serviceProvider,
      category: sub.category || 'SUBSCRIPTION',
      amount: String(sub.amount),
      billingFrequency: sub.billingFrequency || 'MONTHLY',
      linkedBankAccountId: sub.linkedBankAccountId || bankAccounts.find((b) => b.isPrimary)?.id || '',
      instructionMode: sub.instructionMode || 'AUTO_EXECUTE',
      postValidityAction: sub.postValidityAction || 'CONTINUE_AUTOPAY',
      maxDebitAmount: String(sub.maxDebitAmount || sub.amount),
      notifyBeforeDays: sub.notifyBeforeDays ?? 2,
      retryOnFailure: sub.retryOnFailure !== false,
      chargeFirstCycle: false,
      validUntil: sub.validUntil ? new Date(sub.validUntil).toISOString().slice(0, 10) : defaultValidUntilInput(),
      instructionNote: sub.instructionNote || '',
    });
    setModalState({ mode: 'edit', subscription: sub });
  }

  function handleModalCycleChange(newFreq) {
    if (modalState?.mode === 'plan' && modalState.plan?.cycles?.[newFreq]) {
      const tier = modalState.plan.cycles[newFreq];
      setModalForm((prev) => ({
        ...prev,
        billingFrequency: newFreq,
        amount: String(tier.amount),
        maxDebitAmount: String(tier.suggestedCap || tier.amount),
        chargeFirstCycle: prev.instructionMode !== 'MANUAL_APPROVAL' && tier.amount <= walletBalance,
      }));
      return;
    }

    if (modalState?.mode === 'edit' && modalState.subscription?.planCode) {
      const matched = plans.find((p) => p.planCode === modalState.subscription.planCode);
      if (matched?.cycles?.[newFreq]) {
        const tier = matched.cycles[newFreq];
        setModalForm((prev) => ({
          ...prev,
          billingFrequency: newFreq,
          amount: String(tier.amount),
          maxDebitAmount: String(Math.max(Number(prev.maxDebitAmount || 0), tier.suggestedCap || tier.amount)),
        }));
        return;
      }
    }

    setModalForm((prev) => ({ ...prev, billingFrequency: newFreq }));
  }

  async function handleModalSubmit(e) {
    e.preventDefault();
    if (submittingModal) return;

    const numericAmount = Number(modalForm.amount);
    const numericCap = Number(modalForm.maxDebitAmount || modalForm.amount);
    if (!Number.isFinite(numericAmount) || numericAmount < 1) {
      toast.error('Enter a valid renewal amount.');
      return;
    }
    if (!Number.isFinite(numericCap) || numericCap < numericAmount) {
      toast.error(`Max debit limit (₹${numericCap || 0}) must be at least ₹${numericAmount}.`);
      return;
    }

    if (modalState.mode === 'edit') {
      setSubmittingModal(true);
      try {
        await api.patch(`/subscriptions/${modalState.subscription._id}/instructions`, {
          instructionMode: modalForm.instructionMode,
          postValidityAction: modalForm.postValidityAction,
          maxDebitAmount: numericCap,
          notifyBeforeDays: Number(modalForm.notifyBeforeDays),
          retryOnFailure: Boolean(modalForm.retryOnFailure),
          billingFrequency: modalForm.billingFrequency,
          linkedBankAccountId: modalForm.linkedBankAccountId || null,
          validUntil: modalForm.validUntil,
          instructionNote: modalForm.instructionNote,
        });
        toast.success('AutoPay standing instructions updated.');
        setModalState(null);
        await loadAll();
      } catch (err) {
        toast.error(err.response?.data?.message || 'Unable to save AutoPay instructions');
      } finally {
        setSubmittingModal(false);
      }
      return;
    }

    const basePayload = {
      ...(modalState.mode === 'plan'
        ? { planCode: modalState.plan.planCode }
        : {
            name: modalForm.name.trim(),
            serviceProvider: modalForm.serviceProvider.trim(),
            category: modalForm.category,
            amount: numericAmount,
          }),
      billingFrequency: modalForm.billingFrequency,
      linkedBankAccountId: modalForm.linkedBankAccountId || undefined,
      instructionMode: modalForm.instructionMode,
      postValidityAction: modalForm.postValidityAction,
      maxDebitAmount: numericCap,
      notifyBeforeDays: Number(modalForm.notifyBeforeDays),
      retryOnFailure: Boolean(modalForm.retryOnFailure),
      chargeFirstCycle: Boolean(modalForm.chargeFirstCycle),
      validUntil: modalForm.validUntil,
      instructionNote: modalForm.instructionNote.trim(),
    };

    const payNow = Boolean(basePayload.chargeFirstCycle);
    setPinPrompt({
      title: 'Authorize AutoPay Mandate',
      subtitle: `${modalForm.name.trim()} • ${modalForm.billingFrequency}`,
      amount: payNow ? numericAmount : 0,
      amountNote: payNow
        ? 'First billing cycle debits after PIN verification'
        : `Max mandate limit ${formatINR(numericCap)} (₹0 debited today)`,
      confirmLabel: payNow ? `Verify PIN & Pay ${formatINR(numericAmount)}` : 'Verify PIN & Authorize Mandate',
      onConfirmPin: async (pin) => {
        const res = await api.post('/subscriptions', { ...basePayload, transactionPin: pin });
        const createdSub = res.data?.data?.subscription;
        const txn = res.data?.data?.transaction || res.data?.data?.initialPayment?.transaction;
        setPinPrompt(null);
        setModalState(null);
        dispatch(fetchWallet());
        if (payNow && !res.data?.data?.failed && (txn || createdSub)) {
          const soundKey = `autopay:${txn?._id || createdSub?._id || Date.now()}`;
          playPaymentSuccessSound(soundKey);
          navigate('/payment-success', {
            state: {
              title: 'Payment Successful',
              subtitle: res.data?.message || `AutoPay mandate authorized & paid for ${modalForm.name}`,
              amount: numericAmount,
              recipient: modalForm.serviceProvider || modalForm.name,
              category: 'AutoPay Subscription',
              transactionId: txn?._id,
              referenceId: txn?.referenceId || createdSub?.umn,
              timestamp: txn?.createdAt,
              soundKey,
              returnTo: '/autopay',
              returnLabel: 'Back to AutoPay',
            },
          });
          return;
        }
        toast.success(res.data?.message || `AutoPay mandate authorized for ${modalForm.name}!`);
        await loadAll();
      },
    });
  }

  async function runAction(subId, actionPath, successText, extraBody = {}) {
    unlockPaymentAudio();
    try {
      const res = await api.post(`/subscriptions/${subId}/${actionPath}`, extraBody);
      const txn = res.data?.data?.transaction;
      const updated = res.data?.data?.subscription;
      if ((actionPath === 'simulate-renewal' || actionPath === 'approve-renewal') && !res.data?.data?.failed) {
        const soundKey = `autopay:${txn?._id || `${subId}-${Date.now()}`}`;
        playPaymentSuccessSound(soundKey);
        dispatch(fetchWallet());
        navigate('/payment-success', {
          state: {
            title: 'Payment Successful',
            subtitle: successText,
            amount: updated?.amount,
            recipient: updated?.serviceProvider || updated?.name,
            category: 'AutoPay Renewal',
            transactionId: txn?._id,
            referenceId: txn?.referenceId || updated?.umn,
            timestamp: txn?.createdAt,
            soundKey,
            returnTo: '/autopay',
            returnLabel: 'Back to AutoPay',
          },
        });
        return;
      }
      toast.success(successText);
      dispatch(fetchWallet());
      await loadAll();
      setPostRenewalSub(null);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Action failed');
    }
  }

  async function runDeleteSubscription(sub) {
    try {
      await api.delete(`/subscriptions/${sub._id}`);
      toast.success(`${sub.name} AutoPay mandate deleted.`);
      setPostRenewalSub(null);
      await loadAll();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to delete subscription');
    }
  }

  function startPaymentWithChoice(sub, actionPath, successText) {
    setPayChoiceSelection(sub.postValidityAction || 'CONTINUE_AUTOPAY');
    setPayChoicePrompt({ sub, actionPath, successText });
  }

  function confirmChoiceThenPin() {
    if (!payChoicePrompt) return;
    const { sub, actionPath, successText } = payChoicePrompt;
    const chosenAction = payChoiceSelection;
    setPayChoicePrompt(null);

    setPinPrompt({
      title: 'Confirm AutoPay Payment',
      subtitle: `${sub.name} • ${sub.serviceProvider}`,
      amount: sub.amount,
      amountNote:
        chosenAction === 'CONTINUE_AUTOPAY'
          ? 'AutoPay continues after this validity'
          : chosenAction === 'PAUSE_AUTOPAY'
          ? 'AutoPay will pause after this validity'
          : 'AutoPay cancelled — plan stays active until validity ends, then stops',
      confirmLabel: `Verify PIN & Pay ${formatINR(sub.amount)}`,
      onConfirmPin: async (pin) => {
        const body =
          actionPath === 'renew'
            ? { chargeNow: true, transactionPin: pin, postValidityAction: chosenAction }
            : { transactionPin: pin, postValidityAction: chosenAction };
        const res = await api.post(`/subscriptions/${sub._id}/${actionPath}`, body);
        const txn = res.data?.data?.transaction;
        const updatedSub = res.data?.data?.subscription;
        setPinPrompt(null);
        dispatch(fetchWallet());
        if (!res.data?.data?.failed && (actionPath !== 'renew' || txn)) {
          const soundKey = `autopay:${txn?._id || `${sub._id}-${Date.now()}`}`;
          playPaymentSuccessSound(soundKey);
          navigate('/payment-success', {
            state: {
              title: 'Payment Successful',
              subtitle: successText,
              amount: updatedSub?.amount ?? sub.amount,
              recipient: updatedSub?.serviceProvider || sub.serviceProvider || sub.name,
              category: 'AutoPay Payment',
              transactionId: txn?._id,
              referenceId: txn?.referenceId || updatedSub?.umn,
              timestamp: txn?.createdAt,
              soundKey,
              returnTo: '/autopay',
              returnLabel: 'Back to AutoPay',
            },
          });
          return;
        }
        toast.success(successText);
        await loadAll();
        setPostRenewalSub(null);
      },
    });
  }

  function handleProcessDue() {
    if (processingDue) return;
    setPinPrompt({
      title: 'Run Due AutoPay Instructions',
      subtitle: 'Verify your 4-digit PIN before debiting any due mandates',
      amount: null,
      amountNote: 'Only due AutoPay cycles within your mandate caps will execute',
      confirmLabel: 'Verify PIN & Run Due AutoPay',
      onConfirmPin: async (pin) => {
        setProcessingDue(true);
        try {
          const res = await api.post('/subscriptions/process-due', { transactionPin: pin });
          const data = res.data.data;
          setPinPrompt(null);
          if (data?.executedCount > 0) {
            const soundKey = `autopay-due:${Date.now()}`;
            playPaymentSuccessSound(soundKey);
            dispatch(fetchWallet());
            navigate('/payment-success', {
              state: {
                title: 'Payment Successful',
                subtitle: res.data.message || `Processed ${data.executedCount} due AutoPay payment(s).`,
                recipient: `${data.executedCount} AutoPay Mandate(s)`,
                category: 'Due AutoPay Execution',
                soundKey,
                returnTo: '/autopay',
                returnLabel: 'Back to AutoPay',
              },
            });
            return;
          }
          toast.success(res.data.message || 'Checked due AutoPay instructions');
          await loadAll();
        } finally {
          setProcessingDue(false);
        }
      },
    });
  }

  const filteredPlans =
    selectedCategory === 'ALL'
      ? plans
      : plans.filter((p) => p.category === selectedCategory);

  const availableModalCycles =
    modalState?.mode === 'plan'
      ? Object.keys(modalState.plan.cycles)
      : modalState?.mode === 'edit' && modalState.subscription?.planCode
      ? Object.keys(plans.find((p) => p.planCode === modalState.subscription.planCode)?.cycles || {
          WEEKLY: true,
          MONTHLY: true,
          QUARTERLY: true,
          YEARLY: true,
        })
      : ['WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY'];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-[var(--sp-text)]">
            Smart AutoPay & Subscription Plans
          </h1>
          <p className="text-xs text-[var(--sp-muted)]">
            Subscribe to curated plans, configure standing AutoPay instructions & debit limits, and manage mandates anytime.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={processingDue}
            onClick={handleProcessDue}
            className="flex items-center gap-1.5 rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface)] px-3.5 py-2 text-xs font-bold text-[var(--sp-text)] hover:border-[var(--sp-primary)] disabled:opacity-50"
          >
            <Zap className="h-3.5 w-3.5 text-[var(--sp-primary-ink)]" />
            {processingDue ? 'Checking Due...' : 'Run Due AutoPay'}
          </button>
          <button
            type="button"
            onClick={openCustomModal}
            className="flex items-center gap-1.5 rounded-xl sp-btn-primary bg-[var(--sp-primary)] px-4 py-2 text-xs font-bold text-white"
          >
            <Plus className="h-4 w-4" /> Custom AutoPay Mandate
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card padding="p-4">
          <p className="text-[11px] font-medium text-[var(--sp-muted)]">Active Mandates</p>
          <p className="mt-1 text-xl font-extrabold text-[var(--sp-text)]">{summary.activeCount}</p>
        </Card>
        <Card padding="p-4">
          <p className="text-[11px] font-medium text-[var(--sp-muted)]">Est. Monthly AutoPay</p>
          <p className="mt-1 text-xl font-extrabold text-[var(--sp-primary-ink)]">
            {formatINR(summary.monthlyCommitment)}
          </p>
        </Card>
        <Card padding="p-4">
          <p className="text-[11px] font-medium text-[var(--sp-muted)]">Awaiting Approval</p>
          <p className="mt-1 text-xl font-extrabold text-[var(--sp-warning-ink)]">
            {summary.awaitingApprovalCount}
          </p>
        </Card>
        <Card padding="p-4">
          <p className="text-[11px] font-medium text-[var(--sp-muted)]">Subscription Plans</p>
          <p className="mt-1 text-xl font-extrabold text-[var(--sp-accent-ink)]">{plans.length}</p>
        </Card>
      </div>

      {/* How AutoPay Instructions Work */}
      <Card padding="p-4" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--sp-text)]">
            <ShieldCheck className="h-4 w-4 text-[var(--sp-primary-ink)]" />
            How AutoPay Standing Instructions Work
          </h2>
          <span className="text-[11px] font-semibold text-[var(--sp-muted)]">
            Mandate protection enabled
          </span>
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] p-3 text-xs">
            <p className="font-bold text-[var(--sp-text)]">1. Choose Plan & Cycle</p>
            <p className="mt-0.5 text-[11px] text-[var(--sp-muted)]">
              Pick Monthly, Quarterly, or Yearly tiers below or create a custom recurring mandate.
            </p>
          </div>
          <div className="rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] p-3 text-xs">
            <p className="font-bold text-[var(--sp-text)]">2. Set Debit Rule & Cap</p>
            <p className="mt-0.5 text-[11px] text-[var(--sp-muted)]">
              Pick Auto-Debit, Notify-First, or Manual Approval plus a hard max debit limit (₹).
            </p>
          </div>
          <div className="rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] p-3 text-xs">
            <p className="font-bold text-[var(--sp-text)]">3. Pre-Debit Reminder</p>
            <p className="mt-0.5 text-[11px] text-[var(--sp-muted)]">
              SmartPay alerts you ahead of the due date and blocks any renewal above your cap.
            </p>
          </div>
          <div className="rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] p-3 text-xs">
            <p className="font-bold text-[var(--sp-text)]">4. Edit, Pause or Cancel</p>
            <p className="mt-0.5 text-[11px] text-[var(--sp-muted)]">
              Cancel AutoPay anytime — your paid plan stays ACTIVE and working until validity ends.
            </p>
          </div>
        </div>
      </Card>

      {/* Active & Configured User Mandates */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-extrabold text-[var(--sp-text)]">
            My AutoPay Mandates & Instructions ({subscriptions.length})
          </h2>
          {subscriptions.length === 0 && (
            <span className="text-xs text-[var(--sp-muted)]">
              Select any Subscription Plan below to set up your first AutoPay instruction.
            </span>
          )}
        </div>

        {subscriptions.length > 0 && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {subscriptions.map((sub) => {
              const modeInfo = INSTRUCTION_MODE_META[sub.instructionMode] || INSTRUCTION_MODE_META.AUTO_EXECUTE;
              const ModeIcon = modeInfo.icon;
              const validityChoice = sub.postValidityAction || 'CONTINUE_AUTOPAY';
              const isPausedState =
                ['PAUSED', 'PAUSE_PENDING'].includes(sub.status) ||
                (sub.status === 'ACTIVE' && validityChoice === 'PAUSE_AUTOPAY');
              const isAutoPayCancelledActive =
                sub.status === 'ACTIVE' && validityChoice === 'STOP_AFTER_VALIDITY';
              const isCancelledExpired = ['CANCELLED', 'CANCEL_PENDING'].includes(sub.status);
              const isActiveContinuingAutoPay =
                sub.status === 'ACTIVE' && validityChoice === 'CONTINUE_AUTOPAY';
              return (
                <Card key={sub._id} className="space-y-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-[var(--sp-text)]">{sub.name}</h3>
                        {sub.planTierLabel && <Badge tone="indigo">{sub.planTierLabel}</Badge>}
                      </div>
                      <p className="text-xs text-[var(--sp-muted)]">{sub.serviceProvider}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <Badge
                        status={sub.status}
                        tone={isAutoPayCancelledActive ? 'success' : undefined}
                      >
                        {sub.status === 'CANCELLED' ? 'STOPPED (VALIDITY ENDED)' : sub.status}
                      </Badge>
                      <span
                        className={`text-right text-[10px] font-semibold ${
                          isAutoPayCancelledActive
                            ? 'text-[var(--sp-warning-ink)]'
                            : 'text-[var(--sp-muted)]'
                        }`}
                      >
                        {isAutoPayCancelledActive
                          ? `AutoPay: CANCELLED (Works until ${formatDate(sub.nextRenewalDate)})`
                          : sub.status === 'CANCELLED'
                          ? 'Mandate: REVOKED • Stopped'
                          : `Mandate: ${sub.mandateStatus}`}
                      </span>
                      {sub.awaitingManualApproval && (
                        <Badge tone="warning">Approval Needed</Badge>
                      )}
                    </div>
                  </div>

                  {/* Billing Metrics */}
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--sp-surface-muted)] p-3 text-xs sm:grid-cols-4">
                    <div>
                      <p className="text-[11px] text-[var(--sp-muted)]">Amount</p>
                      <p className="font-bold text-[var(--sp-text)]">{formatINR(sub.amount)}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[var(--sp-muted)]">Frequency</p>
                      <p className="font-bold text-[var(--sp-text)]">{sub.billingFrequency}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[var(--sp-muted)]">
                        {isPausedState && sub.pausedUntil
                          ? 'Paused Until'
                          : sub.status === 'CANCELLED'
                          ? 'Validity Ended'
                          : isAutoPayCancelledActive
                          ? 'Active Until'
                          : 'Validity Ends'}
                      </p>
                      <p className="font-bold text-[var(--sp-text)]">
                        {formatDate(isPausedState && sub.pausedUntil ? sub.pausedUntil : sub.nextRenewalDate)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[var(--sp-muted)]">Cycles Paid</p>
                      <p className="font-bold text-[var(--sp-text)]">{sub.executionCount || 0}</p>
                    </div>
                  </div>

                  {/* Standing AutoPay Instructions Panel */}
                  <div
                    className="space-y-2 rounded-xl border p-3 text-xs"
                    style={{
                      backgroundColor: 'var(--sp-primary-soft)',
                      borderColor: 'color-mix(in srgb, var(--sp-primary) 24%, transparent)',
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-bold text-[var(--sp-primary-ink)]">
                        <ModeIcon className="h-3.5 w-3.5" />
                        Rule: {modeInfo.label}
                      </span>
                      <span className="font-mono text-[10px] font-semibold text-[var(--sp-muted)]">
                        {sub.umn || sub.simulatedProviderRef}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                      <p className="text-[var(--sp-muted)]">
                        Max Debit Cap:{' '}
                        <strong className="text-[var(--sp-text)]">
                          {formatINR(sub.maxDebitAmount || sub.amount)}
                        </strong>
                      </p>
                      <p className="text-[var(--sp-muted)]">
                        After Validity:{' '}
                        <strong className="text-[var(--sp-text)]">
                          {POST_VALIDITY_CHOICES.find((c) => c.code === validityChoice)?.shortLabel ||
                            'Continue AutoPay'}
                        </strong>
                      </p>
                      <p className="flex items-center gap-1 truncate text-[var(--sp-muted)]">
                        <Landmark className="h-3 w-3 shrink-0" />
                        <span className="truncate font-semibold text-[var(--sp-text)]">
                          {sub.fundingAccountLabel || 'SmartPay Balance'}
                        </span>
                      </p>
                      <p className="text-[var(--sp-muted)]">
                        Auto-Retry:{' '}
                        <strong className="text-[var(--sp-text)]">
                          {sub.retryOnFailure !== false ? 'Enabled' : 'Disabled'}
                        </strong>
                      </p>
                    </div>
                    {sub.validUntil && (
                      <p className="text-[10px] text-[var(--sp-muted)]">
                        Mandate Valid Until: {formatDate(sub.validUntil)}
                      </p>
                    )}
                    {sub.instructionNote && (
                      <p className="text-[11px] font-medium text-[var(--sp-text)]">
                        Note: &ldquo;{sub.instructionNote}&rdquo;
                      </p>
                    )}
                  </div>

                  {sub.providerNotes && (
                    <p className="text-xs italic text-[var(--sp-muted)]">{sub.providerNotes}</p>
                  )}

                  {/* Context-Specific Question Banner Based on Current Choice/State */}
                  <div className="rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] p-3 text-xs space-y-2.5">
                    {isAutoPayCancelledActive && (
                      <>
                        <p className="font-bold text-[var(--sp-primary-ink)]">
                          AutoPay Cancelled — Subscription stays ACTIVE &amp; working until{' '}
                          {formatDate(sub.nextRenewalDate)}. It will stop when validity ends.
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              runAction(
                                sub._id,
                                'renew',
                                `${sub.name} AutoPay reactivated!`,
                                { postValidityAction: 'CONTINUE_AUTOPAY' }
                              )
                            }
                            className="flex items-center gap-1 rounded-xl sp-btn-primary bg-[var(--sp-primary)] px-3 py-1.5 text-xs font-bold text-white"
                          >
                            <RotateCcw className="h-3.5 w-3.5" /> Want to Renew? (Reactivate AutoPay)
                          </button>
                          <button
                            type="button"
                            onClick={() => runDeleteSubscription(sub)}
                            className="flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-bold text-[var(--sp-error-ink)] dark:border-red-900 dark:bg-red-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Delete
                          </button>
                        </div>
                      </>
                    )}

                    {isCancelledExpired && (
                      <>
                        <p className="font-bold text-[var(--sp-error-ink)]">
                          {sub.status === 'CANCELLED'
                            ? 'Validity ended — Subscription stopped and AutoPay is cancelled. Want to renew?'
                            : 'Cancellation requested — Stopping on provider confirmation. Want to renew?'}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              runAction(
                                sub._id,
                                'renew',
                                `${sub.name} renewed and AutoPay reactivated!`,
                                { postValidityAction: 'CONTINUE_AUTOPAY' }
                              )
                            }
                            className="flex items-center gap-1 rounded-xl sp-btn-primary bg-[var(--sp-primary)] px-3 py-1.5 text-xs font-bold text-white"
                          >
                            <RotateCcw className="h-3.5 w-3.5" /> Want to Renew? (Reactivate AutoPay)
                          </button>
                          {sub.status === 'CANCEL_PENDING' && (
                            <button
                              type="button"
                              onClick={() =>
                                runAction(sub._id, 'confirm-cancel', 'Provider confirmed CANCELLED state!')
                              }
                              className="rounded-xl bg-[var(--sp-error)] px-3 py-1.5 text-xs font-bold text-white"
                            >
                              Confirm Cancel Now
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => runDeleteSubscription(sub)}
                            className="flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-bold text-[var(--sp-error-ink)] dark:border-red-900 dark:bg-red-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Delete
                          </button>
                        </div>
                      </>
                    )}

                    {isPausedState && (
                      <>
                        <p className="font-bold text-[var(--sp-warning-ink)]">
                          {sub.status === 'ACTIVE'
                            ? `AutoPay set to Pause after validity (${formatDate(sub.nextRenewalDate)}) — Cancel, Continue, or Extend Pause?`
                            : 'AutoPay is Paused — Do you want to Continue, Extend Pause, or Cancel?'}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              sub.status === 'ACTIVE'
                                ? runAction(sub._id, 'post-validity', 'AutoPay set to Continue!', {
                                    postValidityAction: 'CONTINUE_AUTOPAY',
                                  })
                                : runAction(sub._id, 'resume', 'AutoPay continued & reactivated!')
                            }
                            className="flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                          >
                            <PlayCircle className="h-3.5 w-3.5" /> Continue AutoPay
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              runAction(sub._id, 'extend-pause', 'Pause extended by 30 days!', {
                                extendDays: 30,
                              })
                            }
                            className="flex items-center gap-1 rounded-xl bg-amber-50 px-3 py-1.5 text-xs font-bold text-[var(--sp-warning-ink)] border border-amber-300 dark:bg-amber-950/50 dark:border-amber-800"
                          >
                            <Clock className="h-3.5 w-3.5" /> Extend Pause (+30d)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const hasRemainingValidity =
                                sub.nextRenewalDate && new Date(sub.nextRenewalDate) > new Date();
                              if (sub.status === 'ACTIVE' || hasRemainingValidity) {
                                return runAction(
                                  sub._id,
                                  'post-validity',
                                  `AutoPay cancelled — ${sub.name} stays active until ${formatDate(sub.nextRenewalDate)}, then stops when validity ends`,
                                  { postValidityAction: 'STOP_AFTER_VALIDITY' }
                                );
                              }
                              return runAction(
                                sub._id,
                                'cancel',
                                'Cancellation requested and payment mandate revoked'
                              );
                            }}
                            className="flex items-center gap-1 rounded-xl bg-red-50 px-3 py-1.5 text-xs font-bold text-[var(--sp-error-ink)] dark:bg-red-950/50"
                          >
                            <XCircle className="h-3.5 w-3.5" /> Cancel AutoPay
                          </button>
                          {sub.status === 'PAUSE_PENDING' && (
                            <button
                              type="button"
                              onClick={() =>
                                runAction(sub._id, 'confirm-pause', 'Provider confirmed PAUSED state!')
                              }
                              className="rounded-xl bg-[var(--sp-secondary)] px-3 py-1.5 text-xs font-bold text-white"
                            >
                              Confirm Provider Pause →
                            </button>
                          )}
                        </div>
                      </>
                    )}

                    {isActiveContinuingAutoPay && (
                      <>
                        <p className="font-bold text-[var(--sp-primary-ink)]">
                          AutoPay Active • After validity ({formatDate(sub.nextRenewalDate)}): Continue, Pause, or Cancel AutoPay?
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => runAction(sub._id, 'keep-active', 'Confirmed Continue AutoPay')}
                            className="flex items-center gap-1 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-bold text-[var(--sp-success-ink)] dark:bg-emerald-950/50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> Continue
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              runAction(sub._id, 'pause', 'AutoPay paused — awaiting provider confirmation')
                            }
                            className="flex items-center gap-1 rounded-xl bg-amber-50 px-3 py-1.5 text-xs font-bold text-[var(--sp-warning-ink)] dark:bg-amber-950/50"
                          >
                            <PauseCircle className="h-3.5 w-3.5" /> Pause
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              runAction(
                                sub._id,
                                'post-validity',
                                `AutoPay cancelled — ${sub.name} stays active until ${formatDate(sub.nextRenewalDate)}, then stops when validity ends`,
                                { postValidityAction: 'STOP_AFTER_VALIDITY' }
                              )
                            }
                            className="flex items-center gap-1 rounded-xl bg-red-50 px-3 py-1.5 text-xs font-bold text-[var(--sp-error-ink)] dark:bg-red-950/50"
                          >
                            <XCircle className="h-3.5 w-3.5" /> Cancel AutoPay
                          </button>
                          <button
                            type="button"
                            onClick={() => runDeleteSubscription(sub)}
                            className="flex items-center gap-1 rounded-xl border border-red-200 px-3 py-1.5 text-xs font-bold text-[var(--sp-error-ink)] dark:border-red-900"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Delete
                          </button>
                        </div>
                      </>
                    )}

                    {sub.status === 'PAYMENT_FAILED' && (
                      <>
                        <p className="font-bold text-[var(--sp-error-ink)]">
                          Last renewal payment failed — Resume or Delete?
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => runAction(sub._id, 'resume', 'Subscription resumed!')}
                            className="flex items-center gap-1 rounded-xl sp-btn-primary bg-[var(--sp-primary)] px-3 py-1.5 text-xs font-bold text-white"
                          >
                            <PlayCircle className="h-3.5 w-3.5" /> Continue / Retry
                          </button>
                          <button
                            type="button"
                            onClick={() => runDeleteSubscription(sub)}
                            className="flex items-center gap-1 rounded-xl bg-red-50 px-3 py-1.5 text-xs font-bold text-[var(--sp-error-ink)] dark:bg-red-950/50"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Delete
                          </button>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Secondary Payment & Instruction Utilities */}
                  <div className="flex flex-wrap gap-2 pt-0.5">
                    {sub.awaitingManualApproval && sub.status === 'ACTIVE' && (
                      <button
                        type="button"
                        onClick={() =>
                          startPaymentWithChoice(sub, 'approve-renewal', 'Cycle approved & paid!')
                        }
                        className="flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Approve & Pay {formatINR(sub.amount)}
                      </button>
                    )}

                    {sub.status === 'ACTIVE' && (
                      <button
                        type="button"
                        onClick={() =>
                          startPaymentWithChoice(sub, 'simulate-renewal', 'Renewal payment completed!')
                        }
                        className="flex items-center gap-1 rounded-xl border border-indigo-200 px-3 py-1.5 text-xs font-bold text-[var(--sp-primary-ink)] dark:border-indigo-800"
                      >
                        <Repeat className="h-3.5 w-3.5" /> Pay Cycle Now
                      </button>
                    )}

                    {!['CANCELLED', 'CANCEL_PENDING'].includes(sub.status) && (
                      <button
                        type="button"
                        onClick={() => openEditInstructionsModal(sub)}
                        className="flex items-center gap-1 rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface)] px-3 py-1.5 text-xs font-bold text-[var(--sp-text)] hover:border-[var(--sp-primary)]"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" /> Edit Instructions
                      </button>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Subscription Plans Catalog (Always Available) */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-extrabold text-[var(--sp-text)]">
              <Sparkles className="h-4 w-4 text-[var(--sp-accent-ink)]" />
              Subscription Plans
            </h2>
            <p className="text-xs text-[var(--sp-muted)]">
              Pick a plan & billing duration, then customize your AutoPay standing instructions before authorizing.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {categories.map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                    active
                      ? 'bg-[var(--sp-primary)] text-white shadow-xs'
                      : 'border border-[var(--sp-border)] bg-[var(--sp-surface)] text-[var(--sp-muted)] hover:text-[var(--sp-text)]'
                  }`}
                >
                  {CATEGORY_LABELS[cat] || cat}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredPlans.map((plan) => {
            const cycleKeys = Object.keys(plan.cycles);
            const activeCycleKey = planCycles[plan.planCode] || cycleKeys[0];
            const tier = plan.cycles[activeCycleKey];
            const defaultMode =
              INSTRUCTION_MODE_META[plan.defaultInstructionMode] || INSTRUCTION_MODE_META.AUTO_EXECUTE;
            const alreadyActive = subscriptions.some(
              (s) => s.planCode === plan.planCode && !['CANCELLED'].includes(s.status)
            );

            return (
              <Card key={plan.planCode} className="flex flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--sp-primary-ink)]">
                        {CATEGORY_LABELS[plan.category] || plan.category}
                      </span>
                      <h3 className="mt-0.5 text-base font-extrabold text-[var(--sp-text)]">
                        {plan.name}
                      </h3>
                      <p className="text-xs text-[var(--sp-muted)]">{plan.serviceProvider}</p>
                    </div>
                    {plan.popular && <Badge tone="indigo">Popular</Badge>}
                  </div>

                  <p className="text-xs text-[var(--sp-muted)]">{plan.description}</p>

                  {/* Billing Cycle Switcher */}
                  <div className="flex flex-wrap gap-1.5">
                    {cycleKeys.map((cKey) => {
                      const selected = cKey === activeCycleKey;
                      return (
                        <button
                          key={cKey}
                          type="button"
                          onClick={() =>
                            setPlanCycles((prev) => ({ ...prev, [plan.planCode]: cKey }))
                          }
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                            selected
                              ? 'bg-[var(--sp-primary-soft)] text-[var(--sp-primary-ink)] ring-1 ring-[var(--sp-primary)]'
                              : 'bg-[var(--sp-surface-muted)] text-[var(--sp-muted)] hover:text-[var(--sp-text)]'
                          }`}
                        >
                          {plan.cycles[cKey].label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Price & AutoPay cap summary */}
                  <div className="rounded-xl bg-[var(--sp-surface-muted)] p-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xl font-extrabold text-[var(--sp-text)]">
                        {formatINR(tier.amount)}
                      </span>
                      <span className="text-[11px] font-semibold text-[var(--sp-muted)]">
                        / {tier.label.toLowerCase()}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] font-medium text-[var(--sp-accent-ink)]">
                      {tier.savingsNote}
                    </p>
                    <p className="mt-1 text-[10px] text-[var(--sp-muted)]">
                      Default instruction: <strong>{defaultMode.shortLabel}</strong> • Suggested cap{' '}
                      <strong>{formatINR(tier.suggestedCap)}</strong>
                    </p>
                  </div>

                  {/* Plan Perks */}
                  <ul className="space-y-1.5 text-xs text-[var(--sp-muted)]">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-1.5">
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--sp-success-ink)]" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() => openPlanModal(plan)}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl sp-btn-primary bg-[var(--sp-primary)] py-2.5 text-xs font-bold text-white hover:opacity-95"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {alreadyActive ? 'Subscribe Another / New Mandate' : 'Subscribe & Set AutoPay'}
                </button>
              </Card>
            );
          })}
        </div>
      </div>

      {/* Upcoming Renewals & Payment History */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-sm font-bold">Upcoming Renewals</h2>
          <div className="space-y-2">
            {subscriptions.filter(
              (s) => s.status === 'ACTIVE' && (!s.postValidityAction || s.postValidityAction === 'CONTINUE_AUTOPAY')
            ).length === 0 ? (
              <p className="text-xs text-[var(--sp-muted)]">No active upcoming renewals.</p>
            ) : (
              subscriptions
                .filter(
                  (s) =>
                    s.status === 'ACTIVE' && (!s.postValidityAction || s.postValidityAction === 'CONTINUE_AUTOPAY')
                )
                .map((s) => (
                  <div
                    key={s._id}
                    className="flex items-center justify-between rounded-xl bg-[var(--sp-surface-muted)] p-3 text-xs"
                  >
                    <div>
                      <p className="font-bold text-[var(--sp-text)]">{s.name}</p>
                      <p className="text-[11px] text-[var(--sp-muted)]">
                        {s.serviceProvider} • Due {formatDate(s.nextRenewalDate)} •{' '}
                        {(INSTRUCTION_MODE_META[s.instructionMode] || INSTRUCTION_MODE_META.AUTO_EXECUTE).shortLabel}
                      </p>
                    </div>
                    <span className="font-extrabold text-[var(--sp-primary-ink)]">
                      {formatINR(s.amount)}
                    </span>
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
                  className="flex items-center justify-between rounded-xl bg-[var(--sp-surface-muted)] p-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-[var(--sp-text)]">
                      Cycle: {formatDate(p.billingCycleDate)}
                    </p>
                    {p.userDecision && p.userDecision !== 'NONE' && (
                      <p className="text-[10px] font-semibold text-[var(--sp-primary-ink)]">
                        Choice: {p.userDecision}
                      </p>
                    )}
                    {p.failureReason && (
                      <p className="text-[11px] text-[var(--sp-error-ink)]">{p.failureReason}</p>
                    )}
                  </div>
                  <div className="text-right">
                    <p className="font-bold text-[var(--sp-text)]">{formatINR(p.amount)}</p>
                    <Badge status={p.status}>{p.status}</Badge>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      {/* Configure / Edit AutoPay Mandate & Instructions Modal */}
      {modalState && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-md sm:p-4">
          <Card variant="glass" className="max-h-[90dvh] w-full max-w-lg overflow-y-auto space-y-4" padding="p-4 sm:p-6">
            <div className="flex items-start justify-between gap-3 border-b border-[var(--sp-border)]/70 pb-3">
              <div>
                <span className="sp-glass-pill mb-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[var(--sp-primary-ink)]">
                  <ShieldCheck className="h-2.5 w-2.5" /> Glassmorphic Checkout
                </span>
                <h3 className="text-base font-extrabold text-[var(--sp-text)]">
                  {modalState.mode === 'edit'
                    ? `Edit AutoPay Instructions: ${modalForm.name}`
                    : modalState.mode === 'plan'
                    ? `Subscribe & Authorize AutoPay`
                    : 'Create Custom AutoPay Mandate'}
                </h3>
                <p className="text-xs text-[var(--sp-muted)]">
                  Configure debit automation, safety limit, pre-debit reminder, and funding account.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalState(null)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-[var(--sp-muted)] hover:bg-[var(--sp-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleModalSubmit} className="space-y-4 text-xs">
              {modalState.mode === 'custom' ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-semibold">Subscription Name</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. MusicPlus Family"
                      value={modalForm.name}
                      onChange={(e) => setModalForm((p) => ({ ...p, name: e.target.value }))}
                      className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-3 py-2 text-xs text-[var(--sp-text)]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold">Service Provider</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. MusicPlus India"
                      value={modalForm.serviceProvider}
                      onChange={(e) =>
                        setModalForm((p) => ({ ...p, serviceProvider: e.target.value }))
                      }
                      className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-3 py-2 text-xs text-[var(--sp-text)]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold">Amount (₹)</label>
                    <input
                      type="number"
                      min="1"
                      required
                      placeholder="499"
                      value={modalForm.amount}
                      onChange={(e) => setModalForm((p) => ({ ...p, amount: e.target.value }))}
                      className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-3 py-2 text-xs text-[var(--sp-text)]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold">Billing Frequency</label>
                    <select
                      value={modalForm.billingFrequency}
                      onChange={(e) => handleModalCycleChange(e.target.value)}
                      className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-3 py-2 text-xs text-[var(--sp-text)]"
                    >
                      {availableModalCycles.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] p-3">
                  <div>
                    <p className="font-extrabold text-[var(--sp-text)]">{modalForm.name}</p>
                    <p className="text-[11px] text-[var(--sp-muted)]">{modalForm.serviceProvider}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={modalForm.billingFrequency}
                      onChange={(e) => handleModalCycleChange(e.target.value)}
                      className="rounded-lg border border-[var(--sp-border)] bg-[var(--sp-surface)] px-2.5 py-1.5 text-xs font-bold text-[var(--sp-text)]"
                    >
                      {availableModalCycles.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <span className="text-base font-extrabold text-[var(--sp-primary-ink)]">
                      {formatINR(Number(modalForm.amount || 0))}
                    </span>
                  </div>
                </div>
              )}

              {/* Required Post-Validity Choice (Asked When Subscribing) */}
              <div>
                <label className="mb-1.5 block font-bold text-[var(--sp-text)]">
                  After Current Validity Completes, What Should SmartPay Do?
                </label>
                <div className="space-y-2">
                  {POST_VALIDITY_CHOICES.map((choice) => {
                    const selected = modalForm.postValidityAction === choice.code;
                    return (
                      <label
                        key={choice.code}
                        className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 transition ${
                          selected
                            ? 'border-[var(--sp-primary)] bg-[var(--sp-primary-soft)]'
                            : 'border-[var(--sp-border)] bg-[var(--sp-surface-muted)]'
                        }`}
                      >
                        <input
                          type="radio"
                          name="postValidityAction"
                          checked={selected}
                          onChange={() =>
                            setModalForm((p) => ({ ...p, postValidityAction: choice.code }))
                          }
                          className="mt-0.5"
                        />
                        <div>
                          <p className="font-bold text-[var(--sp-text)]">{choice.title}</p>
                          <p className="text-[11px] text-[var(--sp-muted)]">{choice.description}</p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {modalState.mode !== 'edit' && (
                <label className="flex items-start gap-2 rounded-xl border border-[var(--sp-border)] bg-[var(--sp-primary-soft)] p-2.5">
                  <input
                    type="checkbox"
                    checked={modalForm.chargeFirstCycle}
                    onChange={(e) =>
                      setModalForm((p) => ({ ...p, chargeFirstCycle: e.target.checked }))
                    }
                    className="mt-0.5"
                  />
                  <div>
                    <span className="font-bold text-[var(--sp-text)]">
                      Pay 1st billing cycle ({formatINR(Number(modalForm.amount || 0))}) now after PIN verification
                    </span>
                    <p className="mt-0.5 text-[10px] text-[var(--sp-muted)]">
                      Available balance: {formatINR(walletBalance)}. Uncheck to authorize future AutoPay mandate with ₹0 deducted today.
                    </p>
                  </div>
                </label>
              )}

              {/* Advanced Execution Mode & Mandate Safeguards */}
              <div className="rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] p-3">
                <button
                  type="button"
                  onClick={() => setShowAdvancedRules((v) => !v)}
                  className="flex w-full items-center justify-between text-left font-bold text-[var(--sp-text)]"
                >
                  <span>
                    AutoPay Execution Rule &amp; Debit Safeguards (
                    {(INSTRUCTION_MODE_META[modalForm.instructionMode] || INSTRUCTION_MODE_META.AUTO_EXECUTE).shortLabel}
                    , Cap {formatINR(Number(modalForm.maxDebitAmount || modalForm.amount || 0))})
                  </span>
                  <span className="text-[11px] text-[var(--sp-primary-ink)]">
                    {showAdvancedRules ? 'Hide' : 'Customize'}
                  </span>
                </button>

                {showAdvancedRules && (
                  <div className="mt-3 space-y-3 border-t border-[var(--sp-border)] pt-3">
                    <div>
                      <label className="mb-1.5 block font-bold text-[var(--sp-text)]">
                        AutoPay Execution Instruction
                      </label>
                      <div className="space-y-2">
                        {(instructionModes.length > 0
                          ? instructionModes
                          : Object.entries(INSTRUCTION_MODE_META).map(([code, m]) => ({
                              code,
                              label: m.label,
                              description: '',
                            }))
                        ).map((mode) => {
                          const selected = modalForm.instructionMode === mode.code;
                          return (
                            <label
                              key={mode.code}
                              className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 transition ${
                                selected
                                  ? 'border-[var(--sp-primary)] bg-[var(--sp-primary-soft)]'
                                  : 'border-[var(--sp-border)] bg-[var(--sp-surface)]'
                              }`}
                            >
                              <input
                                type="radio"
                                name="instructionMode"
                                checked={selected}
                                onChange={() =>
                                  setModalForm((p) => ({ ...p, instructionMode: mode.code }))
                                }
                                className="mt-0.5"
                              />
                              <div>
                                <p className="font-bold text-[var(--sp-text)]">{mode.label}</p>
                                {mode.description && (
                                  <p className="text-[11px] text-[var(--sp-muted)]">{mode.description}</p>
                                )}
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block font-semibold">Max Debit Limit (₹)</label>
                        <input
                          type="number"
                          min="1"
                          required
                          placeholder={modalForm.amount || '1000'}
                          value={modalForm.maxDebitAmount}
                          onChange={(e) =>
                            setModalForm((p) => ({ ...p, maxDebitAmount: e.target.value }))
                          }
                          className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface)] px-3 py-2 text-xs text-[var(--sp-text)]"
                        />
                        <p className="mt-0.5 text-[10px] text-[var(--sp-muted)]">
                          Blocks renewals exceeding this cap automatically.
                        </p>
                      </div>

                      <div>
                        <label className="mb-1 block font-semibold">Pre-Debit Alert</label>
                        <select
                          value={modalForm.notifyBeforeDays}
                          onChange={(e) =>
                            setModalForm((p) => ({ ...p, notifyBeforeDays: Number(e.target.value) }))
                          }
                          className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface)] px-3 py-2 text-xs text-[var(--sp-text)]"
                        >
                          <option value={1}>1 day before renewal</option>
                          <option value={2}>2 days before renewal</option>
                          <option value={3}>3 days before renewal</option>
                          <option value={5}>5 days before renewal</option>
                          <option value={0}>Same-day notification only</option>
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block font-semibold">Funding Account</label>
                        <select
                          value={modalForm.linkedBankAccountId}
                          onChange={(e) =>
                            setModalForm((p) => ({ ...p, linkedBankAccountId: e.target.value }))
                          }
                          className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface)] px-3 py-2 text-xs text-[var(--sp-text)]"
                        >
                          {bankAccounts.length === 0 ? (
                            <option value="">SmartPay Balance</option>
                          ) : (
                            bankAccounts.map((acc) => (
                              <option key={acc.id} value={acc.id}>
                                {acc.bankName} ({acc.maskedAccountNumber}){acc.isPrimary ? ' • Primary' : ''}
                              </option>
                            ))
                          )}
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block font-semibold">Mandate Valid Until</label>
                        <input
                          type="date"
                          required
                          value={modalForm.validUntil}
                          min={new Date(Date.now() + 86400000).toISOString().slice(0, 10)}
                          onChange={(e) => setModalForm((p) => ({ ...p, validUntil: e.target.value }))}
                          className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface)] px-3 py-2 text-xs text-[var(--sp-text)]"
                        />
                      </div>
                    </div>

                    <label className="flex items-center gap-2 rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface)] p-2.5">
                      <input
                        type="checkbox"
                        checked={modalForm.retryOnFailure}
                        onChange={(e) =>
                          setModalForm((p) => ({ ...p, retryOnFailure: e.target.checked }))
                        }
                      />
                      <span className="font-medium text-[var(--sp-text)]">
                        Auto-retry renewal once if balance is temporarily insufficient
                      </span>
                    </label>

                    <div>
                      <label className="mb-1 block font-semibold">Standing Instruction Note (Optional)</label>
                      <input
                        type="text"
                        maxLength={300}
                        placeholder="e.g. Auto-debit only below cap; remind before annual switch"
                        value={modalForm.instructionNote}
                        onChange={(e) =>
                          setModalForm((p) => ({ ...p, instructionNote: e.target.value }))
                        }
                        className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface)] px-3 py-2 text-xs text-[var(--sp-text)]"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalState(null)}
                  className="rounded-xl border border-[var(--sp-border)] px-4 py-2 text-xs font-bold text-[var(--sp-text)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingModal}
                  className="rounded-xl sp-btn-primary bg-[var(--sp-primary)] px-5 py-2 text-xs font-bold text-white disabled:opacity-50"
                >
                  {submittingModal
                    ? 'Saving...'
                    : modalState.mode === 'edit'
                    ? 'Save AutoPay Instructions'
                    : 'Authorize AutoPay Mandate'}
                </button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Pre-Payment AutoPay Choice Modal (Asked Whenever Paying a Cycle) */}
      {payChoicePrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-md">
          <Card variant="glass" className="w-full max-w-md space-y-4" padding="p-5 sm:p-6">
            <div>
              <h3 className="text-base font-bold text-[var(--sp-text)]">
                Before Paying {formatINR(payChoicePrompt.sub.amount)}: {payChoicePrompt.sub.name}
              </h3>
              <p className="mt-1 text-xs text-[var(--sp-muted)]">
                After this validity period completes, what do you want SmartPay to do?
              </p>
            </div>
            <div className="space-y-2 text-xs">
              {POST_VALIDITY_CHOICES.map((choice) => {
                const selected = payChoiceSelection === choice.code;
                return (
                  <label
                    key={choice.code}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition ${
                      selected
                        ? 'border-[var(--sp-primary)] bg-[var(--sp-primary-soft)]'
                        : 'border-[var(--sp-border)] bg-[var(--sp-surface-muted)]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="payChoiceSelection"
                      checked={selected}
                      onChange={() => setPayChoiceSelection(choice.code)}
                      className="mt-0.5"
                    />
                    <div>
                      <p className="font-bold text-[var(--sp-text)]">{choice.title}</p>
                      <p className="text-[11px] text-[var(--sp-muted)]">{choice.description}</p>
                    </div>
                  </label>
                );
              })}
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPayChoicePrompt(null)}
                className="rounded-xl border border-[var(--sp-border)] px-3.5 py-2 text-xs font-semibold text-[var(--sp-text)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmChoiceThenPin}
                className="rounded-xl sp-btn-primary bg-[var(--sp-primary)] px-4 py-2 text-xs font-bold text-white"
              >
                Proceed to PIN &amp; Pay {formatINR(payChoicePrompt.sub.amount)}
              </button>
            </div>
          </Card>
        </div>
      )}

      {/* Post-Payment Prompt (Shown ONLY for Users Continuing AutoPay) */}
      {postRenewalSub && postRenewalSub.postValidityAction === 'CONTINUE_AUTOPAY' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-md">
          <Card variant="glass" className="w-full max-w-md space-y-4" padding="p-6">
            <h3 className="text-base font-bold">Payment Complete: {postRenewalSub.name}</h3>
            <p className="text-xs text-[var(--sp-muted)]">
              ₹{postRenewalSub.amount} was paid for {postRenewalSub.serviceProvider}. Since AutoPay is continuing, do you want to Pause or Cancel it instead?
            </p>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() =>
                  runAction(
                    postRenewalSub._id,
                    'pause',
                    'AutoPay paused — awaiting provider confirmation (PAUSE_PENDING)'
                  )
                }
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-left text-xs font-bold text-[var(--sp-warning-ink)]"
              >
                <span>Pause AutoPay</span>
                <span className="text-right font-semibold">Pause standing AutoPay mandate</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  runAction(
                    postRenewalSub._id,
                    'post-validity',
                    `AutoPay cancelled — ${postRenewalSub.name} stays active until ${formatDate(postRenewalSub.nextRenewalDate)}, then stops when validity ends`,
                    { postValidityAction: 'STOP_AFTER_VALIDITY' }
                  )
                }
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-3 text-left text-xs font-bold text-[var(--sp-error-ink)]"
              >
                <span>Cancel AutoPay</span>
                <span className="text-right font-semibold">Active until validity ends, then stops</span>
              </button>
              <button
                type="button"
                onClick={() => runDeleteSubscription(postRenewalSub)}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-red-200 bg-[var(--sp-surface)] p-3 text-left text-xs font-bold text-[var(--sp-error-ink)]"
              >
                <span>Delete AutoPay Immediately</span>
                <span className="text-right font-semibold">Remove mandate now</span>
              </button>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setPostRenewalSub(null)}
                className="rounded-xl sp-btn-primary bg-[var(--sp-primary)] px-4 py-1.5 text-xs font-bold text-white"
              >
                Keep Continuing AutoPay
              </button>
            </div>
          </Card>
        </div>
      )}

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
    </div>
  );
}
