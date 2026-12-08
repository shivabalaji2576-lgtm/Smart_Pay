import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Store, ShieldCheck, CheckCircle, XCircle, Activity, FileText } from 'lucide-react';
import api from '../services/api';
import { Card, Badge, SkeletonCard } from '../components/common/UI';
import { AnimatedAmount, StaggerContainer, StaggerItem } from '../components/common/MotionPrimitives';
import { formatINR, formatDateTime } from '../utils/format';
import { useSelector } from 'react-redux';
import AdminAdsManager from '../components/admin/AdminAdsManager';

export function MerchantPortalPage() {
  const [data, setData] = useState(null);
  const [docRef, setDocRef] = useState('');
  const [taxId, setTaxId] = useState('');

  async function loadMerchant() {
    try {
      const res = await api.get('/merchant/dashboard');
      setData(res.data.data);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Merchant dashboard unavailable');
    }
  }

  useEffect(() => {
    loadMerchant();
  }, []);

  async function handleSubmitVerification(e) {
    e.preventDefault();
    try {
      await api.post('/merchant/verify-request', { businessRegDocRef: docRef, taxId });
      toast.success('Merchant QR Shield verification submitted!');
      setDocRef('');
      setTaxId('');
      loadMerchant();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Verification request failed');
    }
  }

  if (!data) {
    return (
      <div className="space-y-4">
        <SkeletonCard lines={4} />
        <SkeletonCard lines={5} />
      </div>
    );
  }

  const { merchant, qrDataUrl, incomingTransactions } = data;

  return (
    <StaggerContainer className="space-y-6">
      <StaggerItem>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-xl font-extrabold text-[var(--sp-text)]">
              <Store className="h-5 w-5" style={{ color: 'var(--sp-accent-ink)' }} /> {merchant.businessName}
            </h1>
            <p className="text-xs text-[var(--sp-muted)]">
              Merchant Code: {merchant.merchantCode} • SmartPay ID: {merchant.smartPayId}
            </p>
          </div>
          <Badge status={merchant.verificationStatus}>{merchant.verificationStatus}</Badge>
        </div>
      </StaggerItem>

      <StaggerItem>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="flex flex-col items-center text-center">
          <h2 className="text-sm font-bold">Verified Merchant QR</h2>
          <p className="mt-1 text-xs text-[var(--sp-muted)]">QR Destination ID: {merchant.qrDestinationId}</p>
          {qrDataUrl && <img src={qrDataUrl} alt="Merchant QR" className="mt-4 h-48 w-48 rounded-xl border border-[var(--sp-border)] bg-white p-2" />}
        </Card>

        <Card className="space-y-4 lg:col-span-2">
          <div className="grid grid-cols-2 gap-4">
            <div className="rounded-xl p-4" style={{ backgroundColor: 'var(--sp-primary-soft)' }}>
              <p className="text-xs text-[var(--sp-muted)]">Simulated Sales Volume</p>
              <p className="mt-1 text-2xl font-extrabold" style={{ color: 'var(--sp-primary-ink)' }}>
                <AnimatedAmount value={merchant.totalSimulatedSales} />
              </p>
            </div>
            <div className="rounded-xl p-4" style={{ backgroundColor: 'var(--sp-accent-soft)' }}>
              <p className="text-xs text-[var(--sp-muted)]">Customer Payments</p>
              <p className="mt-1 text-2xl font-extrabold" style={{ color: 'var(--sp-accent-ink)' }}>
                <AnimatedAmount value={merchant.totalTransactionsCount} isINR={false} />
              </p>
            </div>
          </div>

          {merchant.verificationStatus !== 'VERIFIED' && (
            <form onSubmit={handleSubmitVerification} className="space-y-2.5 border-t border-slate-200 pt-3 dark:border-slate-800">
              <p className="text-xs font-bold">Request QR Shield Merchant Verification</p>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  required
                  value={docRef}
                  onChange={(e) => setDocRef(e.target.value)}
                  placeholder="Business Reg Document Ref"
                  className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                />
                <input
                  type="text"
                  value={taxId}
                  onChange={(e) => setTaxId(e.target.value)}
                  placeholder="Tax / GSTIN Ref"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 sm:w-44"
                />
                <button type="submit" className="rounded-xl sp-btn-primary bg-[var(--sp-primary)] px-4 py-2 text-xs font-bold text-white">
                  Submit
                </button>
              </div>
            </form>
          )}

          <div>
            <h3 className="mb-2 text-xs font-bold uppercase text-[var(--sp-muted)]">Recent Customer Payments</h3>
            <div className="space-y-2">
              {incomingTransactions.slice(0, 6).map((t) => (
                <div key={t._id} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 p-2.5 text-xs dark:bg-slate-800/60">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold">{t.recipientName || t.recipientIdentifier}</p>
                    <p className="truncate text-[10px] text-[var(--sp-muted)]">{t.referenceId} • {formatDateTime(t.createdAt)}</p>
                  </div>
                  <span className="shrink-0 font-bold text-[var(--sp-success-ink)]">+{formatINR(t.amount)}</span>
                </div>
              ))}
            </div>
          </div>
        </Card>
      </div>
      </StaggerItem>
    </StaggerContainer>
  );
}

