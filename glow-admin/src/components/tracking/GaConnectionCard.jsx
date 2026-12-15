"use client";

// Google Analytics (GA4) report connection: the values the admin "Google Analytics" dashboard
// reads its numbers with. Saved on the server (private key encrypted), never in env.
import { useEffect, useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { BarChart3, Eye, EyeOff, Copy, Check, PlugZap, Trash2, ChevronDown } from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import { confirmAction } from "@/lib/confirm";

const inputCls =
  "w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-md text-sm font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary";

export default function GaConnectionCard() {
  const { data, mutate, isLoading } = useSWR("/api/analytics/settings", (u) => apiClient(u).then((r) => r.data));
  const [form, setForm] = useState({ propertyId: "", clientEmail: "", privateKey: "" });
  const [shownKey, setShownKey] = useState(null);
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState(false);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    if (data) setForm({ propertyId: data.propertyId || "", clientEmail: data.clientEmail || "", privateKey: "" });
  }, [data]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  // A pasted service-account JSON file fills all the fields it has
  const onKeyPaste = (e) => {
    const text = e.clipboardData.getData("text");
    if (!text.trim().startsWith("{")) return;
    try {
      const j = JSON.parse(text);
      if (!j.private_key) return;
      e.preventDefault();
      setForm((f) => ({ ...f, privateKey: j.private_key, clientEmail: j.client_email || f.clientEmail }));
      toast.success("Service account file read: email and key filled");
    } catch {
      /* not JSON: paste as typed */
    }
  };

  const save = async (e) => {
    e.preventDefault();
    if (!form.propertyId || !form.clientEmail || (!form.privateKey && !data?.privateKeySet)) {
      toast.error("Fill in all three: Property ID, service account email and private key");
      return;
    }
    setBusy("save");
    try {
      await apiClient("/api/analytics/settings", { method: "PUT", body: JSON.stringify(form) });
      setShownKey(null);
      await mutate();
      // prove it works right away
      const t = await apiClient("/api/analytics/settings/test", { method: "POST" }).catch((err) => ({ success: false, message: err.message }));
      t.success ? toast.success(`Saved. ${t.message}`) : toast.error(`Saved, but Google refused it: ${t.message}`, { duration: 8000 });
      mutate();
    } catch (err) {
      toast.error(err.message || "Could not save");
    } finally {
      setBusy("");
    }
  };

  const test = async () => {
    setBusy("test");
    try {
      const t = await apiClient("/api/analytics/settings/test", { method: "POST" });
      toast.success(t.message);
    } catch (err) {
      toast.error(err.message, { duration: 8000 });
    } finally {
      setBusy("");
      mutate();
    }
  };

  const reveal = async () => {
    if (shownKey !== null) return setShownKey(null);
    try {
      const r = await apiClient("/api/analytics/settings/reveal");
      setShownKey(r.data?.value || "");
    } catch (err) {
      toast.error(err.message);
    }
  };

  const copyKey = async () => {
    try {
      const value = shownKey ?? (await apiClient("/api/analytics/settings/reveal")).data?.value;
      await navigator.clipboard.writeText(value || "");
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      toast.error(err.message || "Could not copy");
    }
  };

  const disconnect = async () => {
    if (!(await confirmAction({ title: "Disconnect Google Analytics?", text: "The Google Analytics dashboard will stop showing data until it is connected again.", confirmText: "Disconnect" }))) return;
    setBusy("delete");
    try {
      await apiClient("/api/analytics/settings", { method: "DELETE" });
      setShownKey(null);
      await mutate();
      toast.success("Disconnected");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy("");
    }
  };

  const status = !data?.configured
    ? { cls: "text-slate-500 bg-slate-50 border-slate-200", text: "Not set" }
    : data.lastStatus === "error"
      ? { cls: "text-rose-700 bg-rose-50 border-rose-200", text: "Error" }
      : { cls: "text-emerald-700 bg-emerald-50 border-emerald-200", text: data.lastStatus === "ok" ? "Connected" : "Saved" };

  return (
    <form onSubmit={save} className="bg-white rounded-lg border border-slate-200 p-5 sm:p-6 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <BarChart3 size={16} className="text-primary" /> Google Analytics (GA4) report connection
          </label>
          <p className="text-xs text-slate-500 mt-1">Used by the admin <b>Google Analytics</b> dashboard to read visitors, pages and events.</p>
        </div>
        <span className={`text-[11px] font-semibold border px-2 py-0.5 rounded shrink-0 ${status.cls}`}>{status.text}</span>
      </div>

      {data?.lastStatus === "error" && data.lastError && (
        <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-3 py-2 break-words">Last test failed: {data.lastError}</p>
      )}

      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <span className="block text-xs font-semibold text-slate-700 mb-1">GA4 Property ID</span>
          <input type="text" inputMode="numeric" placeholder="e.g. 412345678" value={form.propertyId} disabled={isLoading}
            onChange={(e) => set("propertyId", e.target.value.trim())} className={inputCls} />
        </div>
        <div>
          <span className="block text-xs font-semibold text-slate-700 mb-1">Service account email</span>
          <input type="text" placeholder="name@project.iam.gserviceaccount.com" value={form.clientEmail} disabled={isLoading}
            onChange={(e) => set("clientEmail", e.target.value.trim())} className={inputCls} />
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-1">
          <span className="text-xs font-semibold text-slate-700">Private key</span>
          {data?.privateKeySet && (
            <div className="flex items-center gap-3 text-xs">
              <button type="button" onClick={reveal} className="inline-flex items-center gap-1 text-slate-600 hover:text-primary cursor-pointer">
                {shownKey !== null ? <EyeOff size={13} /> : <Eye size={13} />} {shownKey !== null ? "Hide" : "Show saved key"}
              </button>
              <button type="button" onClick={copyKey} className="inline-flex items-center gap-1 text-slate-600 hover:text-primary cursor-pointer">
                {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? "Copied" : "Copy"}
              </button>
            </div>
          )}
        </div>
        {shownKey !== null ? (
          <textarea readOnly value={shownKey} rows={5} className={`${inputCls} text-xs bg-slate-50`} />
        ) : (
          <textarea rows={4} value={form.privateKey} onChange={(e) => set("privateKey", e.target.value)} onPaste={onKeyPaste}
            placeholder={data?.privateKeySet ? `Saved (${data.privateKeyMasked}). Leave empty to keep it, or paste a new key.` : "-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n\nOr paste the whole service-account .json file"}
            className={`${inputCls} text-xs`} />
        )}
        <p className="text-[11px] text-slate-500 mt-1">The key is stored encrypted on the server. You can paste the whole downloaded .json file here: the email fills in by itself.</p>
      </div>

      <button type="button" onClick={() => setHelp((h) => !h)} className="inline-flex items-center gap-1 text-xs font-semibold text-primary cursor-pointer">
        <ChevronDown size={14} className={`transition-transform ${help ? "rotate-180" : ""}`} /> Where do I get these?
      </button>
      {help && (
        <ol className="text-xs text-slate-600 leading-relaxed font-hind list-decimal pl-5 space-y-1 bg-slate-50 border border-slate-200 rounded-md p-3">
          <li><b>Property ID:</b> Google Analytics → Admin → Property details → Property ID (শুধু সংখ্যা; G-XXXX আইডি নয়)।</li>
          <li><b>Service account:</b> Google Cloud Console → একটি প্রজেক্ট → “Google Analytics Data API” Enable করুন → IAM &amp; Admin → Service Accounts → Create।</li>
          <li>Service account → Keys → Add key → JSON — একটি .json ফাইল ডাউনলোড হবে। সেটা খুলে পুরোটা উপরের Private key ঘরে পেস্ট করুন।</li>
          <li>Google Analytics → Admin → Property access management → service account-এর ইমেইলটি <b>Viewer</b> হিসেবে যোগ করুন।</li>
          <li>Save চাপুন — সাথে সাথে Google-এর সাথে টেস্ট হবে এবং ফলাফল দেখাবে।</li>
        </ol>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {data?.configured && (
          <>
            <button type="button" onClick={disconnect} disabled={!!busy}
              className="inline-flex items-center gap-1.5 px-3 h-10 rounded-md border border-rose-200 text-rose-600 text-sm font-semibold hover:bg-rose-50 disabled:opacity-60 cursor-pointer">
              <Trash2 size={15} /> Disconnect
            </button>
            <button type="button" onClick={test} disabled={!!busy}
              className="inline-flex items-center gap-1.5 px-4 h-10 rounded-md border border-slate-300 text-slate-700 text-sm font-semibold hover:bg-slate-50 disabled:opacity-60 cursor-pointer">
              <PlugZap size={15} /> {busy === "test" ? "Testing..." : "Test connection"}
            </button>
          </>
        )}
        <button type="submit" disabled={!!busy || isLoading}
          className="inline-flex items-center gap-2 px-5 h-10 rounded-md bg-primary text-white text-sm font-semibold hover:bg-primary-hover disabled:opacity-60 cursor-pointer">
          <Check size={16} /> {busy === "save" ? "Saving..." : "Save Google Analytics"}
        </button>
      </div>
    </form>
  );
}
