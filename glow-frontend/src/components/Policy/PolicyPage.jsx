import { notFound } from "next/navigation";
import Link from "next/link";
import Container from "@/components/Shared/Container";
import { apiClient } from "@/lib/apiClient";

// Policy text is written in admin (Online Store → Policies). No text = no page.
export async function loadPolicy(slug) {
  try {
    const r = await apiClient(`/api/policies/${slug}`, { next: { revalidate: 60, tags: ["policies", `policy-${slug}`] } });
    return r?.data || null;
  } catch (_) {
    return null;
  }
}

export async function policyMetadata(slug) {
  const p = await loadPolicy(slug);
  return p ? { title: p.title, alternates: { canonical: `/${slug}` } } : { title: "Page not found" };
}

export default async function PolicyPage({ slug }) {
  const p = await loadPolicy(slug);
  if (!p) notFound();
  const updated = p.updatedAt
    ? new Date(p.updatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })
    : null;

  return (
    <Container>
      <div className="max-w-4xl mx-auto py-10 md:py-14">
        <nav className="text-xs text-gray-500 mb-4">
          <Link href="/" className="hover:text-primary">Home</Link>
          <span className="mx-2">/</span>
          <span className="text-gray-700">{p.title}</span>
        </nav>
        <h1 className="text-2xl md:text-3xl font-semibold text-gray-900">{p.title}</h1>
        {updated && <p className="text-xs text-gray-500 mt-2">Last updated {updated}</p>}
        <div
          className="prose product-description max-w-none mt-8 text-gray-700 text-sm md:text-base leading-relaxed"
          dangerouslySetInnerHTML={{ __html: p.content }}
        />
      </div>
    </Container>
  );
}
