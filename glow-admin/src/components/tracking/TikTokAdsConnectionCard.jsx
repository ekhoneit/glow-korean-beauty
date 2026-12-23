"use client";

// TikTok Ads (read only): Advertiser ID + a long-term access token of a TikTok For Business app.
// Powers TikTok spend in the ROI dashboard, Ads P&L and accounting. Checked against TikTok before it is saved.
import { useEffect, useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Music2, RefreshCw, Trash2, ChevronDown, ExternalLink } from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import { confirmAction } from "@/lib/confirm";

const inputCls =
  "w-full px-3 py-2 bg-white border border-slate-300 rounded-md text-sm font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary";
const when = (iso) => (iso ? new Date(iso).toLocaleString() : "—");

export default function TikTokAdsConnectionCard() {
  const { data, mutate } = useSWR("/api/ads-manager/tiktok/settings", (u) => apiClient(u).then((r) => r.data));
  const [form, setForm] = useState({ advertiserId: "", accessToken: "" });
  const [busy, setBusy] = useState("");
  const [help, setHelp] = useState(false);

  useEffect(() => {
    if (data) setForm({ advertiserId: data.advertiserId || "", accessToken: "" });
  }, [data]);

  const save = async (e) => {
    e.preventDefault();
    if (!form.advertiserId.trim()) return toast.error("Enter the Advertiser ID");
    if (!form.accessToken && !data?.tokenSet) return toast.error("Paste the access token");
    setBusy("save");
    try {
      const r = await apiClient("/api/ads-manager/tiktok/settings", { method: "PUT", body: JSON.stringify(form) });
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
      const r = await apiClient("/api/ads-manager/tiktok/settings/test", { method: "POST" });
      toast.success(r.message, { duration: 6000 });
    } catch (err) {
      toast.error(err.message, { duration: 9000 });
    } finally {
      setBusy("");
      mutate();
    }
  };
  const disconnect = async () => {
    if (!(await confirmAction({ title: "Disconnect TikTok Ads?", text: "TikTok spend stops updating in the ROI dashboard and Ads P&L. Days already saved stay. Your ads keep running.", confirmText: "Disconnect" }))) return;
    setBusy("delete");
    try {
      await apiClient("/api/ads-manager/tiktok/settings", { method: "DELETE" });
      await mutate();
      toast.success("TikTok Ads disconnected");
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
            <Music2 size={16} className="text-primary" /> TikTok Ads (spend and results)
          </label>
          <p className="text-xs text-slate-500 mt-1">
            Reads what every TikTok campaign spends each day, its budget and results, for the ROI dashboard, Ads P&L and accounting. Read only: nothing here can change an ad.
          </p>
        </div>
        <span className={`text-[11px] font-semibold border px-2 py-0.5 rounded shrink-0 ${status.cls}`}>{status.text}</span>
      </div>

      {data?.connected && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
          <span className="text-slate-600">
            <b className="text-slate-800">{data.accountName || data.advertiserId}</b> · {data.currency || "—"}{data.timezone ? ` · ${data.timezone}` : ""} · token {data.tokenMasked}
          </span>
          <span className="text-slate-400">Checked {when(data.lastTestedAt)}</span>
        </div>
      )}
      {data?.lastError && <p className="text-xs text-rose-600">{data.lastError}</p>}

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Advertiser ID</label>
          <input value={form.advertiserId} onChange={(e) => setForm((f) => ({ ...f, advertiserId: e.target.value }))} placeholder="7012345678901234567" className={inputCls} />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Access token</label>
          <input type="password" value={form.accessToken} onChange={(e) => setForm((f) => ({ ...f, accessToken: e.target.value }))} placeholder={data?.tokenSet ? `Saved (${data.tokenMasked}). Leave empty to keep it.` : "Paste the long-term access token"} className={inputCls} autoComplete="off" />
        </div>
      </div>

      <button type="button" onClick={() => setHelp((v) => !v)} className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer">
        Where do I get these? <ChevronDown size={14} className={help ? "rotate-180" : ""} />
      </button>
      {help && (
        <ol className="list-decimal pl-5 space-y-1 text-xs text-slate-600">
          <li>Open <a href="https://business-api.tiktok.com/portal/apps" target="_blank" rel="noreferrer" className="text-primary inline-flex items-center gap-0.5">TikTok API for Business <ExternalLink size={11} /></a> and create an app (Marketing API).</li>
          <li>Give it the <b>Ad Account Management</b> and <b>Reporting</b> scopes and wait for approval.</li>
          <li>Open the app&apos;s authorization link, choose your ad account, and generate the <b>long-term access token</b>.</li>
          <li>The Advertiser ID is in TikTok Ads Manager, under the account name at the top.</li>
        </ol>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button type="submit" disabled={!!busy} className="inline-flex items-center gap-1.5 h-9 px-4 rounded-md bg-secound hover:bg-secound-hover text-white text-sm font-semibold disabled:opacity-50 cursor-pointer">
          {busy === "save" && <RefreshCw size={14} className="animate-spin" />}{data?.connected ? "Save changes" : "Connect"}
        </button>
        {data?.connected && (
          <>
            <button type="button" onClick={test} disabled={!!busy} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-slate-300 text-slate-700 text-sm font-medium hover:bg-slate-50 disabled:opacity-50 cursor-pointer">
              <RefreshCw size={14} className={busy === "test" ? "animate-spin" : ""} /> Test
            </button>
            <button type="button" onClick={disconnect} disabled={!!busy} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-rose-200 text-rose-600 text-sm font-medium hover:bg-rose-50 disabled:opacity-50 cursor-pointer">
              <Trash2 size={14} /> Disconnect
            </button>
          </>
        )}
      </div>
    </form>
  );
}
