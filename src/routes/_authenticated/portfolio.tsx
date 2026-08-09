import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  listInvestments,
  listVehicleOrders,
  savePortfolioSnapshot,
  isActive,
  deriveVehicleOrderStatus,
  type PendingTransaction,
  type VehicleOrder,
} from "@/lib/db";
import { supabase } from "@/integrations/supabase/client";
import { signOut, useSession } from "@/lib/auth";
import {
  useFeedStatus,
  useMarketSnapshot,
  useMarketSentiment,
  usePortfolioSeries,
  usePortfolioValuation,
  useTickDirection,
} from "@/hooks/useMarketData";
import { assetBySlug } from "@/lib/market";
import { buildPosition, type PortfolioValuation } from "@/lib/portfolio";
import { LiveNumber, tickColor, tickTint } from "@/components/LiveNumber";
import { getEntity } from "@/lib/data";
import { MarketChartModal } from "@/components/MarketChartModal";
import { GrokAssistant } from "@/components/GrokAssistant";
import type { GrokContext } from "@/routes/api/grok";
import { AlertCircle, CheckCircle2, Clock, LineChart, LogOut, TrendingDown, TrendingUp, Truck } from "lucide-react";

export const Route = createFileRoute("/_authenticated/portfolio")({
  head: () => ({
    meta: [
      { title: "My Portfolio · Omni-Musk" },
      { name: "description", content: "Track your Omni-Musk allocations, live market valuation, and active vehicle orders." },
    ],
  }),
  component: PortfolioPage,
});

function currency(n: number) {
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}
function currency2(n: number) {
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
}
function signedPct(n: number) {
  return `${n >= 0 ? "+" : "-"}${Math.abs(n).toFixed(2)}%`;
}
/** Signed currency with an explicit ASCII minus for losses: -$83.68 */
function signedCurrency(n: number) {
  return `${n >= 0 ? "+" : "-"}${currency2(Math.abs(n))}`;
}

