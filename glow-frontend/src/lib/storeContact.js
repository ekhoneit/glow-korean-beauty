// Store contact details from admin → Contact (phone, Facebook group), read once per page load in the browser.
let cached = null;

export async function getStoreContact() {
  if (cached) return cached;
  const apiUrl = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000").replace(/\/+$/, "");
  cached = fetch(`${apiUrl}/api/contact`)
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => {
      const c = j?.data || j || {};
      const phone = String(c.phone_number || c.telephone || "").trim();
      const group = String(c.facebook_group || "").trim();
      return {
        phone,
        phoneHref: phone ? `tel:${phone.replace(/[^\d+]/g, "")}` : "",
        email: String(c.primary_email || "").trim(),
        facebookGroup: /^https?:\/\//i.test(group) ? group : "",
      };
    })
    .catch(() => {
      cached = null;
      return { phone: "", phoneHref: "", email: "", facebookGroup: "" };
    });
  return cached;
}
