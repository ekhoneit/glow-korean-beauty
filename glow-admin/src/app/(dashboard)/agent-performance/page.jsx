"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import {
  BarChart3,
  PhoneCall,
  Users,
  CheckCircle2,
  XCircle,
  TrendingUp,
  Clock,
  ChevronLeft,
  ChevronRight,
  ArrowLeft,
  UserCircle2,
  Loader2,
} from "lucide-react";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { apiClient } from "@/lib/apiClient";
import { bucketInfo, outcomeInfo, OUTCOMES } from "@/lib/followUp";
import ShipmentDateFilter, { initialShipmentRange } from "@/components/shared/ShipmentDateFilter";

const money = (n) => `৳${Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
const when = (d) =>
  d
    ? new Date(d).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: true })
    : "—";
const select =
  "px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white text-slate-700 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25 cursor-pointer";

function Kpi({ title, value, hint, icon: Icon, tone }) {
  return (
    <div className="bg-white rounded-lg border border-gray-200 p-4 shadow-2xs flex items-center justify-between">
      <div>
        <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">{title}</p>
        <h3 className={`text-2xl font-bold mt-1 ${tone.text}`}>{value}</h3>
        {hint && <p className="text-[11px] text-gray-500 font-medium mt-0.5">{hint}</p>}
      </div>
      <div className={`p-2.5 rounded-lg ${tone.bg}`}>
        <Icon className="w-5 h-5" />
      </div>
    </div>
  );
}

const TONES = {
  slate: { text: "text-gray-900", bg: "bg-slate-100 text-slate-600" },
  primary: { text: "text-gray-900", bg: "bg-blue-50 text-primary" },
  emerald: { text: "text-emerald-600", bg: "bg-emerald-50 text-emerald-600" },
  red: { text: "text-red-600", bg: "bg-red-50 text-red-600" },
  amber: { text: "text-amber-600", bg: "bg-amber-50 text-amber-600" },
};

// What became of the orders the agent confirmed
const DELIVERY = [
  { key: "delivered", label: "Delivered", cls: "bg-emerald-100 text-emerald-700 border border-emerald-200" },
  { key: "partial", label: "Partial Delivered", cls: "bg-lime-100 text-lime-700 border border-lime-200" },
  { key: "returned", label: "Returned", cls: "bg-red-100 text-red-700 border border-red-200" },
  { key: "cancelled", label: "Cancelled", cls: "bg-gray-100 text-gray-600 border border-gray-200" },
  { key: "inCourier", label: "With Courier", cls: "bg-sky-100 text-sky-700 border border-sky-200" },
  { key: "notShipped", label: "Not Shipped Yet", cls: "bg-amber-100 text-amber-800 border border-amber-200" },
];
const deliveryInfo = (key) => DELIVERY.find((d) => d.key === key) || DELIVERY[DELIVERY.length - 1];
const rateTone = (r) => (r == null ? "text-gray-400" : r >= 90 ? "text-emerald-600" : r >= 75 ? "text-lime-600" : r >= 50 ? "text-amber-600" : "text-red-600");

function SourceChips({ counts, size = "md" }) {
  const entries = Object.entries(counts || {}).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return <span className="text-gray-400">—</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {entries.map(([id, n]) => {
        const b = bucketInfo(id);
        return (
          <span
            key={id}
            className={`inline-flex items-center gap-1 rounded font-semibold ${b.badgeClass} ${size === "sm" ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-1 text-[11px]"}`}
          >
            {b.label}
            <span className="font-bold">{n}</span>
          </span>
        );
      })}
    </div>
  );
}

