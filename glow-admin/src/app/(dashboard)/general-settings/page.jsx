"use client";

import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { fetcher } from "@/utils/authHeader";
import { apiClient } from "@/lib/apiClient";
import { confirmAction } from "@/lib/confirm";
import { MousePointerClick, UserCheck, Shuffle, ShoppingCart, Settings2, Loader2, Save, Users, ShieldCheck, Info } from "lucide-react";

const API_URL = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/+$/, "");

// Left menu of General Settings: more sections can be added here later
const SECTIONS = [
  {
    id: "order-management",
    label: "Order Management",
    icon: ShoppingCart,
    items: [{ id: "order-distribution", label: "Order Distribution" }],
  },
];

const MODES = [
  {
    id: "ON_CLICK",
    title: "On Click",
    icon: MousePointerClick,
    text: "As it is now: every employee sees every order. Whoever opens an order first handles it.",
  },
  {
    id: "ON_ASSIGN",
    title: "On Assign",
    icon: UserCheck,
    text: "A manager selects orders in All Orders (one or many) and assigns them to an employee. Each employee sees only the orders assigned to them.",
  },
  {
    id: "AUTO",
    title: "Auto Distribution",
    icon: Shuffle,
    text: "New orders are shared out to the employees automatically, the least busy employee first. Each employee sees only their own orders.",
  },
];

