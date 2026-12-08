"use client";

import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import Swal from "sweetalert2";
import { Settings2, Truck, Loader2, CheckCircle2, XCircle, Plug, Eye, EyeOff, Info, Copy, KeyRound } from "lucide-react";
import LoadingSpinner from "@/components/LoadingSpinner/LoadingSpinner";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { apiClient } from "@/lib/apiClient";

const timeAgo = (d) => {
  if (!d) return "";
  const m = Math.round((Date.now() - new Date(d).getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
};

const inputCls =
  "w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-md text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary";

const randomToken = () => {
  const a = new Uint8Array(24);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
};

function StatusPill({ c }) {
  const base = "px-2 py-0.5 rounded-full text-[11px] font-semibold border";
  if (!c.enabled) return <span className={`${base} bg-slate-50 text-slate-500 border-slate-200`}>Turned off</span>;
  if (!c.configured) return <span className={`${base} bg-slate-50 text-slate-500 border-slate-200`}>Not set up</span>;
  if (c.lastStatus === "error") return <span className={`${base} bg-rose-50 text-rose-700 border-rose-200`}>Test failed</span>;
  return <span className={`${base} bg-emerald-50 text-emerald-700 border-emerald-200`}>Connected</span>;
}

// Shown in place of a saved secret until it is revealed or replaced
const MASK = "•".repeat(16);

function SecretInput({ courier, field, value, onChange }) {
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const masked = field.saved && value === "";

  // the saved value, decrypted by the server (admins only)
  const fetchSaved = async () => {
    const res = await apiClient(`/api/shipments/courier-settings/${courier}/reveal/${field.key}`);
    return res.data?.value || "";
  };

  const toggle = async () => {
    if (show) return setShow(false);
    if (masked) {
      setLoading(true);
      try {
        onChange(await fetchSaved());
      } catch (e) {
        toast.error(e.message || "Could not load the saved value");
        return;
      } finally {
        setLoading(false);
      }
    }
    setShow(true);
  };

  const copy = async () => {
    try {
      const text = masked ? await fetchSaved() : value;
      if (!text) return toast.error("Nothing to copy");
      await navigator.clipboard.writeText(text);
      toast.success(`${field.label} copied`);
    } catch (e) {
      toast.error(e.message || "Could not copy");
    }
  };

  return (
    <div className="relative">
      <input
        type={show && !masked ? "text" : "password"}
        value={masked ? MASK : value}
        onFocus={(e) => { if (masked) e.target.select(); }}
        onChange={(e) => {
          let v = e.target.value;
          if (masked) v = v.startsWith(MASK) ? v.slice(MASK.length) : v.replace(/•/g, "");
          onChange(v);
        }}
        className={`${inputCls} pr-16 font-mono`}
        autoComplete="new-password"
        placeholder={field.saved ? "" : "Not saved yet"}
      />
      <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
        <button type="button" onClick={toggle} disabled={loading} className="text-slate-400 hover:text-slate-600 cursor-pointer disabled:opacity-50" title={show ? "Hide" : "Show"}>
          {loading ? <Loader2 size={16} className="animate-spin" /> : show ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
        {(field.saved || value) && (
          <button type="button" onClick={copy} className="text-slate-400 hover:text-slate-600 cursor-pointer" title="Copy">
            <Copy size={15} />
          </button>
        )}
      </div>
    </div>
  );
}

function CourierCard({ c, onChange }) {
  const initial = () => Object.fromEntries(c.fields.map((f) => [f.key, f.secret ? "" : f.value || ""]));
  const [values, setValues] = useState(initial);
  const [busy, setBusy] = useState("");

  useEffect(() => { setValues(initial()); }, [c]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (key, v) => setValues((s) => ({ ...s, [key]: v }));
  const webhookUrl = `${(process.env.NEXT_PUBLIC_API_URL || "").replace(/\/$/, "")}/api/shipments/webhook`;

  const save = async (e) => {
    e.preventDefault();
    const missing = c.fields.find((f) => f.required && !values[f.key] && !(f.secret && f.saved));
    if (missing) return toast.error(`${missing.label} is required`);
    setBusy("save");
    try {
      const res = await apiClient(`/api/shipments/courier-settings/${c.key}`, { method: "PUT", body: JSON.stringify({ ...values, enabled: true }) });
      const r = res.data?.result;
      if (r?.ok) toast.success(`${c.name}: ${r.message}`);
      else toast.error(`${c.name} saved, but the test failed: ${r?.message || "unknown error"}`, { duration: 6000 });
      onChange(res.data?.settings);
    } catch (err) {
      toast.error(err.message || "Could not save");
    } finally {
      setBusy("");
    }
  };

  const test = async () => {
    setBusy("test");
    try {
      const res = await apiClient(`/api/shipments/courier-settings/${c.key}/test`, { method: "POST" });
      const r = res.data?.result;
      if (r?.ok) toast.success(`${c.name}: ${r.message}`);
      else toast.error(`${c.name}: ${r?.message || "test failed"}`, { duration: 6000 });
      onChange(res.data?.settings);
    } catch (err) {
      toast.error(err.message || "Test failed");
    } finally {
      setBusy("");
    }
  };

  const remove = async () => {
    const ok = await Swal.fire({
      title: `Remove ${c.name} settings?`,
      text: "Booking, status sync and fraud check with this courier will stop until it is set up again.",
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Remove",
      confirmButtonColor: "#e11d48",
    });
    if (!ok.isConfirmed) return;
    setBusy("remove");
    try {
      const res = await apiClient(`/api/shipments/courier-settings/${c.key}`, { method: "DELETE" });
      toast.success(`${c.name} settings removed`);
      onChange(res.data);
    } catch (err) {
      toast.error(err.message || "Could not remove");
    } finally {
      setBusy("");
    }
  };

  const copy = (text) => navigator.clipboard?.writeText(text).then(() => toast.success("Copied"));

  return (
    <form onSubmit={save} className="bg-white rounded-lg border border-slate-200 p-5 space-y-4" autoComplete="off">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Truck size={18} className="text-primary" />
          <h2 className="text-base font-bold text-slate-900">{c.name}</h2>
        </div>
        <StatusPill c={c} />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {c.fields.map((f) => (
          <div key={f.key} className="space-y-1">
            <label className="text-xs font-semibold text-slate-600">
              {f.label} {f.required && <span className="text-rose-500">*</span>}
            </label>
            {f.options ? (
              <select value={values[f.key]} onChange={(e) => set(f.key, e.target.value)} className={`${inputCls} cursor-pointer`}>
                {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            ) : f.secret ? (
              <SecretInput courier={c.key} field={f} value={values[f.key]} onChange={(v) => set(f.key, v)} />
            ) : (
              <input value={values[f.key]} onChange={(e) => set(f.key, e.target.value)} className={inputCls} placeholder={f.key === "username" ? "merchant@example.com" : ""} />
            )}
            {f.key === "webhookToken" && (
              <button type="button" onClick={() => set(f.key, randomToken())} className="text-[11px] font-semibold text-primary hover:underline cursor-pointer inline-flex items-center gap-1">
                <KeyRound size={11} /> Generate a token
              </button>
            )}
            {f.help && <p className="text-[11px] text-slate-400">{f.help}</p>}
          </div>
        ))}
      </div>

      {c.key === "steadfast" && (
        <div className="flex flex-wrap items-center gap-2 p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-600">
          <span className="font-semibold">Webhook URL for Steadfast:</span>
          <code className="font-mono text-slate-800 break-all">{webhookUrl}</code>
          <button type="button" onClick={() => copy(webhookUrl)} className="inline-flex items-center gap-1 text-primary font-semibold hover:underline cursor-pointer"><Copy size={12} /> Copy</button>
        </div>
      )}
      {c.key === "pathao" && (
        <p className="text-[11px] text-slate-500">Fraud check with Pathao works only in <b>Live</b> mode. Client ID and secret are in the Pathao merchant panel → Developers API.</p>
      )}

      {c.configured && c.lastStatus === "error" && c.lastError && (
        <p className="flex items-center gap-1.5 text-xs text-rose-600"><XCircle size={14} /> {c.lastError}</p>
      )}
      {c.configured && c.lastStatus === "ok" && c.lastTestedAt && (
        <p className="flex items-center gap-1.5 text-xs text-emerald-600"><CheckCircle2 size={14} /> Test passed {timeAgo(c.lastTestedAt)}</p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {c.source === "admin" && (
          <button type="button" onClick={remove} disabled={!!busy} className="px-3 py-2 rounded-md border border-slate-300 text-sm font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50">
            {busy === "remove" ? <Loader2 size={14} className="animate-spin" /> : "Remove"}
          </button>
        )}
        {c.configured && (
          <button type="button" onClick={test} disabled={!!busy} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-primary/40 text-sm font-semibold text-primary hover:bg-primary/5 cursor-pointer disabled:opacity-50">
            {busy === "test" ? <Loader2 size={14} className="animate-spin" /> : <Plug size={14} />} Test connection
          </button>
        )}
        <button type="submit" disabled={!!busy} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-primary text-white text-sm font-semibold hover:opacity-90 cursor-pointer disabled:opacity-50">
          {busy === "save" ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />} Save & test
        </button>
      </div>
    </form>
  );
}

export default function CourierSetupPage() {
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiClient("/api/shipments/courier-settings")
      .then((res) => setSettings(res.data || []))
      .catch((e) => setError(e.message || "Could not load"));
  }, []);

  const update = (list) => { if (Array.isArray(list)) setSettings(list); };

  return (
    <ProtectedRoute requiredPermission={["courier.steadfast", "courier.pathao"]}>
      <div className="space-y-6 max-w-4xl mx-auto pb-16">
        <div>
          <div className="flex items-center gap-2 text-primary text-xs font-semibold uppercase tracking-wider mb-1">
            <Settings2 size={14} /> Courier
          </div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Courier Setup</h1>
          <p className="text-sm text-slate-500 mt-1">
            API keys for each courier. Parcel booking, status sync, webhooks and the fraud check all use these.
          </p>
        </div>

        <div className="flex items-start gap-2 p-4 rounded-lg border border-sky-200 bg-sky-50 text-sm text-sky-800">
          <Info size={16} className="mt-0.5 shrink-0" />
          <p>Keys and passwords are stored encrypted. Click the eye to see a saved key, or the copy icon to copy it. To change one, type over it. Every save is tested with the courier right away.</p>
        </div>

        {error && <p className="p-4 rounded-lg border border-rose-200 bg-rose-50 text-sm text-rose-700">{error}</p>}
        {!settings && !error ? (
          <div className="min-h-[300px] flex items-center justify-center"><LoadingSpinner /></div>
        ) : (
          <div className="space-y-4">
            {(settings || []).map((c) => <CourierCard key={c.key} c={c} onChange={update} />)}
          </div>
        )}
      </div>
    </ProtectedRoute>
  );
}
