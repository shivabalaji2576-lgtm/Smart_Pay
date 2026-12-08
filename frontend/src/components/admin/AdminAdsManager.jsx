import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  Edit2,
  Eye,
  Megaphone,
  MousePointerClick,
  PauseCircle,
  PlayCircle,
  Plus,
  Trash2,
  TrendingUp,
  Upload,
} from 'lucide-react';
import api from '../../services/api';
import { Badge, Card } from '../common/UI';
import { formatDateTime } from '../../utils/format';
import { resolveBannerImageUrl } from '../ads/AdCarousel';

const PLACEMENTS = [
  { value: 'HOMEPAGE_BANNER', label: 'Homepage Banner' },
  { value: 'RECHARGE_BILL_OFFERS', label: 'Recharge & Bill Offers' },
  { value: 'REWARDS_REFERRAL', label: 'Rewards & Referral' },
  { value: 'MERCHANT_OFFERS', label: 'Merchant Offers' },
  { value: 'PARTNER_SERVICES', label: 'Partner Services' },
];

const AUDIENCES = [
  { value: 'ALL', label: 'All Users' },
  { value: 'CUSTOMERS', label: 'Customers Only' },
  { value: 'MERCHANTS', label: 'Merchants Only' },
  { value: 'NEW_USERS', label: 'New Users (<14d)' },
];

const GRADIENTS = [
  { value: 'INDIGO_TEAL', label: 'Indigo → Teal' },
  { value: 'ROYAL_BLUE', label: 'Navy → Indigo' },
  { value: 'EMERALD_TEAL', label: 'Teal → Emerald' },
  { value: 'AMBER_CORAL', label: 'Indigo → Amber' },
  { value: 'SLATE_INDIGO', label: 'Slate → Indigo' },
];

