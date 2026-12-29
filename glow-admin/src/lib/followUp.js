// Follow-up tabs (task buckets): one list for the Follow-up page and Agent Performance
export const FOLLOW_UP_BUCKETS = [
  { id: "ALL", label: "All Orders", badgeClass: "bg-slate-100 text-slate-700 border border-slate-200" },
  { id: "PENDING_CONFIRMATION", label: "Pending / Unconfirmed", badgeClass: "bg-amber-100 text-amber-800 border border-amber-200" },
  { id: "CONFIRMED", label: "Confirmed", badgeClass: "bg-emerald-100 text-emerald-700 border border-emerald-200" },
  { id: "HOLD", label: "On Hold", badgeClass: "bg-cyan-100 text-cyan-800 border border-cyan-200" },
  { id: "FAILED_ORDER", label: "Failed Order", badgeClass: "bg-orange-100 text-orange-700 border border-orange-200" },
  { id: "CANCELLED", label: "Cancelled", badgeClass: "bg-red-100 text-red-700 border border-red-200" },
  { id: "FAKE", label: "Fake", badgeClass: "bg-gray-200 text-gray-700 border border-gray-300" },
  { id: "REPEAT_REFILL", label: "Follow Up (Repeat)", badgeClass: "bg-indigo-100 text-indigo-700 border border-indigo-200" },
  { id: "VIP_HIGH_VALUE", label: "VIP / High-Value", badgeClass: "bg-purple-100 text-purple-700 border border-purple-200" },
];

const EXTRA = {
  ABANDONED_CART: { id: "ABANDONED_CART", label: "Abandoned Cart", badgeClass: "bg-sky-100 text-sky-700 border border-sky-200" },
  CANCELLED_FAILED: { id: "CANCELLED_FAILED", label: "Cancelled / Failed", badgeClass: "bg-orange-100 text-orange-700 border border-orange-200" },
  UNKNOWN: { id: "UNKNOWN", label: "Not recorded", badgeClass: "bg-gray-100 text-gray-500 border border-gray-200" },
};

// Follow Up tab name with the client's cycle, e.g. "Follow Up (30d+)"
export const followUpTabLabel = (days) => `Follow Up (${Number(days) || 30}d+)`;

export const bucketInfo = (id) =>
  FOLLOW_UP_BUCKETS.find((b) => b.id === id) || EXTRA[id] || { id, label: String(id || "—").replace(/_/g, " "), badgeClass: EXTRA.UNKNOWN.badgeClass };

// What an agent did on a call
export const OUTCOMES = [
  { id: "all", label: "All Activity" },
  { id: "confirmed", label: "Confirmed", badgeClass: "bg-emerald-100 text-emerald-700 border border-emerald-200" },
  { id: "cancelled", label: "Cancelled", badgeClass: "bg-red-100 text-red-700 border border-red-200" },
  { id: "notInterested", label: "Not Interested", badgeClass: "bg-rose-50 text-rose-700 border border-rose-200" },
  { id: "noAnswer", label: "No Answer", badgeClass: "bg-gray-100 text-gray-700 border border-gray-200" },
  { id: "callBack", label: "Call Back", badgeClass: "bg-amber-100 text-amber-800 border border-amber-200" },
  { id: "other", label: "Other", badgeClass: "bg-slate-100 text-slate-700 border border-slate-200" },
];
export const outcomeInfo = (id) => OUTCOMES.find((o) => o.id === id) || OUTCOMES[OUTCOMES.length - 1];
