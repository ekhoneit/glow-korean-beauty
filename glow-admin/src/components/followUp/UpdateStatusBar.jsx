"use client";

import { useEffect, useState } from "react";
import { RefreshCw, Lock } from "lucide-react";

// What the order is now, in the words of this bar
const ORDER_LABEL = {
  Pending: "Pending",
  Confirmed: "Confirmed",
  Processing: "Packing",
  ReadyToShip: "Ready To Ship",
  InCourier: "Courier Submitted",
  Shipped: "In Transit",
  ShipLater: "Ship Later",
  PreOrder: "Pre-order",
  Hold: "On Hold",
  Delivered: "Delivered",
  Cancelled: "Cancelled",
  Returned: "Returned",
  Fake: "Fake",
  Trash: "Trash",
};
const CHOICE_OF_ORDER = {
  Pending: "Pending",
  Confirmed: "Confirmed",
  Processing: "Confirmed",
  ReadyToShip: "Confirmed",
  ShipLater: "Confirmed",
  PreOrder: "Confirmed",
  Hold: "Hold",
  Cancelled: "Cancelled",
  Returned: "Cancelled",
  Fake: "Fake",
};
const CHOICE_OF_BUCKET = { CONFIRMED: "Confirmed", HOLD: "Hold", CANCELLED: "Cancelled", FAKE: "Fake" };

/** The task's status now: its order's status, else its tab. */
export function currentChoice(task) {
  const os = task?.orderPayment?.orderStatus;
  if (os) return CHOICE_OF_ORDER[os] || null;
  return CHOICE_OF_BUCKET[task?.bucket] || "Pending";
}

const toLocalInput = (d) => {
  if (!d) return "";
  const t = new Date(d);
  if (Number.isNaN(t.getTime())) return "";
  return new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

/**
 * "Update Status" at the top of Manage: Pending, Confirmed, On Hold (optional day to call again),
 * Cancelled, Fake. allowed: { Pending, Confirmed, Hold, Cancelled, Fake } -> may the agent pick it.
 */
export default function UpdateStatusBar({ task, allowed, busy, onApply }) {
  const now = currentChoice(task);
  const orderStatus = task?.orderPayment?.orderStatus;
  const locked = Boolean(task?.orderPayment?.withCourier) || orderStatus === "Delivered";
  const [choice, setChoice] = useState(now || "Pending");
  const [holdUntil, setHoldUntil] = useState("");

  useEffect(() => {
    setChoice(currentChoice(task) || "Pending");
    setHoldUntil(task?.bucket === "HOLD" ? toLocalInput(task?.nextFollowUpAt) : "");
  }, [task?.id, task?.bucket, task?.orderPayment?.orderStatus]); // eslint-disable-line react-hooks/exhaustive-deps

  const options = [
    { id: "Pending", label: "Pending" },
    { id: "Confirmed", label: "Confirmed" },
    { id: "Hold", label: "On Hold" },
    { id: "Cancelled", label: "Cancelled" },
    { id: "Fake", label: "Fake" },
  ].filter((o) => allowed[o.id] || o.id === now);

  const nowLabel = orderStatus ? ORDER_LABEL[orderStatus] || orderStatus : options.find((o) => o.id === now)?.label || "Pending";
  const sameHold = choice === "Hold" && now === "Hold" && toLocalInput(task?.nextFollowUpAt) === holdUntil;
  const unchanged = (choice === now && choice !== "Hold") || sameHold;

  return (
    <div className="rounded-lg border border-secound/40 bg-secound/5 p-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold text-gray-600">Order status now</p>
          <span className="inline-block mt-1 px-2.5 py-1 rounded-full text-xs font-bold bg-white border border-gray-200 text-gray-800">
            {nowLabel}
          </span>
        </div>
        {locked ? (
          <p className="flex items-center gap-1.5 text-xs text-gray-600 pb-1">
            <Lock className="w-3.5 h-3.5" />
            {orderStatus === "Delivered"
              ? "Delivered — the status can not be changed here."
              : "With the courier — its status comes from Steadfast / Pathao."}
          </p>
        ) : (
          <>
            <div className="flex-1 min-w-[160px]">
              <label className="block text-[11px] font-semibold text-gray-600 mb-1">Update Status</label>
              <select
                value={choice}
                onChange={(e) => setChoice(e.target.value)}
                disabled={busy}
                className="w-full px-3 py-2 text-xs rounded border border-gray-300 bg-white font-semibold"
              >
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            {choice === "Hold" && (
              <div className="flex-1 min-w-[190px]">
                <label className="block text-[11px] font-semibold text-gray-600 mb-1">Call again on (optional)</label>
                <input
                  type="datetime-local"
                  value={holdUntil}
                  onChange={(e) => setHoldUntil(e.target.value)}
                  disabled={busy}
                  className="w-full px-3 py-2 text-xs rounded border border-gray-300 bg-white"
                />
              </div>
            )}
            <button
              type="button"
              disabled={busy || unchanged}
              onClick={() => onApply(choice, { holdUntil })}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-secound hover:bg-secound-hover text-white text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? "animate-spin" : ""}`} />
              {busy ? "Updating..." : "Update"}
            </button>
          </>
        )}
      </div>
      {!locked && choice === "Confirmed" && now !== "Confirmed" && (
        <p className="text-[11px] text-gray-500 mt-2">Confirms with the discount / free delivery / advance set in &quot;Direct Order Confirmation&quot; below.</p>
      )}
      {!locked && choice === "Hold" && (
        <p className="text-[11px] text-gray-500 mt-2">The customer will take it later. Pick a day to see it again in Today&apos;s Scheduled, or leave it empty.</p>
      )}
    </div>
  );
}