function toInputDateTime(dateValue) {
  const d = dateValue ? new Date(dateValue) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}`;
}

function createDefaultForm() {
  const start = new Date();
  const end = new Date(start.getTime() + 14 * 24 * 60 * 60 * 1000);
  return {
    title: '',
    description: '',
    advertiserName: 'SmartPay Sample Partner',
    placement: 'HOMEPAGE_BANNER',
    callToActionText: 'Explore Offer',
    destinationUrl: '/recharge-bills',
    imageUrl: '',
    startDate: toInputDateTime(start),
    endDate: toInputDateTime(end),
    priority: 80,
    targetAudience: 'ALL',
    gradientTheme: 'INDIGO_TEAL',
    status: 'ACTIVE',
    isSample: true,
  };
}

export default function AdminAdsManager() {
  const [ads, setAds] = useState([]);
  const [summary, setSummary] = useState(null);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(() => createDefaultForm());

  async function loadAds() {
    setLoading(true);
    try {
      const res = await api.get('/admin/ads', {
        params: statusFilter !== 'ALL' ? { status: statusFilter } : {},
      });
      setAds(res.data.data.ads || []);
      setSummary(res.data.data.summary || null);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load advertisements');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAds();
  }, [statusFilter]);

  function handleBannerFileUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      toast.error('Upload PNG, JPEG, or WEBP banner images only');
      return;
    }
    if (file.size > 4.5 * 1024 * 1024) {
      toast.error('Image must be under 4.5 MB');
      return;
    }
    setUploadingImg(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await api.post('/admin/ads/upload-image', {
          mimeType: file.type,
          dataBase64: String(reader.result || ''),
        });
        setForm((prev) => ({ ...prev, imageUrl: res.data.data.imageUrl }));
        toast.success('Banner image uploaded cleanly');
      } catch (err) {
        toast.error(err.response?.data?.message || 'Banner upload failed');
      } finally {
        setUploadingImg(false);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        priority: Number(form.priority),
        startDate: new Date(form.startDate).toISOString(),
        endDate: new Date(form.endDate).toISOString(),
      };
      if (editingId) {
        await api.put(`/admin/ads/${editingId}`, payload);
        toast.success('Advertisement campaign updated');
      } else {
        await api.post('/admin/ads', payload);
        toast.success('Promotional advertisement created');
      }
      setEditingId(null);
      setForm(createDefaultForm());
      loadAds();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save advertisement');
    } finally {
      setSaving(false);
    }
  }

  function startEditing(ad) {
    setEditingId(ad.id);
    setForm({
      title: ad.title,
      description: ad.description,
      advertiserName: ad.advertiserName,
      placement: ad.placement,
      callToActionText: ad.callToActionText,
      destinationUrl: ad.destinationUrl,
      imageUrl: ad.imageUrl || '',
      startDate: toInputDateTime(ad.startDate),
      endDate: toInputDateTime(ad.endDate),
      priority: ad.priority,
      targetAudience: ad.targetAudience,
      gradientTheme: ad.gradientTheme || 'INDIGO_TEAL',
      status: ad.status === 'EXPIRED' ? 'ACTIVE' : ad.status,
      isSample: Boolean(ad.isSample),
    });
  }

  async function toggleStatus(ad) {
    const nextStatus = ad.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    try {
      await api.patch(`/admin/ads/${ad.id}/status`, { status: nextStatus });
      toast.success(`Advertisement ${nextStatus.toLowerCase()}`);
      loadAds();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Status change failed');
    }
  }

  async function deleteAd(adId) {
    try {
      await api.delete(`/admin/ads/${adId}`);
      toast.success('Advertisement deleted');
      if (editingId === adId) {
        setEditingId(null);
        setForm(createDefaultForm());
      }
      loadAds();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Delete failed');
    }
  }

  return (
    <Card className="space-y-5 lg:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold">
            <Megaphone className="h-4 w-4 text-[var(--sp-primary-ink)]" /> Advertisement Management & Analytics
          </h2>
          <p className="text-xs text-[var(--sp-muted)]">
            Create, schedule, upload banners, control priority (top 5 active ads shown across placements), and inspect CTR
          </p>
        </div>
        {summary && (
          <div className="flex flex-wrap gap-2 text-xs">
            <Badge tone="indigo">Active: {summary.activeCount} (Display Cap: {summary.liveDisplayCap})</Badge>
            <Badge tone="warning">Paused: {summary.pausedCount}</Badge>
            <Badge tone="error">Expired: {summary.expiredCount}</Badge>
          </div>
        )}
      </div>

      {/* Analytics KPI Summary */}
      {summary && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="flex items-center justify-between rounded-xl bg-[var(--sp-primary-soft)] p-3.5 dark:bg-[var(--sp-primary-soft)]">
            <div>
              <p className="text-[11px] font-semibold text-[var(--sp-muted)]">Total Impressions</p>
              <p className="text-xl font-extrabold text-[var(--sp-primary-ink)] dark:text-indigo-300">
                {summary.totalImpressions.toLocaleString('en-IN')}
              </p>
            </div>
            <Eye className="h-5 w-5 text-[var(--sp-primary-ink)]" />
          </div>
          <div className="flex items-center justify-between rounded-xl bg-teal-50/70 p-3.5 dark:bg-teal-950/30">
            <div>
              <p className="text-[11px] font-semibold text-[var(--sp-muted)]">Total Clicks</p>
              <p className="text-xl font-extrabold" style={{ color: 'var(--sp-accent-ink)' }}>
                {summary.totalClicks.toLocaleString('en-IN')}
              </p>
            </div>
            <MousePointerClick className="h-5 w-5 text-[var(--sp-accent-ink)]" />
          </div>
          <div className="flex items-center justify-between rounded-xl bg-emerald-50/70 p-3.5 dark:bg-emerald-950/30">
            <div>
              <p className="text-[11px] font-semibold text-[var(--sp-muted)]">Overall CTR</p>
              <p className="text-xl font-extrabold text-[var(--sp-success-ink)]">
                {summary.averageCtr}%
              </p>
            </div>
            <TrendingUp className="h-5 w-5 text-[var(--sp-success-ink)]" />
          </div>
        </div>
      )}

      {/* Create / Edit Form */}
      <form
        onSubmit={handleSubmit}
        className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-900/60"
      >
        <div className="flex items-center justify-between">
          <p className="text-xs font-bold uppercase tracking-wider text-[var(--sp-primary-ink)] dark:text-[var(--sp-accent-ink)]">
            {editingId ? 'Edit Advertisement Campaign' : 'Create New Advertisement'}
          </p>
          {editingId && (
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setForm(createDefaultForm());
              }}
              className="text-xs font-semibold text-[var(--sp-muted)] hover:underline"
            >
              Cancel Edit
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1 block text-[11px] font-semibold">Offer Title</label>
            <input
              type="text"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="e.g. Zero-Fee Smart AutoPay Demo"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold">Advertiser / Partner Name</label>
            <input
              type="text"
              required
              value={form.advertiserName}
              onChange={(e) => setForm({ ...form, advertiserName: e.target.value })}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold">Placement</label>
            <select
              value={form.placement}
              onChange={(e) => setForm({ ...form, placement: e.target.value })}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            >
              {PLACEMENTS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold">Offer Description</label>
          <textarea
            rows={2}
            required
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="Honest, concise promotional description..."
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-[11px] font-semibold">CTA Button Label</label>
            <input
              type="text"
              required
              value={form.callToActionText}
              onChange={(e) => setForm({ ...form, callToActionText: e.target.value })}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold">Destination URL (/route or https://)</label>
            <input
              type="text"
              required
              value={form.destinationUrl}
              onChange={(e) => setForm({ ...form, destinationUrl: e.target.value })}
              placeholder="/recharge-bills or https://..."
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold">Priority (1-100)</label>
            <input
              type="number"
              min="1"
              max="100"
              required
              value={form.priority}
              onChange={(e) => setForm({ ...form, priority: e.target.value })}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold">Target Audience</label>
            <select
              value={form.targetAudience}
              onChange={(e) => setForm({ ...form, targetAudience: e.target.value })}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            >
              {AUDIENCES.map((a) => (
                <option key={a.value} value={a.value}>
                  {a.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-[11px] font-semibold">Start Date & Time</label>
            <input
              type="datetime-local"
              required
              value={form.startDate}
              onChange={(e) => setForm({ ...form, startDate: e.target.value })}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold">Expiry Date & Time</label>
            <input
              type="datetime-local"
              required
              value={form.endDate}
              onChange={(e) => setForm({ ...form, endDate: e.target.value })}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold">Banner Gradient</label>
            <select
              value={form.gradientTheme}
              onChange={(e) => setForm({ ...form, gradientTheme: e.target.value })}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            >
              {GRADIENTS.map((g) => (
                <option key={g.value} value={g.value}>
                  {g.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold">Initial Status</label>
            <select
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value })}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="ACTIVE">ACTIVE</option>
              <option value="PAUSED">PAUSED</option>
            </select>
          </div>
        </div>

        {/* Upload or paste Banner Image URL */}
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-dashed border-[var(--sp-primary)] bg-white px-3 py-2 text-xs font-semibold text-[var(--sp-primary-ink)] hover:bg-[var(--sp-primary-soft)] dark:bg-slate-900 dark:text-[var(--sp-accent-ink)]">
            <Upload className="h-3.5 w-3.5" />
            <span>{uploadingImg ? 'Uploading...' : 'Upload Banner Image (PNG/JPG/WEBP)'}</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleBannerFileUpload}
              className="hidden"
            />
          </label>
          <input
            type="text"
            value={form.imageUrl}
            onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
            placeholder="Or image URL (/uploads/ads/... or https://...)"
            className="min-w-0 w-full flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 sm:min-w-[220px]"
          />
          {form.imageUrl && (
            <img
              src={resolveBannerImageUrl(form.imageUrl)}
              alt="Banner preview"
              className="h-10 w-16 rounded-lg border object-cover"
            />
          )}
          <label className="flex items-center gap-1.5 text-xs text-[var(--sp-muted)]">
            <input
              type="checkbox"
              checked={form.isSample}
              onChange={(e) => setForm({ ...form, isSample: e.target.checked })}
            />
            Label as Sample Promo
          </label>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-xl sp-btn-primary bg-[var(--sp-primary)] px-4 py-2 text-xs font-bold text-white hover:opacity-90 disabled:opacity-60"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{saving ? 'Saving...' : editingId ? 'Save Changes' : 'Publish Advertisement'}</span>
        </button>
      </form>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5">
          {['ALL', 'ACTIVE', 'PAUSED', 'EXPIRED'].map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                statusFilter === tab
                  ? 'sp-btn-primary bg-[var(--sp-primary)] text-white'
                  : 'bg-slate-100 text-[var(--sp-muted)] hover:bg-slate-200 dark:bg-slate-800'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {/* Advertisement List with Impressions, Clicks & CTR */}
      {loading ? (
        <p className="text-xs text-[var(--sp-muted)]">Loading advertisements...</p>
      ) : ads.length === 0 ? (
        <p className="text-xs text-[var(--sp-muted)]">No advertisements match this filter.</p>
      ) : (
        <div className="space-y-2.5">
          {ads.map((ad) => (
            <div
              key={ad.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/50"
            >
              <div className="flex min-w-0 w-full flex-1 items-center gap-3 sm:min-w-[240px]">
                {ad.imageUrl ? (
                  <img
                    src={resolveBannerImageUrl(ad.imageUrl)}
                    alt={ad.title}
                    className="h-12 w-20 shrink-0 rounded-lg border object-cover"
                  />
                ) : (
                  <div
                    className="flex h-12 w-20 shrink-0 items-center justify-center rounded-lg text-white"
                    style={{ background: 'var(--sp-hero-gradient)' }}
                  >
                    <Megaphone className="h-5 w-5" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="font-bold text-[var(--sp-text)] dark:text-white">{ad.title}</p>
                    <Badge status={ad.status === 'EXPIRED' ? 'FAILED' : ad.status}>{ad.status}</Badge>
                    <Badge tone="indigo">{ad.placement}</Badge>
                    <span className="text-[10px] font-semibold text-[var(--sp-muted)]">Priority: {ad.priority}</span>
                  </div>
                  <p className="mt-0.5 truncate text-[var(--sp-muted)]">
                    {ad.advertiserName} → <span className="font-mono">{ad.destinationUrl}</span>
                  </p>
                  <p className="text-[10px] text-[var(--sp-muted)]">
                    Window: {formatDateTime(ad.startDate)} – {formatDateTime(ad.endDate)}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <div className="grid grid-cols-3 gap-3 rounded-xl bg-white px-3 py-1.5 text-center dark:bg-slate-900">
                  <div>
                    <p className="text-[10px] text-[var(--sp-muted)]">Impressions</p>
                    <p className="font-bold">{ad.impressionCount}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[var(--sp-muted)]">Clicks</p>
                    <p className="font-bold">{ad.clickCount}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[var(--sp-muted)]">CTR</p>
                    <p className="font-bold text-[var(--sp-accent-ink)]">{ad.ctr}%</p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => startEditing(ad)}
                    title="Edit advertisement"
                    className="rounded-lg border border-slate-200 bg-white p-1.5 text-[var(--sp-primary-ink)] hover:bg-[var(--sp-primary-soft)] dark:border-slate-700 dark:bg-slate-900"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                  </button>
                  {ad.status !== 'EXPIRED' && (
                    <button
                      type="button"
                      onClick={() => toggleStatus(ad)}
                      title={ad.status === 'ACTIVE' ? 'Pause advertisement' : 'Activate advertisement'}
                      className="rounded-lg border border-slate-200 bg-white p-1.5 text-[var(--sp-warning-ink)] hover:bg-amber-50 dark:border-slate-700 dark:bg-slate-900"
                    >
                      {ad.status === 'ACTIVE' ? (
                        <PauseCircle className="h-3.5 w-3.5" />
                      ) : (
                        <PlayCircle className="h-3.5 w-3.5 text-[var(--sp-success-ink)]" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => deleteAd(ad.id)}
                    title="Delete advertisement"
                    className="rounded-lg border border-slate-200 bg-white p-1.5 text-[var(--sp-error-ink)] hover:bg-red-50 dark:border-slate-700 dark:bg-slate-900"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
