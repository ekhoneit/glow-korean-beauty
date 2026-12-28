// Admin-only "Edit with Preview" canvas: never indexed by search engines
export const metadata = {
    title: "Landing Page Editor",
    robots: { index: false, follow: false },
};

export default function LandingEditorLayout({ children }) {
    return children;
}
