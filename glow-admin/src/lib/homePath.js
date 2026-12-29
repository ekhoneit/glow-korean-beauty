import { NAVIGATION_ITEMS } from "@/components/shared/Sidebar";

// The page a user lands on after login: the dashboard only with dashboard.view,
// otherwise their work page (Follow-up before Packaging), otherwise the first menu page they may open.
const PREFERRED = [
    { href: "/dashboard", permission: "dashboard.view" },
    { href: "/follow-up", permission: "all_orders.view" },
    { href: "/packaging", permission: "packaging.view" },
];

export function homePathFor(hasPermission) {
    for (const p of PREFERRED) if (hasPermission(p.permission)) return p.href;
    for (const item of NAVIGATION_ITEMS) {
        const links = item.subItems ? item.subItems : [item];
        for (const l of links) if (l.href && l.permission && hasPermission(l.permission)) return l.href;
    }
    return null;
}
