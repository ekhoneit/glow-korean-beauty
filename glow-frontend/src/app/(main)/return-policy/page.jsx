import PolicyPage, { policyMetadata } from "@/components/Policy/PolicyPage";

export async function generateMetadata() {
  return policyMetadata("return-policy");
}

export default function Page() {
  return <PolicyPage slug="return-policy" />;
}
