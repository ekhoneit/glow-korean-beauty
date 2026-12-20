import PolicyPage, { policyMetadata } from "@/components/Policy/PolicyPage";

export async function generateMetadata() {
  return policyMetadata("privacy-policy");
}

export default function Page() {
  return <PolicyPage slug="privacy-policy" />;
}