function useCountdown(target: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const ms = Math.max(target - now, 0);
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  return { ms, label: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` };
}

function PortfolioPage() {
  const navigate = useNavigate();
  const { session } = useSession();
  const [txs, setTxs] = useState<PendingTransaction[]>([]);
  const [orders, setOrders] = useState<VehicleOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"investments" | "vehicles">("investments");
  const [openChart, setOpenChart] = useState<PendingTransaction | null>(null);

  const userId = session?.userId;

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;

    const load = async () => {
      try {
        const [t, o] = await Promise.all([listInvestments(userId), listVehicleOrders(userId)]);
        if (cancelled) return;
        setTxs(t);
        setOrders(o);
      } catch (e) {
        console.error(e);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();

    // Realtime: holdings added or verified elsewhere show up without a refresh.
    const channel = supabase
      .channel(`portfolio-${userId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "investments", filter: `user_id=eq.${userId}` },
        () => void load(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "vehicle_orders", filter: `user_id=eq.${userId}` },
        () => void load(),
      )
      .subscribe();

    return () => {
      cancelled = true;
      void supabase.removeChannel(channel);
    };
  }, [userId]);

  // Live snapshot fed into the AI assistant's system prompt on every message.
  const valuation = usePortfolioValuation(txs);
  const grokContext: GrokContext = useMemo(
    () => ({
      firstName: session?.fullName.split(" ")[0],
      totalPortfolioValue: valuation.totalBalance,
      totalInvested: valuation.totalInvested,
      totalReturns: valuation.totalReturns,
      returnPercentage: valuation.returnPercentage,
      holdings: valuation.positions.map((p) => ({
        name: getEntity(p.tx.entitySlug)?.name ?? p.tx.entitySlug,
        symbol: assetBySlug(p.tx.entitySlug)?.realSymbol,
        invested: p.tx.amount,
        currentValue: p.currentValue,
        pnl: p.unrealizedGainLoss,
        returnPct: p.returnPercentage,
        pending: p.pending,
      })),
    }),
    [session?.fullName, valuation],
  );

  if (!session || loading) {
    return <div className="mx-auto max-w-xl px-6 py-32 text-center text-white/70">Loading…</div>;
  }


  const handleSignOut = async () => {
    await signOut();
    navigate({ to: "/auth" });
  };

  const chartEntity = openChart ? getEntity(openChart.entitySlug) : null;

  return (
    <div className="relative min-h-screen bg-[#05060a] text-white">
      {/* Ambient neon backdrop */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-70"
        style={{
          backgroundImage:
            "radial-gradient(circle at 15% 10%, rgba(59,130,246,0.18), transparent 45%), radial-gradient(circle at 85% 15%, rgba(236,72,153,0.14), transparent 45%), radial-gradient(circle at 50% 100%, rgba(34,197,94,0.10), transparent 45%)",
        }}
      />
      <div className="relative mx-auto max-w-[1400px] px-6 py-12 lg:px-12 lg:py-16">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="text-xs font-semibold uppercase tracking-[0.3em] text-white/50">My Portfolio</div>
            <h1 className="mt-2 text-4xl md:text-5xl">Welcome, {session.fullName.split(" ")[0]}.</h1>
            <p className="mt-2 text-sm text-white/60">{session.email}</p>
          </div>
          <button
            onClick={handleSignOut}
            className="inline-flex items-center gap-2 self-start rounded-full border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold uppercase tracking-widest text-white/80 backdrop-blur hover:bg-white/10 sm:self-auto"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </button>
        </div>

        <LiveDashboard userId={session.userId} txs={txs} orders={orders} />

        <div className="mt-12 inline-flex rounded-full border border-white/10 bg-white/5 p-1 backdrop-blur">
          <TabBtn active={tab === "investments"} onClick={() => setTab("investments")}>Market Allocations</TabBtn>
          <TabBtn active={tab === "vehicles"} onClick={() => setTab("vehicles")}>Vehicle Orders</TabBtn>
        </div>

        {tab === "investments" && (
          <div className="mt-6 grid gap-4">
            {txs.length === 0 ? (
              <EmptyCard
                title="No positions yet."
                subtitle="Select an investment tier and click Verify Payment to open your first allocation."
              />
            ) : (
              txs.map((t) => (
                <InvestmentCard key={t.id} tx={t} onOpenChart={() => setOpenChart(t)} />
              ))
            )}
          </div>
        )}

        {tab === "vehicles" && (
          <div className="mt-6 grid gap-4">
            {orders.length === 0 ? (
              <EmptyCard
                title="No vehicle orders yet."
                subtitle="Configure a vehicle and submit a payment receipt to start tracking here."
              />
            ) : (
              orders.map((o) => <VehicleOrderCard key={o.id} order={o} />)
            )}
          </div>
        )}
      </div>

      {openChart && chartEntity && (
        <MarketChartModal
          entity={chartEntity}
          entryPrice={openChart.entryPrice}
          onClose={() => setOpenChart(null)}
        />
      )}

      <GrokAssistant context={grokContext} />
    </div>
  );
}

