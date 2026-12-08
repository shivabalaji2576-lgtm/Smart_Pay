import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { ShieldAlert, Flag, Search, ShieldCheck, AlertTriangle } from 'lucide-react';
import api from '../services/api';
import { Card, Badge } from '../components/common/UI';
import { formatDateTime } from '../utils/format';

export default function SecurityCentrePage() {
  const [checkId, setCheckId] = useState('');
  const [riskData, setRiskData] = useState(null);
  const [myReports, setMyReports] = useState([]);
  const [reportsAgainstMe, setReportsAgainstMe] = useState([]);
  const [appealTexts, setAppealTexts] = useState({});
  const [reportForm, setReportForm] = useState({
    targetIdentifier: '',
    category: 'SCAM_IMPERSONATION',
    description: '',
    evidenceNote: '',
    evidenceUrl: '',
  });

  async function loadReports() {
    try {
      const [mine, against] = await Promise.all([
        api.get('/fraud/my-reports'),
        api.get('/fraud/reports-against-me'),
      ]);
      setMyReports(mine.data.data.reports || []);
      setReportsAgainstMe(against.data.data.reports || []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadReports();
  }, []);

  async function handleCheck(e) {
    e.preventDefault();
    try {
      const res = await api.post('/fraud/check-recipient', { recipientIdentifier: checkId });
      setRiskData(res.data.data);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Check failed');
    }
  }

  async function handleSubmitReport(e) {
    e.preventDefault();
    try {
      await api.post('/fraud/report', reportForm);
      toast.success('Suspicious recipient report submitted for moderator review.');
      setReportForm({
        targetIdentifier: '',
        category: 'SCAM_IMPERSONATION',
        description: '',
        evidenceNote: '',
        evidenceUrl: '',
      });
      loadReports();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Report submission failed');
    }
  }

  function handleEvidenceUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1500000) {
      toast.error('Supporting evidence file must be under 1.5 MB');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setReportForm((f) => ({ ...f, evidenceUrl: String(reader.result || '') }));
      toast.success(`Attached evidence: ${file.name}`);
    };
    reader.readAsDataURL(file);
  }

  async function handleAppeal(reportId) {
    const appealReason = appealTexts[reportId] || '';
    try {
      await api.post(`/fraud/reports/${reportId}/appeal`, { appealReason });
      toast.success('Appeal submitted for moderator review.');
      loadReports();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Appeal submission failed');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-extrabold">Security Centre — Recipient Trust & Fraud Reporting</h1>
        <p className="text-xs text-[var(--sp-muted)]">
          Pre-payment recipient intelligence check and community fraud reporting with moderator review & appeal safeguards.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Check Recipient Risk */}
        <Card className="space-y-4">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <Search className="h-4 w-4 text-[var(--sp-primary-ink)]" /> Check Recipient Fraud Risk
          </h2>
          <form onSubmit={handleCheck} className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              required
              value={checkId}
              onChange={(e) => setCheckId(e.target.value)}
              placeholder="Enter SmartPay ID, mobile, or UPI-style ID"
              className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
            />
            <button
              type="submit"
              className="shrink-0 rounded-xl sp-btn-primary bg-[var(--sp-primary)] px-4 py-2 text-xs font-bold text-white"
            >
              Analyze Risk
            </button>
          </form>

          {riskData && (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs dark:border-slate-700 dark:bg-slate-800/60">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 font-bold">
                  {riskData.assessment.riskLevel === 'LOW_RISK' ? (
                    <ShieldCheck className="h-4 w-4 text-[var(--sp-success-ink)]" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-[var(--sp-error-ink)]" />
                  )}
                  Risk Score: {riskData.assessment.riskScore}/100
                </span>
                <Badge status={riskData.assessment.riskLevel}>{riskData.assessment.riskLevel}</Badge>
              </div>
              <p className="mt-2">{riskData.assessment.explanation}</p>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-[var(--sp-muted)]">
                {riskData.assessment.indicators.map((ind, idx) => (
                  <li key={idx}>{ind}</li>
                ))}
              </ul>
              <p className="mt-3 text-[11px] italic text-[var(--sp-muted)]">{riskData.disclaimer}</p>
            </div>
          )}
        </Card>

        {/* Submit Fraud Report */}
        <Card className="space-y-4">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <Flag className="h-4 w-4 text-[var(--sp-error-ink)]" /> Report Suspicious Recipient
          </h2>
          <form onSubmit={handleSubmitReport} className="space-y-3">
            <input
              type="text"
              required
              value={reportForm.targetIdentifier}
              onChange={(e) => setReportForm({ ...reportForm, targetIdentifier: e.target.value })}
              placeholder="Suspicious SmartPay ID or mobile number"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
            />
            <select
              value={reportForm.category}
              onChange={(e) => setReportForm({ ...reportForm, category: e.target.value })}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="SCAM_IMPERSONATION">Scam / Impersonation</option>
              <option value="FAKE_MERCHANT_QR">Fake / Swapped Merchant QR</option>
              <option value="PHISHING_REQUEST">Phishing Payment Request</option>
              <option value="NON_DELIVERY">Non-Delivery of Goods</option>
              <option value="SUSPICIOUS_ACTIVITY">Suspicious Activity</option>
              <option value="OTHER">Other</option>
            </select>
            <textarea
              rows={3}
              required
              value={reportForm.description}
              onChange={(e) => setReportForm({ ...reportForm, description: e.target.value })}
              placeholder="Describe what happened (min 10 characters)..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
            <input
              type="text"
              value={reportForm.evidenceNote}
              onChange={(e) => setReportForm({ ...reportForm, evidenceNote: e.target.value })}
              placeholder="Supporting reference / evidence note (optional)"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-dashed border-slate-300 px-3 py-2 text-xs text-[var(--sp-muted)] hover:border-[var(--sp-primary)] dark:border-slate-700">
              <span>
                {reportForm.evidenceUrl ? 'Supporting screenshot/file attached ✓' : 'Attach supporting screenshot/proof (optional, max 1.5MB)'}
              </span>
              <input type="file" accept="image/*,.pdf" onChange={handleEvidenceUpload} className="hidden" />
            </label>
            <button
              type="submit"
              className="w-full rounded-xl bg-[var(--sp-error)] py-2.5 text-xs font-bold text-white"
            >
              Submit Report for Moderator Review
            </button>
          </form>
        </Card>
      </div>

      {/* My Submitted Reports */}
      <Card>
        <h3 className="mb-3 flex items-center gap-2 text-sm font-bold">
          <ShieldAlert className="h-4 w-4 text-[var(--sp-primary-ink)]" /> My Submitted Fraud Reports
        </h3>
        {myReports.length === 0 ? (
          <p className="text-xs text-[var(--sp-muted)]">You have not submitted any fraud reports.</p>
        ) : (
          <div className="space-y-2.5">
            {myReports.map((r) => (
              <div
                key={r._id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/60"
              >
                <div>
                  <p className="font-bold">
                    {r.reportRef} — {r.targetIdentifier} ({r.category})
                  </p>
                  <p className="text-[var(--sp-muted)]">{r.description}</p>
                  <p className="text-[10px] text-[var(--sp-muted)]">{formatDateTime(r.createdAt)}</p>
                </div>
                <Badge status={r.status}>{r.status}</Badge>
              </div>
            ))}
          </div>
        )}
      </Card>

      {reportsAgainstMe.length > 0 && (
        <Card>
          <h3 className="mb-3 text-sm font-bold text-[var(--sp-warning-ink)]">Reports Involving My Account (Appeal Process)</h3>
          <div className="space-y-3">
            {reportsAgainstMe.map((r) => (
              <div key={r._id} className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/50 p-3 text-xs dark:border-amber-900 dark:bg-amber-950/30">
                <div className="flex items-center justify-between">
                  <span className="font-bold">{r.reportRef} • {r.category}</span>
                  <Badge status={r.status}>{r.status}</Badge>
                </div>
                <p className="text-[var(--sp-muted)]">{r.description}</p>
                {r.status !== 'APPEALED' && r.status !== 'APPEAL_UPHELD' && (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={appealTexts[r._id] || ''}
                      onChange={(e) => setAppealTexts({ ...appealTexts, [r._id]: e.target.value })}
                      placeholder="Enter appeal explanation (min 10 chars)..."
                      className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => handleAppeal(r._id)}
                      className="rounded-lg sp-btn-primary bg-[var(--sp-primary)] px-3 py-1.5 text-xs font-bold text-white"
                    >
                      Submit Appeal
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
