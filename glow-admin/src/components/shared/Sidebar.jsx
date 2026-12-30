"use client";

import {
  Activity,
  Award,
  BadgePercent,
  BaggageClaim,
  BarChart3,
  BookOpenText,
  Boxes,
  Briefcase,
  ChartColumn,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  GitBranch,
  Key,
  Landmark,
  Layers,
  Layers3,
  LayoutDashboard,
  LayoutTemplate,
  ListTree,
  ListTreeIcon,
  MailQuestion,
  Package,
  Palette,
  PenLine,
  Phone,
  PlusSquare,
  Receipt,
  Ruler,
  Scale,
  Scissors,
  Settings,
  Settings2,
  PlugZap,
  Shield,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Store,
  Warehouse,
  TrendingUp,
  Truck,
  User,
  Users,
  Calendar,
  CopyCheck,
  X,
  PhoneCall,
  ShoppingBag,
  SlidersHorizontal,
  Undo2,
  Megaphone,
  UserCheck,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import brandLogo from "../../../public/glowbeauty.png";
import { useStoreSetting } from "@/hooks/useStoreSetting";
import { usePermission } from "@/context/PermissionProvider";
import "./style.css";

// The sub-item for the current page: exact match, or the longest href that is a
// parent path of it (so /suppliers/5 and /purchases/create keep their menu item lit).
const activeSubHref = (subItems = [], pathname = "") => {
  let best = null;
  for (const sub of subItems) {
    if (sub.href === pathname || pathname.startsWith(`${sub.href}/`)) {
      if (!best || sub.href.length > best.length) best = sub.href;
    }
  }
  return best;
};

// Menu order follows how a store team works day-to-day:
// sell -> manage catalog -> ship -> market -> storefront -> finance -> admin.
export const NAVIGATION_ITEMS = [
  // ----- OVERVIEW -----
  { id: "dashboard", name: "Dashboard", href: "/dashboard", icon: LayoutDashboard, section: "Overview", permission: "dashboard.view" },
  { id: "roi", name: "ROI Dashboard", href: "/roi", icon: Activity, section: "Overview", permission: "roi.view" },

  // ----- SALES -----
  {
    id: "sales",
    name: "Orders",
    icon: ShoppingCart,
    section: "Sales",
    subItems: [
      { name: "Online Orders", href: "/online-order", icon: ShoppingCart, permission: "order.view" },
      { name: "POS", href: "/pos", icon: Store, permission: "order.create" },
      { name: "Packaging", href: "/packaging", icon: Boxes, permission: "packaging.view" },
      { name: "All Orders", href: "/follow-up", icon: PhoneCall, permission: "all_orders.view" },
      { name: "Agent Performance", href: "/agent-performance", icon: BarChart3, permission: ["all_orders.performance_own", "all_orders.performance_all"] },
      { name: "Employee Sales", href: "/employee-sales", icon: BadgePercent, permission: "employee_sale.view" },
      { name: "Invoices", href: "/invoice", icon: FileSpreadsheet, permission: "invoice.view" },
    ]
  },
  { id: "customers", name: "Customers", href: "/customers", icon: Users, section: "Sales", permission: "customer.view" },

  // ----- CATALOG -----
  {
    id: "products",
    name: "Products",
    icon: Package,
    section: "Catalog",
    subItems: [
      { name: "All Products", href: "/products", icon: Package, permission: "product.view" },
      { name: "Create Product", href: "/create-product", icon: PlusSquare, permission: ["create_product.view", "product.create"] },
      { name: "Collections", href: "/collections", icon: Sparkles, permission: "collections.view" },
      { name: "Brands", href: "/brands", icon: Award, permission: "brand.view" },
    ]
  },
  {
    id: "categories",
    name: "Categories",
    icon: Layers3,
    section: "Catalog",
    subItems: [
      { name: "Main Category", href: "/main-category", icon: Layers3, permission: "main_category.view" },
      { name: "Category", href: "/category", icon: ListTree, permission: "category.view" },
      { name: "Sub Category", href: "/sub-category", icon: GitBranch, permission: "sub_category.view" },
    ]
  },
  {
    id: "attributes",
    name: "Product Setup",
    icon: Settings2,
    section: "Catalog",
    subItems: [
      { name: "Variant Attributes", href: "/variant-attributes", icon: Settings2, permission: "variant_attribute.view" },
      { name: "Units", href: "/unit", icon: Ruler, permission: "unit.view" },
      { name: "Warranties", href: "/warranties", icon: ShieldCheck, permission: "warranty.view" },
    ]
  },
  {
    id: "inventory",
    name: "Inventory",
    icon: Boxes,
    section: "Catalog",
    subItems: [
      { name: "Inventory Dashboard", href: "/inventory", icon: LayoutDashboard, permission: ["inventory.view", "manage_stock.view"] },
      { name: "Manage Stock", href: "/manage-stock", icon: Boxes, permission: "manage_stock.view" },
      { name: "Stock Ledger", href: "/stock-ledger", icon: BookOpenText, permission: ["inventory.view", "manage_stock.view"] },
      { name: "Stores", href: "/store", icon: Store, permission: ["stock_location.view", "manage_stock.view"] },
      { name: "Warehouses", href: "/warehouse", icon: Warehouse, permission: ["stock_location.view", "manage_stock.view"] },
      { name: "Suppliers", href: "/suppliers", icon: Truck, permission: ["supplier.view", "manage_stock.view"] },
      { name: "Purchases", href: "/purchases", icon: ShoppingBag, permission: ["purchase.view", "manage_stock.view"] },
      { name: "Purchase Returns", href: "/purchase-returns", icon: Undo2, permission: ["purchase.view", "manage_stock.view"] },
      { name: "Stock Adjustment", href: "/stock-adjustment", icon: SlidersHorizontal, permission: ["stock_adjustment.view", "manage_stock.view"] },
    ]
  },

  // ----- SHIPPING -----
  {
    id: "courier",
    name: "Courier",
    icon: BaggageClaim,
    section: "Shipping",
    subItems: [
      { name: "Courier Setup", href: "/courier-setup", icon: Settings, permission: "courier.setup" },
      { name: "Steadfast", href: "/steadfast", icon: Truck, permission: "courier.steadfast" },
      { name: "Pathao", href: "/pathao", icon: Truck, permission: "courier.pathao" },
      { name: "Delivery Charge", href: "/delivery-charge", icon: Truck, permission: "cms.update" },
      { name: "Fraud Check", href: "/fraud-check-settings", icon: ShieldCheck, permission: ["courier.steadfast", "courier.pathao"] },
    ]
  },

  // ----- MARKETING -----
  {
    id: "ads-pnl",
    name: "Ads & Profit",
    icon: Megaphone,
    section: "Marketing",
    subItems: [
      { name: "Ads Manager", href: "/marketing/ads-manager", icon: BarChart3, permission: ["marketing.ads_manager_view", "marketing.ads_manager_connect"] },
      { name: "Ad Spend Entry", href: "/marketing/ad-spend", icon: PenLine, permission: ["marketing.ad_spend_create", "marketing.ad_spend_manage"] },
      { name: "Ads P&L", href: "/marketing/pnl", icon: TrendingUp, permission: "marketing.pnl_view" },
      { name: "Agent Confirmations", href: "/marketing/pnl/confirmations", icon: UserCheck, permission: "marketing.agent_confirmations_view" },
    ]
  },
  {
    id: "marketing",
    name: "Promotions",
    icon: BadgePercent,
    section: "Marketing",
    subItems: [
      { name: "Discounts", href: "/discount", icon: Scissors, permission: "discount.view" },
      // { name: "Bundles", href: "/bundle-product", icon: Layers },
    ]
  },
  {
    id: "landing-page",
    name: "Landing Pages",
    icon: LayoutTemplate,
    section: "Marketing",
    subItems: [
      { name: "All Landing Pages", href: "/landing-pages", icon: LayoutTemplate, permission: "cms.view" },
      { name: "Create Landing Page", href: "/landing-pages/create", icon: PlusSquare, permission: "cms.create" },
    ]
  },
  {
    id: "analytics",
    name: "Analytics & Tracking",
    icon: ChartColumn,
    section: "Marketing",
    subItems: [
      { name: "Google Analytics", href: "/google-analytics", icon: BarChart3, permission: "analytics.google_view" },
      { name: "Pixel & Ad Connections", href: "/tracking-settings", icon: Activity, permission: ["cms.update", "analytics.ga_connect", "analytics.capi_manage", "marketing.ads_manager_connect"] },
    ]
  },

  // ----- STOREFRONT -----
  {
    id: "cms",
    name: "Online Store",
    icon: Store,
    section: "Storefront",
    subItems: [
      { name: "Hero Section", href: "/hero", icon: FileText, permission: "cms.view" },
      { name: "Homepage Sections", href: "/landing-page", icon: LayoutDashboard, permission: "cms.view" },
      { name: "Popup Banner", href: "/popup-banner", icon: Sparkles, permission: "cms.view" },
      { name: "Our Stores", href: "/our-store", icon: Store, permission: "cms.view" },
      { name: "Contact", href: "/contact", icon: Phone, permission: "cms.view" },
      { name: "Policies", href: "/policies", icon: FileText, permission: "cms.view" },
      { name: "FAQs", href: "/faqs", icon: MailQuestion, permission: "cms.view" },
      { name: "Enquiries", href: "/enquiry-us", icon: MailQuestion, permission: "enquiry_us.view" },
    ]
  },
  { id: "website-connect", name: "Website Connect", href: "/website-connect", icon: PlugZap, section: "Storefront", permission: ["integrations.view", "integrations.manage"] },

  // ----- FINANCE -----
  {
    id: "accounting",
    name: "Accounting",
    icon: Landmark,
    section: "Finance",
    subItems: [
      { name: "Accounting Dashboard", href: "/accounting", icon: LayoutDashboard, permission: "accounting.view" },
      { name: "Profit & Loss (P&L)", href: "/accounting/profit-and-loss", icon: Scale, permission: "accounting.view" },
      { name: "Income & Expense", href: "/accounting/transactions", icon: Receipt, permission: "accounting.view" },
      { name: "Investment & Withdrawal", href: "/accounting/investment", icon: Landmark, permission: "accounting.fund_view" },
      { name: "Account Heads", href: "/accounting/heads", icon: ListTree, permission: "accounting.view" },
      { name: "Sales & Collection", href: "/accounting/sales-collection", icon: FileSpreadsheet, permission: "accounting.view" },
      { name: "Product-wise Sales", href: "/accounting/product-sales", icon: Package, permission: "accounting.view" },
      { name: "Head-wise Expenses", href: "/accounting/head-wise-expenses", icon: BarChart3, permission: "accounting.view" },
      { name: "Date-wise Report", href: "/accounting/date-wise-report", icon: Calendar, permission: "accounting.view" },
      { name: "Courier-wise Sales", href: "/accounting/courier-report", icon: Truck, permission: "accounting.view" },
      { name: "Delivery Charge Profit", href: "/accounting/delivery-margin", icon: Truck, permission: "accounting.view" },
    ]
  },

  // ----- ADMINISTRATION -----
  {
    id: "acl",
    name: "Users & Roles",
    icon: Shield,
    section: "Administration",
    subItems: [
      { name: "All Users", href: "/admin-management", icon: User, permission: ["dashboard.create_admin", "user_role.view", "access_management.view"] },
      { name: "Roles", href: "/role-management", icon: Shield, permission: "role_management.view" },
      { name: "Create Role", href: "/create-role", icon: Key, permission: "role_management.create" },
      { name: "Permissions", href: "/create-permissions", icon: Key, permission: ["user_permission.view", "access_management.assign_role_permissions"] },
    ]
  },
  {
    id: "settings",
    name: "Settings",
    icon: Settings,
    section: "Administration",
    subItems: [
      { name: "My Account", href: "/settings", icon: Settings, permission: null },
      { name: "General Settings", href: "/general-settings", icon: Settings2, permission: "general_settings.order_distribution" },
      { name: "Branding & Colors", href: "/branding-settings", icon: Palette, permission: "cms.update" },
      { name: "Duplicate Orders", href: "/duplicate-order-settings", icon: CopyCheck, permission: "access_management.view" },
    ]
  },
];

const Sidebar = ({ 
  sidebarCollapsed = false,
  mobileOpen: controlledMobileOpen,
  onCloseMobile: controlledCloseMobile,
}) => {
  const [internalMobileOpen, setInternalMobileOpen] = useState(false);
  const pathname = usePathname();
  const [expandedItems, setExpandedItems] = useState({ sales: true });

  // Keep the group that contains the current page open
  useEffect(() => {
    const active = NAVIGATION_ITEMS.find((item) => activeSubHref(item.subItems, pathname));
    if (active) {
      setExpandedItems((prev) => (prev[active.id] ? prev : { ...prev, [active.id]: true }));
    }
  }, [pathname]);

  const isMobileOpen = controlledCloseMobile !== undefined ? controlledMobileOpen : internalMobileOpen;

  const closeMobileSidebar = useCallback(() => {
    if (controlledCloseMobile) {
      controlledCloseMobile();
    } else {
      setInternalMobileOpen(false);
    }
  }, [controlledCloseMobile]);

  const toggleItem = useCallback((itemId) => {
    setExpandedItems((prev) => ({
      ...prev,
      [itemId]: !prev[itemId],
    }));
  }, []);

  const contentProps = {
    navigationItems: NAVIGATION_ITEMS,
    expandedItems,
    toggleItem,
    sidebarCollapsed,
  };

  return (
    <>
      {isMobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-sm transition-opacity"
            onClick={closeMobileSidebar}
          />
          <div className="fixed inset-y-0 left-0 w-72 max-w-[85vw] flex flex-col shadow-xl">
            <SidebarContent
              {...contentProps}
              isMobile
              onCloseMobile={closeMobileSidebar}
            />
          </div>
        </div>
      )}

      <aside
        className={`hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:flex lg:flex-col bg-white border-r border-slate-200 transition-[width] duration-300 ease-in-out
          ${sidebarCollapsed ? "lg:w-20" : "lg:w-72"}`}
        aria-label="Sidebar navigation"
      >
        <SidebarContent {...contentProps} />
      </aside>
    </>
  );
};

