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
import { useAdminLang, LangToggle } from "@/lib/adminLang";
import { TEXT } from "./text";

const API_URL = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/+$/, "");

const PLUGIN_ZIP = "/downloads/store-admin-connect.zip";

const when = (d) => (d ? new Date(d).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");

const copy = async (text, what, t) => {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(what);
  } catch {
    toast.error(t.copyFail);
  }
};

// small help line under every input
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

function ConnectionForm({ initial, onClose, onSaved, t }) {
  const [f, setF] = useState(() => ({ ...EMPTY, ...(initial || {}) }));
  const [saving, setSaving] = useState(false);
  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v?.target ? v.target.value : v }));
  const isWoo = f.platform === "WOOCOMMERCE";
  const isPlugin = f.platform === "WP_PLUGIN";

  const save = async (e) => {
    e.preventDefault();
    if (!f.name.trim()) return toast.error(t.needName);
    if (!/^https?:\/\//i.test(f.baseUrl.trim())) return toast.error(t.needUrl);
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
      toast.success(t.saved);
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
          <h2 className="text-[15px] font-bold text-slate-900">{initial?.id ? t.editTitle : t.newTitle}</h2>
          <button type="button" onClick={onClose} className="p-1.5 rounded hover:bg-slate-100 cursor-pointer"><X size={16} /></button>
        </div>

        <div className="p-5 space-y-4">
          <Field label={t.name} hint={t.nameHint}>
            <input className={inputCls} value={f.name} onChange={set("name")} placeholder="Main Website" />
          </Field>

          <Field label={t.type} hint={t.typeHint}>
            <select className={inputCls} value={f.platform} onChange={set("platform")} disabled={Boolean(initial?.id)}>
              <option value="WP_PLUGIN">{t.platform.WP_PLUGIN}</option>
              <option value="WOOCOMMERCE">{t.platform.WOOCOMMERCE}</option>
              <option value="CUSTOM">{t.platform.CUSTOM}</option>
            </select>
          </Field>

          <Field label={t.url} hint={t.urlHint}>
            <input className={inputCls} value={f.baseUrl} onChange={set("baseUrl")} placeholder="https://www.example.com" />
          </Field>

          {isPlugin ? (
            <div className="p-3 rounded border border-amber-200 bg-amber-50 text-[11.5px] text-amber-900 leading-relaxed space-y-1.5">
              <p>{t.pluginAfterSave}</p>
              <ol className="list-decimal pl-4 space-y-1">
                <li>{t.pluginStep1(<a href={PLUGIN_ZIP} download className="font-semibold text-primary underline">store-admin-connect.zip</a>)}</li>
                <li>{t.pluginStep2}</li>
                <li>{t.pluginStep3}</li>
              </ol>
              <p>{t.pluginRest}</p>
            </div>
          ) : isWoo ? (
            <>
              <div className="p-3 rounded border border-amber-200 bg-amber-50 text-[11.5px] text-amber-900 leading-relaxed">
                {t.wooBox}
              </div>
              <Field label={t.ck} hint={t.ckHint}>
                <input className={inputCls} value={f.consumerKey} onChange={set("consumerKey")} placeholder={initial?.consumerKey || "ck_xxxxxxxx"} autoComplete="off" />
              </Field>
              <Field label={t.cs} hint={t.csHint}>
                <input className={inputCls} value={f.consumerSecret} onChange={set("consumerSecret")} placeholder={initial?.hasConsumerSecret ? "•••••••• (saved)" : "cs_xxxxxxxx"} autoComplete="off" type="password" />
              </Field>
            </>
          ) : (
            <>
              <div className="p-3 rounded border border-amber-200 bg-amber-50 text-[11.5px] text-amber-900 leading-relaxed">
                {t.customBox}
              </div>
              <Field label={t.productsUrl} hint={t.productsUrlHint}>
                <input className={inputCls} value={f.productsUrl} onChange={set("productsUrl")} placeholder="https://www.example.com/api/products" />
              </Field>
              <Field label={t.ordersUrl} hint={t.ordersUrlHint}>
                <input className={inputCls} value={f.ordersUrl} onChange={set("ordersUrl")} placeholder="https://www.example.com/api/orders" />
              </Field>
              <Field label={t.authHeader} hint={t.authHeaderHint}>
                <input className={inputCls} value={f.authHeader} onChange={set("authHeader")} placeholder={initial?.hasAuthHeader ? "•••••••• (saved)" : "Authorization: Bearer xxxx"} autoComplete="off" />
              </Field>
              <Field label={t.statusUrl} hint={t.statusUrlHint}>
                <input className={inputCls} value={f.statusWebhookUrl} onChange={set("statusWebhookUrl")} placeholder="https://www.example.com/api/order-status" />
              </Field>
            </>
          )}

          <Field label={t.autoSync} hint={t.autoSyncHint}>
            <input type="number" min={0} max={1440} className={inputCls} value={f.autoOrderSyncMinutes} onChange={set("autoOrderSyncMinutes")} />
          </Field>

          <div className="space-y-3 pt-1">
            <Toggle checked={f.syncStock} onChange={set("syncStock")} label={t.syncStock} hint={t.syncStockHint} />
            <Toggle checked={f.copyImages} onChange={set("copyImages")} label={t.copyImages} hint={t.copyImagesHint} />
            <Toggle checked={f.pushStatus} onChange={set("pushStatus")} label={t.pushStatus} hint={t.pushStatusHint} />
            <Toggle checked={f.isActive} onChange={set("isActive")} label={t.active} hint={t.activeHint} />
          </div>
        </div>

        <div className="sticky bottom-0 bg-white border-t border-slate-200 px-5 py-3 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3 h-8 rounded border border-slate-300 text-[12px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">{t.cancel}</button>
          <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 px-3 h-8 rounded bg-secound text-white text-[12px] font-semibold hover:opacity-90 disabled:opacity-60 cursor-pointer">
            {saving && <Loader2 size={13} className="animate-spin" />} {t.save}
          </button>
        </div>
      </form>
    </div>
  );
}

