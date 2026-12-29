// Web app manifest (PWA): name and icon come from Branding settings, local icons are the fallback.
import { handleDemoApi, isDemoMode } from "@/lib/demoApi";

export const revalidate = 300;

const CLOUDINARY_UPLOAD = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.*)$/;
// a square PNG of the uploaded favicon, padded on white, at the size asked for
const squareIcon = (src, size) => {
  const m = typeof src === "string" ? src.match(CLOUDINARY_UPLOAD) : null;
  return m ? `${m[1]}c_pad,b_white,w_${size},h_${size},f_png/${m[2]}` : null;
};

export default async function manifest() {
  let s = null;
  try {
    if (isDemoMode()) {
      s = (await handleDemoApi("/api/store-settings"))?.data || null;
    } else {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";
      const res = await fetch(`${apiUrl}/api/store-settings`, { next: { revalidate: 300 } });
      if (res.ok) s = (await res.json())?.data || null;
    }
  } catch {
    // local icons and name below
  }
  const store = s?.siteTitle || "Glow Korean Beauty";
  const name = `${store} Admin`;
  const branded = [192, 512]
    .map((size) => ({ src: squareIcon(s?.favicon, size), sizes: `${size}x${size}`, type: "image/png", purpose: "any" }))
    .filter((i) => i.src);

  return {
    name,
    short_name: `${store.split(" ")[0]} Admin`,
    description: `${store} — admin panel`,
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      ...branded,
      ...(branded.length ? [] : [
        { src: "/pwa-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "/pwa-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      ]),
      { src: "/pwa-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