const SidebarContent = ({
  navigationItems,
  expandedItems,
  toggleItem,
  sidebarCollapsed,
  isMobile = false,
  onCloseMobile,
}) => {
  const pathname = usePathname();
  const { settings } = useStoreSetting();
  const { hasPermission, loading: permLoading, user: profile } = usePermission();
  // First visit (nothing cached yet): show a menu skeleton instead of a half-empty menu
  const showNavSkeleton = permLoading && !profile;

  const visibleNavigationItems = useMemo(() => {
    return navigationItems
      .filter((item) => !item.permission || hasPermission(item.permission))
      .map((item) => {
        if (!item.subItems) return item;
        const filteredSubItems = item.subItems.filter(
          (sub) => !sub.permission || hasPermission(sub.permission)
        );
        return { ...item, subItems: filteredSubItems };
      })
      .filter((item) => !item.subItems || item.subItems.length > 0);
  }, [navigationItems, hasPermission]);

  return (
    <div className="flex flex-col h-full bg-white overflow-hidden">
      <div className="flex-shrink-0 h-14 px-4 flex items-center border-b border-slate-200">
        <div className="relative flex items-center justify-center w-full">
          {isMobile && (
            <button
              onClick={onCloseMobile}
              className="absolute right-0 p-2 rounded-lg hover:bg-gray-100 transition-colors"
              aria-label="Close sidebar"
            >
              <X className="w-5 h-5 text-gray-600" />
            </button>
          )}

          {sidebarCollapsed && !isMobile ? (
            <div className="w-9 h-9 bg-primary rounded-md flex items-center justify-center">
              <span className="text-white font-bold text-sm">V</span>
            </div>
          ) : (
            <div className="flex items-center justify-center">
              <div
                className={`relative w-36 h-9 flex items-center justify-center rounded-md p-1 ${
                  settings?.navbarLogoBg ? "bg-white shadow-2xs border border-slate-100" : ""
                }`}
              >
                <Image
                  src={settings?.logo || brandLogo}
                  alt="Logo"
                  fill
                  className="object-contain"
                  priority
                />
              </div>
            </div>
          )}
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto overflow-x-hidden px-3 py-3 scrollbar-thin">
        {showNavSkeleton ? (
          <div className="space-y-1 px-1" aria-busy="true" aria-label="Loading menu">
            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => (
              <div key={i}>
                {(i === 0 || i === 2 || i === 6) && <div className="h-2.5 w-16 bg-slate-200/70 rounded animate-pulse mt-4 mb-2 mx-2" />}
                <div className="flex items-center gap-3 px-2 py-2">
                  <div className="w-[18px] h-[18px] rounded bg-slate-200/70 animate-pulse" />
                  {!(sidebarCollapsed && !isMobile) && <div className="h-3 rounded bg-slate-200/70 animate-pulse" style={{ width: `${55 + ((i * 37) % 40)}%` }} />}
                </div>
              </div>
            ))}
          </div>
        ) : (
        <div className="space-y-0.5">
          {visibleNavigationItems.map((item, idx) => {
            const prev = visibleNavigationItems[idx - 1];
            const showSection = item.section && item.section !== prev?.section;
            const collapsed = sidebarCollapsed && !isMobile;
            return (
            <div key={item.id}>
              {showSection && (collapsed ? (
                idx > 0 && <div className="my-2 mx-3 border-t border-slate-100" />
              ) : (
                <div className={`px-3 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-slate-400 ${idx > 0 ? "pt-4" : "pt-1"}`}>
                  {item.section}
                </div>
              ))}
            <NavItem
              key={item.id}
              item={item}
              isExpanded={expandedItems[item.id] || false}
              onToggle={() => toggleItem(item.id)}
              isCurrent={pathname === item.href}
              isCollapsed={sidebarCollapsed && !isMobile}
              pathname={pathname}
              isMobile={isMobile}
              onCloseMobile={onCloseMobile}
            />
            </div>
            );
          })}
        </div>
        )}
      </nav>
    </div>
  );
};