function AgentPerformance() {
  const [range, setRange] = useState(() => initialShipmentRange("this_month"));
  const [agentId, setAgentId] = useState("ALL");
  const [outcome, setOutcome] = useState("all");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const id = ++latest.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({
        start: range.start || "",
        end: range.end || "",
        agentId,
        outcome,
        page: String(page),
        limit: "20",
      });
      const res = await apiClient(`/api/follow-ups/performance?${params.toString()}`);
      if (id !== latest.current) return;
      setData(res);
    } catch (error) {
      if (id === latest.current) toast.error(error.message || "Could not load agent performance");
    } finally {
      if (id === latest.current) setLoading(false);
    }
  }, [range.start, range.end, agentId, outcome, page]);

  useEffect(() => {
    load();
  }, [load]);

  const scopeAll = data?.scope === "all";
  const totals = data?.totals || {};
  const agents = data?.agents || [];
  const activity = data?.activity || [];
  const pagination = data?.pagination || { page: 1, totalPages: 1, total: 0 };
  const selectedAgent = agentId === "ALL" ? null : agents.find((a) => a.agentId === agentId) || (data?.agentOptions || []).find((a) => a.agentId === agentId);

  const pickAgent = (id) => {
    setAgentId(id);
    setPage(1);
  };

  return (
    <div className="space-y-5 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-primary" />
            Agent Performance
          </h1>
          <p className="text-xs text-gray-500 mt-0.5">
            {scopeAll
              ? "Follow-up work of every agent: calls, confirmations by tab, cancellations and revenue"
              : "Your follow-up work: calls, confirmations by tab, cancellations and revenue"}
          </p>
        </div>
        <Link
          href="/follow-up"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 text-xs font-semibold shadow-2xs transition"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Follow-up
        </Link>
      </div>

      {/* Filters */}
      <div className="bg-white p-3.5 rounded-lg border border-gray-200 shadow-2xs flex flex-wrap items-center gap-2.5">
        <ShipmentDateFilter
          value={range}
          onChange={(r) => {
            setRange(r);
            setPage(1);
          }}
          accent="primary"
        />
        {scopeAll ? (
          <select value={agentId} onChange={(e) => pickAgent(e.target.value)} className={`${select} w-full sm:w-56`}>
            <option value="ALL">All Agents</option>
            {(data?.agentOptions || agents).map((a) => (
              <option key={a.agentId} value={a.agentId}>
                {a.agentName}
              </option>
            ))}
          </select>
        ) : (
          data && (
            <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700">
              <UserCircle2 className="w-4 h-4 text-primary" /> {agents[0]?.agentName || "My performance"}
            </span>
          )
        )}
        {loading && <Loader2 className="w-4 h-4 text-primary animate-spin ml-auto" />}
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        <Kpi title="Customers Handled" value={totals.tasks ?? 0} hint={`${totals.actions ?? 0} calls / actions logged`} icon={Users} tone={TONES.primary} />
        <Kpi title="Confirmed" value={totals.confirmed ?? 0} hint={`${totals.conversionRate ?? 0}% conversion`} icon={CheckCircle2} tone={TONES.emerald} />
        <Kpi title="Cancelled" value={totals.cancelled ?? 0} hint={`${totals.notInterested ?? 0} not interested`} icon={XCircle} tone={TONES.red} />
        <Kpi title="No Answer / Call Back" value={(totals.noAnswer ?? 0) + (totals.callBack ?? 0)} hint={`${totals.noAnswer ?? 0} no answer · ${totals.callBack ?? 0} call back`} icon={PhoneCall} tone={TONES.slate} />
        <Kpi title="Revenue Confirmed" value={money(totals.revenue)} hint="Orders confirmed via follow-up" icon={TrendingUp} tone={TONES.primary} />
        <Kpi title="Open Tasks Now" value={totals.openTasks ?? 0} hint={`${totals.overdueTasks ?? 0} overdue`} icon={Clock} tone={TONES.amber} />
      </div>

      {/* Where the confirmations came from */}
      <div className="bg-white rounded-lg border border-gray-200 shadow-2xs px-4 py-3">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-2">
          Confirmed orders by follow-up tab{selectedAgent ? ` · ${selectedAgent.agentName}` : ""}
        </p>
        <SourceChips counts={totals.confirmedBySource} />
      </div>

      {/* What happened to the confirmed orders */}
      <div className="bg-white rounded-lg border border-gray-200 shadow-2xs px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
            Delivery result of confirmed orders{selectedAgent ? ` · ${selectedAgent.agentName}` : ""}
          </p>
          <p className="text-xs text-gray-600">
            Delivery success{" "}
            <b className={rateTone(totals.delivery?.successRate)}>{totals.delivery?.successRate != null ? `${totals.delivery.successRate}%` : "—"}</b>
            <span className="text-gray-400"> · </span>
            Delivered value <b className="text-gray-900">{money(totals.delivery?.deliveredAmount)}</b>
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {DELIVERY.map((d) => (
            <span key={d.key} className={`inline-flex items-center gap-1.5 px-2 py-1 rounded text-[11px] font-semibold ${d.cls}`}>
              {d.label}
              <span className="font-bold">{totals.delivery?.[d.key] ?? 0}</span>
            </span>
          ))}
        </div>
      </div>

      {/* Per agent */}
      {scopeAll && (
        <div className="bg-white rounded-lg border border-gray-200 shadow-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-200 flex items-center justify-between">
            <h2 className="text-sm font-bold text-gray-900">Agents</h2>
            <span className="text-[11px] text-gray-500">Click an agent to see their activity</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1250px] text-left text-xs">
              <thead className="bg-gray-50 border-b border-gray-200 text-gray-600 font-semibold uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-4">Agent</th>
                  <th className="py-3 px-4 text-right">Customers</th>
                  <th className="py-3 px-4 text-right">Calls</th>
                  <th className="py-3 px-4 text-right">Confirmed</th>
                  <th className="py-3 px-4">Confirmed From</th>
                  <th className="py-3 px-4 text-right" title="Delivered / Partial / Returned">Delivered · Partial · Returned</th>
                  <th className="py-3 px-4 text-right">Delivery Success</th>
                  <th className="py-3 px-4 text-right">Cancelled</th>
                  <th className="py-3 px-4 text-right">Not Interested</th>
                  <th className="py-3 px-4 text-right">No Answer</th>
                  <th className="py-3 px-4 text-right">Conversion</th>
                  <th className="py-3 px-4 text-right">Revenue</th>
                  <th className="py-3 px-4 text-right">Open (Overdue)</th>
                  <th className="py-3 px-4">Last Activity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {agents.length === 0 ? (
                  <tr>
                    <td colSpan={14} className="py-10 text-center text-gray-400">
                      {loading ? "Loading…" : "No agent activity in this period"}
                    </td>
                  </tr>
                ) : (
                  agents.map((a) => {
                    const active = a.agentId === agentId;
                    return (
                      <tr
                        key={a.agentId}
                        onClick={() => pickAgent(active ? "ALL" : a.agentId)}
                        className={`cursor-pointer transition ${active ? "bg-primary/5" : "hover:bg-gray-50"}`}
                      >
                        <td className="py-3 px-4 font-semibold text-gray-900 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            <UserCircle2 className={`w-4 h-4 ${active ? "text-primary" : "text-gray-400"}`} />
                            {a.agentName}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-semibold text-gray-800">{a.tasks}</td>
                        <td className="py-3 px-4 text-right text-gray-700">{a.actions}</td>
                        <td className="py-3 px-4 text-right font-bold text-emerald-600">{a.confirmed}</td>
                        <td className="py-3 px-4"><SourceChips counts={a.confirmedBySource} size="sm" /></td>
                        <td className="py-3 px-4 text-right whitespace-nowrap tabular-nums" title={`${a.delivery?.inCourier || 0} with courier · ${a.delivery?.notShipped || 0} not shipped · ${a.delivery?.cancelled || 0} cancelled`}>
                          <span className="font-bold text-emerald-600">{a.delivery?.delivered ?? 0}</span>
                          <span className="text-gray-300"> · </span>
                          <span className="font-semibold text-lime-600">{a.delivery?.partial ?? 0}</span>
                          <span className="text-gray-300"> · </span>
                          <span className="font-semibold text-red-600">{a.delivery?.returned ?? 0}</span>
                        </td>
                        <td className={`py-3 px-4 text-right font-semibold ${rateTone(a.delivery?.successRate)}`}>
                          {a.delivery?.successRate != null ? `${a.delivery.successRate}%` : "—"}
                        </td>
                        <td className="py-3 px-4 text-right font-semibold text-red-600">{a.cancelled}</td>
                        <td className="py-3 px-4 text-right text-gray-700">{a.notInterested}</td>
                        <td className="py-3 px-4 text-right text-gray-700">{a.noAnswer}</td>
                        <td className="py-3 px-4 text-right font-semibold text-gray-900">{a.conversionRate}%</td>
                        <td className="py-3 px-4 text-right font-semibold text-gray-900 whitespace-nowrap">{money(a.revenue)}</td>
                        <td className="py-3 px-4 text-right text-gray-700 whitespace-nowrap">
                          {a.openTasks}
                          {a.overdueTasks > 0 && <span className="text-red-600 font-semibold"> ({a.overdueTasks})</span>}
                        </td>
                        <td className="py-3 px-4 text-gray-500 whitespace-nowrap">{when(a.lastActivityAt)}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Activity: exactly what was done */}
      <div className="bg-white rounded-lg border border-gray-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-200 flex flex-col md:flex-row md:items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-gray-900">
            Activity{selectedAgent ? ` · ${selectedAgent.agentName}` : scopeAll ? " · All Agents" : ""}
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {OUTCOMES.map((o) => (
              <button
                key={o.id}
                onClick={() => {
                  setOutcome(o.id);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                  outcome === o.id ? "bg-primary text-white shadow-2xs" : "text-gray-600 bg-gray-50 hover:bg-gray-100 hover:text-gray-900"
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1000px] text-left text-xs">
            <thead className="bg-gray-50 border-b border-gray-200 text-gray-600 font-semibold uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4">Date &amp; Time</th>
                {scopeAll && <th className="py-3 px-4">Agent</th>}
                <th className="py-3 px-4">Customer</th>
                <th className="py-3 px-4">Order #</th>
                <th className="py-3 px-4">From Tab</th>
                <th className="py-3 px-4">Result</th>
                <th className="py-3 px-4 text-right">Amount</th>
                <th className="py-3 px-4">Note</th>
              </tr>
            </thead>
            {activity.length === 0 ? (
              <tbody>
                <tr>
                  <td colSpan={scopeAll ? 8 : 7} className="py-10 text-center text-gray-400">
                    {loading ? "Loading…" : "No activity in this period"}
                  </td>
                </tr>
              </tbody>
            ) : (
              // one block per order per agent: order details once, every action on its own line
              activity.map((a) => {
                const src = bucketInfo(a.source);
                const entries = a.entries || [];
                const span = entries.length || 1;
                const shared = "py-3 px-4 align-top";
                return (
                  <tbody key={a.id} className="border-t border-gray-200 hover:bg-gray-50/70">
                    {entries.map((e, i) => {
                      const out = outcomeInfo(e.outcome);
                      const line = `px-4 align-top ${i === 0 ? "pt-3" : "pt-2 border-t border-dashed border-gray-100"} ${i === span - 1 ? "pb-3" : "pb-2"}`;
                      return (
                        <tr key={e.id}>
                          {i === 0 && (
                            <>
                              <td rowSpan={span} className={`${shared} text-gray-600 whitespace-nowrap`}>{when(a.createdAt)}</td>
                              {scopeAll && <td rowSpan={span} className={`${shared} font-semibold text-gray-800 whitespace-nowrap`}>{a.agentName}</td>}
                              <td rowSpan={span} className={shared}>
                                <p className="font-semibold text-gray-900">{a.task?.customerName || "—"}</p>
                                <p className="text-gray-500 font-mono text-[11px]">{a.task?.customerPhone || ""}</p>
                              </td>
                              <td rowSpan={span} className={`${shared} font-mono text-gray-700 whitespace-nowrap`}>{a.task?.orderNumber || "—"}</td>
                              <td rowSpan={span} className={shared}>
                                <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap ${src.badgeClass}`}>{src.label}</span>
                              </td>
                            </>
                          )}
                          <td className={line}>
                            <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap ${out.badgeClass}`}>{e.disposition}</span>
                            {e.delivery && (
                              <span
                                className={`ml-1 inline-block px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap ${deliveryInfo(e.delivery.key).cls}`}
                                title={`Order: ${e.delivery.orderStatus || "—"}${e.delivery.courierStatus ? ` · Courier: ${e.delivery.courierStatus}` : ""}`}
                              >
                                → {deliveryInfo(e.delivery.key).label}
                              </span>
                            )}
                            <p className="text-[10px] text-gray-400 mt-0.5 whitespace-nowrap">{when(e.createdAt)}</p>
                          </td>
                          <td className={`${line} text-right font-semibold text-gray-900 whitespace-nowrap`}>
                            {e.amount != null ? `${e.outcome === "confirmed" ? "" : "+"}${money(e.amount)}` : "—"}
                          </td>
                          <td className={`${line} text-gray-600 max-w-[320px]`}>
                            <p className="line-clamp-2" title={e.note || ""}>{e.note || "—"}</p>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                );
              })
            )}
          </table>
        </div>
        {pagination.totalPages > 1 && (
          <div className="px-4 py-3 border-t border-gray-200 flex items-center justify-between text-xs text-gray-600">
            <span>
              Page {pagination.page} of {pagination.totalPages} · {pagination.total} orders
            </span>
            <div className="flex gap-1.5">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                className="p-1.5 rounded border border-gray-300 hover:bg-gray-50 disabled:opacity-40 cursor-pointer disabled:cursor-default"
                aria-label="Previous page"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                disabled={page >= pagination.totalPages}
                className="p-1.5 rounded border border-gray-300 hover:bg-gray-50 disabled:opacity-40 cursor-pointer disabled:cursor-default"
                aria-label="Next page"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function AgentPerformancePage() {
  return (
    <ProtectedRoute requiredPermission={["follow_up.performance_own", "follow_up.performance_all"]}>
      <AgentPerformance />
    </ProtectedRoute>
  );
}
