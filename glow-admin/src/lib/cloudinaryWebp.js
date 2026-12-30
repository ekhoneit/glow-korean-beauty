// Turns a Cloudinary upload link into a light WebP link (200KB or less, still clear).
// The original file on Cloudinary stays as it is; only the saved link changes.
const STEPS = [
  "f_webp,q_auto:good,c_limit,w_1600",
  "f_webp,q_auto:good,c_limit,w_1200",
  "f_webp,q_auto:eco,c_limit,w_1200",
  "f_webp,q_auto:eco,c_limit,w_1000",
  "f_webp,q_auto:low,c_limit,w_800",
];
const MAX_BYTES = 200 * 1024;
const MARK = "/image/upload/";

const withStep = (url, step) => url.replace(MARK, `${MARK}${step}/`);

export async function lightWebp(url) {
  if (typeof url !== "string" || !url.includes(MARK)) return url;
  const rest = url.split(MARK)[1] || "";
  // already transformed, or a type that should not become webp
  if (/^(f_|q_|c_|w_|h_)/.test(rest) || /\.(svg|gif)(\?|$)/i.test(rest)) return url;
  let last = withStep(url, STEPS[STEPS.length - 1]);
  for (const step of STEPS) {
    const candidate = withStep(url, step);
    try {
      const res = await fetch(candidate, { method: "HEAD" });
      const size = Number(res.headers.get("content-length") || 0);
      if (res.ok && size > 0 && size <= MAX_BYTES) return candidate;
    } catch {
      return withStep(url, STEPS[1]);
    }
  }
  return last;
}
