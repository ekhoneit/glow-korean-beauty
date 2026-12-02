// The exact statuses each courier shows in its own merchant panel.
// Shipment.courierStatus stores the raw value the courier sent; these helpers
// turn it into the same label + colour the merchant sees at Steadfast / Pathao.

// tone -> badge classes (colours stay on the theme scale)
export const COURIER_TONES = {
  waiting: "bg-amber-50 text-amber-700 border-amber-200",
  moving: "bg-sky-50 text-sky-700 border-sky-200",
  hold: "bg-orange-50 text-orange-700 border-orange-200",
  approval: "bg-violet-50 text-violet-700 border-violet-200",
  success: "bg-emerald-50 text-emerald-700 border-emerald-200",
  partial: "bg-teal-50 text-teal-700 border-teal-200",
  danger: "bg-rose-50 text-rose-700 border-rose-200",
  neutral: "bg-slate-50 text-slate-600 border-slate-200",
};

// Steadfast consignment statuses (merchant panel / API delivery_status)
export const STEADFAST_STATUSES = [
  { key: "pending", label: "Pending", tone: "waiting" },
  { key: "in_review", label: "In Review", tone: "waiting" },
  { key: "hold", label: "Hold", tone: "hold" },
  { key: "delivered_approval_pending", label: "Delivered (Approval Pending)", tone: "approval" },
  { key: "partial_delivered_approval_pending", label: "Partial Delivered (Approval Pending)", tone: "approval" },
  { key: "cancelled_approval_pending", label: "Cancelled (Approval Pending)", tone: "approval" },
  { key: "unknown_approval_pending", label: "Unknown (Approval Pending)", tone: "approval" },
  { key: "delivered", label: "Delivered", tone: "success" },
  { key: "partial_delivered", label: "Partial Delivered", tone: "partial" },
  { key: "cancelled", label: "Cancelled", tone: "danger" },
  { key: "unknown", label: "Unknown", tone: "neutral" },
];

// Pathao order statuses (merchant panel / API order_status)
export const PATHAO_STATUSES = [
  { key: "pending", label: "Pending", tone: "waiting" },
  { key: "pickup_requested", label: "Pickup Requested", tone: "waiting" },
  { key: "assigned_for_pickup", label: "Assigned for Pickup", tone: "waiting" },
  { key: "picked", label: "Picked", tone: "moving" },
  { key: "pickup_failed", label: "Pickup Failed", tone: "hold" },
  { key: "pickup_cancelled", label: "Pickup Cancelled", tone: "danger" },
  { key: "at_the_sorting_hub", label: "At the Sorting HUB", tone: "moving" },
  { key: "in_transit", label: "In Transit", tone: "moving" },
  { key: "received_at_last_mile_hub", label: "Received at Last Mile HUB", tone: "moving" },
  { key: "assigned_for_delivery", label: "Assigned for Delivery", tone: "moving" },
  { key: "delivered", label: "Delivered", tone: "success" },
  { key: "partial_delivery", label: "Partial Delivery", tone: "partial" },
  { key: "return", label: "Return", tone: "danger" },
  { key: "paid_return", label: "Paid Return", tone: "partial" },
  { key: "delivery_failed", label: "Delivery Failed", tone: "hold" },
  { key: "on_hold", label: "On Hold", tone: "hold" },
  { key: "exchange", label: "Exchange", tone: "moving" },
  { key: "payment_invoice", label: "Payment Invoice", tone: "success" },
];

export const courierStatusKey = (raw) =>
  String(raw || "").toLowerCase().trim().replace(/[\s-]+/g, "_");

const listFor = (courier) =>
  String(courier || "").toUpperCase() === "PATHAO" ? PATHAO_STATUSES : STEADFAST_STATUSES;

export const courierStatusesFor = (courier) => listFor(courier);

/** { key, label, tone, className } for a shipment's raw courier status. */
export function courierStatusInfo(courier, raw) {
  const key = courierStatusKey(raw);
  const found = listFor(courier).find((s) => s.key === key)
    // a status from the other courier's vocabulary, or a new one
    || [...STEADFAST_STATUSES, ...PATHAO_STATUSES].find((s) => s.key === key);
  const label = found?.label
    || (raw ? String(raw).replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : "Pending");
  const tone = found?.tone || "neutral";
  return { key: key || "pending", label, tone, className: COURIER_TONES[tone] };
}

export const courierName = (courier) => (String(courier || "").toUpperCase() === "PATHAO" ? "Pathao" : "Steadfast");
