"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import {
  PlugZap, Plus, RefreshCw, PackageSearch, ShoppingCart, Pencil, Trash2, Copy, KeyRound,
  CheckCircle2, AlertTriangle, BookOpenText, X, Loader2, PlugZap as Test, History, ChevronDown, ChevronUp,
} from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import { confirmAction } from "@/lib/confirm";
import { usePermission } from "@/context/PermissionProvider";

const API_URL = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/+$/, "");

const PLATFORM_LABEL = { WP_PLUGIN: "WordPress প্লাগইন (WooCommerce / WordPress)", WOOCOMMERCE: "WooCommerce (key দিয়ে, প্লাগইন ছাড়া)", CUSTOM: "Next.js / Node / অন্য ওয়েবসাইট" };
const PLUGIN_ZIP = "/downloads/store-admin-connect.zip";

const when = (d) => (d ? new Date(d).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");

const copy = async (text, what = "Copied") => {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(what);
  } catch {
    toast.error("কপি হয়নি — হাতে সিলেক্ট করে কপি করুন");
  }
};

// small Bangla help under every input
const Hint = ({ children }) => <p className="mt-1 text-[11px] leading-snug text-slate-500">{children}</p>;

function Field({ label, hint, children }) {
  return (
    <label className="block">
      <span className="text-[12px] font-semibold text-slate-700">{label}</span>
      <div className="mt-1">{children}</div>
      {hint && <Hint>{hint}</Hint>}
    </label>
  );
}

const inputCls =
  "w-full px-3 py-2 bg-white border border-slate-300 rounded text-[13px] text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary";

function Toggle({ checked, onChange, label, hint }) {
  return (
    <label className="flex items-start gap-2.5 cursor-pointer">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#B88348]" />
      <span>
        <span className="text-[12px] font-semibold text-slate-700">{label}</span>
        {hint && <Hint>{hint}</Hint>}
      </span>
    </label>
  );
}

const EMPTY = {
  name: "", platform: "WP_PLUGIN", baseUrl: "", consumerKey: "", consumerSecret: "",
  productsUrl: "", ordersUrl: "", authHeader: "", statusWebhookUrl: "",
  autoOrderSyncMinutes: 10, syncStock: true, copyImages: true, pushStatus: true, isActive: true,
};

