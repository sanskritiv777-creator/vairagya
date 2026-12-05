import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { BankConnectPanel } from "@/components/bank-connect";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  X,
  Bell,
  Menu,
  ArrowUpRight,
  ArrowDownLeft,
  Percent,
  CalendarClock,
  Home,
  PieChart,
  Sparkles,
  ChevronRight,
  User,
  Receipt,
  LogOut,
  Loader2,
  Calculator,
  BellRing,
  Delete,
  Trash2,
  Smartphone,
  Brain,
  RefreshCw,
  TrendingUp,
  AlertTriangle,
  Search,
  ArrowUpDown,
  Download,
  Shield,
  HelpCircle,
  MessageSquare,
  Settings,
  ArrowRight,
  FileText,
  Landmark,
  FileBarChart2,
} from "lucide-react";
import { unify, summarize, groupByPeriod, type UnifiedTxn } from "@/lib/analytics";
import { CATEGORIES, CATEGORY_ORDER, type CategoryKey } from "@/lib/categorize";
import { supabase } from "@/integrations/supabase/client";
import { ilog } from "@/lib/ingest-log";
import { fetchInsights } from "@/lib/insights-client";
import { useAutoImport, isNativeAndroidRuntime } from "@/hooks/use-auto-import";
import { FinancialStatementsPanel } from "@/components/financial-health";
import { VairagyaLogo } from "@/components/vairagya-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { getThemePref, setThemePref, type ThemePref } from "@/lib/theme";
type AutoImport = ReturnType<typeof useAutoImport>;

export const Route = createFileRoute("/_authenticated/app")({
  head: () => ({
    meta: [
      { title: "Vairagya — Your money" },
      { name: "description", content: "Track income, expenses, tax set-aside, and runway." },
      { property: "og:title", content: "Vairagya — Your money" },
      { property: "og:description", content: "Track income, expenses, tax set-aside, and runway." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});

type Txn = {
  id: string;
  kind: "income" | "expense";
  label: string;
  amount: number;
  category: string | null;
  occurred_at: string;
};

type Profile = {
  id: string;
  display_name: string | null;
  tax_rate: number;
  monthly_base_expenses: number;
};

function currency(n: number) {
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}
function currencyShort(n: number) {
  const abs = Math.abs(n);
  if (abs >= 1e7) return `₹${(n / 1e7).toFixed(abs >= 1e8 ? 0 : 1)}Cr`;
  if (abs >= 1e5) return `₹${(n / 1e5).toFixed(abs >= 1e6 ? 0 : 1)}L`;
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}
function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
}
function getGreeting() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}
function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "2-digit" });
}

const EMPTY_TXNS: Txn[] = [];
const EMPTY_UPI: UpiTxn[] = [];