//  Nav Items
const NavItem = ({
  item,
  isExpanded,
  onToggle,
  isCurrent,
  isCollapsed,
  pathname,
  isMobile,
  onCloseMobile,
}) => {
  const hasSubItems = item.subItems && item.subItems.length > 0;
  const Icon = item.icon;

  const activeHref = hasSubItems ? activeSubHref(item.subItems, pathname) : null;
  const hasActiveSubItem = Boolean(activeHref);

  const isMainItem = !hasSubItems;

  const handleLinkClick = () => {
    if (isMobile && onCloseMobile) {
      onCloseMobile();
    }
  };

  if (isCollapsed && hasSubItems) {
    return (
      <div className="relative group py-0.5">
        <div
          className={`
            flex items-center justify-center p-2.5 rounded-md
            transition-colors duration-150 cursor-pointer
            ${hasActiveSubItem || isCurrent
              ? "bg-primary/10 text-primary"
              : "text-gray-600 hover:bg-gray-50"
            }
          `}
          onClick={onToggle}
          title={item.name}
        >
          <Icon className="w-5 h-5" />
        </div>
        <div className="absolute left-full ml-2 top-1/2 -translate-y-1/2 px-2.5 py-1.5 bg-gray-900 text-white text-xs rounded-md whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-50 shadow-lg">
          {item.name}
        </div>
      </div>
    );
  }

  if (isCollapsed && isMainItem) {
    return (
      <Link
        href={item.href}
        onClick={handleLinkClick}
        className={`
          flex items-center justify-center p-2.5 rounded-md
          transition-colors duration-150 relative group
          ${isCurrent
            ? "bg-primary/10 text-primary"
            : "text-gray-600 hover:bg-gray-50"
          }
        `}
        title={item.name}
      >
        <Icon className="w-5 h-5" />
        <div className="absolute left-full ml-2 top-1/2 -translate-y-1/2 px-2.5 py-1.5 bg-gray-900 text-white text-xs rounded-md whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-50 shadow-lg">
          {item.name}
        </div>
      </Link>
    );
  }

  return (
    <div>
      {hasSubItems ? (
        <div
          className={`
            flex items-center gap-3 px-3 py-2 rounded-md
            transition-colors duration-150 cursor-pointer select-none
            ${hasActiveSubItem || isCurrent
              ? "text-slate-900"
              : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            }
          `}
          onClick={onToggle}
        >
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <Icon className={`w-[18px] h-[18px] flex-shrink-0 ${hasActiveSubItem || isCurrent ? "text-primary" : "text-slate-400"}`} />
            <span className="text-[12.5px] font-medium truncate">{item.name}</span>
          </div>

          <ChevronDown
            className={`
              w-4 h-4 flex-shrink-0 transition-transform duration-200
              ${isExpanded ? "rotate-180" : ""}
              ${hasActiveSubItem || isCurrent ? "text-primary" : "text-gray-400"}
            `}
          />
        </div>
      ) : (
        <Link
          href={item.href}
          onClick={handleLinkClick}
          className={`
            flex items-center gap-3 px-3 py-2 rounded-md
            transition-colors duration-150
            ${isCurrent
              ? "bg-primary-light text-primary"
              : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            }
          `}
        >
          <Icon className={`w-[18px] h-[18px] flex-shrink-0 ${isCurrent ? "text-primary" : "text-slate-400"}`} />
          <span className="text-[12.5px] font-medium truncate">{item.name}</span>
        </Link>
      )}

      {hasSubItems && isExpanded && !isCollapsed && (
        <div className="ml-[21px] mt-0.5 mb-1 space-y-0.5 border-l border-slate-200 pl-3">
          {item.subItems.map((subItem) => {
            const SubIcon = subItem.icon;
            const isSubActive = activeHref === subItem.href;

            return (
              <Link
                key={subItem.href}
                href={subItem.href}
                onClick={handleLinkClick}
                className={`
                  relative flex items-center gap-2.5 px-2.5 py-1.5 rounded-md
                  transition-colors duration-150 text-[12px]
                  ${isSubActive
                    ? "bg-primary-light text-primary font-medium"
                    : "text-slate-500 hover:bg-slate-50 hover:text-slate-900"
                  }
                `}
              >
                {isSubActive && <span className="absolute -left-[13px] top-1.5 bottom-1.5 w-[2px] rounded-full bg-primary" />}
                <SubIcon className={`w-[15px] h-[15px] flex-shrink-0 ${isSubActive ? "text-primary" : "text-slate-400"}`} />
                <span className="leading-snug">{subItem.name}</span>


              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default Sidebar;