export function AdminDashboardPage() {
  const { user } = useSelector((s) => s.auth);
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [fraudReports, setFraudReports] = useState([]);
  const [merchants, setMerchants] = useState([]);
  const [refunds, setRefunds] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);

  const isAdmin = user?.role === 'ADMIN';
  const canModerate = ['ADMIN', 'MODERATOR'].includes(user?.role);
  const canSupport = ['ADMIN', 'SUPPORT_AGENT'].includes(user?.role);

  async function loadOps() {
    try {
      const dash = await api.get('/admin/dashboard');
      setStats(dash.data.data.stats);

      if (canModerate) {
        const fr = await api.get('/admin/fraud-reports');
        setFraudReports(fr.data.data.reports || []);
      }
      if (canSupport) {
        const rf = await api.get('/refunds', { params: { scope: 'all' } });
        setRefunds(rf.data.data.refunds || []);
      }
      if (isAdmin) {
        const [uRes, mRes, aRes] = await Promise.all([
          api.get('/admin/users', { params: { limit: 20 } }),
          api.get('/admin/merchants'),
          api.get('/admin/audit-logs', { params: { limit: 15 } }),
        ]);
        setUsers(uRes.data.data.users || []);
        setMerchants(mRes.data.data.merchants || []);
        setAuditLogs(aRes.data.data.logs || []);
      }
    } catch {
      toast.error('Failed to load operational data');
    }
  }

  useEffect(() => {
    loadOps();
  }, []);

  async function moderateReport(id, decision) {
    await api.patch(`/fraud/reports/${id}/moderate`, { decision, notes: `Reviewed by ${user.role}` });
    toast.success(`Report marked ${decision}`);
    loadOps();
  }

  async function verifyMerchant(id, status) {
    await api.patch(`/admin/merchants/${id}/verify`, { status });
    toast.success(`Merchant marked ${status}`);
    loadOps();
  }

  async function decideRefund(id, status) {
    await api.patch(`/refunds/${id}/decision`, { status, reviewNotes: `Processed by ${user.role}` });
    toast.success(`Refund ${status}`);
    loadOps();
  }

  async function toggleUserStatus(u) {
    const next = u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    await api.patch(`/admin/users/${u._id}/status`, { status: next });
    toast.success(`User status set to ${next}`);
    loadOps();
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-extrabold">Operations & Administration ({user?.role})</h1>
          <p className="text-xs text-[var(--sp-muted)]">Role-restricted platform oversight, moderation, and audit trails</p>
        </div>
        <Badge tone="indigo">{user?.role}</Badge>
      </div>

      {stats && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {[
            { label: 'Total Users', val: stats.totalUsers, isINR: false },
            { label: 'Simulated Txns', val: stats.totalTransactions, isINR: false },
            { label: 'Simulated Volume', val: stats.totalSimulatedVolume, isINR: true },
            { label: 'Open Fraud Reports', val: stats.openFraudReports, isINR: false },
            { label: 'Pending Refunds', val: stats.pendingRefunds, isINR: false },
          ].map((s) => (
            <Card key={s.label} padding="p-4" animateIn>
              <p className="text-xs text-[var(--sp-muted)]">{s.label}</p>
              <p className="mt-1 text-xl font-extrabold text-[var(--sp-text)]">
                <AnimatedAmount value={s.val} isINR={s.isINR} />
              </p>
            </Card>
          ))}
        </div>
      )}

      {canModerate && (
        <Card className="space-y-3">
          <h2 className="text-sm font-bold">Fraud Reports Moderation Queue</h2>
          {fraudReports.map((r) => (
            <div key={r._id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/60">
              <div>
                <p className="font-bold">{r.reportRef} • {r.targetIdentifier} ({r.category})</p>
                <p className="text-[var(--sp-muted)]">{r.description}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge status={r.status}>{r.status}</Badge>
                <button
                  type="button"
                  onClick={() => moderateReport(r._id, 'VERIFIED_RISK')}
                  className="rounded-lg bg-[var(--sp-error)] px-2.5 py-1 font-bold text-white"
                >
                  Verify Risk
                </button>
                <button
                  type="button"
                  onClick={() => moderateReport(r._id, 'DISMISSED')}
                  className="rounded-lg border px-2.5 py-1 font-semibold"
                >
                  Dismiss
                </button>
              </div>
            </div>
          ))}
        </Card>
      )}

      {canSupport && refunds.length > 0 && (
        <Card className="space-y-3">
          <h2 className="text-sm font-bold">Refund Requests Queue</h2>
          {refunds.slice(0, 8).map((rf) => (
            <div key={rf._id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/60">
              <div>
                <p className="font-bold">{rf.refundRef} • {formatINR(rf.amount)}</p>
                <p className="text-[var(--sp-muted)]">{rf.reason}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge status={rf.status}>{rf.status}</Badge>
                {rf.status !== 'COMPLETED' && rf.status !== 'REJECTED' && (
                  <>
                    <button
                      type="button"
                      onClick={() => decideRefund(rf._id, 'COMPLETED')}
                      className="rounded-lg bg-[var(--sp-success)] px-2.5 py-1 font-bold text-white"
                    >
                      Approve & Credit
                    </button>
                    <button
                      type="button"
                      onClick={() => decideRefund(rf._id, 'REJECTED')}
                      className="rounded-lg bg-[var(--sp-error)] px-2.5 py-1 font-bold text-white"
                    >
                      Reject
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </Card>
      )}

      {isAdmin && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card className="space-y-3">
            <h2 className="flex items-center gap-2 text-sm font-bold">
              <ShieldCheck className="h-4 w-4 text-[var(--sp-accent-ink)]" /> Merchant Verifications
            </h2>
            {merchants.map((m) => (
              <div key={m._id} className="flex items-center justify-between rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/60">
                <div>
                  <p className="font-bold">{m.businessName}</p>
                  <p className="text-[var(--sp-muted)]">{m.smartPayId} • {m.qrDestinationId}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge status={m.verificationStatus}>{m.verificationStatus}</Badge>
                  <button
                    type="button"
                    onClick={() => verifyMerchant(m._id, 'VERIFIED')}
                    className="text-[var(--sp-success-ink)]"
                    title="Verify"
                  >
                    <CheckCircle className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => verifyMerchant(m._id, 'REJECTED')}
                    className="text-[var(--sp-error-ink)]"
                    title="Reject"
                  >
                    <XCircle className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </Card>

          <Card className="space-y-3">
            <h2 className="flex items-center gap-2 text-sm font-bold">
              <Activity className="h-4 w-4 text-[var(--sp-primary-ink)]" /> User Management
            </h2>
            <div className="max-h-64 space-y-2 overflow-y-auto">
              {users.map((u) => (
                <div key={u._id} className="flex items-center justify-between rounded-xl bg-slate-50 p-2.5 text-xs dark:bg-slate-800/60">
                  <div>
                    <p className="font-bold">{u.fullName} ({u.role})</p>
                    <p className="text-[var(--sp-muted)]">{u.email}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge status={u.status}>{u.status}</Badge>
                    {u._id !== user.id && (
                      <button
                        type="button"
                        onClick={() => toggleUserStatus(u)}
                        className="rounded-lg border px-2 py-1 text-[11px] font-semibold"
                      >
                        {u.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card className="space-y-3 lg:col-span-2">
            <h2 className="flex items-center gap-2 text-sm font-bold">
              <FileText className="h-4 w-4 text-[var(--sp-primary-ink)]" /> Recent Audit Logs
            </h2>
            <div className="max-h-60 space-y-1.5 overflow-y-auto text-xs">
              {auditLogs.map((a) => (
                <div key={a._id} className="flex items-center justify-between border-b border-slate-100 py-1.5 dark:border-slate-800">
                  <span>
                    <strong>{a.action}</strong> — {a.actorRole} ({a.targetType})
                  </span>
                  <span className="text-[var(--sp-muted)]">{formatDateTime(a.createdAt)}</span>
                </div>
              ))}
            </div>
          </Card>

          <AdminAdsManager />
        </div>
      )}
    </div>
  );
}
