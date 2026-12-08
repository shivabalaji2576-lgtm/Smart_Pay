import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import { Bell, CheckCheck, Archive, Trash2, Search, Settings } from 'lucide-react';
import api from '../services/api';
import { fetchNotifications } from '../store/slices/notificationSlice';
import { Card, Badge, EmptyState } from '../components/common/UI';
import { formatDateTime } from '../utils/format';

export default function NotificationsPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { items, unreadCount } = useSelector((s) => s.notifications);
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [prefs, setPrefs] = useState(null);

  function loadList() {
    dispatch(
      fetchNotifications({
        ...(category ? { category } : {}),
        ...(search ? { search } : {}),
        archived: showArchived ? 'true' : 'false',
        limit: 40,
      })
    );
  }

  useEffect(() => {
    loadList();
  }, [category, showArchived]);

  useEffect(() => {
    api.get('/notifications/preferences').then((r) => setPrefs(r.data.data.preferences)).catch(() => {});
  }, []);

  async function handleClickNotification(notif) {
    if (!notif.isRead) {
      await api.patch(`/notifications/${notif._id}/read`).catch(() => {});
      loadList();
    }
    if (notif.actionUrl) navigate(notif.actionUrl);
  }

  async function handleMarkAllRead() {
    await api.patch('/notifications/read-all');
    toast.success('All notifications marked as read');
    loadList();
  }

  async function handleArchive(e, id) {
    e.stopPropagation();
    await api.patch(`/notifications/${id}/archive`);
    toast.success('Notification archived');
    loadList();
  }

  async function handleDelete(e, id) {
    e.stopPropagation();
    await api.delete(`/notifications/${id}`);
    toast.success('Notification deleted');
    loadList();
  }

  async function handleUpdatePref(key, val) {
    try {
      const res = await api.put('/notifications/preferences', { [key]: val });
      setPrefs(res.data.data.preferences);
      toast.success('Preferences saved');
    } catch {
      toast.error('Failed to update preferences');
    }
  }

  async function requestBrowserPush() {
    if (!('Notification' in window)) {
      toast.error('Browser notifications not supported');
      return;
    }
    const perm = await window.Notification.requestPermission();
    toast.success(`Browser notification permission: ${perm}`);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold">Notification & Alert Centre</h1>
          <p className="text-xs text-[var(--sp-muted)]">
            Real-time Socket.IO alerts backed by MongoDB persistence • {unreadCount} unread
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={handleMarkAllRead}
            className="flex items-center gap-1.5 rounded-xl sp-btn-primary bg-[var(--sp-primary)] px-3.5 py-2 text-xs font-bold text-white"
          >
            <CheckCheck className="h-4 w-4" /> Mark All Read
          </button>
          <button
            type="button"
            onClick={requestBrowserPush}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-[var(--sp-surface)]"
          >
            Enable Browser Push
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <Card>
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              <div className="relative min-w-0 flex-1">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[var(--sp-muted)]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && loadList()}
                  placeholder="Search alerts..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                >
                  <option value="">All Categories</option>
                  <option value="PAYMENT">Payment</option>
                  <option value="SECURITY">Security</option>
                  <option value="RECHARGE_BILL">Recharge & Bills</option>
                  <option value="SUBSCRIPTION">Subscriptions</option>
                  <option value="SUPPORT">Support</option>
                  <option value="SYSTEM">System</option>
                </select>
                <button
                  type="button"
                  onClick={() => setShowArchived(!showArchived)}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                    showArchived ? 'border-[var(--sp-primary)] bg-[var(--sp-primary-soft)] text-[var(--sp-primary-ink)]' : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {showArchived ? 'Viewing Archived' : 'Show Archived'}
                </button>
              </div>
            </div>
          </Card>

          <Card padding="p-0">
            {items.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={Bell}
                  title="No notifications found"
                  description="Real-time payment, security, subscription, and bill alerts appear here."
                />
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((n) => (
                  <div
                    key={n._id}
                    onClick={() => handleClickNotification(n)}
                    className={`flex cursor-pointer items-start justify-between gap-3 p-4 transition hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                      !n.isRead ? 'bg-[var(--sp-primary-soft)]/40 dark:bg-indigo-950/20' : ''
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {!n.isRead && (
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: 'var(--sp-primary)' }}
                          />
                        )}
                        <span className="text-sm font-bold">{n.title}</span>
                        <Badge tone={n.category === 'SECURITY' ? 'error' : 'indigo'}>{n.category}</Badge>
                      </div>
                      <p className="text-xs text-[var(--sp-muted)] dark:text-slate-300">{n.message}</p>
                      <p className="text-[10px] text-[var(--sp-muted)]">{formatDateTime(n.createdAt)}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {!n.isArchived && (
                        <button
                          type="button"
                          onClick={(e) => handleArchive(e, n._id)}
                          className="rounded-lg p-1.5 text-[var(--sp-muted)] hover:bg-slate-200 dark:hover:bg-slate-700"
                          title="Archive"
                        >
                          <Archive className="h-4 w-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => handleDelete(e, n._id)}
                        className="rounded-lg p-1.5 text-[var(--sp-error-ink)] hover:bg-red-50"
                        title="Delete"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        {/* Preferences */}
        <Card className="h-fit space-y-4">
          <h2 className="flex items-center gap-2 text-sm font-bold">
            <Settings className="h-4 w-4 text-[var(--sp-primary-ink)]" /> Notification Preferences
          </h2>
          {prefs && (
            <div className="space-y-3 text-xs">
              {[
                { key: 'transactionAlerts', label: 'Optional Transaction Alerts' },
                { key: 'billReminders', label: 'Bill Due Reminders' },
                { key: 'emailAlerts', label: 'Email Notifications' },
                { key: 'browserPush', label: 'Browser Push Notifications' },
                { key: 'promotional', label: 'Promotional Updates' },
              ].map((item) => (
                <label key={item.key} className="flex items-center justify-between">
                  <span>{item.label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(prefs[item.key])}
                    onChange={(e) => handleUpdatePref(item.key, e.target.checked)}
                  />
                </label>
              ))}
              <div className="rounded-xl bg-amber-50 p-3 text-[11px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                <strong>Critical Security Alerts:</strong> Always enabled and cannot be silently disabled.
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
