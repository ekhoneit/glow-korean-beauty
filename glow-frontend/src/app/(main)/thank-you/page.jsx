import { Suspense } from "react";
import ThankYouClient from "@/components/Order/ThankYouClient";

export const metadata = {
  title: "Thank you for your order",
  robots: { index: false, follow: false },
};

export default function ThankYouPage() {
  return (
    <Suspense fallback={<div className="min-h-[50vh]" />}>
      <ThankYouClient />
    </Suspense>
  );
}
