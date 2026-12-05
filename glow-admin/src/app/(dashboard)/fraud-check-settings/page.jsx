"use client";

import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { ShieldCheck, Truck, Loader2, CheckCircle2, XCircle, Plug, Eye, EyeOff, Info } from "lucide-react";
import Swal from "sweetalert2";
import LoadingSpinner from "@/components/LoadingSpinner/LoadingSpinner";
import { apiClient } from "@/lib/apiClient";

const timeAgo = (d) => {
  if (!d) return "";
  const m = Math.round((Date.now() - new Date(d).getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
};

function StatusPill({ c }) {
  if (!c.connected) {
    return <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold border bg-slate-50 text-slate-500 border-slate-200">Not connected</span>;
  }
  if (c.lastStatus === "error") {
    return <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold border bg-rose-50 text-rose-700 border-rose-200">Login failed</span>;
  }
  return <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold border bg-emerald-50 text-emerald-700 border-emerald-200">Connected</span>;
}

function CourierCard({ c, onChange }) {
  const [username, setUsername] = useState(c.username || "");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState("");

  useEffect(() => { setUsername(c.username || ""); }, [c.username]);

  const save = async (e) => {
    e.preventDefault();
    if (!username.trim()) return toast.error(`${c.userLabel} is required`);
    if (!password && !c.hasPassword) return toast.error("Password is required");
    setBusy("save");
    try {
      const res = await apiClient(`/api/shipments/fraud-settings/${c.key}`, {
        method: "PUT",
        body: JSON.stringify({ username, password, enabled: true }),
      });
      const r = res.data?.result;
      if (r?.ok) toast.success(`${c.name} connected`);
      else toast.error(`${c.name}: ${r?.message || "login failed"}`);
      setPassword("");
      onChange(res.data?.connections);
    } catch (err) {
      toast.error(err.message || "Could not save");
    } finally {
      setBusy("");
    }
  };

  const test = async () => {
    setBusy("test");
    try {
      const res = await apiClient(`/api/shipments/fraud-settings/${c.key}/test`, { method: "POST" });
      const r = res.data?.result;
      if (r?.ok) toast.success(`${c.name} is working`);
      else toast.error(`${c.name}: ${r?.message || "login failed"}`);
      onChange(res.data?.connections);
    } catch (err) {
      toast.error(err.message || "Test failed");
    } finally {
      setBusy("");
    }
  };

  const disconnect = async () => {
    const ok = await Swal.fire({
      title: `Disconnect ${c.name}?`,
      text: "Fraud check will stop asking this courier.",
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Disconnect",
      confirmButtonColor: "#e11d48",
    });
    if (!ok.isConfirmed) return;
    setBusy("remove");
    try {
      const res = await apiClient(`/api/shipments/fraud-settings/${c.key}`, { method: "DELETE" });
      toast.success(`${c.name} disconnected`);
      setUsername("");
      onChange(res.data);
    } catch (err) {
      toast.error(err.message || "Could not disconnect");
    } finally {
      setBusy("");
    }
  };

  const inputCls =
    "w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-md text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary";

  return (
    <form onSubmit={save} className="bg-white rounded-lg border border-slate-200 p-5 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Truck size={18} className="text-primary" />
          <h2 className="text-base font-bold text-slate-900">{c.name}</h2>
        </div>
        <StatusPill c={c} />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-xs font-semibold text-slate-600">{c.userLabel}</label>
          <input value={username} onChange={(e) => setUsername(e.target.value)} className={inputCls} autoComplete="off" placeholder={c.userLabel === "Email" ? "you@example.com" : c.userLabel === "Phone" ? "01XXXXXXXXX" : ""} />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-semibold text-slate-600">Password</label>
          <div className="relative">
            <input
              type={showPw ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={`${inputCls} pr-10`}
              autoComplete="new-password"
              placeholder={c.hasPassword ? "Saved (leave empty to keep)" : ""}
            />
            <button type="button" onClick={() => setShowPw((v) => !v)} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer" title={showPw ? "Hide" : "Show"}>
              {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </div>
      </div>

      {c.connected && c.lastStatus === "error" && c.lastError && (
        <p className="flex items-center gap-1.5 text-xs text-rose-600"><XCircle size={14} /> {c.lastError}</p>
      )}
      {c.connected && c.lastStatus === "ok" && c.lastTestedAt && (
        <p className="flex items-center gap-1.5 text-xs text-emerald-600"><CheckCircle2 size={14} /> Login worked {timeAgo(c.lastTestedAt)}</p>
      )}
      {c.source === "env" && (
        <p className="text-xs text-slate-500">Using the login from the server settings. Save here to replace it.</p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {c.source === "admin" && (
          <button type="button" onClick={disconnect} disabled={!!busy} className="px-3 py-2 rounded-md border border-slate-300 text-sm font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50">
            {busy === "remove" ? <Loader2 size={14} className="animate-spin" /> : "Disconnect"}
          </button>
        )}
        {c.connected && (
          <button type="button" onClick={test} disabled={!!busy} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-primary/40 text-sm font-semibold text-primary hover:bg-primary/5 cursor-pointer disabled:opacity-50">
            {busy === "test" ? <Loader2 size={14} className="animate-spin" /> : <Plug size={14} />} Test connection
          </button>
        )}
        <button type="submit" disabled={!!busy} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-primary text-white text-sm font-semibold hover:opacity-90 cursor-pointer disabled:opacity-50">
          {busy === "save" ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />} {c.connected ? "Save & test" : "Connect"}
        </button>
      </div>
    </form>
  );
}

export default function FraudCheckSettingsPage() {
  const [connections, setConnections] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiClient("/api/shipments/fraud-settings")
      .then((res) => setConnections(res.data || []))
      .catch((e) => setError(e.message || "Could not load"));
  }, []);

  const update = (list) => { if (Array.isArray(list)) setConnections(list); };

  if (!connections && !error) {
    return (
      <div className="min-h-[400px] flex items-center justify-center">
        <LoadingSpinner />
      </div>
    );
  }

  const connectedCount = (connections || []).filter((c) => c.connected).length;

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-16">
      <div>
        <div className="flex items-center gap-2 text-primary text-xs font-semibold uppercase tracking-wider mb-1">
          <ShieldCheck size={14} /> Courier
        </div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Fraud Check</h1>
        <p className="text-sm text-slate-500 mt-1">
          Connect your courier merchant accounts. Every order then shows how many parcels the customer&apos;s phone number received or returned across all connected couriers.
        </p>
      </div>

      <div className="flex items-start gap-2 p-4 rounded-lg border border-sky-200 bg-sky-50 text-sm text-sky-800">
        <Info size={16} className="mt-0.5 shrink-0" />
        <div className="space-y-1">
          <p>Use the same login you use on the courier&apos;s merchant website. Passwords are stored encrypted and never shown again.</p>
          <p className="font-semibold">{connectedCount ? `${connectedCount} courier${connectedCount > 1 ? "s" : ""} connected.` : "No courier connected yet."}</p>
        </div>
      </div>

      {error && <p className="p-4 rounded-lg border border-rose-200 bg-rose-50 text-sm text-rose-700">{error}</p>}

      <div className="space-y-4">
        {(connections || []).map((c) => <CourierCard key={c.key} c={c} onChange={update} />)}
      </div>
    </div>
  );
}