function ConnectionForm({ initial, onClose, onSaved }) {
  const [f, setF] = useState(() => ({ ...EMPTY, ...(initial || {}) }));
  const [saving, setSaving] = useState(false);
  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v?.target ? v.target.value : v }));
  const isWoo = f.platform === "WOOCOMMERCE";
  const isPlugin = f.platform === "WP_PLUGIN";

  const save = async (e) => {
    e.preventDefault();
    if (!f.name.trim()) return toast.error("Connection এর একটা নাম দিন");
    if (!/^https?:\/\//i.test(f.baseUrl.trim())) return toast.error("Website URL https:// দিয়ে শুরু হবে");
    setSaving(true);
    try {
      const body = {
        ...f,
        // pictures are copied to this admin's Cloudinary (same place the admin uploads to)
        cloudName: process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME || "",
        uploadPreset: process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET || "",
      };
      const res = initial?.id
        ? await apiClient(`/api/integrations/${initial.id}`, { method: "PUT", body: JSON.stringify(body) })
        : await apiClient(`/api/integrations`, { method: "POST", body: JSON.stringify(body) });
      toast.success("সেভ হয়েছে");
      onSaved(res?.data);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex justify-end" onClick={onClose}>
      <form onSubmit={save} onClick={(e) => e.stopPropagation()} className="w-full max-w-lg h-full bg-white overflow-y-auto shadow-xl">
        <div className="sticky top-0 bg-white border-b border-slate-200 px-5 py-3 flex items-center justify-between z-10">
          <h2 className="text-[15px] font-bold text-slate-900">{initial?.id ? "Connection এডিট" : "নতুন ওয়েবসাইট যুক্ত করুন"}</h2>
          <button type="button" onClick={onClose} className="p-1.5 rounded hover:bg-slate-100 cursor-pointer"><X size={16} /></button>
        </div>

        <div className="p-5 space-y-4">
          <Field label="Connection এর নাম" hint="নিজের বোঝার জন্য যেকোনো নাম, যেমন: Main Website। অর্ডারের নোটে এই নাম দেখাবে।">
            <input className={inputCls} value={f.name} onChange={set("name")} placeholder="Main Website" />
          </Field>

          <Field label="ওয়েবসাইট কোন ধরনের?" hint="WordPress সাইট (WooCommerce থাকুক বা না থাকুক) হলে WordPress প্লাগইন — সবচেয়ে সহজ। প্লাগইন দিতে না চাইলে WooCommerce (key দিয়ে)। Next.js / Node / নিজের বানানো সাইট হলে শেষেরটা। পরে বদলানো যায় না।">
            <select className={inputCls} value={f.platform} onChange={set("platform")} disabled={Boolean(initial?.id)}>
              <option value="WP_PLUGIN">{PLATFORM_LABEL.WP_PLUGIN}</option>
              <option value="WOOCOMMERCE">{PLATFORM_LABEL.WOOCOMMERCE}</option>
              <option value="CUSTOM">{PLATFORM_LABEL.CUSTOM}</option>
            </select>
          </Field>

          <Field label="Website URL" hint="ওয়েবসাইটের মূল ঠিকানা, https সহ। যেমন: https://www.example.com">
            <input className={inputCls} value={f.baseUrl} onChange={set("baseUrl")} placeholder="https://www.example.com" />
          </Field>

          {isPlugin ? (
            <div className="p-3 rounded border border-amber-200 bg-amber-50 text-[11.5px] text-amber-900 leading-relaxed space-y-1.5">
              <p>সেভ করার পর:</p>
              <ol className="list-decimal pl-4 space-y-1">
                <li>প্লাগইন ডাউনলোড করুন: <a href={PLUGIN_ZIP} download className="font-semibold text-primary underline">store-admin-connect.zip</a></li>
                <li>WordPress → <b>Plugins → Add New → Upload Plugin</b> → zip দিয়ে Install → <b>Activate</b>।</li>
                <li>WordPress → <b>Settings → Store Admin Connect</b> এ এই পেজের <b>API base URL</b> (শেষে /api/v1 ছাড়া) আর <b>API key</b> বসিয়ে সেভ করুন। ধরন (WooCommerce / শুধু WordPress) সেখানেই বেছে নেবেন।</li>
              </ol>
              <p>বাকি লিংক আর secret প্লাগইন নিজে বসিয়ে নেয়।</p>
            </div>
          ) : isWoo ? (
            <>
              <div className="p-3 rounded border border-amber-200 bg-amber-50 text-[11.5px] text-amber-900 leading-relaxed">
                WordPress অ্যাডমিনে যান: <b>WooCommerce → Settings → Advanced → REST API → Add key</b>। Permission <b>Read/Write</b> দিয়ে key বানান। যে ২টি key দেবে (ck_… আর cs_…) নিচে বসান।
              </div>
              <Field label="Consumer key (ck_…)" hint="WooCommerce REST API এর প্রথম key। আগে সেভ করা থাকলে খালি রাখুন, পুরোনোটাই থাকবে।">
                <input className={inputCls} value={f.consumerKey} onChange={set("consumerKey")} placeholder={initial?.consumerKey || "ck_xxxxxxxx"} autoComplete="off" />
              </Field>
              <Field label="Consumer secret (cs_…)" hint="WooCommerce REST API এর দ্বিতীয় key। কাউকে দেখাবেন না। আগে সেভ করা থাকলে খালি রাখুন।">
                <input className={inputCls} value={f.consumerSecret} onChange={set("consumerSecret")} placeholder={initial?.hasConsumerSecret ? "•••••••• (saved)" : "cs_xxxxxxxx"} autoComplete="off" type="password" />
              </Field>
            </>
          ) : (
            <>
              <div className="p-3 rounded border border-amber-200 bg-amber-50 text-[11.5px] text-amber-900 leading-relaxed">
                ওয়েবসাইটের ডেভেলপারকে <b>বাংলা ম্যানুয়াল</b> এর &quot;Next.js / Node / অন্য ওয়েবসাইট&quot; অংশটা পাঠান। অর্ডার পাঠাতে এই পেজের <b>API key</b> লাগবে, আর প্রোডাক্ট / মিস হওয়া অর্ডার টেনে আনতে নিচের ২টি URL।
              </div>
              <Field label="Products URL (ইচ্ছামতো)" hint="যে লিংকে ওয়েবসাইটের সব প্রোডাক্ট JSON আকারে পাওয়া যায়। খালি রাখলে প্রোডাক্ট সিঙ্ক বাটন কাজ করবে না; তখন ওয়েবসাইট নিজে API দিয়ে প্রোডাক্ট পাঠাতে পারে।">
                <input className={inputCls} value={f.productsUrl} onChange={set("productsUrl")} placeholder="https://www.example.com/api/products" />
              </Field>
              <Field label="Orders URL (ইচ্ছামতো)" hint="যে লিংকে ওয়েবসাইটের অর্ডার JSON আকারে পাওয়া যায় (?since=তারিখ দিয়ে)। মিস হওয়া অর্ডার ধরার জন্য। খালি রাখলে শুধু API দিয়ে পাঠানো অর্ডার আসবে।">
                <input className={inputCls} value={f.ordersUrl} onChange={set("ordersUrl")} placeholder="https://www.example.com/api/orders" />
              </Field>
              <Field label="Auth header (ইচ্ছামতো)" hint="ওই URL গুলো পাসওয়ার্ড চাইলে এখানে দিন, যেমন: Authorization: Bearer abc123। না চাইলে খালি।">
                <input className={inputCls} value={f.authHeader} onChange={set("authHeader")} placeholder={initial?.hasAuthHeader ? "•••••••• (saved)" : "Authorization: Bearer xxxx"} autoComplete="off" />
              </Field>
              <Field label="Status update URL (ইচ্ছামতো)" hint="অর্ডারের স্ট্যাটাস বদলালে (Confirmed, Delivered, Cancelled…) আমরা এই লিংকে জানাব। ওয়েবসাইটের ডেভেলপার এই লিংক বানাবে।">
                <input className={inputCls} value={f.statusWebhookUrl} onChange={set("statusWebhookUrl")} placeholder="https://www.example.com/api/order-status" />
              </Field>
            </>
          )}

          <Field label="Missed order check (কত মিনিট পর পর)" hint="এই সময় পর পর ওয়েবসাইট দেখে কোনো অর্ডার এখানে আসতে বাকি আছে কিনা। ০ দিলে নিজে থেকে চেক বন্ধ। ৫–১৫ মিনিট ভালো।">
            <input type="number" min={0} max={1440} className={inputCls} value={f.autoOrderSyncMinutes} onChange={set("autoOrderSyncMinutes")} />
          </Field>

          <div className="space-y-3 pt-1">
            <Toggle checked={f.syncStock} onChange={set("syncStock")} label="স্টকও সিঙ্ক করবে" hint="প্রোডাক্ট সিঙ্কে ওয়েবসাইটের স্টকের সংখ্যা এখানে বসবে। স্টক এখান থেকে হাতে চালালে বন্ধ রাখুন।" />
            <Toggle checked={f.copyImages} onChange={set("copyImages")} label="প্রোডাক্টের ছবি এখানে কপি করবে" hint="চালু থাকলে পুরোনো ওয়েবসাইট বন্ধ হলেও ছবি থাকবে। প্রথমবার সিঙ্কে সময় একটু বেশি লাগে।" />
            <Toggle checked={f.pushStatus} onChange={set("pushStatus")} label="অর্ডারের স্ট্যাটাস ওয়েবসাইটে ফেরত পাঠাবে" hint="এখানে Confirmed / Delivered / Cancelled করলে ওয়েবসাইটের অর্ডারও আপডেট হবে।" />
            <Toggle checked={f.isActive} onChange={set("isActive")} label="Connection চালু" hint="বন্ধ করলে অর্ডার আসবে না, সিঙ্কও হবে না। ডাটা মুছবে না।" />
          </div>
        </div>

        <div className="sticky bottom-0 bg-white border-t border-slate-200 px-5 py-3 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3 h-8 rounded border border-slate-300 text-[12px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">Cancel</button>
          <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 px-3 h-8 rounded bg-secound text-white text-[12px] font-semibold hover:opacity-90 disabled:opacity-60 cursor-pointer">
            {saving && <Loader2 size={13} className="animate-spin" />} Save
          </button>
        </div>
      </form>
    </div>
  );
}

function KeyRow({ label, value, hint, onRegenerate, canManage }) {
  return (
    <div>
      <div className="text-[11px] font-semibold text-slate-600 mb-1">{label}</div>
      <div className="flex gap-1.5">
        <code className="flex-1 min-w-0 truncate px-2 py-1.5 rounded border border-slate-200 bg-slate-50 text-[11.5px] text-slate-800">{value}</code>
        <button type="button" onClick={() => copy(value, `${label} copied`)} className="px-2 rounded border border-slate-300 hover:bg-slate-50 cursor-pointer" title="Copy"><Copy size={13} /></button>
        {onRegenerate && canManage && (
          <button type="button" onClick={onRegenerate} className="px-2 rounded border border-slate-300 hover:bg-slate-50 cursor-pointer" title="নতুন key"><RefreshCw size={13} /></button>
        )}
      </div>
      {hint && <Hint>{hint}</Hint>}
    </div>
  );
}

function ConnectionCard({ c, canManage, onEdit, onChanged, onDeleted }) {
  const [busy, setBusy] = useState("");
  const [showKeys, setShowKeys] = useState(false);
  const [showLogs, setShowLogs] = useState(false);
  const [logs, setLogs] = useState(null);
  const [from, setFrom] = useState("");
  const isWoo = c.platform === "WOOCOMMERCE";
  const running = c.progress?.products || c.progress?.orders;

  const loadLogs = useCallback(() => {
    apiClient(`/api/integrations/${c.id}/logs`).then((r) => setLogs(r?.data || [])).catch(() => setLogs([]));
  }, [c.id]);
  useEffect(() => { if (showLogs) loadLogs(); }, [showLogs, loadLogs, c.lastProductSyncAt, c.lastOrderSyncAt, running]);

  const act = async (key, path, body, okMsg) => {
    setBusy(key);
    try {
      const r = await apiClient(`/api/integrations/${c.id}/${path}`, { method: "POST", body: JSON.stringify(body || {}) });
      toast.success(okMsg || r?.message || "Done");
      onChanged();
      return r;
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy("");
    }
  };

  const test = async () => {
    const r = await act("test", "test", null, "ওয়েবসাইটের সাথে যুক্ত হয়েছে");
    if (r?.data) toast(`ওয়েবসাইটে প্রোডাক্ট: ${r.data.products ?? "—"}, অর্ডার: ${r.data.orders ?? "—"}`, { icon: "🔗" });
  };

  const regenerate = async (field) => {
    const ok = await confirmAction({
      title: field === "apiKey" ? "নতুন API key বানাবেন?" : "নতুন webhook secret বানাবেন?",
      text: "পুরোনোটা সাথে সাথে বন্ধ হয়ে যাবে। ওয়েবসাইটে নতুনটা বসাতে হবে, না হলে অর্ডার আসবে না।",
      confirmText: "হ্যাঁ, নতুন বানান",
    });
    if (ok) act("regen", "regenerate", { field }, "নতুন key তৈরি হয়েছে — ওয়েবসাইটে বসান");
  };

  const remove = async () => {
    const ok = await confirmAction({
      title: `"${c.name}" connection মুছবেন?`,
      text: "ওয়েবসাইট থেকে আর অর্ডার / প্রোডাক্ট আসবে না। আগে আসা প্রোডাক্ট আর অর্ডার এখানে থেকে যাবে।",
      confirmText: "হ্যাঁ, মুছে ফেলুন",
    });
    if (!ok) return;
    try {
      await apiClient(`/api/integrations/${c.id}`, { method: "DELETE" });
      toast.success("Connection মুছে ফেলা হয়েছে");
      onDeleted();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const webhookUrl = `${API_URL}/api/v1/webhooks/woocommerce/${c.id}`;
  const p = c.progress?.products;
  const o = c.progress?.orders;

  return (
    <div className="bg-white rounded-lg border border-slate-200">
      <div className="p-4 flex flex-col lg:flex-row lg:items-start gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[14px] font-bold text-slate-900">{c.name}</h3>
            <span className="px-1.5 py-px rounded text-[11px] font-semibold border border-slate-200 bg-slate-50 text-slate-600">{PLATFORM_LABEL[c.platform]}</span>
            {c.isActive ? (
              <span className="inline-flex items-center gap-1 px-1.5 py-px rounded text-[11px] font-semibold border border-emerald-200 bg-emerald-50 text-emerald-700"><CheckCircle2 size={11} /> চালু</span>
            ) : (
              <span className="px-1.5 py-px rounded text-[11px] font-semibold border border-slate-200 bg-slate-100 text-slate-500">বন্ধ</span>
            )}
          </div>
          <a href={c.baseUrl} target="_blank" rel="noreferrer" className="text-[12px] text-primary hover:underline break-all">{c.baseUrl}</a>

          <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11.5px]">
            <div><div className="text-slate-500">যুক্ত প্রোডাক্ট</div><div className="font-semibold text-slate-800">{c.counts?.PRODUCT || 0}</div></div>
            <div><div className="text-slate-500">আসা অর্ডার</div><div className="font-semibold text-slate-800">{c.counts?.ORDER || 0}</div></div>
            <div><div className="text-slate-500">শেষ প্রোডাক্ট সিঙ্ক</div><div className="font-semibold text-slate-800">{when(c.lastProductSyncAt)}</div></div>
            <div><div className="text-slate-500">শেষ অর্ডার চেক</div><div className="font-semibold text-slate-800">{when(c.lastOrderSyncAt)}</div></div>
          </div>

          {(p || o) && (
            <div className="mt-2 inline-flex items-center gap-2 px-2 py-1 rounded border border-amber-200 bg-amber-50 text-[11.5px] text-amber-800">
              <Loader2 size={12} className="animate-spin" />
              {p && <span>প্রোডাক্ট সিঙ্ক চলছে: {p.done}{p.total ? ` / ${p.total}` : ""}</span>}
              {o && <span>অর্ডার সিঙ্ক চলছে: {o.done}</span>}
            </div>
          )}
          {c.lastError && (
            <div className="mt-2 flex items-start gap-1.5 p-2 rounded border border-rose-200 bg-rose-50 text-[11.5px] text-rose-700">
              <AlertTriangle size={13} className="mt-px shrink-0" /> <span className="break-all">{c.lastError}</span>
            </div>
          )}
        </div>

        {canManage && (
          <div className="flex flex-wrap lg:flex-col gap-1.5 lg:w-44">
            <button onClick={test} disabled={!!busy} className="inline-flex items-center justify-center gap-1.5 px-2.5 h-8 rounded border border-slate-300 text-[12px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer">
              {busy === "test" ? <Loader2 size={13} className="animate-spin" /> : <Test size={13} />} Test connection
            </button>
            <button onClick={() => act("p", "sync-products", null, "প্রোডাক্ট সিঙ্ক শুরু হয়েছে")} disabled={!!busy || !!p || (!isWoo && !c.productsUrl)} title={!isWoo && !c.productsUrl ? "Products URL দেওয়া নেই" : ""} className="inline-flex items-center justify-center gap-1.5 px-2.5 h-8 rounded bg-secound text-white text-[12px] font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer">
              <PackageSearch size={13} /> Product sync
            </button>
            <button onClick={() => act("o", "sync-orders", from ? { from: new Date(from).toISOString() } : null, "অর্ডার সিঙ্ক শুরু হয়েছে")} disabled={!!busy || !!o || (!isWoo && !c.ordersUrl)} title={!isWoo && !c.ordersUrl ? "Orders URL দেওয়া নেই" : ""} className="inline-flex items-center justify-center gap-1.5 px-2.5 h-8 rounded bg-secound text-white text-[12px] font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer">
              <ShoppingCart size={13} /> Order sync
            </button>
            <div className="flex gap-1.5">
              <button onClick={onEdit} className="flex-1 inline-flex items-center justify-center gap-1 px-2 h-8 rounded border border-slate-300 text-[12px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"><Pencil size={12} /> Edit</button>
              <button onClick={remove} className="px-2 h-8 rounded border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer" title="Delete"><Trash2 size={13} /></button>
            </div>
          </div>
        )}
      </div>

      {canManage && (isWoo || c.ordersUrl) && (
        <div className="px-4 pb-3 -mt-1">
          <label className="text-[11px] text-slate-600 inline-flex flex-wrap items-center gap-2">
            অর্ডার সিঙ্ক কোন তারিখ থেকে:
            <input type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} className="px-2 py-1 border border-slate-300 rounded text-[11.5px]" />
          </label>
          <Hint>খালি রাখলে শেষ চেকের পর থেকে আসে। তারিখ দিলে সেই সময় থেকে সব অর্ডার দেখা হবে — আগে আসা অর্ডার আবার আসবে না।</Hint>
        </div>
      )}

      <div className="border-t border-slate-100 flex">
        <button onClick={() => setShowKeys((v) => !v)} className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 text-[12px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer">
          <KeyRound size={13} /> Key ও সেটআপ লিংক {showKeys ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>
        <button onClick={() => setShowLogs((v) => !v)} className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 text-[12px] font-semibold text-slate-600 hover:bg-slate-50 border-l border-slate-100 cursor-pointer">
          <History size={13} /> সিঙ্ক হিস্টোরি {showLogs ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>
      </div>

      {showKeys && (
        <div className="border-t border-slate-100 p-4 grid gap-3 md:grid-cols-2">
          {c.platform === "WP_PLUGIN" && (
            <>
              <KeyRow label="Admin API URL (প্লাগইনে বসান)" value={API_URL} hint="WordPress → Settings → Store Admin Connect → Admin API URL ঘরে এটা।" />
              <div className="text-[11.5px] text-slate-600">
                <div className="text-[11px] font-semibold text-slate-600 mb-1">WordPress প্লাগইন</div>
                <a href={PLUGIN_ZIP} download className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded bg-secound text-white text-[12px] font-semibold hover:opacity-90">store-admin-connect.zip ডাউনলোড</a>
                <Hint>Plugins → Add New → Upload Plugin দিয়ে ইনস্টল করে Activate করুন। {c.statusWebhookUrl ? "প্লাগইন যুক্ত হয়েছে।" : "প্লাগইন এখনো যুক্ত হয়নি।"}</Hint>
              </div>
            </>
          )}
          {isWoo && (
            <KeyRow label="Webhook delivery URL" value={webhookUrl} hint="WooCommerce → Settings → Advanced → Webhooks → Add webhook। Topic: Order created (আর আরেকটা Order updated)। Delivery URL এ এটা, Secret এ নিচের webhook secret। তাহলে অর্ডার সাথে সাথে চলে আসবে।" />
          )}
          <KeyRow label="Webhook secret" value={c.webhookSecret} canManage={canManage} onRegenerate={() => regenerate("webhookSecret")} hint={isWoo ? "WooCommerce webhook এর Secret ঘরে এটা বসান।" : c.platform === "WP_PLUGIN" ? "প্লাগইন এটা নিজে নিয়ে নেয় — কোথাও বসাতে হবে না।" : "স্ট্যাটাস পাঠালে X-Signature হেডারে এই secret দিয়ে সই করা থাকে — ওয়েবসাইট এটা দিয়ে যাচাই করবে।"} />
          <KeyRow label="API key" value={c.apiKey} canManage={canManage} onRegenerate={() => regenerate("apiKey")} hint="প্লাগইনের API key ঘরে, অথবা ওয়েবসাইট নিজে অর্ডার / প্রোডাক্ট পাঠালে x-api-key হেডারে এটা দেবে। গোপন রাখুন — ব্রাউজারের কোডে নয়, শুধু সার্ভারে।" />
          <KeyRow label="API base URL" value={`${API_URL}/api/v1`} hint="ডেভেলপারের জন্য: POST /orders, GET /orders/{id}, POST /products, GET /ping।" />
        </div>
      )}

      {showLogs && (
        <div className="border-t border-slate-100 p-4 overflow-x-auto">
          {logs === null ? (
            <p className="text-[12px] text-slate-400">Loading…</p>
          ) : !logs.length ? (
            <p className="text-[12px] text-slate-500">এখনো কোনো সিঙ্ক হয়নি।</p>
          ) : (
            <table className="w-full text-[11.5px]">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-100">
                  <th className="py-1.5 pr-3 font-semibold">সময়</th>
                  <th className="py-1.5 pr-3 font-semibold">কী</th>
                  <th className="py-1.5 pr-3 font-semibold">কীভাবে</th>
                  <th className="py-1.5 pr-3 font-semibold">নতুন</th>
                  <th className="py-1.5 pr-3 font-semibold">আপডেট</th>
                  <th className="py-1.5 pr-3 font-semibold">বাদ</th>
                  <th className="py-1.5 pr-3 font-semibold">ব্যর্থ</th>
                  <th className="py-1.5 font-semibold">Message</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id} className="border-b border-slate-50 align-top">
                    <td className="py-1.5 pr-3 whitespace-nowrap">{when(l.createdAt)}</td>
                    <td className="py-1.5 pr-3 whitespace-nowrap">{{ PRODUCTS: "প্রোডাক্ট", ORDERS: "মিস হওয়া অর্ডার", ORDER_IN: "নতুন অর্ডার", STATUS: "স্ট্যাটাস পাঠানো" }[l.type] || l.type}</td>
                    <td className="py-1.5 pr-3 whitespace-nowrap">{{ MANUAL: "বাটন", AUTO: "নিজে থেকে", WEBHOOK: "Webhook", API: "API" }[l.trigger] || l.trigger}</td>
                    <td className="py-1.5 pr-3">{l.created}</td>
                    <td className="py-1.5 pr-3">{l.updated}</td>
                    <td className="py-1.5 pr-3">{l.skipped}</td>
                    <td className={`py-1.5 pr-3 ${l.failed ? "text-rose-600 font-semibold" : ""}`}>{l.failed}</td>
                    <td className={`py-1.5 whitespace-pre-wrap break-all ${l.ok ? "text-slate-600" : "text-rose-600"}`}>{l.message || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <Hint>বাদ = আগে থেকে আছে বা নিতে হয় না (যেমন পেমেন্ট বাকি অর্ডার)। ব্যর্থ হলে কারণ মেসেজে লেখা থাকে; মিস হওয়া অর্ডার চেক পরের বার আবার চেষ্টা করে।</Hint>
        </div>
      )}
    </div>
  );
}

export default function WebsiteConnectPage() {
  const { hasPermission } = usePermission();
  const canManage = hasPermission("integrations.manage");
  const [rows, setRows] = useState(null);
  const [editing, setEditing] = useState(null); // null | {} | connection

  const load = useCallback(() => {
    apiClient("/api/integrations")
      .then((r) => setRows(Array.isArray(r?.data) ? r.data : []))
      .catch((e) => { toast.error(e.message); setRows([]); });
  }, []);
  useEffect(() => { load(); }, [load]);

  // while a sync runs, refresh every 3s to show progress
  const anyRunning = useMemo(() => (rows || []).some((c) => c.progress?.products || c.progress?.orders), [rows]);
  useEffect(() => {
    if (!anyRunning) return;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [anyRunning, load]);

  return (
    <div className="space-y-5 pb-16">
      <div className="flex flex-col sm:flex-row sm:items-end gap-3">
        <div className="flex-1">
          <div className="flex items-center gap-2 text-primary text-[11px] font-semibold uppercase tracking-wider mb-1"><PlugZap size={13} /> Integration</div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">Website Connect</h1>
          <p className="text-[12.5px] text-slate-500 mt-0.5">
            আপনার আগের ওয়েবসাইট (WooCommerce / Next.js / Node) এই অ্যাডমিনের সাথে যুক্ত করুন: প্রোডাক্ট আর ছবি একবারে নিয়ে আসুন, ওয়েবসাইটের অর্ডার সাথে সাথে এখানে আসবে, কোনো অর্ডার মিস হবে না।
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/website-connect/guide" className="inline-flex items-center gap-1.5 px-3 h-8 rounded border border-slate-300 text-[12px] font-semibold text-slate-700 hover:bg-slate-50">
            <BookOpenText size={13} /> বাংলা ম্যানুয়াল
          </Link>
          {canManage && (
            <button onClick={() => setEditing({})} className="inline-flex items-center gap-1.5 px-3 h-8 rounded bg-secound text-white text-[12px] font-semibold hover:opacity-90 cursor-pointer">
              <Plus size={13} /> ওয়েবসাইট যুক্ত করুন
            </button>
          )}
        </div>
      </div>

      {rows === null ? (
        <div className="bg-white rounded-lg border border-slate-200 p-8 text-center text-[12px] text-slate-400">Loading…</div>
      ) : !rows.length ? (
        <div className="bg-white rounded-lg border border-dashed border-slate-300 p-8 text-center">
          <PlugZap size={28} className="mx-auto text-slate-300" />
          <p className="mt-2 text-[13px] font-semibold text-slate-700">এখনো কোনো ওয়েবসাইট যুক্ত করা হয়নি</p>
          <p className="text-[12px] text-slate-500 mt-1">&quot;ওয়েবসাইট যুক্ত করুন&quot; এ ক্লিক করুন। কীভাবে করবেন তা <Link href="/website-connect/guide" className="text-primary font-semibold hover:underline">বাংলা ম্যানুয়াল</Link> এ ধাপে ধাপে লেখা আছে।</p>
        </div>
      ) : (
        rows.map((c) => (
          <ConnectionCard key={c.id} c={c} canManage={canManage} onEdit={() => setEditing(c)} onChanged={load} onDeleted={load} />
        ))
      )}

      {editing && (
        <ConnectionForm
          initial={editing.id ? editing : null}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}
    </div>
  );
}