function KeyRow({ label, value, hint, onRegenerate, canManage, t }) {
  return (
    <div>
      <div className="text-[11px] font-semibold text-slate-600 mb-1">{label}</div>
      <div className="flex gap-1.5">
        <code className="flex-1 min-w-0 truncate px-2 py-1.5 rounded border border-slate-200 bg-slate-50 text-[11.5px] text-slate-800">{value}</code>
        <button type="button" onClick={() => copy(value, t.copied(label), t)} className="px-2 rounded border border-slate-300 hover:bg-slate-50 cursor-pointer" title="Copy"><Copy size={13} /></button>
        {onRegenerate && canManage && (
          <button type="button" onClick={onRegenerate} className="px-2 rounded border border-slate-300 hover:bg-slate-50 cursor-pointer" title={t.newKey}><RefreshCw size={13} /></button>
        )}
      </div>
      {hint && <Hint>{hint}</Hint>}
    </div>
  );
}

function ConnectionCard({ c, canManage, onEdit, onChanged, onDeleted, t }) {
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
    const r = await act("test", "test", null, t.connectedOk);
    if (r?.data) toast(t.testResult(r.data.products ?? "—", r.data.orders ?? "—"), { icon: "🔗" });
  };

  const regenerate = async (field) => {
    const ok = await confirmAction({
      title: field === "apiKey" ? t.regenApi : t.regenSecret,
      text: t.regenText,
      confirmText: t.regenYes,
    });
    if (ok) act("regen", "regenerate", { field }, t.regenDone);
  };

  const remove = async () => {
    const ok = await confirmAction({
      title: t.delTitle(c.name),
      text: t.delText,
      confirmText: t.delYes,
    });
    if (!ok) return;
    try {
      await apiClient(`/api/integrations/${c.id}`, { method: "DELETE" });
      toast.success(t.deleted);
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
            <span className="px-1.5 py-px rounded text-[11px] font-semibold border border-slate-200 bg-slate-50 text-slate-600">{t.platform[c.platform]}</span>
            {c.isActive ? (
              <span className="inline-flex items-center gap-1 px-1.5 py-px rounded text-[11px] font-semibold border border-emerald-200 bg-emerald-50 text-emerald-700"><CheckCircle2 size={11} /> {t.on}</span>
            ) : (
              <span className="px-1.5 py-px rounded text-[11px] font-semibold border border-slate-200 bg-slate-100 text-slate-500">{t.off}</span>
            )}
          </div>
          <a href={c.baseUrl} target="_blank" rel="noreferrer" className="text-[12px] text-primary hover:underline break-all">{c.baseUrl}</a>

          <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11.5px]">
            <div><div className="text-slate-500">{t.linkedProducts}</div><div className="font-semibold text-slate-800">{c.counts?.PRODUCT || 0}</div></div>
            <div><div className="text-slate-500">{t.ordersIn}</div><div className="font-semibold text-slate-800">{c.counts?.ORDER || 0}</div></div>
            <div><div className="text-slate-500">{t.lastProductSync}</div><div className="font-semibold text-slate-800">{when(c.lastProductSyncAt)}</div></div>
            <div><div className="text-slate-500">{t.lastOrderCheck}</div><div className="font-semibold text-slate-800">{when(c.lastOrderSyncAt)}</div></div>
          </div>

          {(p || o) && (
            <div className="mt-2 inline-flex items-center gap-2 px-2 py-1 rounded border border-amber-200 bg-amber-50 text-[11.5px] text-amber-800">
              <Loader2 size={12} className="animate-spin" />
              {p && <span>{t.productSyncRunning} {p.done}{p.total ? ` / ${p.total}` : ""}</span>}
              {o && <span>{t.orderSyncRunning} {o.done}</span>}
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
              {busy === "test" ? <Loader2 size={13} className="animate-spin" /> : <Test size={13} />} {t.test}
            </button>
            <button onClick={() => act("p", "sync-products", null, t.productSyncStarted)} disabled={!!busy || !!p || (!isWoo && !c.productsUrl)} title={!isWoo && !c.productsUrl ? t.noProductsUrl : ""} className="inline-flex items-center justify-center gap-1.5 px-2.5 h-8 rounded bg-secound text-white text-[12px] font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer">
              <PackageSearch size={13} /> {t.productSync}
            </button>
            <button onClick={() => act("o", "sync-orders", from ? { from: new Date(from).toISOString() } : null, t.orderSyncStarted)} disabled={!!busy || !!o || (!isWoo && !c.ordersUrl)} title={!isWoo && !c.ordersUrl ? t.noOrdersUrl : ""} className="inline-flex items-center justify-center gap-1.5 px-2.5 h-8 rounded bg-secound text-white text-[12px] font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer">
              <ShoppingCart size={13} /> {t.orderSync}
            </button>
            <div className="flex gap-1.5">
              <button onClick={onEdit} className="flex-1 inline-flex items-center justify-center gap-1 px-2 h-8 rounded border border-slate-300 text-[12px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"><Pencil size={12} /> {t.edit}</button>
              <button onClick={remove} className="px-2 h-8 rounded border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer" title={t.del}><Trash2 size={13} /></button>
            </div>
          </div>
        )}
      </div>

      {canManage && (isWoo || c.ordersUrl) && (
        <div className="px-4 pb-3 -mt-1">
          <label className="text-[11px] text-slate-600 inline-flex flex-wrap items-center gap-2">
            {t.fromDate}
            <input type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} className="px-2 py-1 border border-slate-300 rounded text-[11.5px]" />
          </label>
          <Hint>{t.fromDateHint}</Hint>
        </div>
      )}

      <div className="border-t border-slate-100 flex">
        <button onClick={() => setShowKeys((v) => !v)} className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 text-[12px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer">
          <KeyRound size={13} /> {t.keys} {showKeys ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>
        <button onClick={() => setShowLogs((v) => !v)} className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 text-[12px] font-semibold text-slate-600 hover:bg-slate-50 border-l border-slate-100 cursor-pointer">
          <History size={13} /> {t.history} {showLogs ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>
      </div>

      {showKeys && (
        <div className="border-t border-slate-100 p-4 grid gap-3 md:grid-cols-2">
          {c.platform === "WP_PLUGIN" && (
            <>
              <KeyRow t={t} label={t.adminApiUrl} value={API_URL} hint={t.adminApiUrlHint} />
              <div className="text-[11.5px] text-slate-600">
                <div className="text-[11px] font-semibold text-slate-600 mb-1">{t.plugin}</div>
                <a href={PLUGIN_ZIP} download className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded bg-secound text-white text-[12px] font-semibold hover:opacity-90">{t.pluginDownload}</a>
                <Hint>{t.pluginInstall} {c.statusWebhookUrl ? t.pluginLinked : t.pluginNotLinked}</Hint>
              </div>
            </>
          )}
          {isWoo && (
            <KeyRow t={t} label="Webhook delivery URL" value={webhookUrl} hint={t.webhookUrlHint} />
          )}
          <KeyRow t={t} label="Webhook secret" value={c.webhookSecret} canManage={canManage} onRegenerate={() => regenerate("webhookSecret")} hint={isWoo ? t.secretWoo : c.platform === "WP_PLUGIN" ? t.secretPlugin : t.secretCustom} />
          <KeyRow t={t} label="API key" value={c.apiKey} canManage={canManage} onRegenerate={() => regenerate("apiKey")} hint={t.apiKeyHint} />
          <KeyRow t={t} label="API base URL" value={`${API_URL}/api/v1`} hint={t.apiBaseHint} />
        </div>
      )}

      {showLogs && (
        <div className="border-t border-slate-100 p-4 overflow-x-auto">
          {logs === null ? (
            <p className="text-[12px] text-slate-400">{t.loading}</p>
          ) : !logs.length ? (
            <p className="text-[12px] text-slate-500">{t.noSync}</p>
          ) : (
            <table className="w-full text-[11.5px]">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-100">
                  {t.cols.map((h, i) => (
                    <th key={h} className={`py-1.5 font-semibold ${i < t.cols.length - 1 ? "pr-3" : ""}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id} className="border-b border-slate-50 align-top">
                    <td className="py-1.5 pr-3 whitespace-nowrap">{when(l.createdAt)}</td>
                    <td className="py-1.5 pr-3 whitespace-nowrap">{t.logType[l.type] || l.type}</td>
                    <td className="py-1.5 pr-3 whitespace-nowrap">{t.logTrigger[l.trigger] || l.trigger}</td>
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
          <Hint>{t.logHint}</Hint>
        </div>
      )}
    </div>
  );
}

export default function WebsiteConnectPage() {
  const { hasPermission } = usePermission();
  const canManage = hasPermission("integrations.manage");
  const [lang, setLang] = useAdminLang();
  const t = TEXT[lang];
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
          <div className="flex items-center gap-2 text-primary text-[11px] font-semibold uppercase tracking-wider mb-1"><PlugZap size={13} /> {t.eyebrow}</div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">Website Connect</h1>
          <p className="text-[12.5px] text-slate-500 mt-0.5">
            {t.intro}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <LangToggle lang={lang} setLang={setLang} />
          <Link href="/website-connect/guide" className="inline-flex items-center gap-1.5 px-3 h-8 rounded border border-slate-300 text-[12px] font-semibold text-slate-700 hover:bg-slate-50">
            <BookOpenText size={13} /> {t.manual}
          </Link>
          {canManage && (
            <button onClick={() => setEditing({})} className="inline-flex items-center gap-1.5 px-3 h-8 rounded bg-secound text-white text-[12px] font-semibold hover:opacity-90 cursor-pointer">
              <Plus size={13} /> {t.add}
            </button>
          )}
        </div>
      </div>

      {rows === null ? (
        <div className="bg-white rounded-lg border border-slate-200 p-8 text-center text-[12px] text-slate-400">{t.loading}</div>
      ) : !rows.length ? (
        <div className="bg-white rounded-lg border border-dashed border-slate-300 p-8 text-center">
          <PlugZap size={28} className="mx-auto text-slate-300" />
          <p className="mt-2 text-[13px] font-semibold text-slate-700">{t.emptyTitle}</p>
          <p className="text-[12px] text-slate-500 mt-1">{t.emptyText(<Link href="/website-connect/guide" className="text-primary font-semibold hover:underline">{t.manualLink}</Link>)}</p>
        </div>
      ) : (
        rows.map((c) => (
          <ConnectionCard key={c.id} t={t} c={c} canManage={canManage} onEdit={() => setEditing(c)} onChanged={load} onDeleted={load} />
        ))
      )}

      {editing && (
        <ConnectionForm
          t={t}
          initial={editing.id ? editing : null}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}
    </div>
  );
}
