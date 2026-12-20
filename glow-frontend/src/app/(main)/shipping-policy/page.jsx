import PolicyPage, { policyMetadata } from "@/components/Policy/PolicyPage";

// written in admin: render on each request (data cached 30 s), never a page frozen at build time
export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return policyMetadata("shipping-policy");
}

export default function Page() {
  return <PolicyPage slug="shipping-policy" />;
}
