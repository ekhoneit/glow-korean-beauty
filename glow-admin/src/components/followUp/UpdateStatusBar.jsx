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

  const hint = !locked && choice === "Confirmed" && now !== "Confirmed"
    ? "Uses the discount / free delivery / advance from Direct Order Confirmation"
    : !locked && choice === "Hold"
      ? "Call again on (optional)"
      : "";

  // Small, for the corner of the Manage header
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        <span className="text-[10px] text-gray-500">Now:</span>
        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-gray-50 border border-gray-200 text-gray-800 whitespace-nowrap">
          {nowLabel}
        </span>
        {locked ? (
          <span
            className="inline-flex items-center gap-1 text-[10px] text-gray-500"
            title={orderStatus === "Delivered" ? "Delivered — the status can not be changed here." : "Submitted to the courier — the status can not be changed."}
          >
            <Lock className="w-3 h-3" />
            {orderStatus === "Delivered" ? "Delivered" : "With courier"}
          </span>
        ) : (
          <>
            <select
              aria-label="Update Status"
              value={choice}
              onChange={(e) => setChoice(e.target.value)}
              disabled={busy}
              className="w-28 px-2 py-1 text-[11px] rounded border border-gray-300 bg-white font-semibold"
            >
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy || unchanged}
              onClick={() => onApply(choice, { holdUntil })}
              title="Update Status"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-secound hover:bg-secound-hover text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RefreshCw className={`w-3 h-3 ${busy ? "animate-spin" : ""}`} />
              {busy ? "..." : "Update"}
            </button>
          </>
        )}
      </div>
      {!locked && choice === "Hold" && (
        <input
          type="datetime-local"
          value={holdUntil}
          onChange={(e) => setHoldUntil(e.target.value)}
          disabled={busy}
          title="Call again on (optional)"
          className="w-48 px-2 py-1 text-[11px] rounded border border-gray-300 bg-white"
        />
      )}
      {hint && <p className="text-[10px] text-gray-500 text-right max-w-[260px]">{hint}</p>}
    </div>
  );
}
