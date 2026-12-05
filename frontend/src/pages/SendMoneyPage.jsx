import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import { ArrowRight, UserCheck, Download, AlertCircle } from 'lucide-react';
import api from '../services/api';
import { Card } from '../components/common/UI';
import PaymentProgressBar from '../components/payments/PaymentProgressBar';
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
  const navigate = useNavigate();
  const { wallet } = useSelector((s) => s.wallet);

  const [beneficiaries, setBeneficiaries] = useState([]);
  const [recipientIdentifier, setRecipientIdentifier] = useState(searchParams.get('to') || '');
  const [selectedBeneficiary, setSelectedBeneficiary] = useState(null);
  const [amount, setAmount] = useState(searchParams.get('amount') || '');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (searchParams.get('tab') === 'receive') {
      navigate('/receive-money', { replace: true });
      return;
    }

    api
      .get('/users/beneficiaries')
      .then((r) => setBeneficiaries(r.data.data.beneficiaries || []))
      .catch(() => {});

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

    setSubmitting(true);
    try {
      const res = editIntentId
        ? await api.put(`/payments/intents/${encodeURIComponent(editIntentId)}`, {
            recipientIdentifier: trimmedRecipient,
            amount: numericAmount,
            description: description.trim(),
          })
        : await api.post('/payments/intents', {
            recipientIdentifier: trimmedRecipient,
            amount: numericAmount,
            description: description.trim(),
          });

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
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-[var(--sp-text)] dark:text-white">Send Money</h1>
          <p className="text-xs text-[var(--sp-muted)]">
            Step 1 of Payment — Send to any mobile number, UPI ID, bank handle, or SmartPay customer
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/receive-money')}
          className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold hover:border-[var(--sp-accent)] dark:border-slate-700 dark:bg-[var(--sp-surface)]"
        >
          <Download className="h-3.5 w-3.5 text-[var(--sp-accent-ink)]" />
          Receive Money
        </button>
      </div>

      <PaymentProgressBar currentStep={1} />

      <Card className="mx-auto max-w-2xl space-y-5">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
          <span className="text-xs font-semibold text-[var(--sp-muted)]">Wallet Balance</span>
          <span className="text-xs font-bold text-[var(--sp-accent-ink)]">
            ₹ ••••• (Shown during Review)
          </span>
        </div>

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
                    setRecipientIdentifier(b.smartPayId || b.upiStyleId || b.mobile);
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
            <label className="mb-1 block text-xs font-semibold">
              Recipient (Any Mobile Number, UPI ID, Bank Handle, or SmartPay ID)
            </label>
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
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-[var(--sp-primary)] dark:border-slate-700 dark:bg-slate-900"
            />
            <p className="mt-1.5 text-[11px] text-[var(--sp-muted)]">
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
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                setFormError('');
              }}
              placeholder="500"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-[var(--sp-primary)] dark:border-slate-700 dark:bg-slate-900"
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
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-[var(--sp-primary)] dark:border-slate-700 dark:bg-slate-900"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-xl sp-btn-primary bg-[var(--sp-primary)] py-3 text-sm font-bold text-white shadow-md transition hover:opacity-90 disabled:opacity-50"
          >
            <span>{submitting ? 'Validating Details...' : 'Continue'}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      </Card>
    </div>
  );
}
