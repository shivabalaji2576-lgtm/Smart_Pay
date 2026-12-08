import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useReducedMotion } from 'framer-motion';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts';
import { Plus, Trash2, AlertTriangle } from 'lucide-react';
import api from '../services/api';
import { useSmartPayTheme } from '../hooks/useSmartPayTheme';
import { Card, Badge, SkeletonCard } from '../components/common/UI';
import {
  AnimatedAmount,
  MotionButton,
  StaggerContainer,
  StaggerItem,
} from '../components/common/MotionPrimitives';
import { formatINR } from '../utils/format';

export default function AnalyticsPage() {
  const reduced = useReducedMotion();
  const { chartColors, paletteMeta, isDark, isPhoneUI } = useSmartPayTheme();
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState(null);
  const [monthly, setMonthly] = useState([]);
  const [categories, setCategories] = useState([]);
  const [budgets, setBudgets] = useState([]);
  const [budgetForm, setBudgetForm] = useState({ category: 'OVERALL', limitAmount: '' });

  async function loadAll() {
    setLoading(true);
    try {
      const [ov, mo, cat, bdg] = await Promise.all([
        api.get('/analytics/overview'),
        api.get('/analytics/monthly'),
        api.get('/analytics/categories'),
        api.get('/analytics/budgets'),
      ]);
      setOverview(ov.data.data);
      setMonthly(mo.data.data.monthly || []);
      setCategories(cat.data.data.categories || []);
      setBudgets(bdg.data.data.budgets || []);
    } catch {
      toast.error('Failed to load analytics');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleSaveBudget(e) {
    e.preventDefault();
    try {
      await api.post('/analytics/budgets', {
        category: budgetForm.category,
        limitAmount: Number(budgetForm.limitAmount),
      });
      toast.success('Monthly budget saved!');
      setBudgetForm({ ...budgetForm, limitAmount: '' });
      loadAll();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save budget');
    }
  }

  async function handleDeleteBudget(id) {
    await api.delete(`/analytics/budgets/${id}`);
    toast.success('Budget deleted');
    loadAll();
  }

  const axisTickColor = isDark ? '#D4D4D8' : '#27272A';
  const gridStrokeColor = isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(9, 9, 11, 0.14)';
  const tooltipStyle = {
    backgroundColor: 'var(--sp-surface)',
    borderColor: 'var(--sp-border)',
    borderRadius: '14px',
    backdropFilter: 'blur(14px)',
    color: 'var(--sp-text)',
    fontSize: '12px',
  };

  return (
    <StaggerContainer className="space-y-6">
      <StaggerItem>
        <div>
          <h1 className="text-xl font-extrabold text-[var(--sp-text)]">Spending Analytics & Budgets</h1>
          <p className="text-xs text-[var(--sp-muted)]">
            Calculated dynamically from your simulated SmartPay transaction ledger (no stock or trading analytics).
          </p>
        </div>
      </StaggerItem>

      {/* KPIs */}
      <StaggerItem>
        <div className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-5">
          {[
            { label: 'Monthly Spending', val: overview?.totalMonthlySpending },
            { label: 'Incoming Money', val: overview?.totalIncoming },
            { label: 'Recharge Spending', val: overview?.rechargeSpending },
            { label: 'Utility Spending', val: overview?.utilitySpending },
            { label: 'Subscriptions', val: overview?.subscriptionSpending, wide: true },
          ].map((k) => (
            <Card key={k.label} padding="p-3.5 sm:p-4" className={k.wide ? 'col-span-2 lg:col-span-1' : ''}>
              <p className="text-[11px] font-semibold text-[var(--sp-muted)] sm:text-xs">{k.label}</p>
              <p className="mt-1 text-lg font-extrabold text-[var(--sp-text)] sm:text-xl">
                {overview ? <AnimatedAmount value={k.val} /> : '—'}
              </p>
            </Card>
          ))}
        </div>
      </StaggerItem>

      {/* Charts */}
      <StaggerItem>
        {loading ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <SkeletonCard lines={6} />
            <SkeletonCard lines={6} />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card>
              <h2 className="mb-4 text-sm font-bold">Monthly Income vs Expense</h2>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthly}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStrokeColor} opacity={0.5} />
                    <XAxis dataKey="month" tick={{ fontSize: 12, fill: axisTickColor }} />
                    <YAxis tick={{ fontSize: 12, fill: axisTickColor }} />
                    <Tooltip formatter={(v) => formatINR(v)} contentStyle={tooltipStyle} />
                    <Legend />
                    <Bar
                      dataKey="income"
                      name="Incoming"
                      fill={paletteMeta.primary}
                      radius={[6, 6, 0, 0]}
                      isAnimationActive={!reduced}
                      animationDuration={750}
                    />
                    <Bar
                      dataKey="expense"
                      name="Outgoing"
                      fill={paletteMeta.accent}
                      radius={[6, 6, 0, 0]}
                      isAnimationActive={!reduced}
                      animationDuration={750}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card>
              <h2 className="mb-4 text-sm font-bold">Category-Wise Expenses (This Month)</h2>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={categories}
                      dataKey="amount"
                      nameKey="category"
                      cx="50%"
                      cy={isPhoneUI ? '45%' : '50%'}
                      outerRadius={isPhoneUI ? 64 : 85}
                      isAnimationActive={!reduced}
                      animationDuration={750}
                      labelLine={!isPhoneUI}
                      label={
                        isPhoneUI
                          ? false
                          : ({ category, percent }) => `${category} ${(percent * 100).toFixed(0)}%`
                      }
                    >
                      {categories.map((_, idx) => (
                        <Cell key={idx} fill={chartColors[idx % chartColors.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(v) => formatINR(v)} contentStyle={tooltipStyle} />
                    {isPhoneUI && <Legend wrapperStyle={{ fontSize: '11px' }} />}
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>
        )}
      </StaggerItem>

      {/* Budget Management */}
      <StaggerItem>
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold">Monthly Budget Limits</h2>
              <p className="text-xs text-[var(--sp-muted)]">Track spending usage and receive warnings at 80% threshold</p>
            </div>
            <form onSubmit={handleSaveBudget} className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap">
              <select
                value={budgetForm.category}
                onChange={(e) => setBudgetForm({ ...budgetForm, category: e.target.value })}
                className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-3 py-2 text-xs text-[var(--sp-text)] sm:w-auto"
              >
                <option value="OVERALL">OVERALL MONTHLY</option>
                {['FOOD', 'SHOPPING', 'RECHARGE', 'UTILITIES', 'SUBSCRIPTION', 'TRANSFER', 'EDUCATION', 'FASTAG'].map(
                  (c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  )
                )}
              </select>
              <input
                type="number"
                min="1"
                required
                value={budgetForm.limitAmount}
                onChange={(e) => setBudgetForm({ ...budgetForm, limitAmount: e.target.value })}
                placeholder="Limit (₹)"
                className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-3 py-2 text-xs text-[var(--sp-text)] sm:w-32"
              />
              <MotionButton type="submit" className="flex w-full items-center justify-center gap-1 rounded-xl px-4 py-2 text-xs font-bold sm:w-auto">
                <Plus className="h-3.5 w-3.5" /> Set Budget
              </MotionButton>
            </form>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {budgets.map((b) => (
              <div
                key={b._id}
                className="sp-surface rounded-xl border border-[var(--sp-border)] p-4 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold">{b.category}</span>
                  <div className="flex items-center gap-2">
                    <Badge tone={b.exceeded ? 'error' : b.warning ? 'warning' : 'success'}>
                      {b.usagePercent}%
                    </Badge>
                    <button
                      type="button"
                      onClick={() => handleDeleteBudget(b._id)}
                      style={{ color: 'var(--sp-error-ink)' }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <p className="mt-1 text-[var(--sp-muted)]">
                  {formatINR(b.spentAmount)} of {formatINR(b.limitAmount)} ({b.month})
                </p>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--sp-surface-muted)]">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${Math.min(100, b.usagePercent)}%`,
                      backgroundColor: b.exceeded
                        ? 'var(--sp-error)'
                        : b.warning
                        ? 'var(--sp-warning)'
                        : 'var(--sp-success)',
                    }}
                  />
                </div>
                {b.warning && (
                  <p
                    className="mt-2 flex items-center gap-1 text-[11px] font-semibold"
                    style={{ color: b.exceeded ? 'var(--sp-error-ink)' : 'var(--sp-warning-ink)' }}
                  >
                    <AlertTriangle className="h-3 w-3" />
                    {b.exceeded ? 'Budget limit exceeded!' : 'Approaching monthly budget limit'}
                  </p>
                )}
              </div>
            ))}
          </div>
        </Card>
      </StaggerItem>
    </StaggerContainer>
  );
}