/** Live metrics + performance chart, recomputed on every market tick. */
function LiveDashboard({
  userId,
  txs,
  orders,
}: {
  userId: string;
  txs: PendingTransaction[];
  orders: VehicleOrder[];
}) {
  const valuation = usePortfolioValuation(txs);
  const { regime, event } = useMarketSentiment();
  const feed = useFeedStatus();
  const series = usePortfolioSeries(valuation.totalBalance, txs);
  const pending = txs.filter((t) => !isActive(t));
  const up = valuation.totalReturns >= 0;

  usePersistPortfolio(userId, valuation);

  return (
    <>
      <div className="mt-8 flex flex-wrap items-center gap-3 text-xs">
        <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 font-semibold uppercase tracking-[0.2em] text-white/70 backdrop-blur">
          <span
            className="animate-pulse-dot h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: regime === "bearish" ? tickColor(false) : tickColor(true) }}
          />
          Live market · {regime}
        </span>
        {event && (
          <span
            className="rounded-full px-3 py-1.5 font-semibold"
            style={{
              backgroundColor: tickTint(regime !== "bearish"),
              color: tickColor(regime !== "bearish"),
            }}
          >
            {event.label}
          </span>
        )}
        <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 font-medium text-white/50 backdrop-blur">
          {feed.state === "live"
            ? `Real quotes (TSLA, PYPL) synced ${feed.lastUpdated ? new Date(feed.lastUpdated).toLocaleTimeString() : ""}${feed.error ? " · retrying" : ""}`
            : feed.state === "error"
              ? feed.error === "rate-limited"
                ? "Market feed rate-limited · retrying shortly"
                : "Market feed unavailable · showing last known prices"
              : "Connecting to live market feed…"}
        </span>
      </div>


      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <GlassMetric
          label="Total Balance"
          value={<LiveNumber value={valuation.totalBalance} format={currency2} />}
        >
          {valuation.totalInvested > 0 && (
            <span
              className="mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold"
              style={{ backgroundColor: tickTint(up), color: tickColor(up) }}
            >
              {up ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
              {signedPct(valuation.returnPercentage)}
            </span>
          )}
        </GlassMetric>
        <GlassMetric
          label="Total Returns"
          value={
            <span style={{ color: tickColor(up) }}>
              <LiveNumber value={valuation.totalReturns} format={signedCurrency} />
            </span>
          }
          hint="Unrealized P/L"
        />
        <GlassMetric label="Total Invested" value={currency(valuation.totalInvested)} hint="Cost basis" />
        <GlassMetric
          label="Positions"
          value={String(valuation.positions.length)}
          hint={`${pending.length} pending · ${orders.length} vehicle orders`}
        />
      </div>

      <PortfolioPerformanceChart series={series} up={up} />
    </>
  );
}

/**
 * Persists the live balance to the `portfolios` table. Throttled to one write
 * every 20s and upserted on user_id so ticks refresh a single row.
 */
function usePersistPortfolio(userId: string, valuation: PortfolioValuation) {
  const latest = useRef(valuation);
  latest.current = valuation;

  useEffect(() => {
    const write = () => {
      const v = latest.current;
      if (v.positions.length === 0) return;
      void savePortfolioSnapshot({
        userId,
        totalBalance: v.totalBalance,
        totalInvested: v.totalInvested,
        totalReturns: v.totalReturns,
        returnPercentage: v.returnPercentage,
      });
    };
    write();
    const t = setInterval(write, 20_000);
    return () => clearInterval(t);
  }, [userId]);
}

function PortfolioPerformanceChart({ series, up }: { series: { t: number; v: number }[]; up: boolean }) {
  const color = tickColor(up);
  const data = useMemo(
    () =>
      series.map((p) => ({
        t: p.t,
        v: +p.v.toFixed(2),
        label: new Date(p.t).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
      })),
    [series],
  );

  if (data.length < 2) {
    return (
      <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] px-6 py-12 text-center text-xs text-white/50 backdrop-blur-xl">
        Tracking your portfolio value — the performance curve appears as prices tick.
      </div>
    );
  }

  const values = data.map((d) => d.v);
  const min = Math.min(...values);
  const max = Math.max(...values);
  // Pad by ~1% of the range so micro price moves still visibly shift the line.
  const pad = Math.max((max - min) * 0.15, max * 0.01, 0.01);

  return (
    <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] p-6 backdrop-blur-xl">
      <div className="flex items-baseline justify-between">
        <div className="text-[10px] font-semibold uppercase tracking-[0.25em] text-white/50">
          Portfolio Performance · Live
        </div>
        <div className="text-xs text-white/40">{data.length} ticks</div>
      </div>
      <div className="mt-4 h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
            <defs>
              <linearGradient id="portfolioFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity={0.45} />
                <stop offset="100%" stopColor={color} stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis dataKey="label" tick={{ fill: "rgba(255,255,255,0.35)", fontSize: 10 }} tickLine={false} axisLine={false} minTickGap={40} />
            <YAxis
              domain={[min - pad, max + pad]}
              tick={{ fill: "rgba(255,255,255,0.35)", fontSize: 10 }}
              tickLine={false}
              axisLine={false}
              width={70}
              tickFormatter={(v: number) => currency(v)}
            />
            <Tooltip
              contentStyle={{
                background: "rgba(10,12,18,0.92)",
                border: "1px solid rgba(255,255,255,0.12)",
                borderRadius: 12,
                fontSize: 12,
              }}
              labelStyle={{ color: "rgba(255,255,255,0.5)" }}
              formatter={(v: number) => [currency2(v), "Balance"]}
            />
            <Area
              type="monotone"
              dataKey="v"
              stroke={color}
              strokeWidth={2}
              fill="url(#portfolioFill)"
              isAnimationActive={true}
              animationDuration={400}
              animationEasing="linear"
              dot={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function TabBtn({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-full px-5 py-2 text-xs font-semibold uppercase tracking-widest transition-colors ${
        active ? "bg-white text-black" : "text-white/60 hover:text-white"
      }`}
    >
      {children}
    </button>
  );
}

function GlassMetric({
  label,
  value,
  hint,
  children,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-6 backdrop-blur-xl">
      <div className="text-[10px] font-semibold uppercase tracking-[0.25em] text-white/50">{label}</div>
      <div className="mt-3 text-3xl font-medium">{value}</div>
      <div className="mt-1 flex items-center gap-2 text-xs text-white/50">
        {hint}
        {children}
      </div>
    </div>
  );
}

function EmptyCard({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-6 py-20 text-center backdrop-blur">
      <p className="text-sm text-white/70">{title}</p>
      <p className="mt-1 text-xs text-white/50">{subtitle}</p>
    </div>
  );
}

function InvestmentCard({ tx, onOpenChart }: { tx: PendingTransaction; onOpenChart: () => void }) {
  const active = isActive(tx);
  const { label } = useCountdown(tx.activationTime);
  const dir = useTickDirection(tx.entitySlug);
  const snap = useMarketSnapshot(tx.entitySlug);
  const asset = assetBySlug(tx.entitySlug);
  const accent = asset?.color ?? "#3b82f6";

  const pos = buildPosition(tx);
  const up = pos.unrealizedGainLoss >= 0;

  const dayChange = snap ? snap.current - snap.open24h : 0;
  const dayPct = snap && snap.open24h ? (dayChange / snap.open24h) * 100 : 0;
  const dayUp = dayChange >= 0;

  return (
    <button
      onClick={active ? onOpenChart : undefined}
      disabled={!active}
      className={`group relative w-full overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-left backdrop-blur-xl transition-all duration-500 hover:border-white/20 hover:bg-white/[0.06] disabled:cursor-not-allowed ${
        active ? "" : "opacity-50 grayscale hover:border-white/10 hover:bg-white/[0.03]"
      }`}
      style={{
        boxShadow: active
          ? `inset 0 0 0 1px ${dir !== 0 ? `${tickColor(dir === 1)}55` : `${accent}22`}`
          : undefined,
      }}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full opacity-30 blur-3xl"
        style={{ backgroundColor: accent }}
      />

      <div className="relative flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-4">
          <div
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-lg font-semibold text-white"
            style={{ backgroundColor: accent }}
          >
            {tx.entityName.slice(0, 2).toUpperCase()}
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.3em] text-white/50">
              {asset?.symbol ?? "—"} · {tx.tier}
            </div>
            <h3 className="mt-1 flex flex-wrap items-center gap-2 text-xl font-medium">
              {tx.entityName}
              {!active && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.2em] text-amber-200">
                  <Clock className="h-3 w-3" /> Pending Settlement
                </span>
              )}
            </h3>
            <p className="text-xs text-white/50">
              {pos.sharesOwned > 0 ? `${pos.sharesOwned.toFixed(4)} shares · ` : ""}
              Avg buy {pos.averageBuyPrice ? `$${pos.averageBuyPrice.toFixed(2)}` : "—"} · Cost {currency(tx.amount)}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-6 md:flex md:items-center md:gap-10">
          <div className="md:text-right">
            <div className="text-[10px] font-semibold uppercase tracking-[0.25em] text-white/50">Live Price</div>
            <div className="mt-1 text-lg font-medium">
              <LiveNumber value={pos.currentPrice} format={(n) => `$${n.toFixed(2)}`} />
            </div>
            {snap && (
              <div className="text-xs font-semibold" style={{ color: tickColor(dayUp) }}>
                {signedPct(dayPct)} 24h
              </div>
            )}
          </div>
          <div className="md:text-right">
            <div className="text-[10px] font-semibold uppercase tracking-[0.25em] text-white/50">Current Value</div>
            <div className="mt-1 text-lg font-medium">
              {active ? (
                <LiveNumber value={pos.currentValue} format={currency2} />
              ) : (
                <span className="tabular-nums">{currency2(pos.currentValue)}</span>
              )}
            </div>
            <div
              className="inline-flex items-center gap-1 text-xs font-semibold"
              style={{ color: active ? tickColor(up) : "rgba(255,255,255,0.5)" }}
            >
              {active ? (
                <>
                  {up ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                  {signedPct(pos.returnPercentage)} · {signedCurrency(pos.unrealizedGainLoss)}
                </>
              ) : (
                <>0.00% · $0.00</>
              )}
            </div>
          </div>

          <div className="col-span-2 md:col-auto md:text-right">
            {active ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-white">
                <LineChart className="h-3.5 w-3.5" /> View chart
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-amber-300">
                <Clock className="h-3.5 w-3.5" /> Pending · {label}
              </span>
            )}
          </div>
        </div>
      </div>
    </button>
  );
}

function VehicleOrderCard({ order }: { order: VehicleOrder }) {
  const navigate = useNavigate();
  const status = deriveVehicleOrderStatus(order);
  const { label } = useCountdown(order.verificationTime);
  const submitted = new Date(order.createdAt).toLocaleString("en-US", {
    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  });

  const goToCheckout = () =>
    navigate({
      to: "/checkout",
      search: {
        slug: order.slug,
        color: order.colorIndex,
        wheel: order.wheelIndex,
        interior: order.interiorIndex,
        down: order.down,
        term: order.term,
        apr: order.apr,
        orderId: order.id,
      },
    });

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 backdrop-blur-xl md:p-8">
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/10">
            <Truck className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.3em] text-white/50">
              Vehicle Order · {submitted}
            </div>
            <h3 className="mt-1 text-xl font-medium">{order.vehicleName}</h3>
            <p className="text-sm text-white/60">
              {order.colorName} · Down {currency(order.down)} · Total {currency(order.total)}
            </p>
          </div>
        </div>

        <div className="flex flex-col items-start gap-3 md:items-end">
          {status === "verifying" && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-amber-300">
              <Clock className="h-3.5 w-3.5" /> Verifying Payment · {label}
            </span>
          )}
          {status === "action_required" && (
            <>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/15 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-red-300">
                <AlertCircle className="h-3.5 w-3.5" /> Action Required: Enter Delivery Details
              </span>
              <button
                onClick={goToCheckout}
                className="rounded-full bg-white px-4 py-2 text-xs font-semibold uppercase tracking-widest text-black"
              >
                Enter Delivery Details
              </button>
            </>
          )}
          {status === "processing_delivery" && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" /> Processing for Delivery
            </span>
          )}
        </div>
      </div>

      {order.delivery && (
        <div className="mt-6 rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm">
          <div className="text-[10px] font-semibold uppercase tracking-[0.3em] text-white/50">Delivery to</div>
          <div className="mt-1 font-medium">{order.delivery.fullName}</div>
          <div className="text-white/60">
            {order.delivery.street}, {order.delivery.city}, {order.delivery.state} {order.delivery.zip} · {order.delivery.phone}
          </div>
        </div>
      )}
    </div>
  );
}
