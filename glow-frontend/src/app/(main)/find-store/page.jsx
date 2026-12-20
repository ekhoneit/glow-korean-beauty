import { notFound } from "next/navigation";
import Link from "next/link";
import { MapPin, Phone, Mail, Clock, Navigation } from "lucide-react";
import Container from "@/components/Shared/Container";
import { apiClient } from "@/lib/apiClient";

// written in admin: render on each request (data cached 30 s), never a page frozen at build time
export const dynamic = "force-dynamic";

// Store locations from admin → Online Store → Our Stores
export const metadata = { title: "Store Locations", alternates: { canonical: "/find-store" } };

async function load() {
  try {
    const r = await apiClient("/api/our-store", { next: { revalidate: 30, tags: ["stores"] } });
    return Array.isArray(r) ? r : Array.isArray(r?.data) ? r.data : [];
  } catch (_) {
    return [];
  }
}

// the admin field may hold a plain link or a whole Google Maps <iframe>
const mapLink = (v) => {
  const s = String(v || "");
  const src = s.match(/src=["']([^"']+)["']/i)?.[1];
  const url = src || s.trim();
  return /^https?:\/\//i.test(url) ? url : null;
};

export default async function FindStorePage() {
  const stores = await load();
  if (!stores.length) notFound();
  return (
    <Container>
      <div className="py-8 md:py-12">
        <nav className="text-xs text-gray-500 mb-4">
          <Link href="/" className="hover:text-primary">Home</Link>
          <span className="mx-2">/</span>
          <span className="text-gray-700">Store Locations</span>
        </nav>
        <h1 className="text-2xl md:text-3xl font-semibold text-gray-900">Store Locations</h1>
        <p className="text-sm text-gray-500 mt-1 mb-8">Visit us in person.</p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {stores.map((s) => {
            const map = mapLink(s.google_mapLink);
            const embed = map && /\/maps\/embed/i.test(map);
            return (
              <div key={s.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                {embed ? (
                  <iframe src={map} title={s.title} className="w-full h-56 border-0" loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
                ) : s.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={s.image} alt={s.title} className="w-full h-56 object-cover" />
                ) : null}
                <div className="p-5 space-y-2.5 text-sm text-gray-700">
                  <h2 className="text-lg font-semibold text-gray-900">{s.title}</h2>
                  {s.notice && <p className="text-xs text-primary font-medium">{s.notice}</p>}
                  {s.address && <p className="flex gap-2"><MapPin size={16} className="text-primary shrink-0 mt-0.5" />{s.address}</p>}
                  {s.open_time && <p className="flex gap-2"><Clock size={16} className="text-primary shrink-0 mt-0.5" />{s.open_time}</p>}
                  {s.phone_number && <p className="flex gap-2"><Phone size={16} className="text-primary shrink-0 mt-0.5" /><a href={`tel:${s.phone_number.replace(/\s+/g, "")}`} className="hover:text-primary">{s.phone_number}</a></p>}
                  {s.email && <p className="flex gap-2"><Mail size={16} className="text-primary shrink-0 mt-0.5" /><a href={`mailto:${s.email}`} className="hover:text-primary break-all">{s.email}</a></p>}
                  {map && (
                    <a href={embed ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.address || s.title)}` : map} target="_blank" rel="noreferrer"
                      className="inline-flex items-center gap-1.5 mt-2 px-4 py-2 rounded-xl bg-primary text-white text-xs font-semibold hover:bg-primary-hover">
                      <Navigation size={14} /> Get directions
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </Container>
  );
}
