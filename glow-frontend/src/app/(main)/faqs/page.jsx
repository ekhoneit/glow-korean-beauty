import { notFound } from "next/navigation";
import Link from "next/link";
import Container from "@/components/Shared/Container";
import { apiClient } from "@/lib/apiClient";

// written in admin: render on each request (data cached 30 s), never a page frozen at build time
export const dynamic = "force-dynamic";

// FAQs written in admin → Online Store → FAQs
export const metadata = { title: "Help & FAQs", alternates: { canonical: "/faqs" } };

async function load() {
  try {
    const r = await apiClient("/api/faqs", { next: { revalidate: 30, tags: ["faqs"] } });
    return Array.isArray(r?.data) ? r.data : [];
  } catch (_) {
    return [];
  }
}

export default async function FaqsPage() {
  const faqs = await load();
  if (!faqs.length) notFound();
  const groups = [];
  for (const f of faqs) {
    const name = f.category || "";
    let g = groups.find((x) => x.name === name);
    if (!g) groups.push((g = { name, items: [] }));
    g.items.push(f);
  }
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.question, acceptedAnswer: { "@type": "Answer", text: f.answer } })),
  };

  return (
    <Container>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <div className="max-w-3xl mx-auto py-10 md:py-14">
        <nav className="text-xs text-gray-500 mb-4">
          <Link href="/" className="hover:text-primary">Home</Link>
          <span className="mx-2">/</span>
          <span className="text-gray-700">Help & FAQs</span>
        </nav>
        <h1 className="text-2xl md:text-3xl font-semibold text-gray-900">Help & FAQs</h1>
        <p className="text-sm text-gray-500 mt-1">
          Can&apos;t find your answer? <Link href="/contact-us" className="text-primary font-medium hover:underline">Contact us</Link>.
        </p>
        <div className="mt-8 space-y-8">
          {groups.map((g) => (
            <section key={g.name || "general"}>
              {g.name && <h2 className="text-xs font-bold uppercase tracking-[0.2em] text-primary mb-3">{g.name}</h2>}
              <div className="divide-y divide-gray-100 border border-gray-100 rounded-2xl bg-white overflow-hidden">
                {g.items.map((f) => (
                  <details key={f.id} className="group">
                    <summary className="flex items-center justify-between gap-4 px-5 py-4 cursor-pointer list-none font-medium text-gray-900 hover:bg-gray-50">
                      <span>{f.question}</span>
                      <span className="text-primary text-xl leading-none transition-transform group-open:rotate-45">+</span>
                    </summary>
                    <p className="px-5 pb-5 text-sm text-gray-600 leading-relaxed whitespace-pre-line">{f.answer}</p>
                  </details>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </Container>
  );
}
