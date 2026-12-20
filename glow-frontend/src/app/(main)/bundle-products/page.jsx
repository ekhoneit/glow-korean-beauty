import { notFound } from "next/navigation";
import Link from "next/link";
import Container from "@/components/Shared/Container";
import ComboCard from "@/components/Combo/ComboCard";
import { apiClient } from "@/lib/apiClient";

// written in admin: render on each request (data cached 30 s), never a page frozen at build time
export const dynamic = "force-dynamic";

// Combo packs made in admin → Bundle Products (switched on and inside their dates)
export const metadata = { title: "Combo Packs", description: "Save more with Glow Korean Beauty combo packs." };

async function load() {
  try {
    const r = await apiClient("/api/bundle-product?live=1&limit=100", { next: { revalidate: 30, tags: ["bundles"] } });
    return Array.isArray(r?.data) ? r.data : [];
  } catch (_) {
    return [];
  }
}

export default async function ComboPacksPage() {
  const bundles = await load();
  if (!bundles.length) notFound();
  return (
    <Container>
      <div className="py-8 md:py-12">
        <nav className="text-xs text-gray-500 mb-4">
          <Link href="/" className="hover:text-primary">Home</Link>
          <span className="mx-2">/</span>
          <span className="text-gray-700">Combo Packs</span>
        </nav>
        <h1 className="text-2xl md:text-3xl font-semibold text-gray-900">Combo Packs</h1>
        <p className="text-sm text-gray-500 mt-1 mb-8">Products that go together, at one lower price.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {bundles.map((b) => <ComboCard key={b.id} bundle={b} />)}
        </div>
      </div>
    </Container>
  );
}
