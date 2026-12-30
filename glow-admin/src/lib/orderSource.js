// Where an order came from (OnlineOrder.orderSource). manual = staff can pick it when making an order.
export const ORDER_SOURCES = [
    { value: "META", label: "Meta", color: "#2563eb", manual: true },
    { value: "GOOGLE", label: "Google", color: "#16a34a", manual: true },
    { value: "TIKTOK", label: "TikTok", color: "#111827", manual: true },
    { value: "ORGANIC", label: "Organic", color: "#0d9488", manual: true },
    { value: "INCOMPLETE", label: "Incomplete", color: "#9ca3af" },
    { value: "PHONE_CALL", label: "Phone call", color: "#ea580c", manual: true },
    { value: "TELESALES", label: "Telesales", color: "#0891b2", manual: true },
    { value: "MESSENGER", label: "Messenger", color: "#7c3aed", manual: true },
    { value: "WHATSAPP", label: "WhatsApp", color: "#22c55e", manual: true },
    { value: "WEBSITE", label: "Connected website", color: "#B88348" },
    { value: "POS", label: "POS (shop sale)", color: "#64748b" },
    { value: "OTHERS", label: "Others", color: "#94a3b8", manual: true },
    { value: "UNKNOWN", label: "Not recorded", color: "#cbd5e1" },
];
const BY = Object.fromEntries(ORDER_SOURCES.map((s) => [s.value, s]));
export const sourceInfo = (v) => BY[v || "UNKNOWN"] || { value: v, label: v, color: "#94a3b8" };
