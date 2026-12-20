import { notFound } from "next/navigation";
import Link from "next/link";
import Container from "@/components/Shared/Container";
import DealsGrid, { Countdown } from "@/components/Deals/DealsClient";
import { apiClient } from "@/lib/apiClient";

// A page per campaign type (Flash Deals, Deals Today, ...) while a campaign of that type runs.
// Campaigns are made in admin → Discounts; the footer links here only while one is running.
async function load(slug) {
  try {
    const r = await apiClient(`/api/discount-campaign/live?slug=${encodeURIComponent(slug)}`, { next: { revalidate: 30, tags: ["campaigns"] } });
    return Array.isArray(r?.campaigns) ? r.campaigns : [];
  } catch (_) {
    return [];
  }
}

async function loadProducts(slug) {
  try {
    const r = await apiClient(`/api/product?campaign=${encodeURIComponent(slug)}&limit=120`, { next: { revalidate: 30, tags: ["products", "campaigns"] } });
    if (Array.isArray(r?.products)) return r.products;
    if (Array.isArray(r?.data?.products)) return r.data.products;
    if (Array.isArray(r?.data)) return r.data;
    return Array.isArray(r) ? r : [];
  } catch (_) {
    return [];
  }
}

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const list = await load(slug);
  if (!list.length) return { title: "Offer ended" };
  return { title: list[0].label, description: list[0].description || `${list[0].label} at Glow Korean Beauty` };
}

const offText = (c) => (c.discountType === "Percentage" ? `${c.discountValue}% OFF` : `৳${c.discountValue} OFF`);

export default async function DealsPage({ params }) {
  const { slug } = await params;
  const [campaigns, products] = await Promise.all([load(slug), loadProducts(slug)]);
  if (!campaigns.length) notFound();
  const main = campaigns[0];
  // the soonest end among the campaigns on this page
  const endAt = campaigns.map((c) => c.endAt).filter(Boolean).sort()[0] || null;
  const showTimer = endAt && campaigns.some((c) => c.showCountdown);

  return (
    <Container>
      <div className="py-8 md:py-12">
        <nav className="text-xs text-gray-500 mb-4">
          <Link href="/" className="hover:text-primary">Home</Link>
          <span className="mx-2">/</span>
          <span className="text-gray-700">{main.label}</span>
        </nav>

        <div className="relative overflow-hidden rounded-2xl bg-primary text-white p-6 md:p-10 mb-8">
          {main.bannerImage && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={main.bannerImage} alt="" className="absolute inset-0 w-full h-full object-cover opacity-25" />
          )}
          <div className="relative flex flex-col md:flex-row md:items-end md:justify-between gap-6">
            <div>
              <p className="text-xs uppercase tracking-[0.25em] opacity-90">{main.label}</p>
              <h1 className="text-2xl md:text-4xl font-semibold mt-2">{campaigns.length === 1 ? main.name : main.label}</h1>
              {main.description && <p className="mt-2 text-sm md:text-base opacity-90 max-w-xl">{main.description}</p>}
              <div className="flex flex-wrap gap-2 mt-4">
                {campaigns.map((c) => (
                  <span key={c.id} className="px-3 py-1 rounded-full bg-white/20 text-xs font-semibold">
                    {campaigns.length > 1 ? `${c.name} · ` : ""}{offText(c)}{c.maxDiscountAmount ? ` (up to ৳${c.maxDiscountAmount})` : ""}
                  </span>
                ))}
              </div>
            </div>
            {showTimer && (
              <div>
                <p className="text-[11px] uppercase tracking-wider opacity-90 mb-2">Ends in</p>
                <Countdown endAt={endAt} />
              </div>
            )}
          </div>
        </div>

        {products.length ? (
          <DealsGrid products={products} />
        ) : (
          <p className="text-center text-gray-500 py-16">No products in this offer right now.</p>
        )}
      </div>
    </Container>
  );
}
