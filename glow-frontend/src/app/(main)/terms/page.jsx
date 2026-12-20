import PolicyPage, { policyMetadata } from "@/components/Policy/PolicyPage";

export async function generateMetadata() {
  return policyMetadata("terms");
}

export default function Page() {
  return <PolicyPage slug="terms" />;
}
