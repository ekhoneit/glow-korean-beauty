"use client";

// Meta Conversions API: server-side copies of the Pixel events (Purchase from each storefront order,
// PageView / ViewContent / AddToCart / InitiateCheckout / Search relayed from the browser).
// The token is stored encrypted on the server; the Pixel ID is the one saved above.
import { useEffect, useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Server, Eye, EyeOff, Copy, Check, Send, Trash2, ChevronDown, AlertTriangle } from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import { confirmAction } from "@/lib/confirm";

const inputCls =
  "w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-md text-sm font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary";

const when = (iso) => (iso ? new Date(iso).toLocaleString() : "—");

export default function CapiConnectionCard() {
  const { data, mutate, isLoading } = useSWR("/api/capi/settings", (u) => apiClient(u).then((r) => r.data));
  const [form, setForm] = useState({ accessToken: "", testEventCode: "", enabled: true, apiVersion: "v24.0" });
  const [shownToken, setShownToken] = useState(null);
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState(false);
  const [help, setHelp] = useState(false);
  const [advanced, setAdvanced] = useState(false);

  useEffect(() => {
    if (data) {
      setForm({
        accessToken: "",
        testEventCode: data.testEventCode || "",
        enabled: data.tokenSet ? Boolean(data.enabled) : true,
        apiVersion: data.apiVersion || "v24.0",
      });
    }
  }, [data]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const save = async (e) => {
    e.preventDefault();
    if (!form.accessToken && !data?.tokenSet) {
      toast.error("Paste the Conversions API access token");
      return;
    }
    setBusy("save");
    try {
      await apiClient("/api/capi/settings", { method: "PUT", body: JSON.stringify(form) });
      setShownToken(null);
      await mutate();
      toast.success(form.enabled ? "Conversions API saved and switched on" : "Saved (switched off)");
    } catch (err) {
      toast.error(err.message || "Could not save");
    } finally {
      setBusy("");
    }
  };

  const test = async () => {
    setBusy("test");
    try {
      const r = await apiClient("/api/capi/settings/test", { method: "POST" });
      toast.success(r.message, { duration: 7000 });
    } catch (err) {
      toast.error(`Meta refused it: ${err.message}`, { duration: 9000 });
    } finally {
      setBusy("");
      mutate();
    }
  };

  const reveal = async () => {
    if (shownToken !== null) return setShownToken(null);
    try {
      const r = await apiClient("/api/capi/settings/reveal");
      setShownToken(r.data?.value || "");
    } catch (err) {
      toast.error(err.message);
    }
  };

  const copyToken = async () => {
    try {
      const value = shownToken ?? (await apiClient("/api/capi/settings/reveal")).data?.value;
      await navigator.clipboard.writeText(value || "");
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      toast.error(err.message || "Could not copy");
    }
  };

  const disconnect = async () => {
    if (!(await confirmAction({ title: "Remove Conversions API?", text: "Server events stop; the browser Pixel keeps working.", confirmText: "Remove" }))) return;
    setBusy("delete");
    try {
      await apiClient("/api/capi/settings", { method: "DELETE" });
      setShownToken(null);
      await mutate();
      toast.success("Conversions API removed");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy("");
    }
  };

  const noPixel = data && !data.pixelId;
  const status = !data?.tokenSet
    ? { cls: "text-slate-500 bg-slate-50 border-slate-200", text: "Not set" }
    : !data.enabled
      ? { cls: "text-amber-700 bg-amber-50 border-amber-200", text: "Off" }
      : data.lastStatus === "error"
        ? { cls: "text-rose-700 bg-rose-50 border-rose-200", text: "Error" }
        : { cls: "text-emerald-700 bg-emerald-50 border-emerald-200", text: data.active ? "Sending" : "Saved" };

  return (
    <form onSubmit={save} className="bg-white rounded-lg border border-slate-200 p-5 sm:p-6 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <Server size={16} className="text-primary" /> Meta Conversions API (server events)
          </label>
          <p className="text-xs text-slate-500 mt-1">
            Sends Purchase, PageView, ViewContent, AddToCart, InitiateCheckout and Search from the server too, so ad blockers and iPhones do not lose them. Meta counts each event once.
          </p>
        </div>
        <span className={`text-[11px] font-semibold border px-2 py-0.5 rounded shrink-0 ${status.cls}`}>{status.text}</span>
      </div>

      {noPixel && (
        <p className="flex items-start gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" /> Save the Meta Pixel ID above first: the Conversions API sends to that Pixel.
        </p>
      )}
      {data?.tokenSet && data.testEventCode && (
        <p className="flex items-start gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" /> Test mode: server events go to Test Events (code {data.testEventCode}) and are not used for your ads. Clear the test code and save when testing is done.
        </p>
      )}
      {data?.lastStatus === "error" && data.lastError && (
        <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-3 py-2 break-words">Last error from Meta: {data.lastError}</p>
      )}

      <div>
        <div className="flex items-center justify-between mb-1">
          <span className="text-xs font-semibold text-slate-700">Access token</span>
          {data?.tokenSet && (
            <div className="flex items-center gap-3 text-xs">
              <button type="button" onClick={reveal} className="inline-flex items-center gap-1 text-slate-600 hover:text-primary cursor-pointer">
                {shownToken !== null ? <EyeOff size={13} /> : <Eye size={13} />} {shownToken !== null ? "Hide" : "Show saved token"}
              </button>
              <button type="button" onClick={copyToken} className="inline-flex items-center gap-1 text-slate-600 hover:text-primary cursor-pointer">
                {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? "Copied" : "Copy"}
              </button>
            </div>
          )}
        </div>
        {shownToken !== null ? (
          <textarea readOnly value={shownToken} rows={3} className={`${inputCls} text-xs bg-slate-50 break-all`} />
        ) : (
          <textarea rows={3} value={form.accessToken} onChange={(e) => set("accessToken", e.target.value.trim())} disabled={isLoading}
            placeholder={data?.tokenSet ? `Saved (${data.tokenMasked}). Leave empty to keep it, or paste a new token.` : "EAAG... (Events Manager → Settings → Conversions API → Generate access token)"}
            className={`${inputCls} text-xs break-all`} />
        )}
        <p className="text-[11px] text-slate-500 mt-1">Stored encrypted on the server. Never shared with the website.</p>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <span className="block text-xs font-semibold text-slate-700 mb-1">Test event code <span className="font-normal text-slate-400">(optional)</span></span>
          <input type="text" placeholder="e.g. TEST12345" value={form.testEventCode} onChange={(e) => set("testEventCode", e.target.value.trim())} className={inputCls} />
          <p className="text-[11px] text-slate-500 mt-1">While set, every server event shows in Events Manager → Test Events. Clear it when you are done testing.</p>
        </div>
        <div>
          <span className="block text-xs font-semibold text-slate-700 mb-1">Status</span>
          <label className="inline-flex items-center gap-2 text-sm text-slate-800 cursor-pointer mt-2">
            <input type="checkbox" checked={form.enabled} onChange={(e) => set("enabled", e.target.checked)} className="rounded border-slate-300" />
            Send server events (on)
          </label>
          {data?.tokenSet && (
            <p className="text-[11px] text-slate-500 mt-2 leading-relaxed">
              Since last server start: <b className="text-emerald-700">{data.stats?.sent || 0}</b> sent, <b className={data.stats?.failed ? "text-rose-700" : ""}>{data.stats?.failed || 0}</b> failed.
              <br />Last sent: {when(data.stats?.lastSuccessAt)}
            </p>
          )}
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
        <ChevronDown size={14} className={`transition-transform ${help ? "rotate-180" : ""}`} /> Where do I get the token?
      </button>
      {help && (
        <ol className="text-xs text-slate-600 leading-relaxed font-hind list-decimal pl-5 space-y-1 bg-slate-50 border border-slate-200 rounded-md p-3">
          <li>Meta <b>Events Manager</b> খুলুন → বাঁ দিকে আপনার Pixel বাছুন (উপরে যে Pixel ID দিয়েছেন সেটা)।</li>
          <li><b>Settings</b> ট্যাব → নিচে <b>Conversions API</b> অংশে <b>Generate access token</b> চাপুন → টোকেনটি কপি করুন।</li>
          <li>এখানে পেস্ট করে Save চাপুন। “Send server events” টিক দেওয়া থাকলেই চালু।</li>
          <li>যাচাই করতে চাইলে: Events Manager → <b>Test Events</b> থেকে কোডটি (যেমন TEST12345) নিয়ে উপরে বসিয়ে Save → <b>Send test event</b> চাপুন — Test Events-এ একটি PageView আসবে। কাজ শেষে কোডটি মুছে আবার Save দিন।</li>
          <li>কয়েক ঘণ্টা পর Events Manager → Overview-তে প্রতিটি ইভেন্টে “Browser • Server” দেখাবে এবং Deduplication চালু থাকবে।</li>
        </ol>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {data?.tokenSet && (
          <>
            <button type="button" onClick={disconnect} disabled={!!busy}
              className="inline-flex items-center gap-1.5 px-3 h-10 rounded-md border border-rose-200 text-rose-600 text-sm font-semibold hover:bg-rose-50 disabled:opacity-60 cursor-pointer">
              <Trash2 size={15} /> Remove
            </button>
            <button type="button" onClick={test} disabled={!!busy || noPixel}
              className="inline-flex items-center gap-1.5 px-4 h-10 rounded-md border border-slate-300 text-slate-700 text-sm font-semibold hover:bg-slate-50 disabled:opacity-60 cursor-pointer">
              <Send size={15} /> {busy === "test" ? "Sending..." : "Send test event"}
            </button>
          </>
        )}
        <button type="submit" disabled={!!busy || isLoading}
          className="inline-flex items-center gap-2 px-5 h-10 rounded-md bg-primary text-white text-sm font-semibold hover:bg-primary-hover disabled:opacity-60 cursor-pointer">
          <Check size={16} /> {busy === "save" ? "Saving..." : "Save Conversions API"}
        </button>
      </div>
    </form>
  );
}
