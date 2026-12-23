import { redirect } from "next/navigation";

// Meta Pixel settings live on the Pixel & Ad Connections page.
export default function Page() {
    redirect("/tracking-settings");
}
