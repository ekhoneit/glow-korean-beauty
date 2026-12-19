"use client";

// Meta Ads Manager data (read only): Ad Account ID + a token with ads_read. Powers Marketing → Ads Manager.
// The token is stored encrypted on the server and checked against Meta before it is saved.
import { useEffect, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import toast from "react-hot-toast";
import { BarChart3, Eye, EyeOff, Copy, Check, RefreshCw, Trash2, ChevronDown, ExternalLink } from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import { confirmAction } from "@/lib/confirm";

const inputCls =
  "w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-md text-sm font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary";

const when = (iso) => (iso ? new Date(iso).toLocaleString() : "—");

export default function MetaAdsConnectionCard() {
  const { data, mutate, isLoading } = useSWR("/api/ads-manager/meta/settings", (u) => apiClient(u).then((r) => r.data));
  const [form, setForm] = useState({ adAccountId: "", accessToken: "", apiVersion: "v24.0" });
  const [shownToken, setShownToken] = useState(null);
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState(false);
  const [help, setHelp] = useState(false);
  const [advanced, setAdvanced] = useState(false);

  useEffect(() => {
    if (data) setForm({ adAccountId: data.adAccountId || "", accessToken: "", apiVersion: data.apiVersion || "v24.0" });
  }, [data]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const save = async (e) => {
    e.preventDefault();
    if (!form.adAccountId.trim()) return toast.error("Enter the Ad Account ID");
    if (!form.accessToken && !data?.tokenSet) return toast.error("Paste the access token");
    setBusy("save");
    try {
      const r = await apiClient("/api/ads-manager/meta/settings", { method: "PUT", body: JSON.stringify(form) });
      setShownToken(null);
      await mutate();
      toast.success(r.message, { duration: 6000 });
    } catch (err) {
      toast.error(err.message || "Could not save", { duration: 9000 });
    } finally {
      setBusy("");
    }
  };

  const test = async () => {
    setBusy("test");
    try {
      const r = await apiClient("/api/ads-manager/meta/settings/test", { method: "POST" });
      toast.success(r.message, { duration: 6000 });
    } catch (err) {
      toast.error(err.message, { duration: 9000 });
    } finally {
      setBusy("");
      mutate();
    }
  };

  const reveal = async () => {
    if (shownToken !== null) return setShownToken(null);
    try {
      const r = await apiClient("/api/ads-manager/meta/settings/reveal");
      setShownToken(r.data?.value || "");
    } catch (err) {
      toast.error(err.message);
    }
  };

  const copyToken = async () => {
    try {
      const value = shownToken ?? (await apiClient("/api/ads-manager/meta/settings/reveal")).data?.value;
      await navigator.clipboard.writeText(value || "");
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      toast.error(err.message || "Could not copy");
    }
  };

  const disconnect = async () => {
    if (!(await confirmAction({ title: "Disconnect Meta Ads?", text: "The Ads Manager dashboard stops showing Facebook and Instagram ads until it is connected again. Your ads keep running.", confirmText: "Disconnect" }))) return;
    setBusy("delete");
    try {
      await apiClient("/api/ads-manager/meta/settings", { method: "DELETE" });
      setShownToken(null);
      await mutate();
      toast.success("Meta Ads disconnected");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy("");
    }
  };

  const status = !data?.connected
    ? { cls: "text-slate-500 bg-slate-50 border-slate-200", text: "Not connected" }
    : data.lastStatus === "error"
      ? { cls: "text-rose-700 bg-rose-50 border-rose-200", text: "Error" }
      : { cls: "text-emerald-700 bg-emerald-50 border-emerald-200", text: "Connected" };

  return (
    <form onSubmit={save} className="bg-white rounded-lg border border-slate-200 p-5 sm:p-6 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <BarChart3 size={16} className="text-primary" /> Meta Ads Manager (ad results)
          </label>
          <p className="text-xs text-slate-500 mt-1">
            Shows every Facebook and Instagram campaign, ad set and ad with its status, spend and results in Marketing → Ads Manager, for any date range. Read only: nothing here can change or stop an ad.
          </p>
        </div>
        <span className={`text-[11px] font-semibold border px-2 py-0.5 rounded shrink-0 ${status.cls}`}>{status.text}</span>
      </div>

      {data?.connected && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
          <span className="text-slate-700">
            Ad account: <b>{data.accountName || "—"}</b> · act_{data.adAccountId} · {data.currency || "—"} · last checked {when(data.lastTestedAt)}
          </span>
          <Link href="/marketing/ads-manager" className="inline-flex items-center gap-1 font-semibold text-primary">
            Open Ads Manager <ExternalLink size={12} />
          </Link>
        </div>
      )}
      {data?.lastStatus === "error" && data.lastError && (
        <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-3 py-2 break-words">Last error from Meta: {data.lastError}</p>
      )}

      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <span className="block text-xs font-semibold text-slate-700 mb-1">Ad Account ID</span>
          <input type="text" inputMode="numeric" placeholder="e.g. 1234567890123456" value={form.adAccountId}
            onChange={(e) => set("adAccountId", e.target.value.trim())} disabled={isLoading} className={inputCls} />
          <p className="text-[11px] text-slate-500 mt-1">The number after <b>act=</b> in the Ads Manager address bar. “act_” is added for you.</p>
        </div>
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-semibold text-slate-700">Access token (ads_read)</span>
            {data?.tokenSet && (
              <div className="flex items-center gap-3 text-xs">
                <button type="button" onClick={reveal} className="inline-flex items-center gap-1 text-slate-600 hover:text-primary cursor-pointer">
                  {shownToken !== null ? <EyeOff size={13} /> : <Eye size={13} />} {shownToken !== null ? "Hide" : "Show"}
                </button>
                <button type="button" onClick={copyToken} className="inline-flex items-center gap-1 text-slate-600 hover:text-primary cursor-pointer">
                  {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? "Copied" : "Copy"}
                </button>
              </div>
            )}
          </div>
          {shownToken !== null ? (
            <textarea readOnly value={shownToken} rows={2} className={`${inputCls} text-xs bg-slate-50 break-all`} />
          ) : (
            <textarea rows={2} value={form.accessToken} onChange={(e) => set("accessToken", e.target.value.trim())} disabled={isLoading}
              placeholder={data?.tokenSet ? `Saved (${data.tokenMasked}). Leave empty to keep it.` : "EAAG... (System user token with ads_read)"}
              className={`${inputCls} text-xs break-all`} />
          )}
          <p className="text-[11px] text-slate-500 mt-1">Stored encrypted on the server. Checked with Meta before saving.</p>
        </div>
      </div>

      <button type="button" onClick={() => setAdvanced((a) => !a)} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 cursor-pointer">
        <ChevronDown size={14} className={`transition-transform ${advanced ? "rotate-180" : ""}`} /> Advanced
      </button>
      {advanced && (
        <div className="max-w-xs">
          <span className="block text-xs font-semibold text-slate-700 mb-1">Graph API version</span>
          <input type="text" value={form.apiVersion} onChange={(e) => set("apiVersion", e.target.value.trim())} className={inputCls} />
          <p className="text-[11px] text-slate-500 mt-1">Change only if Meta says this version is no longer supported.</p>
        </div>
      )}

      <button type="button" onClick={() => setHelp((h) => !h)} className="inline-flex items-center gap-1 text-xs font-semibold text-primary cursor-pointer ml-4">
        <ChevronDown size={14} className={`transition-transform ${help ? "rotate-180" : ""}`} /> How do I connect?
      </button>
      {help && (
        <ol className="text-xs text-slate-600 leading-relaxed font-hind list-decimal pl-5 space-y-1 bg-slate-50 border border-slate-200 rounded-md p-3">
          <li><b>Ad Account ID:</b> Ads Manager খুলুন → ব্রাউজারের ঠিকানায় <b>act=</b> এর পরের নম্বরটি কপি করুন (যেমন 1234567890123456)।</li>
          <li><b>Business Settings</b> (business.facebook.com/settings) → <b>Users → System users</b> → <b>Add</b> → নাম দিন, Role: Admin বা Employee।</li>
          <li>সেই system user-এ <b>Assign assets</b> → <b>Ad accounts</b> → আপনার অ্যাড অ্যাকাউন্ট বাছুন → <b>View performance</b> অনুমতি দিন।</li>
          <li><b>Generate new token</b> → আপনার App বাছুন → Expiration: <b>Never</b> → Permission-এ <b>ads_read</b> টিক দিন → Generate → টোকেন কপি করুন।</li>
          <li>এখানে Ad Account ID ও টোকেন পেস্ট করে <b>Save & connect</b> চাপুন। ঠিক থাকলে অ্যাড অ্যাকাউন্টের নাম দেখাবে।</li>
          <li>নোট: Conversions API-এর টোকেন সাধারণত এখানে কাজ করে না, কারণ তাতে ads_read থাকে না — আলাদা টোকেন লাগবে।</li>
        </ol>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {data?.tokenSet && (
          <>
            <button type="button" onClick={disconnect} disabled={!!busy}
              className="inline-flex items-center gap-1.5 px-3 h-10 rounded-md border border-rose-200 text-rose-600 text-sm font-semibold hover:bg-rose-50 disabled:opacity-60 cursor-pointer">
              <Trash2 size={15} /> Disconnect
            </button>
            <button type="button" onClick={test} disabled={!!busy}
              className="inline-flex items-center gap-1.5 px-4 h-10 rounded-md border border-slate-300 text-slate-700 text-sm font-semibold hover:bg-slate-50 disabled:opacity-60 cursor-pointer">
              <RefreshCw size={15} className={busy === "test" ? "animate-spin" : ""} /> {busy === "test" ? "Checking..." : "Test connection"}
            </button>
          </>
        )}
        <button type="submit" disabled={!!busy || isLoading}
          className="inline-flex items-center gap-2 px-5 h-10 rounded-md bg-primary text-white text-sm font-semibold hover:bg-primary-hover disabled:opacity-60 cursor-pointer">
          <Check size={16} /> {busy === "save" ? "Checking with Meta..." : "Save & connect"}
        </button>
      </div>
    </form>
  );
}
