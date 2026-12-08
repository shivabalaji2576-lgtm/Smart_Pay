import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { QRCodeSVG } from 'qrcode.react';
import { Copy, PlusCircle, RefreshCw } from 'lucide-react';
import api from '../services/api';
import { Card, Badge } from '../components/common/UI';
import { formatINR, formatDateTime } from '../utils/format';

export default function ReceiveMoneyPage() {
  const [receiveData, setReceiveData] = useState(null);
  const [qrInvalidated, setQrInvalidated] = useState(false);
  const [generatingQr, setGeneratingQr] = useState(false);
  const [reqPayer, setReqPayer] = useState('');
  const [reqAmount, setReqAmount] = useState('');
  const [reqNote, setReqNote] = useState('');

  async function loadReceiveData() {
    try {
      const res = await api.get('/wallet/receive');
      setReceiveData(res.data.data);
      setQrInvalidated(res.data.data?.personalQrStatus === 'INVALIDATED');
    } catch {
      toast.error('Failed to load receive money details');
    }
  }

  async function handleGenerateFreshQr() {
    setGeneratingQr(true);
    try {
      const res = await api.post('/qr/generate', {});
      setReceiveData((prev) => ({
        ...(prev || {}),
        personalQrPayload: res.data.data.payloadString,
        personalQrToken: res.data.data.qrToken,
        personalQrStatus: res.data.data.status || 'ACTIVE',
      }));
      setQrInvalidated(false);
      toast.success('Fresh single-use QR generated');
    } catch {
      toast.error('Unable to generate new QR code');
    } finally {
      setGeneratingQr(false);
    }
  }

  useEffect(() => {
    loadReceiveData();
    const handleInvalidated = (ev) => {
      const token = ev.detail?.qrToken;
      if (!token) return;
      setReceiveData((prev) => {
        if (prev?.personalQrToken === token) {
          setQrInvalidated(true);
          return { ...prev, personalQrStatus: 'INVALIDATED' };
        }
        return prev;
      });
    };
    window.addEventListener('smartpay:qr-invalidated', handleInvalidated);
    return () => window.removeEventListener('smartpay:qr-invalidated', handleInvalidated);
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

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="flex flex-col items-center text-center">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <h2 className="text-base font-bold">Your Personal SmartPay QR</h2>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                qrInvalidated
                  ? 'bg-red-100 text-red-700'
                  : 'bg-emerald-100 text-emerald-700'
              }`}
            >
              {qrInvalidated ? 'INVALIDATED (PAID)' : 'ACTIVE (SINGLE-USE)'}
            </span>
          </div>
          <p className="mt-1 text-xs text-[var(--sp-muted)]">
            Share this QR to receive payment — it automatically becomes invalid once paid
          </p>
          <div className="relative mt-5 max-w-full rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs sm:p-4">
            {receiveData?.personalQrPayload && (
              <div className={qrInvalidated ? 'opacity-25 grayscale' : ''}>
                <QRCodeSVG value={receiveData.personalQrPayload} size={172} />
              </div>
            )}
            {qrInvalidated && (
              <div className="absolute inset-0 flex flex-col items-center justify-center rounded-2xl bg-black/55 p-3 text-white">
                <span className="text-xs font-extrabold">QR PAID &amp; INVALIDATED</span>
                <span className="mt-1 text-[10px] opacity-90">Generate a fresh QR for next payment</span>
              </div>
            )}
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <div className="flex max-w-full items-center gap-2 rounded-xl bg-slate-100 px-3.5 py-2 text-xs font-bold dark:bg-slate-800 sm:px-4">
              <span className="break-all">{receiveData?.smartPayId}</span>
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
            <button
              type="button"
              onClick={handleGenerateFreshQr}
              disabled={generatingQr}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--sp-primary)] px-3.5 py-2 text-xs font-bold text-white hover:opacity-90 disabled:opacity-60"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {generatingQr ? 'Generating...' : 'Generate New QR'}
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
