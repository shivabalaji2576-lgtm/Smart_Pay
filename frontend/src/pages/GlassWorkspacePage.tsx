import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useSelector } from "react-redux";
import GlassWorkspace, {
  type GlassSettings,
  type WorkspaceCashFlowPeriod,
  type WorkspaceGoal,
  type WorkspaceTransaction,
} from "@/components/ui/adjustable-glass-dashboard";
import api from "../services/api";

const STORAGE_KEY = "smartpay_glass_workspace_material";

const DEFAULT_GLASS_MATERIAL: GlassSettings = {
  blur: 14,
  opacity: 0.48,
  saturation: 1.28,
  tint: "#18181b",
  edge: 0.72,
};

interface SmartPayTxn {
  _id: string;
  direction?: "CREDIT" | "DEBIT";
  amount: number;
  category?: string;
  description?: string;
  recipientName?: string;
  recipientIdentifier?: string;
  status?: string;
  createdAt?: string;
}

interface SmartPayMonthlyPoint {
  month: string;
  income?: number;
  expense?: number;
}

interface SmartPayWeeklyPoint {
  day: string;
  spending?: number;
}

interface SmartPayBudget {
  _id: string;
  category: string;
  limitAmount: number;
  spentAmount?: number;
}

function loadSavedGlass(): GlassSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return { ...DEFAULT_GLASS_MATERIAL, ...JSON.parse(raw) };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_GLASS_MATERIAL;
}

function mapCategory(txn: SmartPayTxn): string {
  if (txn.direction === "CREDIT") return "Income";
  const cat = String(txn.category || "").toUpperCase();
  if (cat === "FOOD") return "Dining";
  if (cat === "SHOPPING" || cat === "SUBSCRIPTION") return "Shopping";
  if (cat === "FASTAG") return "Travel";
  return "Home";
}