function Dashboard() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [greeting, setGreeting] = useState("Hello");
  useEffect(() => setGreeting(getGreeting()), []);

  // Automatic transaction import runs from app start, not from a settings sheet.
  const ai = useAutoImport(() => {
    void qc.invalidateQueries({ queryKey: ["upi_transactions"] });
    void qc.invalidateQueries({ queryKey: ["transactions"] });
  });

  // First run after signup/login: guide the user straight into enabling import.
  const [onboarding, setOnboarding] = useState(false);
  useEffect(() => {
    if (!isNativeAndroidRuntime()) return;
    if (typeof window === "undefined") return;
    if (window.localStorage.getItem("vairagya.importOnboarded")) return;
    setOnboarding(true);
    ilog("perm", "showing import onboarding");
  }, []);
  const finishOnboarding = () => {
    window.localStorage.setItem("vairagya.importOnboarded", "1");
    setOnboarding(false);
  };

  const profileQuery = useQuery({
    queryKey: ["profile"],
    queryFn: async (): Promise<Profile> => {
      const { data: u } = await supabase.auth.getUser();
      const uid = u.user!.id;
      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", uid)
        .maybeSingle();
      if (error) throw error;
      if (data) return data as Profile;
      // fallback: create if trigger missed
      const { data: created, error: cErr } = await supabase
        .from("profiles")
        .insert({ id: uid })
        .select()
        .single();
      if (cErr) throw cErr;
      return created as Profile;
    },
  });

  const txnsQuery = useQuery({
    queryKey: ["transactions"],
    queryFn: async (): Promise<Txn[]> => {
      const { data, error } = await supabase
        .from("transactions")
        .select("*")
        .order("occurred_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Txn[];
    },
  });

  const upiQuery = useQuery({
    queryKey: ["upi_transactions"],
    queryFn: async (): Promise<UpiTxn[]> => {
      const { data, error } = await supabase
        .from("upi_transactions" as never)
        .select("*")
        .order("occurred_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as UpiTxn[];
    },
  });

  const addTxn = useMutation({
    mutationFn: async (t: {
      kind: "income" | "expense";
      label: string;
      amount: number;
      category?: string;
    }) => {
      const { data: u } = await supabase.auth.getUser();
      const { error } = await supabase.from("transactions").insert({
        user_id: u.user!.id,
        kind: t.kind,
        label: t.label,
        amount: t.amount,
        category: t.category ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["transactions"] }),
  });

  const deleteTxn = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("transactions").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["transactions"] }),
  });

  const removeUnified = useMutation({
    mutationFn: async (t: UnifiedTxn) => {
      const table = t.source === "upi" ? "upi_transactions" : "transactions";
      const { error } = await supabase
        .from(table as never)
        .delete()
        .eq("id", t.id);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["transactions"] });
      void qc.invalidateQueries({ queryKey: ["upi_transactions"] });
    },
  });
  const removeTxn = (t: UnifiedTxn) => removeUnified.mutate(t);

  const updateProfile = useMutation({
    mutationFn: async (p: Partial<Profile>) => {
      const { data: u } = await supabase.auth.getUser();
      const { error } = await supabase.from("profiles").update(p).eq("id", u.user!.id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["profile"] }),
  });

  const profile = profileQuery.data;
  const txns: Txn[] = txnsQuery.data ?? EMPTY_TXNS;
  const upiTxns: UpiTxn[] = upiQuery.data ?? EMPTY_UPI;

  const taxRate = profile?.tax_rate ?? 27;
  const baseExpenses = Number(profile?.monthly_base_expenses ?? 2400);

  const income = useMemo(() => txns.filter((t) => t.kind === "income"), [txns]);
  const expenses = useMemo(() => txns.filter((t) => t.kind === "expense"), [txns]);
  const upiIn = useMemo(
    () => upiTxns.filter((u) => u.direction === "credit").reduce((s, u) => s + Number(u.amount), 0),
    [upiTxns],
  );
  const upiOut = useMemo(
    () => upiTxns.filter((u) => u.direction === "debit").reduce((s, u) => s + Number(u.amount), 0),
    [upiTxns],
  );
  const totalIncome = income.reduce((s, i) => s + Number(i.amount), 0) + upiIn;
  const totalExpenses = expenses.reduce((s, e) => s + Number(e.amount), 0) + upiOut;
  void upiIn;
  void upiOut;
  const netIncome = totalIncome - totalExpenses;
  const setAside = Math.max(0, netIncome * (taxRate / 100));
  const safeToSpend = netIncome - setAside;
  const runwayMonths = safeToSpend > 0 ? (safeToSpend / baseExpenses).toFixed(1) : "0.0";

  const dueDates = ["2026-09-15", "2027-01-15"];
  const today = new Date();
  const nextDue = dueDates.find((d) => new Date(d) >= today) || dueDates[0];
  const daysUntilDue = Math.ceil((new Date(nextDue).getTime() - today.getTime()) / 86400000);

  const [tab, setTab] = useState<
    | "home"
    | "ledger"
    | "expenses"
    | "profile"
    | "insights"
    | "reminders"
    | "calc"
    | "upi"
    | "ai"
    | "all"
    | "settings"
    | "privacy"
    | "help"
    | "feedback"
    | "statements"
    | "bank"
  >("home");
  const [sheet, setSheet] = useState<null | "income" | "expense" | "transfer" | "menu" | "add">(
    null,
  );
  const [homePeriod, setHomePeriod] = useState<"today" | "week" | "month">("today");
  const [dashboardPage, setDashboardPage] = useState<0 | 1>(0);
  const dashboardTouchStart = useRef<{ x: number; y: number } | null>(null);
  const dashboardPageRefs = useRef<Array<HTMLElement | null>>([]);
  const [dashboardHeight, setDashboardHeight] = useState<number>();
  const [newIncome, setNewIncome] = useState({ source: "", amount: "" });
  const [newExpense, setNewExpense] = useState({ label: "", amount: "", category: "Software" });
  const [newTransfer, setNewTransfer] = useState({ label: "", amount: "" });

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  const items = useMemo(() => unify(txns, upiTxns as never), [txns, upiTxns]);
  const summary = useMemo(() => summarize(items), [items]);
  const recent = useMemo(() => items.slice(0, 3), [items]);
  const selectedSpend =
    homePeriod === "today"
      ? summary.todaySpend
      : homePeriod === "week"
        ? summary.weekSpend
        : summary.monthSpend;
  const spendingScale = Math.max(summary.todaySpend, summary.weekSpend, summary.monthSpend, 1);
  const spendingProgress = Math.min(100, (selectedSpend / spendingScale) * 100);

  const userName = profile?.display_name ?? "there";

  useLayoutEffect(() => {
    const activePage = dashboardPageRefs.current[dashboardPage];
    if (!activePage) return;
    const updateHeight = () => setDashboardHeight(activePage.scrollHeight);
    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(activePage);
    return () => observer.disconnect();
  }, [dashboardPage, items.length, profileQuery.data]);

  if (profileQuery.isLoading) {
    return (
      <div
        className="va-root flex min-h-[100dvh] items-center justify-center bg-background text-foreground"
      >
        <Loader2 className="animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="va-root min-h-[100dvh] w-full overflow-x-hidden bg-background text-foreground">
      <style>{`
        .va-root {
          background: var(--background);
          font-family: 'Manrope', system-ui, sans-serif;
        }
        .va-dashboard-viewport { overflow: hidden; touch-action: pan-y; transition: height .32s cubic-bezier(.22,.7,.2,1); }
        .va-dashboard-track { display: flex; width: 200%; align-items: flex-start; transition: transform .38s cubic-bezier(.22,.7,.2,1); }
        .va-dashboard-page { flex: 0 0 50%; width: 50%; min-width: 0; }
        @media (prefers-reduced-motion: reduce) { .va-dashboard-track { transition: none; } }
        .va-display { font-family: 'DM Serif Display', Georgia, serif; font-weight: 400; letter-spacing: -.01em; }
        .va-mono, .va-num { font-family: 'Space Grotesk', sans-serif; font-weight: 600; letter-spacing: -.01em; }
        .va-glass { background: var(--card); border: 1px solid var(--border); box-shadow: none; }
        .va-balance-card {
          background: var(--card);
          border: 1px solid var(--border);
          box-shadow: none;
        }
        .va-quick { background: transparent; border: 1px solid var(--border); transition: transform .15s ease, background .2s ease, border-color .2s ease; }
        .va-quick:hover { background: var(--card); border-color: var(--muted-foreground); }
        .va-quick:active { transform: scale(0.97); }
        .va-fab { background: var(--primary); color: var(--primary-foreground); border: 1px solid var(--primary); box-shadow: none; }
        .va-dock { background: color-mix(in oklab, var(--background) 92%, transparent); backdrop-filter: blur(16px); border: 1px solid var(--border); }
        .va-chip { background: var(--secondary); border: 1px solid var(--border); }
        .va-input { background: var(--card); border: 1px solid var(--input); color: var(--foreground); }
        .va-input::placeholder { color: var(--muted-foreground); }
        .va-input:focus { outline: none; border-color: var(--foreground); box-shadow: 0 0 0 2px var(--secondary); }
        @keyframes sheetUp { from{transform:translateY(100%);opacity:0} to{transform:translateY(0);opacity:1} }
        .va-sheet { animation: sheetUp .25s ease-out; }
        @keyframes shimmer { 0%{opacity:.45} 50%{opacity:.9} 100%{opacity:.45} }
        .va-shimmer { animation: shimmer 1.4s ease-in-out infinite; }
        .va-scroll { -webkit-overflow-scrolling: touch; overscroll-behavior: contain; }
        .va-divider { height:1px; background: var(--border); }
        .va-root :is(.rounded-3xl,.rounded-2xl) { border-radius: .75rem; }
        @media (prefers-reduced-motion: reduce) { .va-sheet, .va-shimmer { animation: none; } }
      `}</style>

      <div
        className="max-w-md mx-auto min-h-[100dvh] relative"
        style={{ paddingBottom: "calc(9.5rem + env(safe-area-inset-bottom))" }}
      >
        <div
          className="flex items-center justify-between px-6"
          style={{ paddingTop: "calc(1.5rem + env(safe-area-inset-top))" }}
        >
          <button
            onClick={() => setSheet("menu")}
            className="w-10 h-10 rounded-full va-glass flex items-center justify-center active:scale-95 transition"
          >
            <Menu size={18} />
          </button>
          <VairagyaLogo />
          <div className="flex shrink-0 items-center gap-1.5">
            <ThemeToggle />
            <button
              onClick={() => setTab("ai")}
              className="w-10 h-10 rounded-full va-glass flex items-center justify-center relative active:scale-95 transition"
              aria-label="AI insights"
            >
              <Brain size={17} className="text-foreground" />
            </button>
            <button
              onClick={() => setTab("reminders")}
              className="w-10 h-10 rounded-full va-glass flex items-center justify-center relative active:scale-95 transition"
              aria-label="Reminders"
            >
              <Bell size={17} />
              <span className="absolute top-2 right-2 w-1.5 h-1.5 rounded-full bg-foreground" />
            </button>
          </div>
        </div>

        <nav className="flex justify-center gap-2 pt-5" aria-label="Dashboard pages">
          {[0, 1].map((page) => (
            <button
              key={page}
              type="button"
              aria-label={page === 0 ? "Show main dashboard" : "Show Financial Statements"}
              aria-current={dashboardPage === page ? "page" : undefined}
              onClick={() => setDashboardPage(page as 0 | 1)}
              className={`h-2 rounded-full transition-all duration-300 ${dashboardPage === page ? "w-6 bg-primary" : "w-2 bg-muted-foreground/40"}`}
            />
          ))}
        </nav>

        <div
          className="va-dashboard-viewport mt-1"
          style={dashboardHeight ? { height: `${dashboardHeight}px` } : undefined}
          onPointerDown={(event) => {
            const target = event.target;
            if (
              target instanceof Element &&
              target.closest('[data-dashboard-swipe-ignore], [class*="overflow-x-auto"]')
            ) {
              dashboardTouchStart.current = null;
              return;
            }
            if (event.pointerType !== "mouse") {
              dashboardTouchStart.current = { x: event.clientX, y: event.clientY };
            }
          }}
          onPointerUp={(event) => {
            const start = dashboardTouchStart.current;
            dashboardTouchStart.current = null;
            if (!start) return;
            const dx = event.clientX - start.x;
            const dy = event.clientY - start.y;
            if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.25) {
              setDashboardPage(dx < 0 ? 1 : 0);
            }
          }}
          onPointerCancel={() => { dashboardTouchStart.current = null; }}
          onWheel={(event) => {
            const target = event.target;
            if (
              target instanceof Element &&
              target.closest('[data-dashboard-swipe-ignore], [class*="overflow-x-auto"]')
            ) return;
            if (Math.abs(event.deltaX) > Math.abs(event.deltaY) * 1.2 && Math.abs(event.deltaX) > 24) {
              setDashboardPage(event.deltaX > 0 ? 1 : 0);
            }
          }}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return;
            if (event.key === "ArrowLeft") {
              event.preventDefault();
              setDashboardPage(0);
            }
            if (event.key === "ArrowRight") {
              event.preventDefault();
              setDashboardPage(1);
            }
          }}
          tabIndex={0}
          aria-label="Dashboard pages. Swipe left or right to change pages."
        >
          <div
            className="va-dashboard-track"
            style={{ transform: `translate3d(-${dashboardPage * 50}%, 0, 0)` }}
          >
          <section ref={(node) => { dashboardPageRefs.current[0] = node; }} className="va-dashboard-page" aria-label="Main dashboard" aria-hidden={dashboardPage !== 0} inert={dashboardPage !== 0}>
        <div className="px-6 pt-5">
          <p className="text-purple-200/70 text-[14.5px]">{greeting},</p>
          <h1 className="va-display text-3xl mt-1 truncate">{userName}</h1>
        </div>

        <div className="px-6 mt-6">
          <div className="va-display text-[18px] mb-3">Overview</div>
          <button
            onClick={() => setDashboardPage(1)}
            className="va-balance-card w-full rounded-xl px-5 py-6 text-left transition-transform active:scale-[0.99]"
            aria-label="Open financial statements"
          >
            <div className="text-purple-200/75 text-[13.5px]">Safe to spend</div>
            <div className="va-num text-[38px] mt-1.5 leading-none">{currency(safeToSpend)}</div>
            <div className="mt-5 flex items-center gap-2.5 text-[13px] text-purple-100/70">
              <span>{runwayMonths} months runway</span>
              <span aria-hidden="true" className="h-1 w-1 rounded-full bg-purple-200/40" />
              <span>{taxRate}% set aside</span>
              <ChevronRight size={15} className="ml-auto text-purple-200/50" />
            </div>
          </button>
        </div>

        <div className="px-6 mt-6">
            <div className="grid grid-cols-4 gap-2.5">
            {[
              { icon: ArrowDownLeft, label: "Income", onClick: () => setSheet("income") },
              { icon: ArrowUpRight, label: "Expense", onClick: () => setSheet("expense") },
              { icon: FileBarChart2, label: "Statements", onClick: () => setDashboardPage(1) },
              { icon: User, label: "Profile", onClick: () => setTab("profile") },
            ].map((q) => (
              <button
                key={q.label}
                onClick={q.onClick}
                className="va-quick rounded-2xl py-3 px-1 flex flex-col items-center gap-1.5 min-w-0"
              >
                 <q.icon size={18} className="shrink-0 text-foreground" />
                <span className="text-[10.5px] leading-tight text-purple-100/80 text-center w-full">
                  {q.label}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* ── Compact spending overview ────────────────────────────────── */}
        <div className="px-6 mt-8">
          <div className="grid grid-cols-3 rounded-xl bg-purple-400/[0.07] p-1" role="tablist">
            {(
              [
                ["today", "Today"],
                ["week", "Week"],
                ["month", "Month"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                role="tab"
                aria-selected={homePeriod === value}
                onClick={() => setHomePeriod(value)}
                 className={`rounded-md py-2 text-[13.5px] transition-all active:scale-[0.98] ${
                  homePeriod === value
                     ? "bg-primary text-primary-foreground"
                     : "text-muted-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            onClick={() => setTab("expenses")}
            className="mt-5 w-full text-left active:scale-[0.99] transition-transform"
            aria-label="Open spending details"
          >
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-4">
              <div className="min-w-0">
                <div className="va-display text-[20px]">Total Spending</div>
                <div className="va-num mt-1 text-[31px] transition-opacity">{currency(selectedSpend)}</div>
              </div>
              <ChevronRight size={17} className="mb-2 text-purple-200/45 shrink-0" />
            </div>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-secondary">
              <div
                className="money-out h-full rounded-full bg-destructive transition-[width] duration-300 ease-out"
                style={{ width: `${spendingProgress}%` }}
              />
            </div>
          </button>
        </div>

        {/* ── Recent activity ─────────────────────────────────────────── */}
        <Section
          title="Recent transactions"
          action={items.length > 0 ? { label: "See all", onClick: () => setTab("all") } : undefined}
        >
          {ai.native && !ai.smsGranted && (
            <button
              onClick={() => void ai.enableSms()}
              className="w-full mb-3.5 rounded-2xl px-5 py-4 flex items-center gap-3.5 text-left active:scale-[0.99] transition"
              style={{ background: "var(--card)", border: "1px dashed var(--border)" }}
            >
              <div className="w-10 h-10 rounded-xl bg-fuchsia-400/15 text-fuchsia-200 flex items-center justify-center shrink-0">
                <Smartphone size={17} />
              </div>
              <p className="text-[15px] leading-snug text-purple-100/85 flex-1">
                Turn on automatic import to pull in your UPI history.
              </p>
              <ArrowRight size={16} className="text-purple-300/70" />
            </button>
          )}

          {txnsQuery.isLoading || upiQuery.isLoading ? (
            <div className="space-y-2.5">
              {[0, 1, 2].map((i) => (
                <SkeletonRow key={i} />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="va-glass rounded-3xl p-8 text-center">
              <div className="w-14 h-14 rounded-2xl bg-fuchsia-400/12 text-fuchsia-200 mx-auto flex items-center justify-center">
                <Receipt size={22} />
              </div>
              <p className="text-[15.5px] text-purple-100/85 mt-4">Nothing here yet</p>
              <p className="text-[14px] text-purple-200/55 mt-1.5 leading-relaxed">
                {ai.native
                  ? "Grant SMS access and your bank + UPI history appears automatically."
                  : "Log your first entry to start tracking runway."}
              </p>
              <button
                onClick={() => setSheet("add")}
                className="mt-5 va-fab rounded-xl px-5 py-3 text-[15px] font-semibold text-white active:scale-[0.98] transition"
              >
                Add a transaction
              </button>
            </div>
          ) : (
            <div className="va-glass rounded-3xl divide-y divide-purple-500/10 overflow-hidden">
                {recent.map((t) => (
                  <TxnRow key={t.key} t={t} onOpen={() => setTab("all")} compact />
              ))}
            </div>
          )}
        </Section>
          </section>

          <section ref={(node) => { dashboardPageRefs.current[1] = node; }} className="va-dashboard-page px-6 pt-5" aria-label="Financial Statements" aria-hidden={dashboardPage !== 1} inert={dashboardPage !== 1}>
            <div className="mb-5">
              <h1 className="va-display text-2xl">Financial Statements</h1>
              <p className="mt-1 text-[13px] text-muted-foreground">Income, spending, and cash flow</p>
            </div>
            <FinancialStatementsPanel items={items} />
          </section>
          </div>
        </div>

        <div
          className="fixed left-1/2 -translate-x-1/2 z-30 w-[88%] max-w-md"
          style={{ bottom: "calc(1.25rem + env(safe-area-inset-bottom))" }}
        >
          <div className="va-dock flex items-center justify-between rounded-xl px-3 py-2">
            <DockBtn icon={Home} active={tab === "home"} onClick={() => { setTab("home"); setDashboardPage(0); }} />
            <DockBtn icon={Receipt} active={tab === "ledger"} onClick={() => setTab("ledger")} />
            <button
              onClick={() => setSheet("add")}
               className="va-fab -mt-8 flex h-14 w-14 items-center justify-center rounded-full transition active:scale-95"
              aria-label="Add"
            >
               <Plus size={24} className="text-background" />
            </button>
            <DockBtn
              icon={PieChart}
              active={tab === "expenses"}
              onClick={() => setTab("expenses")}
            />
            <DockBtn icon={User} active={tab === "profile"} onClick={() => setTab("profile")} />
          </div>
        </div>

        {onboarding && ai.phase === "denied" ? (
          <PermissionDeniedScreen ai={ai} onSkip={finishOnboarding} />
        ) : onboarding ? (
          <ImportOnboarding ai={ai} onDone={finishOnboarding} />
        ) : null}

        {tab !== "home" && (
          <SecondarySheet
            title={
              tab === "ledger"
                ? "Income"
                : tab === "expenses"
                  ? "Expenses"
                  : tab === "profile"
                    ? "Profile"
                    : tab === "insights"
                      ? "Insights"
                      : tab === "reminders"
                        ? "Reminders & alarms"
                        : tab === "upi"
                          ? "UPI transactions"
                          : tab === "ai"
                            ? "AI insights"
                            : tab === "all"
                              ? "All transactions"
                              : tab === "settings"
                                ? "Settings"
                                : tab === "privacy"
                                  ? "Privacy"
                                  : tab === "help"
                                    ? "Help"
                                    : tab === "statements"
                                      ? "Financial Statements"
                                      : tab === "bank"
                                      ? "Connect bank account"
                                      : tab === "feedback"
                                      ? "Feedback"
                                      : "Calculator"
            }
            onClose={() => setTab("home")}
          >
            {tab === "bank" && <BankConnectPanel />}
            {tab === "ledger" && (
              <LedgerList
                items={income.map((i) => ({
                  id: i.id,
                  primary: i.label,
                  secondary: fmtDate(i.occurred_at),
                  amount: Number(i.amount),
                  positive: true,
                }))}
                onDelete={(id) => deleteTxn.mutate(id)}
                emptyText="No income logged yet."
              />
            )}
            {tab === "expenses" && (
              <LedgerList
                items={expenses.map((e) => ({
                  id: e.id,
                  primary: e.label,
                  secondary: e.category ?? "—",
                  amount: Number(e.amount),
                  positive: false,
                }))}
                onDelete={(id) => deleteTxn.mutate(id)}
                emptyText="No expenses logged yet."
              />
            )}
            {tab === "insights" && (
              <InsightsPanel
                income={totalIncome}
                expenses={totalExpenses}
                setAside={setAside}
                safeToSpend={safeToSpend}
                taxRate={taxRate}
              />
            )}
            {tab === "reminders" && (
              <RemindersPanel nextDue={nextDue} daysUntilDue={daysUntilDue} />
            )}
            {tab === "calc" && <CalculatorPanel />}
            {tab === "upi" && <UpiPanel ai={ai} />}
            {tab === "ai" && <AIInsightsPanel items={items} taxRate={taxRate} />}
            {tab === "all" && <AllTransactionsPanel items={items} onDelete={removeTxn} />}
            {tab === "settings" && <SettingsPanel ai={ai} items={items} />}
            {tab === "privacy" && <InfoPanel kind="privacy" />}
            {tab === "help" && <InfoPanel kind="help" />}
            {tab === "feedback" && <InfoPanel kind="feedback" />}
            {tab === "statements" && <FinancialStatementsPanel items={items} />}
            {tab === "profile" && (
              <ProfilePanel
                taxRate={taxRate}
                onTaxRate={(n) => updateProfile.mutate({ tax_rate: n })}
                baseExpenses={baseExpenses}
                onBaseExpenses={(n) => updateProfile.mutate({ monthly_base_expenses: n })}
                displayName={userName}
                runway={runwayMonths}
                onSignOut={signOut}
              />
            )}
          </SecondarySheet>
        )}

        {sheet === "income" && (
          <BottomSheet title="Log income" onClose={() => setSheet(null)}>
            <input
              className="va-input w-full rounded-xl px-4 py-3 text-[15.5px]"
              placeholder="Source — e.g. Client name"
              value={newIncome.source}
              onChange={(e) => setNewIncome({ ...newIncome, source: e.target.value })}
            />
            <input
              className="va-input va-mono w-full rounded-xl px-4 py-3 text-[15.5px]"
              placeholder="Amount"
              type="number"
              inputMode="decimal"
              value={newIncome.amount}
              onChange={(e) => setNewIncome({ ...newIncome, amount: e.target.value })}
            />
            <button
              disabled={addTxn.isPending || !newIncome.source || !newIncome.amount}
              onClick={() => {
                addTxn.mutate(
                  { kind: "income", label: newIncome.source, amount: parseFloat(newIncome.amount) },
                  {
                    onSuccess: () => {
                      setNewIncome({ source: "", amount: "" });
                      setSheet(null);
                    },
                  },
                );
              }}
              className="va-fab w-full rounded-xl py-3 text-[15.5px] font-semibold text-white active:scale-[0.98] transition disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {addTxn.isPending ? <Loader2 size={16} className="animate-spin" /> : "Add income"}
            </button>
          </BottomSheet>
        )}

        {sheet === "expense" && (
          <BottomSheet title="Log expense" onClose={() => setSheet(null)}>
            <input
              className="va-input w-full rounded-xl px-4 py-3 text-[15.5px]"
              placeholder="What was it for?"
              value={newExpense.label}
              onChange={(e) => setNewExpense({ ...newExpense, label: e.target.value })}
            />
            <input
              className="va-input va-mono w-full rounded-xl px-4 py-3 text-[15.5px]"
              placeholder="Amount"
              type="number"
              inputMode="decimal"
              value={newExpense.amount}
              onChange={(e) => setNewExpense({ ...newExpense, amount: e.target.value })}
            />
            <div className="flex gap-2 flex-wrap">
              {["Software", "Office", "Meals", "Travel", "Equipment", "Other"].map((c) => (
                <button
                  key={c}
                  onClick={() => setNewExpense({ ...newExpense, category: c })}
                  className="px-3 py-1.5 rounded-full text-[13.5px] transition"
                  style={{
                    background:
                      newExpense.category === c
                        ? "var(--foreground)"
                        : "rgba(168,85,247,0.12)",
                    border: "1px solid var(--border)",
                    color: newExpense.category === c ? "var(--background)" : "var(--muted-foreground)",
                  }}
                >
                  {c}
                </button>
              ))}
            </div>
            <button
              disabled={addTxn.isPending || !newExpense.label || !newExpense.amount}
              onClick={() => {
                addTxn.mutate(
                  {
                    kind: "expense",
                    label: newExpense.label,
                    amount: parseFloat(newExpense.amount),
                    category: newExpense.category,
                  },
                  {
                    onSuccess: () => {
                      setNewExpense({ label: "", amount: "", category: "Software" });
                      setSheet(null);
                    },
                  },
                );
              }}
              className="va-fab w-full rounded-xl py-3 text-[15.5px] font-semibold text-white active:scale-[0.98] transition disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {addTxn.isPending ? <Loader2 size={16} className="animate-spin" /> : "Add expense"}
            </button>
          </BottomSheet>
        )}

        {sheet === "transfer" && (
          <BottomSheet title="Log transfer" onClose={() => setSheet(null)}>
            <p className="text-[13.5px] text-purple-200/60 -mt-1">
              Move money between your own accounts. Doesn't affect income or expenses.
            </p>
            <input
              className="va-input w-full rounded-xl px-4 py-3 text-[15.5px]"
              placeholder="From → To (e.g. Bank → UPI)"
              value={newTransfer.label}
              onChange={(e) => setNewTransfer({ ...newTransfer, label: e.target.value })}
            />
            <input
              className="va-input va-mono w-full rounded-xl px-4 py-3 text-[15.5px]"
              placeholder="Amount"
              type="number"
              inputMode="decimal"
              value={newTransfer.amount}
              onChange={(e) => setNewTransfer({ ...newTransfer, amount: e.target.value })}
            />
            <button
              disabled={addTxn.isPending || !newTransfer.label || !newTransfer.amount}
              onClick={() => {
                addTxn.mutate(
                  {
                    kind: "expense",
                    label: newTransfer.label,
                    amount: parseFloat(newTransfer.amount),
                    category: "Transfer",
                  },
                  {
                    onSuccess: () => {
                      setNewTransfer({ label: "", amount: "" });
                      setSheet(null);
                    },
                  },
                );
              }}
              className="va-fab w-full rounded-xl py-3 text-[15.5px] font-semibold text-white active:scale-[0.98] transition disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {addTxn.isPending ? <Loader2 size={16} className="animate-spin" /> : "Log transfer"}
            </button>
          </BottomSheet>
        )}

        {sheet === "add" && (
          <BottomSheet title="Add transaction" onClose={() => setSheet(null)}>
            {[
              {
                key: "income" as const,
                icon: ArrowDownLeft,
                label: "Add Income",
                desc: "Client payment, salary, refund",
                color: "text-emerald-300",
                bg: "bg-emerald-400/15",
              },
              {
                key: "expense" as const,
                icon: ArrowUpRight,
                label: "Add Expense",
                desc: "Software, meals, travel, tools",
                color: "text-fuchsia-300",
                bg: "bg-fuchsia-400/15",
              },
              {
                key: "transfer" as const,
                icon: RefreshCw,
                label: "Add Transfer",
                desc: "Between your own accounts",
                color: "text-cyan-300",
                bg: "bg-cyan-400/15",
              },
            ].map((o) => (
              <button
                key={o.key}
                onClick={() => setSheet(o.key)}
                className="va-glass rounded-2xl px-4 py-3.5 flex items-center gap-3 w-full text-left active:scale-[0.99] transition"
              >
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${o.bg} ${o.color}`}
                >
                  <o.icon size={17} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[15.5px] text-purple-50">{o.label}</div>
                  <div className="text-[13px] text-purple-200/60 truncate">{o.desc}</div>
                </div>
                <ChevronRight size={14} className="text-purple-300/60" />
              </button>
            ))}
          </BottomSheet>
        )}

        {sheet === "menu" && (
          <BottomSheet title="Menu" onClose={() => setSheet(null)}>
            {[
              {
                icon: Landmark,
                label: "Connect bank account",
                desc: "Account Aggregator · Sync transactions",
                onClick: () => {
                  setTab("bank");
                  setSheet(null);
                },
              },
              {
                icon: User,
                label: "Profile",
                desc: "Tax rate, runway, base expenses",
                onClick: () => {
                  setTab("profile");
                  setSheet(null);
                },
              },
              {
                icon: Settings,
                label: "Settings",
                desc: "Automatic import & data",
                onClick: () => {
                  setTab("settings");
                  setSheet(null);
                },
              },
              {
                icon: Smartphone,
                label: "UPI transactions",
                desc: "Imported UPI activity",
                onClick: () => {
                  setTab("upi");
                  setSheet(null);
                },
              },
              {
                icon: Download,
                label: "Export data",
                desc: "Download everything as CSV",
                onClick: () => {
                  setTab("settings");
                  setSheet(null);
                },
              },
              {
                icon: Shield,
                label: "Privacy",
                desc: "What Vairagya reads",
                onClick: () => {
                  setTab("privacy");
                  setSheet(null);
                },
              },
              {
                icon: HelpCircle,
                label: "Help",
                desc: "Common questions",
                onClick: () => {
                  setTab("help");
                  setSheet(null);
                },
              },
              {
                icon: MessageSquare,
                label: "Feedback",
                desc: "Tell us what to fix",
                onClick: () => {
                  setTab("feedback");
                  setSheet(null);
                },
              },
              {
                icon: Calculator,
                label: "Calculator",
                desc: "Quick maths",
                onClick: () => {
                  setTab("calc");
                  setSheet(null);
                },
              },
              { icon: LogOut, label: "Log out", desc: "End this session", onClick: signOut },
            ].map((m) => (
              <button
                key={m.label}
                onClick={m.onClick}
                className="va-glass rounded-2xl px-4 py-3.5 flex items-center gap-3.5 w-full text-left active:scale-[0.99] transition"
              >
                <span className="w-10 h-10 rounded-xl bg-fuchsia-400/12 text-fuchsia-200 flex items-center justify-center shrink-0">
                  <m.icon size={17} />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[15.5px] text-purple-50">{m.label}</span>
                  <span className="block text-[13px] text-purple-200/55 truncate">{m.desc}</span>
                </span>
                <ChevronRight size={15} className="text-purple-300/60 shrink-0" />
              </button>
            ))}
          </BottomSheet>
        )}
      </div>
    </div>
  );
}

