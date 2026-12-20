import Navbar from "@/components/Shared/Navbar/Navbar";
import Footer from "@/components/Shared/Footer/Footer";
import NotFoundContent from "@/components/NotFound/NotFoundContent";

export const metadata = {
    title: "404 - Page Not Found | Glow Korean Beauty",
    description: "The page you are looking for might have been removed, had its name changed, or is temporarily unavailable.",
};

// pages outside the (main) layout: add the header and footer here
export default function NotFound() {
    return (
        <>
            <Navbar />
            <NotFoundContent />
            <Footer />
        </>
    );
}