export default function GlassWorkspacePage() {
  const { user } = useSelector((s: { auth: { user: any } }) => s.auth);
  const { wallet, linkedBanks } = useSelector(
    (s: { wallet: { wallet: any; linkedBanks: any[] } }) => s.wallet,
  );

  const [glass, setGlass] = useState<GlassSettings>(() => loadSavedGlass());
  const [txns, setTxns] = useState<SmartPayTxn[]>([]);
  const [weeklyTrend, setWeeklyTrend] = useState<SmartPayWeeklyPoint[]>([]);
  const [monthlyTrend, setMonthlyTrend] = useState<SmartPayMonthlyPoint[]>([]);
  const [budgets, setBudgets] = useState<SmartPayBudget[]>([]);
  const [overviewTotals, setOverviewTotals] = useState({
    totalIncoming: 0,
    totalOutgoing: 0,
  });

  useEffect(() => {
    let mounted = true;
    Promise.all([
      api.get("/transactions", { params: { limit: 25 } }),
      api.get("/analytics/overview"),
      api.get("/analytics/monthly"),
      api.get("/analytics/budgets"),
    ])
      .then(([tRes, ovRes, moRes, bdgRes]) => {
        if (!mounted) return;
        setTxns(tRes.data?.data?.transactions || []);
        const ov = ovRes.data?.data || {};
        setWeeklyTrend(ov.weeklyTrend || []);
        setOverviewTotals({
          totalIncoming: Number(ov.totalIncoming || 0),
          totalOutgoing: Number(ov.totalOutgoing || 0),
        });
        setMonthlyTrend(moRes.data?.data?.monthly || []);
        setBudgets(bdgRes.data?.data?.budgets || []);
      })
      .catch(() => {
        // render cleanly with Redux wallet/bank state
      });

    return () => {
      mounted = false;
    };
  }, []);

  const primaryBank = useMemo(
    () =>
      linkedBanks?.find((b) => b.isPrimary) ||
      linkedBanks?.[0] ||
      null,
    [linkedBanks],
  );

  const mappedTransactions: WorkspaceTransaction[] = useMemo(
    () =>
      txns.map((t) => ({
        id: t._id,
        name: t.recipientName || t.description || t.recipientIdentifier || "SmartPay Transfer",
        category: mapCategory(t),
        date: t.createdAt
          ? new Date(t.createdAt).toLocaleDateString("en-IN", {
              day: "2-digit",
              month: "short",
            })
          : "Recent",
        amount: t.direction === "CREDIT" ? Number(t.amount) : -Number(t.amount),
        status: t.status === "SUCCESS" ? "Completed" : "Pending",
      })),
    [txns],
  );

  const mappedGoals: WorkspaceGoal[] = useMemo(() => {
    if (budgets.length > 0) {
      return budgets.map((b) => ({
        id: b._id,
        name: `${b.category.replace(/_/g, " ")} Budget`,
        saved: Number(b.spentAmount || 0),
        target: Number(b.limitAmount || 1),
      }));
    }
    const bal = Number(wallet?.balance ?? 0);
    return [
      {
        id: "smartpay-reserve",
        name: "Primary Balance Reserve",
        saved: bal,
        target: Math.max(5000, Math.ceil((bal + 1000) / 1000) * 1000),
      },
    ];
  }, [budgets, wallet?.balance]);

  const cashFlowPeriods: WorkspaceCashFlowPeriod[] = useMemo(() => {
    const monthlyPoints = monthlyTrend.map((m) => ({
      label: m.month,
      income: Number(m.income || 0),
      expenses: Number(m.expense || 0),
    }));

    const weeklyPoints = weeklyTrend.map((w) => ({
      label: w.day,
      income: 0,
      expenses: Number(w.spending || 0),
    }));

    return [
      {
        id: "month",
        label: "6M",
        description: "Monthly credits and debits aggregated from your SmartPay ledger.",
        points:
          monthlyPoints.length > 0
            ? monthlyPoints
            : [
                {
                  label: "Current",
                  income: overviewTotals.totalIncoming,
                  expenses: overviewTotals.totalOutgoing,
                },
              ],
      },
      {
        id: "week",
        label: "7D",
        description: "Daily debit activity over the trailing 7 days.",
        points:
          weeklyPoints.length > 0
            ? weeklyPoints
            : [{ label: "Today", income: overviewTotals.totalIncoming, expenses: overviewTotals.totalOutgoing }],
      },
    ];
  }, [monthlyTrend, weeklyTrend, overviewTotals]);

  const netPercentChange = useMemo(() => {
    if (overviewTotals.totalIncoming <= 0 && overviewTotals.totalOutgoing <= 0) {
      return { percent: 0, label: "live ledger activity this month" };
    }
    const net = overviewTotals.totalIncoming - overviewTotals.totalOutgoing;
    const base = Math.max(1, overviewTotals.totalIncoming || Number(wallet?.balance || 1000));
    return {
      percent: Math.round((net / base) * 1000) / 10,
      label: "net monthly cash flow",
    };
  }, [overviewTotals, wallet?.balance]);

  function handleGlassChange(next: GlassSettings) {
    setGlass(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }

  return (
    <div className="-mx-3.5 -my-4 sm:-m-6 overflow-hidden rounded-2xl sm:rounded-3xl">
      <GlassWorkspace
        brand="SmartPay"
        userName={user?.fullName || "Customer"}
        style={
          {
            "--gw-background": "transparent",
            "--gw-shade": "transparent",
          } as CSSProperties
        }
        balance={Number(wallet?.balance ?? 0)}
        balanceChange={netPercentChange}
        account={{
          name: "SmartPay Internal Wallet",
          lastFour: primaryBank?.accountLast4,
        }}
        periodLabel={new Date().toLocaleDateString("en-IN", {
          month: "long",
          year: "numeric",
        })}
        cashFlowPeriods={cashFlowPeriods}
        initialPeriodId="month"
        transactions={mappedTransactions}
        goals={mappedGoals}
        glass={glass}
        onGlassChange={handleGlassChange}
        currency="INR"
        useHostTheme
        footerNote="Live figures synced from your SmartPay ledger & analytics API"
        savingsNote="Budgets and reserve progress are pulled live from your SmartPay account."
      />
    </div>
  );
}
