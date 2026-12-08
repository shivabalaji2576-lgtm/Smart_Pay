import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { RotateCcw, AlertCircle } from 'lucide-react';
import api from '../services/api';
import { Card, Badge } from '../components/common/UI';
import { formatINR, formatDateTime } from '../utils/format';

export default function RefundsDisputesPage() {
  const [searchParams] = useSearchParams();
  const preTxn = searchParams.get('txn') || '';

  const [txns, setTxns] = useState([]);
  const [refunds, setRefunds] = useState([]);
  const [disputes, setDisputes] = useState([]);
  const [refundForm, setRefundForm] = useState({ transactionId: preTxn, reason: '' });
  const [disputeForm, setDisputeForm] = useState({
    transactionId: preTxn,
    category: 'SERVICE_NOT_RECEIVED',
    explanation: '',
    evidenceNote: '',
  });

  async function loadData() {
    try {
      const [tRes, rRes, dRes] = await Promise.all([
        api.get('/transactions', { params: { direction: 'DEBIT', limit: 30 } }),
        api.get('/refunds'),
        api.get('/disputes'),
      ]);
      const list = tRes.data.data.transactions || [];
      setTxns(list);
      if (!refundForm.transactionId && list[0]) {
        setRefundForm((f) => ({ ...f, transactionId: list[0]._id }));
        setDisputeForm((f) => ({ ...f, transactionId: list[0]._id }));
      }
      setRefunds(rRes.data.data.refunds || []);
      setDisputes(dRes.data.data.disputes || []);
    } catch {
      toast.error('Failed to load refunds & disputes');
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleRequestRefund(e) {
    e.preventDefault();
    try {
      await api.post('/refunds', refundForm);
      toast.success('Simulated refund requested!');
      setRefundForm({ ...refundForm, reason: '' });
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Refund request failed');
    }
  }

  async function handleCreateDispute(e) {
    e.preventDefault();
    try {
      await api.post('/disputes', disputeForm);
      toast.success('Dispute opened!');
      setDisputeForm({ ...disputeForm, explanation: '', evidenceNote: '' });
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Dispute creation failed');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-extrabold">Refunds & Dispute Management (Simulated)</h1>
        <p className="text-xs text-[var(--sp-muted)]">Request simulated refunds or raise transaction disputes</p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="space-y-4">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <RotateCcw className="h-4 w-4 text-[var(--sp-primary-ink)]" /> Request a Refund
          </h2>
          <form onSubmit={handleRequestRefund} className="space-y-3">
            <select
              value={refundForm.transactionId}
              onChange={(e) => setRefundForm({ ...refundForm, transactionId: e.target.value })}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            >
              {txns.map((t) => (
                <option key={t._id} value={t._id}>
                  {t.referenceId} — {formatINR(t.amount)} — {t.recipientName} ({t.status})
                </option>
              ))}
            </select>
            <textarea
              rows={2}
              required
              value={refundForm.reason}
              onChange={(e) => setRefundForm({ ...refundForm, reason: e.target.value })}
              placeholder="Explain why you are requesting a refund..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
            <button type="submit" className="w-full rounded-xl sp-btn-primary bg-[var(--sp-primary)] py-2.5 text-xs font-bold text-white">
              Submit Refund Request
            </button>
          </form>

          <div className="space-y-2 pt-2">
            <h3 className="text-xs font-bold uppercase text-[var(--sp-muted)]">Refund History</h3>
            {refunds.map((r) => (
              <div key={r._id} className="flex items-center justify-between rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/60">
                <div>
                  <p className="font-bold">{r.refundRef} • {formatINR(r.amount)}</p>
                  <p className="text-[var(--sp-muted)]">{r.reason}</p>
                </div>
                <Badge status={r.status}>{r.status}</Badge>
              </div>
            ))}
          </div>
        </Card>

        <Card className="space-y-4">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <AlertCircle className="h-4 w-4 text-[var(--sp-warning-ink)]" /> Raise a Dispute
          </h2>
          <form onSubmit={handleCreateDispute} className="space-y-3">
            <select
              value={disputeForm.transactionId}
              onChange={(e) => setDisputeForm({ ...disputeForm, transactionId: e.target.value })}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            >
              {txns.map((t) => (
                <option key={t._id} value={t._id}>
                  {t.referenceId} — {formatINR(t.amount)} — {t.recipientName}
                </option>
              ))}
            </select>
            <select
              value={disputeForm.category}
              onChange={(e) => setDisputeForm({ ...disputeForm, category: e.target.value })}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="SERVICE_NOT_RECEIVED">Service Not Received</option>
              <option value="UNAUTHORIZED_TRANSACTION">Unauthorized Transaction</option>
              <option value="WRONG_RECIPIENT">Wrong Recipient</option>
              <option value="DUPLICATE_CHARGE">Duplicate Charge</option>
              <option value="RECHARGE_FAILED_DEBITED">Recharge Failed But Debited</option>
              <option value="OTHER">Other</option>
            </select>
            <textarea
              rows={2}
              required
              value={disputeForm.explanation}
              onChange={(e) => setDisputeForm({ ...disputeForm, explanation: e.target.value })}
              placeholder="Provide details (min 10 chars)..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
            <input
              type="text"
              value={disputeForm.evidenceNote}
              onChange={(e) => setDisputeForm({ ...disputeForm, evidenceNote: e.target.value })}
              placeholder="Evidence reference (optional)"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
            <button type="submit" className="w-full rounded-xl bg-[var(--sp-secondary)] py-2.5 text-xs font-bold text-white">
              Raise Dispute
            </button>
          </form>

          <div className="space-y-2 pt-2">
            <h3 className="text-xs font-bold uppercase text-[var(--sp-muted)]">Dispute History</h3>
            {disputes.map((d) => (
              <div key={d._id} className="flex items-center justify-between rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/60">
                <div>
                  <p className="font-bold">{d.disputeRef} • {d.category}</p>
                  <p className="text-[var(--sp-muted)]">{d.explanation}</p>
                  <p className="text-[10px] text-[var(--sp-muted)]">{formatDateTime(d.createdAt)}</p>
                </div>
                <Badge status={d.status}>{d.status}</Badge>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