const prettyRole = (name) => String(name || "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

function OrderDistribution() {
  const key = `${API_URL}/api/order-distribution`;
  const { data, error, isLoading, mutate } = useSWR(key, fetcher, { revalidateOnFocus: false });
  const [mode, setMode] = useState("ON_CLICK");
  const [roleIds, setRoleIds] = useState([]);
  const [batchSize, setBatchSize] = useState(5);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!data?.settings) return;
    setMode(data.settings.mode);
    setRoleIds(data.settings.roleIds || []);
    setBatchSize(data.settings.batchSize);
  }, [data]);

  const roles = data?.roles || [];
  const limits = data?.limits || { batchMin: 1, batchMax: 100 };
  const saved = data?.settings;
  const dirty = saved && (mode !== saved.mode || Number(batchSize) !== saved.batchSize || [...roleIds].sort().join() !== [...(saved.roleIds || [])].sort().join());
  // roles that will get the All Orders permissions on save
  const newRoles = useMemo(() => roles.filter((r) => roleIds.includes(r.id) && !r.hasFollowUp), [roles, roleIds]);
  const teamSize = useMemo(() => roles.filter((r) => roleIds.includes(r.id)).reduce((n, r) => n + r.users, 0), [roles, roleIds]);

  const toggleRole = (id) => setRoleIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  const save = async () => {
    const batch = Number(batchSize);
    if (!Number.isInteger(batch) || batch < limits.batchMin || batch > limits.batchMax) {
      toast.error(`Orders per employee must be ${limits.batchMin} to ${limits.batchMax}`);
      return;
    }
    if (mode !== "ON_CLICK" && !roleIds.length) {
      toast.error("Choose at least one role to get orders");
      return;
    }
    if (newRoles.length) {
      const ok = await confirmAction({
        title: "Give All Orders access?",
        text: `${newRoles.map((r) => prettyRole(r.name)).join(", ")} will get the All Orders permissions (view, call log, confirm, cancel, own performance) so they can work their orders.`,
        confirmText: "Yes, save",
      });
      if (!ok) return;
    }
    if (saved?.mode === "ON_CLICK" && mode !== "ON_CLICK") {
      const ok = await confirmAction({
        title: mode === "AUTO" ? "Turn on Auto Distribution?" : "Turn on On Assign?",
        text: mode === "AUTO"
          ? `Waiting orders (${data?.waiting ?? 0}) will be shared out to the team now, and employees will see only their own orders.`
          : "Employees will see only the orders a manager assigns to them. Orders nobody assigned stay with the managers.",
        confirmText: "Turn on",
      });
      if (!ok) return;
    }
    setSaving(true);
    try {
      const res = await apiClient("/api/order-distribution", {
        method: "PUT",
        body: JSON.stringify({ mode, roleIds, batchSize: batch }),
      });
      toast.success(res.message || "Saved");
      mutate();
    } catch (err) {
      toast.error(err.message || "Could not save");
    } finally {
      setSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="bg-white rounded-lg border border-gray-200 p-10 flex items-center justify-center text-sm text-gray-500 gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading...
      </div>
    );
  }
  if (error) {
    return <div className="bg-white rounded-lg border border-rose-200 p-6 text-sm text-rose-600">{error.message || "Could not load the settings"}</div>;
  }

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-lg border border-gray-200 shadow-2xs p-5">
        <h2 className="text-lg font-bold text-gray-900">Order Distribution</h2>
        <p className="text-xs text-gray-500 mt-0.5">How orders in All Orders are given to your employees.</p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4">
          {MODES.map((m) => {
            const on = mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                className={`text-left p-4 rounded-lg border-2 transition cursor-pointer ${on ? "border-secound bg-secound/5" : "border-gray-200 hover:border-gray-300 bg-white"}`}
              >
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-sm font-bold text-gray-900">
                    <m.icon className={`w-4 h-4 ${on ? "text-secound" : "text-gray-400"}`} /> {m.title}
                  </span>
                  <span className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${on ? "border-secound" : "border-gray-300"}`}>
                    {on && <span className="w-2 h-2 rounded-full bg-secound" />}
                  </span>
                </div>
                <p className="text-xs text-gray-600 mt-2 leading-relaxed">{m.text}</p>
                {m.id === "ON_CLICK" && <p className="text-[10px] text-gray-400 mt-2 font-semibold">DEFAULT</p>}
              </button>
            );
          })}
        </div>

        {mode === "AUTO" && (
          <div className="mt-4 p-4 rounded-lg border border-gray-200 bg-gray-50">
            <label className="block text-xs font-semibold text-gray-700 mb-1">Orders per employee at a time (minimum)</label>
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="number"
                min={limits.batchMin}
                max={limits.batchMax}
                value={batchSize}
                onChange={(e) => setBatchSize(e.target.value)}
                className="w-28 px-3 py-2 text-sm rounded border border-gray-300 bg-white"
              />
              <p className="text-xs text-gray-500">
                Each employee gets at least {Number(batchSize) || "—"} order(s) in one go; the next batch goes to the next least busy employee.
              </p>
            </div>
          </div>
        )}
      </div>

      <div className="bg-white rounded-lg border border-gray-200 shadow-2xs p-5">
        <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2">
          <Users className="w-4 h-4 text-secound" /> Who gets orders
        </h3>
        <p className="text-xs text-gray-500 mt-0.5">
          Roles whose employees take part in Order Distribution. Roles with All Orders access are chosen by default. A role you add gets the All Orders permissions when you save.
        </p>

        <div className="mt-4 divide-y divide-gray-100 border border-gray-200 rounded-lg">
          {roles.length === 0 && <p className="p-4 text-xs text-gray-400">No roles yet.</p>}
          {roles.map((r) => {
            const checked = roleIds.includes(r.id);
            return (
              <label key={r.id} className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-gray-50">
                <input type="checkbox" checked={checked} onChange={() => toggleRole(r.id)} className="w-4 h-4 accent-secound cursor-pointer" />
                <span className="flex-1 min-w-0">
                  <span className="text-sm font-semibold text-gray-800">{prettyRole(r.name)}</span>
                  <span className="ml-2 text-[11px] text-gray-500">{r.users} user{r.users === 1 ? "" : "s"}</span>
                </span>
                {r.canAssign && (
                  <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200" title="Sees every order and can assign">
                    <ShieldCheck className="w-3 h-3" /> Manager
                  </span>
                )}
                {r.hasFollowUp ? (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">All Orders access</span>
                ) : checked ? (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">Gets access on save</span>
                ) : null}
              </label>
            );
          })}
        </div>

        <div className="mt-4 flex items-start gap-2 p-3 rounded-lg bg-sky-50 border border-sky-200 text-[11px] text-sky-900">
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          <p>
            A role with the <b>Assign orders</b> permission (All Orders group in Role Management) is a manager: it always sees every order and can assign them. Everyone else sees only their own orders in On Assign and Auto Distribution.
            {mode !== "ON_CLICK" && ` About ${teamSize} employee(s) will get orders.`}
          </p>
        </div>

        {data?.employees?.length > 0 && (
          <div className="mt-4">
            <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider mb-2">Team now (saved)</p>
            <div className="flex flex-wrap gap-2">
              {data.employees.map((e) => (
                <span key={e.id} className="px-2.5 py-1 rounded-full bg-gray-100 border border-gray-200 text-xs text-gray-700">
                  {e.name} <span className="text-gray-400">· {prettyRole(e.role)}</span>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-end gap-3">
        {dirty && <span className="text-xs text-amber-700 font-semibold">Unsaved changes</span>}
        <button
          type="button"
          onClick={save}
          disabled={saving || !dirty}
          className="inline-flex items-center gap-2 px-5 py-2 rounded bg-secound hover:bg-secound-hover text-white text-sm font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          {saving ? "Saving..." : "Save"}
        </button>
      </div>
    </div>
  );
}

export default function GeneralSettingsPage() {
  const [active] = useState("order-distribution");
  return (
    <ProtectedRoute requiredPermission="general_settings.order_distribution">
      <div className="space-y-5 pb-12">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Settings2 className="w-5 h-5 text-secound" /> General Settings
          </h1>
          <p className="text-xs text-gray-500 mt-0.5">Store-wide settings for how your team works.</p>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-5 items-start">
          <nav className="bg-white rounded-lg border border-gray-200 shadow-2xs p-3 lg:sticky lg:top-24">
            {SECTIONS.map((sec) => (
              <div key={sec.id} className="mb-2 last:mb-0">
                <p className="flex items-center gap-2 px-2 py-2 text-xs font-bold uppercase tracking-wider text-gray-500">
                  <sec.icon className="w-4 h-4" /> {sec.label}
                </p>
                {sec.items.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    className={`w-full text-left px-3 py-2 rounded text-sm font-medium cursor-pointer ${active === it.id ? "bg-secound/10 text-secound" : "text-gray-700 hover:bg-gray-50"}`}
                  >
                    {it.label}
                  </button>
                ))}
              </div>
            ))}
          </nav>
          <div className="lg:col-span-3">{active === "order-distribution" && <OrderDistribution />}</div>
        </div>
      </div>
    </ProtectedRoute>
  );
}
