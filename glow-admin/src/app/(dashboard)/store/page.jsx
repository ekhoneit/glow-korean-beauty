import { redirect } from "next/navigation";

// Unfinished template page (no real data). Kept as a redirect so old links still land somewhere useful.
export default function Page() {
    redirect("/dashboard");
}
