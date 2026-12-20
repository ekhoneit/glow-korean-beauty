"use client";

// Dollar rate with its history: a new rate starts on a day and runs until the next change.
// Days before it keep the rate they had, so old reports never change.
import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { DollarSign, Trash2, Loader2, History } from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import { confirmAction } from "@/lib/confirm";
import { Modal, btn, input, label, th, td } from "@/components/inventory/InventoryUI";

const bdToday = () => new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);
const show = (d) => (d === "2000-01-01" ? "The beginning" : new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }));
const dayBefore = (d) => new Date(new Date(`${d}T00:00:00Z`).getTime() - 86400000).toISOString().slice(0, 10);

/** button "$1 = ৳130" that opens the rate manager. onChanged runs after a save / delete. */
export default function DollarRateManager({ canManage, onChanged, compact = false }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);
  const [rate, setRate] = useState("");
  const [from, setFrom] = useState(bdToday());
  const [saving, setSaving] = useState(false);

  const load = () =>
    apiClient("/api/marketing/ad-rate")
      .then((r) => setData(r?.data || null))
      .catch(() => {});
  useEffect(() => {
    load();
  }, []);

  const save = async () => {
    const n = Number(rate);
    if (!(n > 0 && n < 1000)) return toast.error("Enter the dollar rate in taka, for example 130");
    setSaving(true);
    try {
      const r = await apiClient("/api/marketing/ad-rate", { method: "PUT", body: JSON.stringify({ rate: n, from }) });
      toast.success(r?.message || "Dollar rate saved");
      setRate("");
      await load();
      onChanged?.();
    } catch (e) {
      toast.error(e.message || "Could not save the dollar rate");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (h) => {
    const ok = await confirmAction({
      title: "Remove this rate change?",
      text: `Days from ${show(h.fromDay)} go back to the rate before it.`,
      confirmText: "Remove",
    });
    if (!ok) return;
    try {
      await apiClient(`/api/marketing/ad-rate/${h.fromDay}`, { method: "DELETE" });
      toast.success("Rate change removed");
      await load();
      onChanged?.();
    } catch (e) {
      toast.error(e.message || "Could not remove it");
    }
  };

  const history = data?.history || []; // newest first
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={compact ? btn.ghost : `${btn.ghost} w-full justify-between`}>
        <span className="inline-flex items-center gap-1.5">
          <DollarSign size={13} /> $1 = <b className="tabular-nums">৳{data?.rate ?? "…"}</b>
        </span>
        <span className="text-[11px] text-gray-400 inline-flex items-center gap-1">
          <History size={12} /> {canManage ? "Change" : "History"}
        </span>
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Dollar Rate"
        subtitle="Each day is counted at the rate that was in force on it"
        icon={DollarSign}
        size="md"
      >
        <div className="space-y-5">
          {canManage && (
            <div className="rounded-lg border border-gray-200 p-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={label}>New rate (৳ for $1)</label>
                  <input type="number" min="1" step="0.01" value={rate} onChange={(e) => setRate(e.target.value)} placeholder={String(data?.rate ?? "")} className={input} />
                </div>
                <div>
                  <label className={label}>Starts on</label>
                  <input type="date" value={from} max={bdToday()} onChange={(e) => setFrom(e.target.value)} className={input} />
                </div>
              </div>
              <p className="text-[11px] text-gray-500">
                Days before {show(from)} keep their own rate. Days from {show(from)} up to the next change are counted again at the new rate.
              </p>
              <button type="button" onClick={save} disabled={saving || !rate} className={btn.primary}>
                {saving && <Loader2 size={13} className="animate-spin" />} Save rate
              </button>
            </div>
          )}

          <div>
            <p className="text-xs font-bold text-gray-700 mb-2">Rate history</p>
            <div className="border border-gray-200 rounded-lg overflow-hidden">
              <table className="w-full">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    <th className={th}>From</th>
                    <th className={th}>Until</th>
                    <th className={`${th} text-right`}>$1 =</th>
                    <th className={th}>Set by</th>
                    {canManage && <th className={th} />}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {history.map((h, i) => {
                    const newer = history[i - 1];
                    return (
                      <tr key={h.fromDay}>
                        <td className={td}>{show(h.fromDay)}</td>
                        <td className={`${td} text-gray-500`}>{newer ? show(dayBefore(newer.fromDay)) : <span className="text-emerald-600 font-semibold">Now</span>}</td>
                        <td className={`${td} text-right font-semibold tabular-nums`}>৳{h.rate}</td>
                        <td className={`${td} text-xs text-gray-500`}>{h.setBy || "—"}</td>
                        {canManage && (
                          <td className={`${td} text-right`}>
                            {history.length > 1 && (
                              <button type="button" onClick={() => remove(h)} className="p-1.5 rounded text-gray-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer" title="Remove">
                                <Trash2 size={14} />
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                  {!history.length && (
                    <tr>
                      <td colSpan={5} className={`${td} text-center text-gray-400`}>No rate set yet</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </Modal>
    </>
  );
}