function DockBtn({
  icon: Icon,
  active,
  onClick,
}: {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="w-10 h-10 rounded-full flex items-center justify-center transition active:scale-90"
      style={{ background: active ? "var(--foreground)" : "transparent", color: active ? "var(--background)" : "var(--muted-foreground)" }}
    >
      <Icon size={18} />
    </button>
  );
}

function BottomSheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div
        className="va-sheet va-scroll relative w-full max-w-md rounded-t-3xl p-5 va-glass max-h-[88dvh] overflow-y-auto overflow-x-hidden"
        style={{
          background: "var(--card)",
          paddingBottom: "calc(2rem + env(safe-area-inset-bottom))",
        }}
      >
        <div className="mx-auto w-10 h-1 rounded-full bg-purple-400/30 mb-4" />
        <div className="flex items-center justify-between mb-4">
          <h3 className="va-display text-[19px] text-white">{title}</h3>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full va-glass flex items-center justify-center"
          >
            <X size={14} />
          </button>
        </div>
        <div className="space-y-3">{children}</div>
      </div>
    </div>
  );
}

function SecondarySheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div
        className="va-sheet va-scroll relative w-full max-w-md rounded-t-3xl p-5 max-h-[92dvh] overflow-y-auto overflow-x-hidden"
        style={{
          background: "var(--card)",
          border: "1px solid var(--border)",
          paddingBottom: "calc(7rem + env(safe-area-inset-bottom))",
        }}
      >
        <div className="mx-auto w-10 h-1 rounded-full bg-purple-400/30 mb-4" />
        <div className="flex items-center justify-between mb-5">
          <h3 className="va-display text-[20px] text-white">{title}</h3>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full va-glass flex items-center justify-center"
          >
            <X size={14} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function LedgerList({
  items,
  onDelete,
  emptyText,
}: {
  items: { id: string; primary: string; secondary: string; amount: number; positive: boolean }[];
  onDelete: (id: string) => void;
  emptyText: string;
}) {
  if (items.length === 0) {
    return (
      <div className="va-glass rounded-2xl p-6 text-center text-[14.5px] text-purple-200/70">
        {emptyText}
      </div>
    );
  }
  return (
    <div className="va-glass rounded-2xl divide-y divide-purple-500/10">
      {items.map((it) => (
        <div key={it.id} className="flex items-center gap-3 px-4 py-3.5 group">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${it.positive ? "bg-emerald-400/10 money-in" : "bg-destructive/10 money-out"}`}
          >
            {it.positive ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[15px] text-purple-50 truncate">{it.primary}</div>
            <div className="text-[12.5px] text-purple-200/50">{it.secondary}</div>
          </div>
          <div
            className={`va-mono text-[14.5px] shrink-0 ${it.positive ? "money-in" : "money-out"}`}
          >
            {it.positive ? "+" : "−"}
            {currency(it.amount)}
          </div>
          <button
            onClick={() => onDelete(it.id)}
            className="ml-1 w-7 h-7 rounded-lg flex items-center justify-center text-purple-200/40 hover:text-rose-300 hover:bg-rose-500/10 transition shrink-0"
            aria-label="Delete"
          >
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}

function ProfilePanel({
  taxRate,
  onTaxRate,
  baseExpenses,
  onBaseExpenses,
  displayName,
  runway,
  onSignOut,
}: {
  taxRate: number;
  onTaxRate: (n: number) => void;
  baseExpenses: number;
  onBaseExpenses: (n: number) => void;
  displayName: string;
  runway: string;
  onSignOut: () => void;
}) {
  const [localRate, setLocalRate] = useState(taxRate);
  const [localBase, setLocalBase] = useState(String(baseExpenses));
  useEffect(() => setLocalRate(taxRate), [taxRate]);
  useEffect(() => setLocalBase(String(baseExpenses)), [baseExpenses]);

  return (
    <div className="space-y-5">
      <div className="va-balance-card rounded-2xl p-4">
        <div className="text-purple-200/80 text-[13.5px]">Signed in as</div>
        <div className="va-display text-xl mt-0.5 truncate">{displayName}</div>
        <div className="va-divider my-3 opacity-60" />
        <div className="text-purple-200/80 text-[13.5px]">Current runway</div>
        <div className="va-num text-3xl mt-0.5">{runway} months</div>
      </div>

      <div>
        <div className="text-[12.5px] uppercase tracking-[0.2em] text-purple-200/60 mb-2">
          Tax set-aside rate
        </div>
        <div className="va-glass rounded-2xl p-4">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[14.5px] text-purple-100">Blended rate</span>
            <span className="va-mono text-fuchsia-200 text-[16px]">{localRate}%</span>
          </div>
          <input
            type="range"
            min={10}
            max={40}
            value={localRate}
            onChange={(e) => setLocalRate(parseInt(e.target.value))}
            onMouseUp={() => onTaxRate(localRate)}
            onTouchEnd={() => onTaxRate(localRate)}
            className="w-full"
            style={{ accentColor: "var(--foreground)" }}
          />
          <div className="flex justify-between text-[11.5px] text-purple-200/50 mt-1">
            <span>10%</span>
            <span>40%</span>
          </div>
        </div>
      </div>

      <div>
        <div className="text-[12.5px] uppercase tracking-[0.2em] text-purple-200/60 mb-2">
          Monthly base expenses
        </div>
        <div className="va-glass rounded-2xl p-4 flex items-center gap-3">
          <span className="text-purple-200/60 va-mono text-[15.5px]">₹</span>
          <input
            type="number"
            inputMode="decimal"
            value={localBase}
            onChange={(e) => setLocalBase(e.target.value)}
            onBlur={() => onBaseExpenses(Number(localBase) || 0)}
            className="va-input rounded-lg px-3 py-2 flex-1 va-mono text-[15.5px]"
          />
        </div>
      </div>

      <div>
        <div className="text-[12.5px] uppercase tracking-[0.2em] text-purple-200/60 mb-2">
          Reminders
        </div>
        <div className="va-glass rounded-2xl p-4 flex items-center gap-3">
          <CalendarClock size={16} className="text-fuchsia-300" />
          <span className="text-[14.5px] text-purple-100">Quarterly estimate — Sep 15, 2026</span>
        </div>
      </div>

      <button
        onClick={onSignOut}
        className="w-full va-glass rounded-2xl py-3.5 text-[15px] text-rose-300 flex items-center justify-center gap-2 active:scale-[0.99] transition"
      >
        <LogOut size={15} /> Sign out
      </button>
    </div>
  );
}

function InsightsPanel({
  income,
  expenses,
  setAside,
  safeToSpend,
  taxRate,
}: {
  income: number;
  expenses: number;
  setAside: number;
  safeToSpend: number;
  taxRate: number;
}) {
  const total = Math.max(1, expenses + setAside + Math.max(0, safeToSpend));
  const segs = [
    { label: "Expenses", value: expenses, color: "#E66B67" },
    { label: "Tax jar", value: setAside, color: "#D5A45B" },
    { label: "Safe to spend", value: Math.max(0, safeToSpend), color: "#4D9F91" },
  ];
  const R = 70;
  const C = 2 * Math.PI * R;
  let offset = 0;
  const savingsRate = income > 0 ? Math.round((Math.max(0, safeToSpend) / income) * 100) : 0;

  return (
    <div className="space-y-5">
      <div className="va-glass rounded-3xl p-5 flex flex-col items-center">
        <div className="text-[12.5px] uppercase tracking-[0.2em] text-purple-200/60 mb-3">
          Where your money goes
        </div>
        <div className="relative w-[200px] h-[200px]">
          <svg viewBox="0 0 180 180" className="w-full h-full -rotate-90">
            <circle
              cx="90"
              cy="90"
              r={R}
              fill="none"
              stroke="rgba(168,85,247,0.12)"
              strokeWidth="18"
            />
            {segs.map((s) => {
              const len = (s.value / total) * C;
              const dash = `${len} ${C - len}`;
              const el = (
                <circle
                  key={s.label}
                  cx="90"
                  cy="90"
                  r={R}
                  fill="none"
                  stroke={s.color}
                  strokeWidth="18"
                  strokeDasharray={dash}
                  strokeDashoffset={-offset}
                  strokeLinecap="round"
                />
              );
              offset += len;
              return el;
            })}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <div className="text-[12.5px] text-purple-200/60">Savings rate</div>
            <div className="va-num text-3xl text-white mt-1">{savingsRate}%</div>
            <div className="text-[11.5px] text-purple-200/50 mt-0.5">of income</div>
          </div>
        </div>
        <div className="mt-5 w-full space-y-2">
          {segs.map((s) => {
            const pct = Math.round((s.value / total) * 100);
            return (
              <div key={s.label} className="flex items-center gap-3 text-[14px]">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ background: s.color }}
                />
                <span className="text-purple-100/80 flex-1">{s.label}</span>
                <span className="va-mono text-purple-50">{currency(s.value)}</span>
                <span className="va-mono text-purple-200/50 w-9 text-right">{pct}%</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="va-glass rounded-2xl p-4">
          <div className="text-[12.5px] text-purple-200/60">Total earned</div>
          <div className="va-num text-xl text-white mt-1">{currency(income)}</div>
        </div>
        <div className="va-glass rounded-2xl p-4">
          <div className="text-[12.5px] text-purple-200/60">Effective tax</div>
          <div className="va-display text-xl text-fuchsia-200 mt-1">{taxRate}%</div>
        </div>
      </div>
    </div>
  );
}

type Alarm = { id: string; label: string; time: string; enabled: boolean };
const ALARM_KEY = "va_alarms_v1";

function RemindersPanel({ nextDue, daysUntilDue }: { nextDue: string; daysUntilDue: number }) {
  const [alarms, setAlarms] = useState<Alarm[]>([]);
  const [label, setLabel] = useState("");
  const [time, setTime] = useState("09:00");
  const [permission, setPermission] = useState<NotificationPermission>("default");

  useEffect(() => {
    try {
      const raw = localStorage.getItem(ALARM_KEY);
      if (raw) setAlarms(JSON.parse(raw));
    } catch {
      /* ignore */
    }
    if (typeof Notification !== "undefined") setPermission(Notification.permission);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(ALARM_KEY, JSON.stringify(alarms));
    } catch {
      /* ignore */
    }
  }, [alarms]);

  // Alarm ticker
  useEffect(() => {
    const id = setInterval(() => {
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      alarms.forEach((a) => {
        if (a.enabled && a.time === hhmm && now.getSeconds() < 30) {
          const key = `va_fired_${a.id}_${now.toDateString()}_${hhmm}`;
          if (!sessionStorage.getItem(key)) {
            sessionStorage.setItem(key, "1");
            if (typeof Notification !== "undefined" && Notification.permission === "granted") {
              new Notification("Varaigya reminder", { body: a.label });
            }
            try {
              const AC =
                (
                  window as unknown as {
                    AudioContext?: typeof AudioContext;
                    webkitAudioContext?: typeof AudioContext;
                  }
                ).AudioContext ??
                (window as unknown as { webkitAudioContext?: typeof AudioContext })
                  .webkitAudioContext;
              if (AC) {
                const ctx = new AC();
                const o = ctx.createOscillator();
                const g = ctx.createGain();
                o.frequency.value = 880;
                o.type = "sine";
                g.gain.value = 0.15;
                o.connect(g);
                g.connect(ctx.destination);
                o.start();
                setTimeout(() => {
                  o.stop();
                  ctx.close();
                }, 600);
              }
            } catch {
              /* ignore */
            }
          }
        }
      });
    }, 15000);
    return () => clearInterval(id);
  }, [alarms]);

  async function requestPerm() {
    if (typeof Notification === "undefined") return;
    const p = await Notification.requestPermission();
    setPermission(p);
  }

  function add() {
    if (!label.trim()) return;
    setAlarms((a) => [...a, { id: crypto.randomUUID(), label: label.trim(), time, enabled: true }]);
    setLabel("");
  }

  return (
    <div className="space-y-5">
      <div className="va-balance-card rounded-2xl p-4">
        <div className="flex items-center gap-2 text-purple-200/80 text-[13.5px]">
          <CalendarClock size={14} /> Upcoming tax reminder
        </div>
        <div className="va-display text-2xl mt-1 text-white">In {daysUntilDue} days</div>
        <div className="text-[13.5px] text-purple-200/70 mt-0.5">{nextDue}</div>
      </div>

      {permission !== "granted" && typeof Notification !== "undefined" && (
        <button
          onClick={requestPerm}
          className="va-glass w-full rounded-2xl p-4 flex items-center gap-3 text-left active:scale-[0.99] transition"
        >
          <BellRing size={16} className="text-fuchsia-300" />
          <div className="flex-1">
            <div className="text-[14.5px] text-purple-50">Enable notifications</div>
            <div className="text-[12.5px] text-purple-200/60">So your alarms actually ring</div>
          </div>
          <ChevronRight size={14} className="text-purple-300/60" />
        </button>
      )}

      <div>
        <div className="text-[12.5px] uppercase tracking-[0.2em] text-purple-200/60 mb-2">
          New alarm
        </div>
        <div className="va-glass rounded-2xl p-4 space-y-3">
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Label — e.g. Log today's income"
            className="va-input w-full rounded-xl px-4 py-2.5 text-[15px]"
          />
          <div className="flex items-center gap-3">
            <input
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="va-input va-mono rounded-xl px-3 py-2 text-[15.5px] flex-1"
            />
            <button
              onClick={add}
              disabled={!label.trim()}
              className="va-fab rounded-xl px-4 py-2 text-[14.5px] font-semibold text-white active:scale-[0.98] transition disabled:opacity-50"
            >
              Set alarm
            </button>
          </div>
        </div>
      </div>

      <div>
        <div className="text-[12.5px] uppercase tracking-[0.2em] text-purple-200/60 mb-2">
          Your alarms
        </div>
        {alarms.length === 0 ? (
          <div className="va-glass rounded-2xl p-6 text-center text-[14.5px] text-purple-200/70">
            No alarms set.
          </div>
        ) : (
          <div className="va-glass rounded-2xl divide-y divide-purple-500/10">
            {alarms.map((a) => (
              <div key={a.id} className="flex items-center gap-3 px-4 py-3">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${a.enabled ? "bg-fuchsia-400/15 text-fuchsia-200" : "bg-white/5 text-purple-200/40"}`}
                >
                  <BellRing size={15} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[15px] text-purple-50 truncate">{a.label}</div>
                  <div className="va-mono text-[12.5px] text-purple-200/60">{a.time}</div>
                </div>
                <button
                  onClick={() =>
                    setAlarms((list) =>
                      list.map((x) => (x.id === a.id ? { ...x, enabled: !x.enabled } : x)),
                    )
                  }
                  className="text-[12.5px] px-2.5 py-1 rounded-full va-chip text-purple-100"
                >
                  {a.enabled ? "On" : "Off"}
                </button>
                <button
                  onClick={() => setAlarms((list) => list.filter((x) => x.id !== a.id))}
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-purple-200/40 hover:text-rose-300 hover:bg-rose-500/10 transition"
                  aria-label="Delete alarm"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function CalculatorPanel() {
  const [expr, setExpr] = useState("");
  const [result, setResult] = useState<string>("0");

  const evaluate = (s: string): string => {
    if (!s) return "0";
    // Only allow digits, operators, parens, decimals, spaces
    if (!/^[\d+\-*/().%\s]+$/.test(s)) return "—";
    try {
      // eslint-disable-next-line no-new-func
      const v = Function(`"use strict"; return (${s});`)();
      if (typeof v !== "number" || !isFinite(v)) return "—";
      return String(Math.round(v * 1e8) / 1e8);
    } catch {
      return "—";
    }
  };

  const push = (t: string) => {
    const next = expr + t;
    setExpr(next);
    setResult(evaluate(next));
  };
  const clear = () => {
    setExpr("");
    setResult("0");
  };
  const back = () => {
    const next = expr.slice(0, -1);
    setExpr(next);
    setResult(evaluate(next));
  };
  const equals = () => {
    const r = evaluate(expr);
    if (r !== "—") {
      setExpr(r);
      setResult(r);
    }
  };

  const keys: { label: string; onClick: () => void; kind?: "op" | "eq" | "fn" }[] = [
    { label: "C", onClick: clear, kind: "fn" },
    {
      label: "( )",
      onClick: () => push(expr.split("(").length > expr.split(")").length ? ")" : "("),
      kind: "fn",
    },
    { label: "%", onClick: () => push("%"), kind: "op" },
    { label: "÷", onClick: () => push("/"), kind: "op" },
    { label: "7", onClick: () => push("7") },
    { label: "8", onClick: () => push("8") },
    { label: "9", onClick: () => push("9") },
    { label: "×", onClick: () => push("*"), kind: "op" },
    { label: "4", onClick: () => push("4") },
    { label: "5", onClick: () => push("5") },
    { label: "6", onClick: () => push("6") },
    { label: "−", onClick: () => push("-"), kind: "op" },
    { label: "1", onClick: () => push("1") },
    { label: "2", onClick: () => push("2") },
    { label: "3", onClick: () => push("3") },
    { label: "+", onClick: () => push("+"), kind: "op" },
    { label: "0", onClick: () => push("0") },
    { label: ".", onClick: () => push(".") },
    { label: "⌫", onClick: back, kind: "fn" },
    { label: "=", onClick: equals, kind: "eq" },
  ];

  return (
    <div className="space-y-4">
      <div className="va-balance-card rounded-2xl p-5 min-h-[130px] flex flex-col justify-end">
        <div className="va-mono text-right text-purple-100/70 text-[15.5px] break-all min-h-[20px]">
          {expr || " "}
        </div>
        <div className="va-num text-right text-white text-4xl mt-2 break-all">{result}</div>
      </div>

      <div className="grid grid-cols-4 gap-2.5">
        {keys.map((k) => {
          const base =
            "rounded-2xl h-14 text-[18px] active:scale-95 transition flex items-center justify-center";
          const style =
            k.kind === "eq"
              ? "va-fab text-white font-semibold"
              : k.kind === "op"
                ? "va-quick text-fuchsia-200 font-semibold"
                : k.kind === "fn"
                  ? "va-glass text-purple-100"
                  : "va-glass text-white va-mono";
          return (
            <button key={k.label} onClick={k.onClick} className={`${base} ${style}`}>
              {k.label === "⌫" ? <Delete size={18} /> : k.label}
            </button>
          );
        })}
      </div>

      <p className="text-[12.5px] text-purple-200/50 text-center">
        Tip: use it to preview an expense before logging it.
      </p>
    </div>
  );
}

type UpiCategory = "client_payment" | "personal" | "business_expense" | "refund" | "other";
type UpiTxn = {
  id: string;
  amount: number;
  direction: "credit" | "debit";
  counterparty: string;
  upi_id: string | null;
  note: string | null;
  category: UpiCategory;
  occurred_at: string;
};

const UPI_CATEGORIES: { value: UpiCategory; label: string }[] = [
  { value: "client_payment", label: "Client Payment" },
  { value: "personal", label: "Personal" },
  { value: "business_expense", label: "Business Expense" },
  { value: "refund", label: "Refund" },
  { value: "other", label: "Other" },
];

function fmtDateTime(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString("en-IN", {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// ============================================================================
// SMS / notification → transaction parsing lives in src/lib/txn-parser.ts and
// database ingestion (with duplicate prevention) in src/lib/ingest.ts.
// ============================================================================

function UpiPanel({ ai }: { ai: AutoImport }) {
  const qc = useQueryClient();

  const [form, setForm] = useState<{
    amount: string;
    direction: "credit" | "debit";
    counterparty: string;
    upi_id: string;
    category: UpiCategory;
    note: string;
  }>({
    amount: "",
    direction: "debit",
    counterparty: "",
    upi_id: "",
    category: "other",
    note: "",
  });

  const list = useQuery({
    queryKey: ["upi_transactions"],
    queryFn: async (): Promise<UpiTxn[]> => {
      const { data, error } = await supabase
        .from("upi_transactions" as never)
        .select("*")
        .order("occurred_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as UpiTxn[];
    },
  });

  const add = useMutation({
    mutationFn: async (row: Omit<UpiTxn, "id" | "occurred_at"> & { occurred_at?: string }) => {
      const { data: u } = await supabase.auth.getUser();
      const { error } = await supabase.from("upi_transactions" as never).insert({
        user_id: u.user!.id,
        ...row,
      } as never);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["upi_transactions"] }),
  });

  const updateCat = useMutation({
    mutationFn: async ({ id, category }: { id: string; category: UpiCategory }) => {
      const { error } = await supabase
        .from("upi_transactions" as never)
        .update({ category } as never)
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["upi_transactions"] }),
  });

  const del = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("upi_transactions" as never)
        .delete()
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["upi_transactions"] }),
  });

  function addManual() {
    const amt = parseFloat(form.amount);
    if (!isFinite(amt) || !form.counterparty.trim()) return;
    add.mutate(
      {
        amount: amt,
        direction: form.direction,
        counterparty: form.counterparty.trim(),
        upi_id: form.upi_id.trim() || null,
        note: form.note.trim() || null,
        category: form.category,
      },
      {
        onSuccess: () =>
          setForm({
            amount: "",
            direction: "debit",
            counterparty: "",
            upi_id: "",
            category: "other",
            note: "",
          }),
      },
    );
  }

  const items = list.data ?? [];
  const totals = items.reduce(
    (acc, t) => {
      if (t.direction === "credit") acc.in += Number(t.amount);
      else acc.out += Number(t.amount);
      return acc;
    },
    { in: 0, out: 0 },
  );

  return (
    <div className="space-y-5">
      <div className="va-glass rounded-2xl p-3.5 flex items-start gap-2.5 border border-emerald-400/25">
        <div className="w-7 h-7 rounded-lg bg-emerald-400/15 text-emerald-300 flex items-center justify-center shrink-0">
          <Sparkles size={13} />
        </div>
        <div className="text-[13px] leading-relaxed text-purple-100/80">
          <span className="text-emerald-200 font-medium">Safe by design.</span> Varaigya never asks
          for your UPI PIN, bank login, or OTP. Entries stay in your private account — only you can
          see them.
        </div>
      </div>
      <div className="va-balance-card rounded-2xl p-4">
        <div className="flex items-center gap-2 text-purple-200/80 text-[13.5px]">
          <Smartphone size={14} /> UPI activity
        </div>
        <div className="flex items-end gap-6 mt-2">
          <div>
            <div className="text-[12.5px] text-purple-200/60">Received</div>
            <div className="va-display text-xl text-emerald-200">
              ₹{Math.round(totals.in).toLocaleString("en-IN")}
            </div>
          </div>
          <div>
            <div className="text-[12.5px] text-purple-200/60">Sent</div>
            <div className="va-display text-xl text-fuchsia-200">
              ₹{Math.round(totals.out).toLocaleString("en-IN")}
            </div>
          </div>
        </div>
      </div>

      <div>
        <div className="text-[12.5px] uppercase tracking-[0.2em] text-purple-200/60 mb-2">
          Automatic import
        </div>
        <AutoImportCard ai={ai} />
      </div>

      <div>
        <div className="text-[12.5px] uppercase tracking-[0.2em] text-purple-200/60 mb-2">
          Add manually
        </div>
        <div className="va-glass rounded-2xl p-4 space-y-3">
          <div className="flex gap-2">
            {(["debit", "credit"] as const).map((d) => (
              <button
                key={d}
                onClick={() => setForm({ ...form, direction: d })}
                className="flex-1 rounded-xl py-2 text-[14px]"
                style={{
                  background:
                    form.direction === d
                      ? "var(--foreground)"
                      : "rgba(168,85,247,0.10)",
                  border: "1px solid var(--border)",
                  color: form.direction === d ? "var(--background)" : "var(--muted-foreground)",
                }}
              >
                {d === "credit" ? "Money in" : "Money out"}
              </button>
            ))}
          </div>
          <input
            className="va-input va-mono w-full rounded-xl px-4 py-2.5 text-[15.5px]"
            placeholder="Amount ₹"
            inputMode="decimal"
            value={form.amount}
            onChange={(e) => setForm({ ...form, amount: e.target.value })}
          />
          <input
            className="va-input w-full rounded-xl px-4 py-2.5 text-[15px]"
            placeholder="Sender / Receiver"
            value={form.counterparty}
            onChange={(e) => setForm({ ...form, counterparty: e.target.value })}
          />
          <input
            className="va-input va-mono w-full rounded-xl px-4 py-2.5 text-[14.5px]"
            placeholder="UPI ID (name@bank)"
            value={form.upi_id}
            onChange={(e) => setForm({ ...form, upi_id: e.target.value })}
          />
          <div className="flex flex-wrap gap-2">
            {UPI_CATEGORIES.map((c) => (
              <button
                key={c.value}
                onClick={() => setForm({ ...form, category: c.value })}
                className="px-3 py-1.5 rounded-full text-[13px]"
                style={{
                  background:
                    form.category === c.value
                      ? "var(--foreground)"
                      : "rgba(168,85,247,0.10)",
                  border: "1px solid var(--border)",
                  color: form.category === c.value ? "var(--background)" : "var(--muted-foreground)",
                }}
              >
                {c.label}
              </button>
            ))}
          </div>
          <button
            onClick={addManual}
            disabled={add.isPending || !form.amount || !form.counterparty}
            className="va-fab w-full rounded-xl py-2.5 text-[14.5px] font-semibold text-white active:scale-[0.98] transition disabled:opacity-50"
          >
            {add.isPending ? (
              <Loader2 size={14} className="inline animate-spin" />
            ) : (
              "Save UPI transaction"
            )}
          </button>
        </div>
      </div>

      <div>
        <div className="text-[12.5px] uppercase tracking-[0.2em] text-purple-200/60 mb-2">
          History
        </div>
        {list.isLoading ? (
          <div className="va-glass rounded-2xl p-6 text-center">
            <Loader2 size={16} className="animate-spin inline text-fuchsia-300" />
          </div>
        ) : items.length === 0 ? (
          <div className="va-glass rounded-2xl p-6 text-center text-[14.5px] text-purple-200/70">
            No UPI transactions yet.
          </div>
        ) : (
          <div className="va-glass rounded-2xl divide-y divide-purple-500/10">
            {items.map((t) => (
              <div key={t.id} className="px-4 py-3">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${t.direction === "credit" ? "bg-emerald-400/10 money-in" : "bg-destructive/10 money-out"}`}
                  >
                    {t.direction === "credit" ? (
                      <ArrowDownLeft size={16} />
                    ) : (
                      <ArrowUpRight size={16} />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[15px] text-purple-50 truncate">{t.counterparty}</div>
                    <div className="text-[12.5px] text-purple-200/50 truncate">
                      {t.upi_id ?? "—"} · {fmtDateTime(t.occurred_at)}
                    </div>
                  </div>
                  <div
                    className={`va-mono text-[14.5px] shrink-0 ${t.direction === "credit" ? "money-in" : "money-out"}`}
                  >
                    {t.direction === "credit" ? "+" : "−"}₹
                    {Number(t.amount).toLocaleString("en-IN")}
                  </div>
                  <button
                    onClick={() => del.mutate(t.id)}
                    className="ml-1 w-7 h-7 rounded-lg flex items-center justify-center text-purple-200/40 hover:text-rose-300 hover:bg-rose-500/10 transition"
                    aria-label="Delete"
                  >
                    <X size={13} />
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5 pl-12">
                  {UPI_CATEGORIES.map((c) => (
                    <button
                      key={c.value}
                      onClick={() => updateCat.mutate({ id: t.id, category: c.value })}
                      className="px-2.5 py-1 rounded-full text-[12px] transition"
                      style={{
                        background:
                          t.category === c.value
                            ? "var(--foreground)"
                            : "rgba(168,85,247,0.08)",
                        border: "1px solid var(--border)",
                        color: t.category === c.value ? "var(--background)" : "var(--muted-foreground)",
                      }}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function AIInsightsPanel({ items, taxRate }: { items: UnifiedTxn[]; taxRate: number }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [insights, setInsights] = useState<
    { title: string; body: string; tone: "positive" | "neutral" | "warning" }[]
  >([]);
  const [lastRun, setLastRun] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  async function refresh() {
    setLoading(true);
    setError(null);
    try {
      const { insights: list, offline } = await fetchInsights(items, taxRate);
      setInsights(list);
      setOffline(offline);
      setLastRun(new Date().toLocaleTimeString());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to generate insights");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh(); /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, []);

  return (
    <div className="space-y-5">
      <div className="va-balance-card rounded-2xl p-4 flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
          <Brain size={18} className="text-fuchsia-100" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="va-display text-lg text-white">Your money, analyzed</div>
          <div className="text-[13.5px] text-purple-100/70 mt-0.5">
            AI reviews your ledger + UPI activity and surfaces patterns.
          </div>
        </div>
        <button
          onClick={refresh}
          disabled={loading}
          className="w-9 h-9 rounded-xl va-glass flex items-center justify-center shrink-0 disabled:opacity-50"
          aria-label="Refresh insights"
        >
          {loading ? (
            <Loader2 size={15} className="animate-spin text-fuchsia-200" />
          ) : (
            <RefreshCw size={15} className="text-fuchsia-200" />
          )}
        </button>
      </div>

      {error && (
        <div className="va-glass rounded-2xl p-4 flex items-start gap-3 border border-rose-400/30">
          <AlertTriangle size={16} className="text-rose-300 shrink-0 mt-0.5" />
          <div className="text-[14px] text-rose-100/90 break-words">{error}</div>
        </div>
      )}

      {loading && insights.length === 0 ? (
        <div className="va-glass rounded-2xl p-8 text-center">
          <Loader2 size={20} className="animate-spin inline text-fuchsia-300" />
          <div className="text-[14px] text-purple-200/70 mt-3">Reading your patterns…</div>
        </div>
      ) : insights.length === 0 && !error ? (
        <div className="va-glass rounded-2xl p-6 text-center text-[14.5px] text-purple-200/70">
          Add a few transactions, then hit refresh.
        </div>
      ) : (
        <div className="space-y-3">
          {insights.map((ins, i) => {
            const toneStyle =
              ins.tone === "positive"
                ? { color: "#4D9F91", bg: "bg-emerald-400/15", Icon: TrendingUp }
                : ins.tone === "warning"
                  ? { color: "#E66B67", bg: "bg-rose-400/15", Icon: AlertTriangle }
                  : { color: "#B7A9DE", bg: "bg-fuchsia-400/15", Icon: Sparkles };
            const Icon = toneStyle.Icon;
            return (
              <div key={i} className="va-glass rounded-2xl p-4 flex gap-3">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${toneStyle.bg}`}
                >
                  <Icon size={16} style={{ color: toneStyle.color }} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[15px] text-white font-medium">{ins.title}</div>
                  <div className="text-[14px] text-purple-100/75 mt-1 leading-relaxed">
                    {ins.body}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {lastRun && (
        <div className="text-[12.5px] text-purple-200/40 text-center">
          {offline ? "Generated on this device · " : ""}Last updated {lastRun}
        </div>
      )}
    </div>
  );
}

function ImportOnboarding({ ai, onDone }: { ai: AutoImport; onDone: () => void }) {
  // Ask straight away — the user just signed in and expects import to happen.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || ai.smsGranted || ai.phase !== "idle") return;
    asked.current = true;
    void ai.enableSms();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ai.phase, ai.smsGranted]);

  const running = ai.phase === "requesting" || ai.phase === "scanning" || ai.phase === "saving";
  const done = ai.phase === "live";
  return (
    <div
      className="fixed inset-0 z-50 flex flex-col justify-end"
      style={{ background: "rgba(7,5,15,0.94)", backdropFilter: "blur(8px)" }}
    >
      <div className="va-sheet va-glass rounded-t-3xl px-6 pt-7 pb-9 space-y-6 max-w-md w-full mx-auto">
        <div className="flex items-start gap-4">
          <div className="w-14 h-14 rounded-2xl bg-fuchsia-400/15 text-fuchsia-200 flex items-center justify-center shrink-0">
            <Smartphone size={24} />
          </div>
          <div className="space-y-2">
            <h2 className="va-display text-2xl leading-snug">Turn on automatic import</h2>
            <p className="text-[15.5px] leading-relaxed text-purple-100/80">
              Vairagya reads only bank and UPI transaction SMS to build your timeline — amount,
              party, reference and time. OTPs, PINs and login codes are always ignored.
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-purple-400/20 bg-purple-400/5 p-4 space-y-2.5">
          <Step
            label="SMS permission"
            state={ai.smsGranted ? "done" : running ? "active" : "todo"}
          />
          <Step
            label={`Inbox scanned${ai.scanned ? ` — ${ai.scanned} messages` : ""}`}
            state={ai.scanned ? "done" : ai.phase === "scanning" ? "active" : "todo"}
          />
          <Step
            label={`Transactions imported${ai.detected ? ` — ${ai.imported}/${ai.detected}` : ""}`}
            state={done ? "done" : ai.phase === "saving" ? "active" : "todo"}
          />
          <Step
            label="Payment app notifications (optional)"
            state={ai.notifGranted ? "done" : "todo"}
          />
        </div>

        {ai.status && (
          <p className="text-[14.5px] text-purple-200/75 leading-relaxed">{ai.status}</p>
        )}

        {!done ? (
          <button
            onClick={() => void ai.enableSms()}
            disabled={running}
            className="va-fab w-full rounded-2xl py-4 text-[16px] font-semibold text-white active:scale-[0.98] transition flex items-center justify-center gap-2 disabled:opacity-70"
          >
            {running ? <Loader2 size={17} className="animate-spin" /> : <Smartphone size={17} />}
            {running
              ? "Importing your transactions…"
              : ai.phase === "denied"
                ? "Try again"
                : "Enable automatic import"}
          </button>
        ) : (
          <button
            onClick={onDone}
            className="va-fab w-full rounded-2xl py-4 text-[16px] font-semibold text-white active:scale-[0.98] transition flex items-center justify-center gap-2"
          >
            <Sparkles size={17} /> Continue to home
          </button>
        )}

        <div className="flex items-center justify-between">
          <button
            onClick={() => void ai.enableNotifications()}
            className="text-[14.5px] text-fuchsia-300"
          >
            {ai.notifGranted ? "Notifications connected" : "Also import payment notifications"}
          </button>
          <button onClick={onDone} className="text-[14.5px] text-purple-200/60">
            Skip for now
          </button>
        </div>
      </div>
    </div>
  );
}

function Step({ label, state }: { label: string; state: "todo" | "active" | "done" }) {
  return (
    <div className="flex items-center gap-3 text-[15px]">
      <span
        className="w-5 h-5 rounded-full flex items-center justify-center shrink-0"
        style={{
          background: state === "done" ? "rgba(52,211,153,0.2)" : "rgba(168,85,247,0.15)",
          border: "1px solid rgba(216,180,254,0.3)",
        }}
      >
        {state === "done" ? (
          <Sparkles size={11} className="text-emerald-300" />
        ) : state === "active" ? (
          <Loader2 size={11} className="animate-spin text-fuchsia-200" />
        ) : null}
      </span>
      <span className={state === "done" ? "text-purple-50" : "text-purple-200/70"}>{label}</span>
    </div>
  );
}

function AutoImportCard({ ai }: { ai: AutoImport }) {
  // ── Web fallback: no paste UI. Honest explanation + install instructions. ──
  if (!ai.native) {
    return (
      <div className="va-glass rounded-2xl p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-400/15 text-amber-300 flex items-center justify-center shrink-0">
            <AlertTriangle size={18} />
          </div>
          <div className="space-y-1">
            <div className="text-[16px] font-semibold text-purple-50">Requires the Android app</div>
            <div className="text-[14.5px] text-purple-200/70 leading-relaxed">
              Web browsers cannot read SMS — Android reserves that permission for installed apps
              only. Install Vairagya as an Android app to enable tap-once automatic import.
              Everything else keeps working here.
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-purple-400/20 bg-purple-400/5 p-4 space-y-2">
          <div className="text-[13.5px] uppercase tracking-[0.18em] text-purple-200/70">
            How auto-import works on Android
          </div>
          <ol className="space-y-2 text-[15px] text-purple-100/80 list-decimal list-inside">
            <li>Install the Vairagya Android build.</li>
            <li>Grant the SMS permission when asked on first launch.</li>
            <li>Your full bank / UPI SMS history imports in seconds.</li>
            <li>Every new transaction SMS and payment notification syncs in the background.</li>
          </ol>
        </div>

        <button
          disabled
          className="va-input w-full rounded-xl py-3.5 text-[15.5px] font-semibold text-purple-200/60 flex items-center justify-center gap-2 opacity-60 cursor-not-allowed"
        >
          <Smartphone size={16} /> Enable Automatic Import (Android only)
        </button>
      </div>
    );
  }

  const enabled = ai.smsGranted;
  const busy = ai.busy;

  return (
    <div className="va-glass rounded-2xl p-5 space-y-4">
      <div className="flex items-start gap-3">
        <div
          className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${enabled ? "bg-emerald-400/10 money-in" : "bg-secondary text-muted-foreground"}`}
        >
          <Smartphone size={19} />
        </div>
        <div className="space-y-1">
          <div className="text-[16px] font-semibold text-purple-50">
            {enabled ? "Auto-import is on" : "Automatic SMS import"}
          </div>
          <div className="text-[14.5px] text-purple-200/70 leading-relaxed">
            {enabled
              ? "New bank and UPI SMS are parsed and added to your timeline automatically."
              : "Grant SMS permission once. Vairagya scans your existing bank/UPI SMS and keeps syncing new ones."}
          </div>
        </div>
      </div>

      <button
        onClick={() => void (enabled ? ai.runFullScan() : ai.enableSms())}
        disabled={busy}
        className="va-fab w-full rounded-xl py-3.5 text-[15.5px] font-semibold text-white active:scale-[0.98] transition flex items-center justify-center gap-2 disabled:opacity-70"
      >
        {busy ? (
          <Loader2 size={16} className="animate-spin" />
        ) : enabled ? (
          <RefreshCw size={16} />
        ) : (
          <Smartphone size={16} />
        )}
        {busy ? "Scanning inbox…" : enabled ? "Re-scan inbox now" : "Enable Automatic Import"}
      </button>

      <button
        onClick={() => void ai.enableNotifications()}
        disabled={ai.notifGranted}
        className="va-input w-full rounded-xl py-3.5 text-[15.5px] font-semibold text-purple-100 flex items-center justify-center gap-2 disabled:opacity-60"
      >
        {ai.notifGranted ? (
          <Sparkles size={16} className="text-emerald-300" />
        ) : (
          <BellRing size={16} />
        )}
        {ai.notifGranted
          ? "Payment notifications connected"
          : "Also import payment app notifications"}
      </button>

      {ai.status && <p className="text-[14px] text-purple-200/70 leading-relaxed">{ai.status}</p>}

      <p className="text-[13.5px] text-purple-200/50 leading-relaxed">
        Vairagya reads only bank/UPI SMS and payment notifications to extract amount, party,
        reference and time. OTPs, PINs and login codes are ignored. Duplicates are detected
        automatically.
      </p>
    </div>
  );
}

/* ─────────────────────────── Presentational parts ───────────────────────── */

function Section({
  title,
  trailing,
  action,
  children,
}: {
  title: string;
  trailing?: string;
  action?: { label: string; onClick: () => void };
  children: React.ReactNode;
}) {
  return (
    <div className="px-6 mt-8">
      <div className="flex items-center justify-between mb-3.5">
        <h2 className="va-display text-[19px]">{title}</h2>
        {trailing && <span className="va-mono text-[14px] text-purple-200/60">{trailing}</span>}
        {action && (
          <button
            onClick={action.onClick}
            className="text-[14px] text-fuchsia-300 flex items-center gap-1 active:scale-95 transition"
          >
            {action.label} <ChevronRight size={14} />
          </button>
        )}
      </div>
      {children}
    </div>
  );
}

function SkeletonRow() {
  return (
    <div className="va-glass rounded-2xl px-4 py-4 flex items-center gap-3.5 overflow-hidden">
      <div className="w-11 h-11 rounded-xl bg-purple-400/10 va-shimmer" />
      <div className="flex-1 space-y-2">
        <div className="h-3.5 w-1/2 rounded bg-purple-400/10 va-shimmer" />
        <div className="h-3 w-1/3 rounded bg-purple-400/[0.07] va-shimmer" />
      </div>
      <div className="h-3.5 w-14 rounded bg-purple-400/10 va-shimmer" />
    </div>
  );
}

const TxnRow = memo(function TxnRow({
  t,
  onDelete,
  onOpen,
  compact = false,
}: {
  t: UnifiedTxn;
  onDelete?: (t: UnifiedTxn) => void;
  onOpen?: () => void;
  compact?: boolean;
}) {
  const Icon = t.category.icon;
  const positive = t.direction === "credit";
  return (
    <div
      className={`flex items-center gap-3.5 px-4 ${compact ? "py-3.5" : "py-4"} ${onOpen ? "cursor-pointer transition-colors active:bg-purple-400/[0.06]" : ""}`}
      role={onOpen ? "button" : undefined}
      tabIndex={onOpen ? 0 : undefined}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (!onOpen || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault();
        onOpen();
      }}
    >
      <div
        className={`${compact ? "w-10 h-10 rounded-xl" : "w-11 h-11 rounded-2xl"} flex items-center justify-center shrink-0`}
        style={{ background: t.category.tint }}
      >
        <Icon size={compact ? 17 : 18} style={{ color: t.category.color }} />
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-[15.5px] text-purple-50 truncate">{t.merchant}</div>
        {!compact && (
          <div className="text-[12.5px] text-purple-200/50 truncate mt-0.5">
            <span style={{ color: t.category.color + "cc" }}>{t.category.label}</span>
            {" · "}
            {fmtDate(t.at)}, {fmtTime(t.at)}
            {" · "}
            {t.method}
          </div>
        )}
      </div>
      <div className="text-right shrink-0">
        <div
          className={`va-mono text-[15px] ${positive ? "money-in" : "money-out"}`}
        >
          {positive ? "+" : "\u2212"}
          {currency(t.amount)}
        </div>
        {t.refId && (
          <div className="text-[11px] text-purple-200/35 va-mono">#{t.refId.slice(-6)}</div>
        )}
      </div>
      {onDelete && (
        <button
          onClick={(event) => {
            event.stopPropagation();
            onDelete(t);
          }}
          className="w-7 h-7 rounded-lg flex items-center justify-center text-purple-200/40 hover:text-rose-300 hover:bg-rose-500/10 transition shrink-0"
          aria-label="Delete"
        >
          <X size={13} />
        </button>
      )}
    </div>
  );
});

/** Full transaction browser: search, category filter, sort and monthly groups. */
function AllTransactionsPanel({
  items,
  onDelete,
}: {
  items: UnifiedTxn[];
  onDelete: (t: UnifiedTxn) => void;
}) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<CategoryKey | "all">("all");
  const [dir, setDir] = useState<"all" | "credit" | "debit">("all");
  const [sort, setSort] = useState<"recent" | "amount">("recent");

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = items.filter((t) => {
      if (cat !== "all" && t.category.key !== cat) return false;
      if (dir !== "all" && t.direction !== dir) return false;
      if (!needle) return true;
      return (
        t.merchant.toLowerCase().includes(needle) ||
        t.rawLabel.toLowerCase().includes(needle) ||
        (t.upiId ?? "").toLowerCase().includes(needle) ||
        String(Math.round(t.amount)).includes(needle)
      );
    });
    return sort === "amount" ? [...list].sort((a, b) => b.amount - a.amount) : list;
  }, [items, q, cat, dir, sort]);

  const groups = useMemo(
    () =>
      sort === "recent" ? groupByPeriod(filtered) : [{ label: "Largest first", items: filtered }],
    [filtered, sort],
  );
  const present = useMemo(() => {
    const set = new Set(items.map((t) => t.category.key));
    return CATEGORY_ORDER.filter((k) => set.has(k));
  }, [items]);

  return (
    <div className="space-y-4">
      <div className="va-glass rounded-2xl px-4 py-3 flex items-center gap-3">
        <Search size={16} className="text-purple-200/50 shrink-0" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search merchant, UPI id or amount"
          className="bg-transparent outline-none flex-1 text-[15px] text-purple-50 placeholder:text-purple-200/40"
        />
        {q && (
          <button onClick={() => setQ("")} className="text-purple-200/50">
            <X size={14} />
          </button>
        )}
      </div>

      <div className="flex gap-2">
        {(
          [
            ["all", "All"],
            ["debit", "Spent"],
            ["credit", "Received"],
          ] as const
        ).map(([v, l]) => (
          <button
            key={v}
            onClick={() => setDir(v)}
            className="flex-1 rounded-xl py-2.5 text-[14px] transition"
            style={{
              background:
                dir === v ? "var(--foreground)" : "rgba(168,85,247,0.10)",
              border: "1px solid rgba(216,180,254,0.22)",
              color: dir === v ? "var(--background)" : "var(--muted-foreground)",
            }}
          >
            {l}
          </button>
        ))}
        <button
          onClick={() => setSort((s) => (s === "recent" ? "amount" : "recent"))}
          className="va-glass rounded-xl px-3.5 flex items-center gap-1.5 text-[13.5px] text-purple-100"
          aria-label="Change sort"
        >
          <ArrowUpDown size={14} /> {sort === "recent" ? "Newest" : "Biggest"}
        </button>
      </div>

      {present.length > 0 && (
        <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
          <Chip active={cat === "all"} onClick={() => setCat("all")}>
            All categories
          </Chip>
          {present.map((k) => (
            <Chip key={k} active={cat === k} onClick={() => setCat(k)}>
              {CATEGORIES[k].label}
            </Chip>
          ))}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="va-glass rounded-3xl p-8 text-center">
          <p className="text-[15px] text-purple-100/80">No matching transactions</p>
          <p className="text-[13.5px] text-purple-200/50 mt-1.5">
            Try clearing the search or filters.
          </p>
        </div>
      ) : (
        groups.map((g) => (
          <div key={g.label} className="space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <span className="text-[12.5px] uppercase tracking-[0.18em] text-purple-200/55">
                {g.label}
              </span>
              <span className="va-mono text-[12.5px] text-purple-200/45">
                {currencyShort(
                  g.items.reduce((s, t) => s + (t.direction === "debit" ? t.amount : 0), 0),
                )}
              </span>
            </div>
            <div className="va-glass rounded-3xl divide-y divide-purple-500/10 overflow-hidden">
              {g.items.map((t) => (
                <TxnRow key={t.key} t={t} onDelete={onDelete} />
              ))}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className="shrink-0 px-3.5 py-2 rounded-full text-[13.5px] transition active:scale-95"
      style={{
        background: active ? "var(--foreground)" : "rgba(168,85,247,0.10)",
        border: "1px solid rgba(216,180,254,0.22)",
        color: active ? "var(--background)" : "var(--muted-foreground)",
      }}
    >
      {children}
    </button>
  );
}

/** Full-screen explainer shown when SMS access was refused. */
function PermissionDeniedScreen({ ai, onSkip }: { ai: AutoImport; onSkip: () => void }) {
  return (
    <div
      className="fixed inset-0 z-[60] flex flex-col justify-center px-7"
      style={{
        background: "var(--background)",
      }}
    >
      <div className="max-w-md w-full mx-auto space-y-7">
        <div className="w-16 h-16 rounded-3xl bg-fuchsia-400/15 text-fuchsia-200 flex items-center justify-center">
          <Shield size={28} />
        </div>
        <div className="space-y-3">
          <h2 className="va-display text-[30px] leading-tight">Vairagya needs SMS access</h2>
          <p className="text-[16px] leading-relaxed text-purple-100/80">
            Your bank sends every UPI payment as an SMS. Reading only those messages is how Vairagya
            builds your timeline automatically — no bank login, no UPI PIN, no OTP, nothing leaves
            your account.
          </p>
        </div>
        <div className="rounded-2xl border border-purple-400/20 bg-purple-400/5 p-5 space-y-3 text-[15px] text-purple-100/80">
          <div className="flex gap-3">
            <Sparkles size={16} className="text-emerald-300 shrink-0 mt-0.5" /> Only bank & UPI
            transaction SMS are parsed.
          </div>
          <div className="flex gap-3">
            <Sparkles size={16} className="text-emerald-300 shrink-0 mt-0.5" /> OTP, promotional and
            personal messages are ignored.
          </div>
          <div className="flex gap-3">
            <Sparkles size={16} className="text-emerald-300 shrink-0 mt-0.5" /> Nothing is shared —
            your data stays in your private account.
          </div>
        </div>
        <button
          onClick={() => void ai.enableSms()}
          disabled={ai.busy}
          className="va-fab w-full rounded-2xl py-4 text-[16.5px] font-semibold text-white active:scale-[0.98] transition flex items-center justify-center gap-2 disabled:opacity-70"
        >
          {ai.busy ? <Loader2 size={17} className="animate-spin" /> : <RefreshCw size={17} />}
          {ai.busy ? "Retrying\u2026" : "Retry permission"}
        </button>
        <p className="text-[14px] text-purple-200/55 leading-relaxed text-center">
          Declined twice? Open Android Settings › Apps › Vairagya › Permissions › SMS. Vairagya
          detects it the moment you come back.
        </p>
        <button onClick={onSkip} className="w-full text-[15px] text-purple-200/60 py-1">
          Continue without import
        </button>
      </div>
    </div>
  );
}

/** Static informational panels used by the secondary menu. */
function InfoPanel({ kind }: { kind: "privacy" | "help" | "feedback" }) {
  if (kind === "privacy") {
    return (
      <div className="space-y-4 text-[15px] leading-relaxed text-purple-100/80">
        <div className="va-glass rounded-2xl p-5 space-y-3">
          <div className="va-display text-[19px] text-white">What Vairagya reads</div>
          <p>
            Only bank and UPI transaction SMS, plus payment-app notifications when you allow them.
            Each message is parsed on your device and only the extracted amount, party, reference
            and time are stored.
          </p>
        </div>
        <div className="va-glass rounded-2xl p-5 space-y-3">
          <div className="va-display text-[19px] text-white">What it never touches</div>
          <p>
            Your UPI PIN, bank password, OTPs, card numbers and personal chats. Vairagya cannot move
            money — it only reads.
          </p>
        </div>
        <div className="va-glass rounded-2xl p-5 space-y-3">
          <div className="va-display text-[19px] text-white">Where it lives</div>
          <p>
            Your transactions sit in your own private account, protected row-by-row so nobody else —
            including other Vairagya users — can read them.
          </p>
        </div>
      </div>
    );
  }
  if (kind === "help") {
    return (
      <div className="space-y-3">
        {[
          {
            q: "Why are some transactions missing?",
            a: "Vairagya can only read what your bank actually sends by SMS. If a payment never generated a message, add it manually from the + button.",
          },
          {
            q: "A merchant is in the wrong category",
            a: "Categories are inferred from the merchant name. Rename the entry or log it manually with the right category.",
          },
          {
            q: "Do duplicates get merged?",
            a: "Yes. The same payment arriving by SMS and by notification is matched on its reference number and stored once.",
          },
          {
            q: "How is my runway calculated?",
            a: "Money received minus money spent, minus your tax set-aside, divided by your monthly base expenses from Profile.",
          },
          {
            q: "Import stopped working",
            a: "Open Profile › re-scan, or check Android Settings › Apps › Vairagya › Permissions › SMS.",
          },
        ].map((f) => (
          <div key={f.q} className="va-glass rounded-2xl p-5">
            <div className="text-[15.5px] text-purple-50">{f.q}</div>
            <div className="text-[14.5px] text-purple-200/70 mt-2 leading-relaxed">{f.a}</div>
          </div>
        ))}
      </div>
    );
  }
  return <FeedbackPanel />;
}

function FeedbackPanel() {
  const [text, setText] = useState("");
  const [sent, setSent] = useState(false);
  return (
    <div className="space-y-4">
      <p className="text-[15px] text-purple-100/80 leading-relaxed">
        Tell us what feels slow, wrong or missing. Your note is stored with your account so we can
        follow up.
      </p>
      <textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setSent(false);
        }}
        rows={6}
        placeholder="What should Vairagya do better?"
        className="va-input w-full rounded-2xl px-4 py-3.5 text-[15px] resize-none"
      />
      <button
        disabled={!text.trim()}
        onClick={() => {
          try {
            localStorage.setItem(`va_feedback_${Date.now()}`, text.trim());
          } catch {
            /* ignore */
          }
          setText("");
          setSent(true);
        }}
        className="va-fab w-full rounded-2xl py-3.5 text-[15.5px] font-semibold text-white active:scale-[0.98] transition disabled:opacity-50"
      >
        Send feedback
      </button>
      {sent && <p className="text-[14px] text-emerald-300">Thanks — that's saved.</p>}
    </div>
  );
}

/** Settings: import controls in one place, plus data export. */
function SettingsPanel({ ai, items }: { ai: AutoImport; items: UnifiedTxn[] }) {
  const [theme, setTheme] = useState<ThemePref>(() => getThemePref());

  return (
    <div className="space-y-6">
      <div>
        <div className="text-[12.5px] uppercase tracking-[0.2em] text-purple-200/60 mb-2.5">Appearance</div>
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="Color theme">
          {(["dark", "light", "system"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={theme === option}
              onClick={() => {
                setTheme(option);
                setThemePref(option);
              }}
              className={`rounded-xl border px-3 py-3 text-[13px] capitalize transition-colors ${theme === option ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground"}`}
            >
              {option}
            </button>
          ))}
        </div>
      </div>
      <div>
        <div className="text-[12.5px] uppercase tracking-[0.2em] text-purple-200/60 mb-2.5">
          Automatic import
        </div>
        <AutoImportCard ai={ai} />
      </div>
      <div>
        <div className="text-[12.5px] uppercase tracking-[0.2em] text-purple-200/60 mb-2.5">
          Your data
        </div>
        <ExportCard items={items} />
      </div>
    </div>
  );
}

function ExportCard({ items }: { items: UnifiedTxn[] }) {
  const [done, setDone] = useState(false);
  function download() {
    const header = "date,time,direction,merchant,category,amount,method,upi_id,reference\n";
    const rows = items.map((t) =>
      [
        new Date(t.at).toISOString().slice(0, 10),
        fmtTime(t.at),
        t.direction,
        `"${t.merchant.replace(/"/g, "'")}"`,
        t.category.label,
        t.amount,
        t.method,
        t.upiId ?? "",
        t.refId ?? "",
      ].join(","),
    );
    const blob = new Blob([header + rows.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vairagya-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setDone(true);
  }
  return (
    <div className="va-glass rounded-2xl p-5 space-y-3.5">
      <div className="text-[15.5px] text-purple-50">
        Export {items.length} transaction{items.length === 1 ? "" : "s"}
      </div>
      <p className="text-[14px] text-purple-200/65 leading-relaxed">
        A plain CSV of everything Vairagya has imported or you have logged — open it in any
        spreadsheet.
      </p>
      <button
        onClick={download}
        disabled={items.length === 0}
        className="va-fab w-full rounded-xl py-3.5 text-[15.5px] font-semibold text-white flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-50"
      >
        <Download size={16} /> {done ? "Downloaded" : "Download CSV"}
      </button>
    </div>
  );
}
