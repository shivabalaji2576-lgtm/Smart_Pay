import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Search, Download, Receipt, ArrowUpRight, ArrowDownLeft, RotateCcw } from 'lucide-react';
import api from '../services/api';
import { AnimatePresence } from 'framer-motion';
import { Card, Badge, EmptyState, SkeletonCard } from '../components/common/UI';
import { MotionButton, StaggerContainer, StaggerItem } from '../components/common/MotionPrimitives';
import { formatINR, formatDateTime } from '../utils/format';

export default function TransactionsPage() {
  const navigate = useNavigate();
  const [transactions, setTransactions] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [filters, setFilters] = useState({
    search: '',
    status: '',
    category: '',
    direction: '',
    startDate: '',
    endDate: '',
  });
  const [selectedTxn, setSelectedTxn] = useState(null);
  const [loading, setLoading] = useState(true);

  async function loadTransactions(page = 1) {
    setLoading(true);
    try {
      const params = { page, limit: 12 };
      Object.entries(filters).forEach(([k, v]) => {
        if (v) params[k] = v;
      });
      const res = await api.get('/transactions', { params });
      setTransactions(res.data.data.transactions || []);
      setPagination(res.data.data.pagination || { page: 1, totalPages: 1, total: 0 });
    } catch {
      toast.error('Failed to load transactions');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadTransactions(1);
  }, [filters.status, filters.category, filters.direction, filters.startDate, filters.endDate]);

  async function handleDownloadReceipt(id, ref) {
    try {
      const res = await api.get(`/transactions/${id}/receipt`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `SmartPay-Receipt-${ref || id}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch {
      toast.error('Failed to download PDF receipt');
    }
  }

  return (
    <StaggerContainer className="space-y-5">
      <StaggerItem>
        <div>
          <h1 className="text-xl font-extrabold text-[var(--sp-text)]">Transaction History</h1>
          <p className="text-xs text-[var(--sp-muted)]">
            Search, filter, inspect double-entry ledger records, and download PDF receipts.
          </p>
        </div>
      </StaggerItem>

      {/* Filters */}
      <StaggerItem>
      <Card>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-[var(--sp-muted)]" />
            <input
              type="text"
              value={filters.search}
              onChange={(e) => setFilters({ ...filters, search: e.target.value })}
              onKeyDown={(e) => e.key === 'Enter' && loadTransactions(1)}
              placeholder="Search reference ID, recipient, note..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs outline-none dark:border-slate-700 dark:bg-slate-900"
            />
          </div>

          <select
            value={filters.status}
            onChange={(e) => setFilters({ ...filters, status: e.target.value })}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
          >
            <option value="">All Statuses</option>
            {['SUCCESS', 'FAILED', 'PENDING', 'REVERSED', 'REFUND_PENDING', 'REFUNDED'].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={filters.category}
            onChange={(e) => setFilters({ ...filters, category: e.target.value })}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
          >
            <option value="">All Categories</option>
            {['TRANSFER', 'RECHARGE', 'UTILITIES', 'FOOD', 'SHOPPING', 'SUBSCRIPTION', 'EDUCATION', 'FASTAG', 'WALLET_TOPUP', 'REFUND'].map(
              (c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              )
            )}
          </select>

          <select
            value={filters.direction}
            onChange={(e) => setFilters({ ...filters, direction: e.target.value })}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
          >
            <option value="">Incoming & Outgoing</option>
            <option value="DEBIT">Outgoing (DEBIT)</option>
            <option value="CREDIT">Incoming (CREDIT)</option>
          </select>

          <MotionButton
            onClick={() => loadTransactions(1)}
            className="rounded-xl px-4 py-2 text-xs font-bold"
          >
            Apply Search
          </MotionButton>
        </div>
      </Card>
      </StaggerItem>

      <StaggerItem>
      <Card padding="p-0">
        {loading ? (
          <div className="p-4">
            <SkeletonCard lines={6} />
          </div>
        ) : transactions.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Receipt}
              title="No matching transactions"
              description="Try clearing your filters or complete a simulated transfer or recharge."
            />
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {transactions.map((t) => (
              <div
                key={t._id}
                onClick={() => setSelectedTxn(t)}
                className="flex cursor-pointer flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition hover:bg-slate-50 dark:hover:bg-slate-800/40"
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                      t.direction === 'CREDIT'
                        ? 'bg-emerald-50 text-[var(--sp-success-ink)] dark:bg-emerald-950/50'
                        : 'bg-[var(--sp-primary-soft)] text-[var(--sp-primary-ink)] dark:bg-[var(--sp-primary-soft)]'
                    }`}
                  >
                    {t.direction === 'CREDIT' ? (
                      <ArrowDownLeft className="h-4 w-4" />
                    ) : (
                      <ArrowUpRight className="h-4 w-4" />
                    )}
                  </div>
                  <div>
                    <p className="text-sm font-bold">{t.recipientName || t.description}</p>
                    <p className="text-xs text-[var(--sp-muted)]">
                      {t.referenceId} • {t.category} • {formatDateTime(t.createdAt)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <p
                      className={`text-sm font-extrabold ${
                        t.direction === 'CREDIT' ? 'text-[var(--sp-success-ink)]' : ''
                      }`}
                    >
                      {t.direction === 'CREDIT' ? '+' : '-'}
                      {formatINR(t.amount)}
                    </p>
                    <Badge status={t.status}>{t.status}</Badge>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDownloadReceipt(t._id, t.referenceId);
                    }}
                    className="rounded-xl border border-slate-200 p-2 text-[var(--sp-primary-ink)] hover:bg-[var(--sp-primary-soft)] dark:border-slate-700"
                    title="Download PDF Receipt"
                  >
                    <Download className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {pagination.totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-xs dark:border-slate-800">
            <span>
              Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={pagination.page <= 1}
                onClick={() => loadTransactions(pagination.page - 1)}
                className="rounded-lg border px-3 py-1 disabled:opacity-50"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => loadTransactions(pagination.page + 1)}
                className="rounded-lg border px-3 py-1 disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </Card>
      </StaggerItem>

      <AnimatePresence>
      {selectedTxn && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
          <Card className="w-full max-w-md space-y-3" animateIn>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Transaction Details</h3>
              <Badge status={selectedTxn.status}>{selectedTxn.status}</Badge>
            </div>
            <div className="space-y-1.5 text-xs">
              <p><strong>Reference ID:</strong> {selectedTxn.referenceId}</p>
              <p><strong>Amount:</strong> {formatINR(selectedTxn.amount)} ({selectedTxn.direction})</p>
              <p><strong>Type / Category:</strong> {selectedTxn.type} / {selectedTxn.category}</p>
              <p><strong>Recipient:</strong> {selectedTxn.recipientName || selectedTxn.recipientIdentifier}</p>
              <p><strong>Method:</strong> {selectedTxn.paymentMethod}</p>
              <p><strong>Date:</strong> {formatDateTime(selectedTxn.createdAt)}</p>
              <p><strong>Description:</strong> {selectedTxn.description}</p>
              {selectedTxn.failureReason && (
                <p className="text-[var(--sp-error-ink)]"><strong>Failure Reason:</strong> {selectedTxn.failureReason}</p>
              )}
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => handleDownloadReceipt(selectedTxn._id, selectedTxn.referenceId)}
                className="flex items-center gap-1.5 rounded-xl sp-btn-primary bg-[var(--sp-primary)] px-3 py-2 text-xs font-bold text-white"
              >
                <Download className="h-3.5 w-3.5" /> PDF Receipt
              </button>
              {selectedTxn.direction === 'DEBIT' && (
                <button
                  type="button"
                  onClick={() => navigate(`/refunds-disputes?txn=${selectedTxn._id}`)}
                  className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2 text-xs font-bold text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Refund / Dispute
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedTxn(null)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold dark:border-slate-700"
              >
                Close
              </button>
            </div>
          </Card>
        </div>
      )}
      </AnimatePresence>
    </StaggerContainer>
  );
}
