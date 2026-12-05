import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { QRCodeSVG } from 'qrcode.react';
import { Copy, PlusCircle } from 'lucide-react';
import api from '../services/api';
import { Card, Badge } from '../components/common/UI';
import { formatINR, formatDateTime } from '../utils/format';

export default function ReceiveMoneyPage() {
  const [receiveData, setReceiveData] = useState(null);
  const [reqPayer, setReqPayer] = useState('');
  const [reqAmount, setReqAmount] = useState('');
  const [reqNote, setReqNote] = useState('');

  async function loadReceiveData() {
    try {
      const res = await api.get('/wallet/receive');
      setReceiveData(res.data.data);
    } catch {
      toast.error('Failed to load receive money details');
    }
  }

  useEffect(() => {
    loadReceiveData();
  }, []);

  async function handleCreatePaymentRequest(e) {
    e.preventDefault();
    try {
      await api.post('/wallet/request', {
        payerIdentifier: reqPayer,
        amount: Number(reqAmount),
        note: reqNote,
      });
      toast.success('Simulated payment request created!');
      setReqPayer('');
      setReqAmount('');
      setReqNote('');
      loadReceiveData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create request');
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-extrabold">Receive Money</h1>
        <p className="text-xs text-[var(--sp-muted)]">
          Share your SmartPay ID, personal QR code, or send a simulated payment request
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="flex flex-col items-center text-center">
          <h2 className="text-base font-bold">Your Personal SmartPay QR</h2>
          <p className="mt-1 text-xs text-[var(--sp-muted)]">Share this QR or ID to receive simulated transfers</p>
          <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            {receiveData?.personalQrPayload && (
              <QRCodeSVG value={receiveData.personalQrPayload} size={190} />
            )}
          </div>
          <div className="mt-4 flex items-center gap-2 rounded-xl bg-slate-100 px-4 py-2 text-xs font-bold dark:bg-slate-800">
            <span>{receiveData?.smartPayId}</span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(receiveData?.smartPayId || '');
                toast.success('SmartPay ID copied');
              }}
            >
              <Copy className="h-3.5 w-3.5 text-[var(--sp-primary-ink)]" />
            </button>
          </div>
        </Card>

        <Card>
          <h2 className="text-base font-bold">Request Simulated Payment</h2>
          <form onSubmit={handleCreatePaymentRequest} className="mt-4 space-y-3">
            <input
              type="text"
              required
              value={reqPayer}
              onChange={(e) => setReqPayer(e.target.value)}
              placeholder="Payer SmartPay ID or mobile (e.g. priya3211@smartpay)"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
            />
            <input
              type="number"
              min="1"
              required
              value={reqAmount}
              onChange={(e) => setReqAmount(e.target.value)}
              placeholder="Amount (₹)"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
            />
            <input
              type="text"
              value={reqNote}
              onChange={(e) => setReqNote(e.target.value)}
              placeholder="Reason / Note"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
            />
            <button
              type="submit"
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--sp-secondary)] py-2.5 text-sm font-bold text-white"
            >
              <PlusCircle className="h-4 w-4" /> Send Payment Request
            </button>
          </form>

          <h3 className="mt-6 text-xs font-bold uppercase text-[var(--sp-muted)]">Outgoing Requests</h3>
          <div className="mt-2 space-y-2">
            {(receiveData?.outgoingRequests || []).slice(0, 4).map((r) => (
              <div key={r._id} className="flex items-center justify-between rounded-xl bg-slate-50 p-2.5 text-xs dark:bg-slate-800">
                <div>
                  <p className="font-semibold">{r.payerIdentifier}</p>
                  <p className="text-[11px] text-[var(--sp-muted)]">{formatDateTime(r.createdAt)}</p>
                </div>
                <div className="text-right">
                  <p className="font-bold">{formatINR(r.amount)}</p>
                  <Badge status={r.status}>{r.status}</Badge>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
