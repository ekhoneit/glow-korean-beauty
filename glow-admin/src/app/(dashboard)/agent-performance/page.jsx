"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ServerPagination, DEFAULT_PAGE_SIZE } from "@/components/shared/pagination";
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
  Timer,
  Hourglass,
  Activity,
  Trophy,
  UserCog,
  Search,
} from "lucide-react";
import { Modal } from "@/components/inventory/InventoryUI";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { apiClient } from "@/lib/apiClient";
import { bucketInfo, outcomeInfo, OUTCOMES } from "@/lib/followUp";
import ShipmentDateFilter, { initialShipmentRange } from "@/components/shared/ShipmentDateFilter";

const money = (n) => `৳${Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
const when = (d) =>
  d
    ? new Date(d).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: true })
    : "—";
// seconds -> "45s", "4m 20s", "1h 05m", "2d 3h"
const dur = (s) => {
  if (s == null) return "—";
  const n = Math.max(0, Math.round(s));
  if (n < 60) return `${n}s`;
  if (n < 3600) return `${Math.floor(n / 60)}m ${String(n % 60).padStart(2, "0")}s`;
  if (n < 86400) return `${Math.floor(n / 3600)}h ${String(Math.floor((n % 3600) / 60)).padStart(2, "0")}m`;
  return `${Math.floor(n / 86400)}d ${Math.floor((n % 86400) / 3600)}h`;
};
// minutes -> "5h 20m"
const mins = (m) => {
  const n = Math.max(0, Math.round(m || 0));
  return n < 60 ? `${n}m` : `${Math.floor(n / 60)}h ${String(n % 60).padStart(2, "0")}m`;
};
const timeOf = (d) => (d ? new Date(d).toLocaleTimeString("en-GB", { timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit", hour12: true }) : "—");

// best agent for each measure (ties go to the one listed first); null when nobody has the number
function topBy(agents, value, { lowest = false } = {}) {
  let best = null;
  for (const a of agents) {
    const v = value(a);
    if (v == null || (!lowest && v <= 0)) continue;
    if (!best || (lowest ? v < best.v : v > best.v)) best = { a, v };
  }
  return best;
}

function TopCard({ title, best, show, icon: Icon, tone }) {
  return (
    <div className="bg-white rounded-lg border border-gray-200 p-4 shadow-2xs">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">{title}</p>
        <span className={`p-1.5 rounded-md ${tone}`}><Icon className="w-4 h-4" /></span>
      </div>
      {best ? (
        <>
          <p className="text-sm font-bold text-gray-900 mt-2 truncate flex items-center gap-1.5">
            <Trophy className="w-3.5 h-3.5 text-amber-500 shrink-0" /> {best.a.agentName}
          </p>
          <p className="text-xs text-gray-600 mt-0.5">{show(best)}</p>
        </>
      ) : (
        <p className="text-xs text-gray-400 mt-2">No data in this period</p>
      )}
    </div>
  );
}

// admin picks which staff are counted as agents on this page
function ChooseAgents({ open, onClose, onSaved }) {
  const [users, setUsers] = useState([]);
  const [picked, setPicked] = useState(new Set());
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setBusy(true);
    apiClient("/api/follow-ups/performance/agents")
      .then((r) => {
        setUsers(r.users || []);
        setPicked(new Set(r.picked || []));
      })
      .catch((e) => toast.error(e.message || "Could not load staff"))
      .finally(() => setBusy(false));
  }, [open]);

  const toggle = (id) => setPicked((p) => {
    const n = new Set(p);
    n.has(id) ? n.delete(id) : n.add(id);
    return n;
  });
  const save = async (list) => {
    setSaving(true);
    try {
      await apiClient("/api/follow-ups/performance/agents", { method: "PUT", body: JSON.stringify({ authIds: list }) });
      toast.success(list.length ? `${list.length} agent${list.length > 1 ? "s" : ""} selected` : "Showing everyone with follow-up access");
      onSaved();
      onClose();
    } catch (e) {
      toast.error(e.message || "Could not save");
    } finally {
      setSaving(false);
    }
  };
  const shown = users.filter((u) => !q || `${u.name} ${u.email} ${u.role}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Choose Agents"
      subtitle="Only the staff you tick are shown on Agent Performance"
      icon={UserCog}
      size="md"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 w-full">
          <button type="button" disabled={saving} onClick={() => save([])} className="text-xs font-semibold text-gray-500 hover:text-gray-800 cursor-pointer">
            Clear (show everyone with follow-up access)
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="px-3.5 py-2 rounded border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer">Cancel</button>
            <button type="button" disabled={saving} onClick={() => save([...picked])} className="px-3.5 py-2 rounded bg-secound text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer inline-flex items-center gap-1.5">
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Save ({picked.size})
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email or role" className={`${select} w-full pl-8 cursor-text`} />
        </div>
        {busy ? (
          <div className="py-8 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-primary" /></div>
        ) : (
          <div className="max-h-[50vh] overflow-y-auto divide-y divide-gray-100 border border-gray-200 rounded-lg">
            {shown.map((u) => (
              <label key={u.authId} className="flex items-center gap-3 px-3 py-2.5 hover:bg-gray-50 cursor-pointer">
                <input type="checkbox" checked={picked.has(u.authId)} onChange={() => toggle(u.authId)} className="w-4 h-4 accent-primary" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-gray-900 truncate">{u.name}{!u.active && <span className="ml-1.5 text-[10px] text-red-500 font-semibold">Inactive</span>}</p>
                  <p className="text-[11px] text-gray-500 truncate">{u.email}</p>
                </div>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600 whitespace-nowrap">{u.role}</span>
              </label>
            ))}
            {!shown.length && <p className="py-6 text-center text-xs text-gray-400">No staff found</p>}
          </div>
        )}
      </div>
    </Modal>
  );
}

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
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [chooseOpen, setChooseOpen] = useState(false);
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
        limit: String(pageSize),
      });
      const res = await apiClient(`/api/follow-ups/performance?${params.toString()}`);
      if (id !== latest.current) return;
      setData(res);
    } catch (error) {
      if (id === latest.current) toast.error(error.message || "Could not load agent performance");
    } finally {
      if (id === latest.current) setLoading(false);
    }
  }, [range.start, range.end, agentId, outcome, page, pageSize]);

  useEffect(() => {
    load();
  }, [load]);

  const scopeAll = data?.scope === "all";
  const totals = data?.totals || {};
  const agents = data?.agents || [];
  const activity = data?.activity || [];
  const pagination = data?.pagination || { page: 1, totalPages: 1, total: 0 };
  const selectedAgent = agentId === "ALL" ? null : agents.find((a) => a.agentId === agentId) || (data?.agentOptions || []).find((a) => a.agentId === agentId);

  const tt = totals.time || {};
  const showTop = scopeAll && agentId === "ALL" && agents.length > 1;
  const tops = showTop
    ? {
        confirmed: topBy(agents, (a) => a.confirmed),
        revenue: topBy(agents, (a) => a.revenue),
        delivery: topBy(agents, (a) => (a.delivery?.delivered || a.delivery?.returned ? a.delivery.successRate : null)),
        handle: topBy(agents, (a) => a.time?.handleAvg, { lowest: true }),
        active: topBy(agents, (a) => a.time?.activeMinutes),
      }
    : null;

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
        <div className="flex items-center gap-2">
        {scopeAll && (
          <button
            type="button"
            onClick={() => setChooseOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-secound text-white hover:opacity-90 text-xs font-semibold shadow-2xs transition cursor-pointer"
          >
            <UserCog className="w-3.5 h-3.5" /> Choose Agents{data?.pickedAgents?.length ? ` (${data.pickedAgents.length})` : ""}
          </button>
        )}
        <Link
          href="/follow-up"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 text-xs font-semibold shadow-2xs transition"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Follow-up
        </Link>
        </div>
      </div>
      <ChooseAgents open={chooseOpen} onClose={() => setChooseOpen(false)} onSaved={() => { setAgentId("ALL"); setPage(1); load(); }} />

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

      {/* Time: active in the panel, open -> status change, order placed -> confirmed */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi
          title="Active Time"
          value={mins(tt.activeMinutes)}
          hint={tt.activeDays ? `≈ ${mins(tt.activeMinutes / tt.activeDays)} per working day` : "Admin panel open and in use"}
          icon={Activity}
          tone={TONES.primary}
        />
        <Kpi
          title="Avg Handle Time"
          value={dur(tt.handleAvg)}
          hint={`Order opened → status changed · ${tt.handled ?? 0} orders`}
          icon={Timer}
          tone={TONES.emerald}
        />
        <Kpi
          title="Lead → Confirm"
          value={dur(tt.leadToConfirmAvg)}
          hint={`Order placed → confirmed · ${tt.leadConfirmed ?? 0} orders`}
          icon={Hourglass}
          tone={TONES.amber}
        />
        <Kpi
          title={selectedAgent || !scopeAll ? "Today First Seen" : "Agents Active"}
          value={
            selectedAgent || !scopeAll
              ? timeOf((selectedAgent ? agents.find((a) => a.agentId === agentId) : agents[0])?.time?.firstSeenAt)
              : agents.filter((a) => a.time?.activeMinutes > 0).length
          }
          hint={selectedAgent || !scopeAll ? "First activity in the panel today" : `of ${agents.length} agents in this period`}
          icon={Clock}
          tone={TONES.slate}
        />
      </div>

      {/* Top performers */}
      {tops && (
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-2">Top Performers</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <TopCard title="Most Confirmed" best={tops.confirmed} show={(b) => `${b.v} orders confirmed`} icon={CheckCircle2} tone="bg-emerald-50 text-emerald-600" />
            <TopCard title="Highest Revenue" best={tops.revenue} show={(b) => `${money(b.v)} confirmed`} icon={TrendingUp} tone="bg-blue-50 text-primary" />
            <TopCard title="Best Delivery Success" best={tops.delivery} show={(b) => `${b.v}% of finished parcels delivered`} icon={Trophy} tone="bg-amber-50 text-amber-600" />
            <TopCard title="Fastest Handling" best={tops.handle} show={(b) => `${dur(b.v)} avg, open → status`} icon={Timer} tone="bg-lime-50 text-lime-700" />
            <TopCard title="Most Active" best={tops.active} show={(b) => `${mins(b.v)} active`} icon={Activity} tone="bg-slate-100 text-slate-600" />
          </div>
        </div>
      )}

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
            <table className="w-full min-w-[1550px] text-left text-xs">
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
                  <th className="py-3 px-4 text-right" title="Admin panel open and in use">Active Time</th>
                  <th className="py-3 px-4 text-right" title="Order opened (Manage / details / follow-up) → status changed">Avg Handle</th>
                  <th className="py-3 px-4 text-right" title="Order placed → confirmed by this agent">Lead → Confirm</th>
                  <th className="py-3 px-4">Last Activity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {agents.length === 0 ? (
                  <tr>
                    <td colSpan={17} className="py-10 text-center text-gray-400">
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
                        <td className="py-3 px-4 text-right font-semibold text-gray-800 whitespace-nowrap">{mins(a.time?.activeMinutes)}</td>
                        <td
                          className="py-3 px-4 text-right text-gray-700 whitespace-nowrap"
                          title={`${a.time?.handled || 0} orders · confirm ${dur(a.time?.confirmHandleAvg)} · cancel ${dur(a.time?.cancelHandleAvg)}`}
                        >
                          {dur(a.time?.handleAvg)}
                        </td>
                        <td className="py-3 px-4 text-right text-gray-700 whitespace-nowrap" title={`${a.time?.leadConfirmed || 0} orders`}>{dur(a.time?.leadToConfirmAvg)}</td>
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
                  outcome === o.id ? "bg-secound text-white shadow-2xs" : "text-gray-600 bg-gray-50 hover:bg-gray-100 hover:text-gray-900"
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
        <ServerPagination placement="top" page={page} pageSize={pageSize} total={pagination.total} label="orders" onPageChange={setPage} onPageSizeChange={(n) => { setPageSize(n); setPage(1); }} className="border-b border-gray-100" />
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
                <th className="py-3 px-4" title="From opening the order (Manage / Details / Claim) to changing its status">Time Taken</th>
                <th className="py-3 px-4 text-right">Amount</th>
                <th className="py-3 px-4">Note</th>
              </tr>
            </thead>
            {activity.length === 0 ? (
              <tbody>
                <tr>
                  <td colSpan={scopeAll ? 9 : 8} className="py-10 text-center text-gray-400">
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
                          <td className={`${line} whitespace-nowrap`}>
                            {e.handle ? (
                              <div title={`Opened ${when(e.handle.openedAt)} → ${e.handle.toStatus || e.disposition} ${when(e.handle.closedAt)}`}>
                                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold tabular-nums ${e.handle.seconds > 900 ? "bg-rose-50 text-rose-700" : e.handle.seconds > 300 ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}`}>
                                  <Clock size={11} /> {dur(e.handle.seconds)}
                                </span>
                                <p className="text-[10px] text-gray-400 mt-0.5">
                                  {e.handle.fromStatus ? `${e.handle.fromStatus} → ${e.handle.toStatus || e.disposition}` : `→ ${e.handle.toStatus || e.disposition}`}
                                </p>
                              </div>
                            ) : (
                              <span className="text-gray-300">—</span>
                            )}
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
        {pagination.total > 0 && (
          <ServerPagination page={page} pageSize={pageSize} total={pagination.total} label="orders" onPageChange={setPage} onPageSizeChange={(n) => { setPageSize(n); setPage(1); }} className="border-t border-gray-200 px-4 py-3" hideSize />
        )}
      </div>
    </div>
  );
}

export default function AgentPerformancePage() {
  return (
    <ProtectedRoute requiredPermission={["all_orders.performance_own", "all_orders.performance_all"]}>
      <AgentPerformance />
    </ProtectedRoute>
  );
}
