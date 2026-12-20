import Link from "next/link";
import Image from "next/image";
import {
  Phone,
  Mail,
  MapPin,
  Truck,
  ShieldCheck,
  RotateCcw,
  Headphones,
  CheckCircle2,
  Clock,
  Gift,
  ChevronRight,
} from "lucide-react";
import {
  FaFacebookF,
  FaInstagram,
  FaYoutube,
  FaTiktok,
  FaLinkedinIn,
  FaTwitter,
} from "react-icons/fa";
import { apiClient } from "@/lib/apiClient";
import FooterLogoClient from "./FooterLogoClient";

export default async function Footer() {
  let contactData = null;
  try {
    const contactRes = await apiClient("/api/contact", {
      next: { revalidate: 15, tags: ["contact"] },
    });
    contactData = contactRes?.data || contactRes || {};
  } catch (e) {
    if (
      e?.digest !== "DYNAMIC_SERVER_USAGE" &&
      !e?.message?.includes("Dynamic server usage")
    ) {
      console.warn("Footer: Could not fetch /api/contact", e.message);
    }
  }

  let storeSettings = null;
  try {
    const settingsRes = await apiClient("/api/store-settings", {
      next: { revalidate: 15, tags: ["store-settings"] },
    });
    storeSettings = settingsRes?.data || settingsRes || null;
  } catch (_) {}

  // policies written in admin (Online Store → Policies); only those with text are linked
  let policies = [];
  try {
    const r = await apiClient("/api/policies", { next: { revalidate: 60, tags: ["policies"] } });
    policies = Array.isArray(r?.data) ? r.data : [];
  } catch (_) {}

  // one link per campaign type that is running now (Flash Deals, Deals Today, ...)
  let campaignTypes = [];
  try {
    const r = await apiClient("/api/discount-campaign/live", { next: { revalidate: 60, tags: ["campaigns"] } });
    campaignTypes = Array.isArray(r?.types) ? r.types : [];
  } catch (_) {}

  // pages that show only when admin has added something to them
  const has = async (url, pick) => {
    try {
      return pick(await apiClient(url, { next: { revalidate: 60 } }));
    } catch (_) {
      return false;
    }
  };
  const [hasCombos, hasFaqs, hasStores] = await Promise.all([
    has("/api/bundle-product?live=1&limit=1", (r) => Array.isArray(r?.data) && r.data.length > 0),
    has("/api/faqs", (r) => Array.isArray(r?.data) && r.data.length > 0),
    has("/api/our-store", (r) => (Array.isArray(r) ? r : r?.data || []).length > 0),
  ]);

  const {
    address = "Jigatola, Dhanmondi, Dhaka",
    phone_number = "01901355995",
    primary_email = "glowkoreanbeautybd@gmail.com",
    description = "Glow Korean Beauty is your premier destination for 100% authentic Korean skincare, cosmetics, and beauty rituals in Bangladesh.",
    facebook,
    instagram,
    youtube,
    linkedIn,
    twitter,
  } = contactData || {};

  const trustBadges = [
    {
      icon: Truck,
      title: "Fastest Delivery",
      desc: "Prompt delivery to all 64 districts in Bangladesh",
    },
    {
      icon: Clock,
      title: "24/7 Support",
      desc: "Friendly assistance anytime via phone & email",
    },
    {
      icon: CheckCircle2,
      title: "Authenticity",
      desc: "Our products are genuine and guaranteed to be 100% authentic",
    },
    {
      icon: Gift,
      title: "Special Rewards",
      desc: "Exclusive deals, coupons and rewards for our loyal customers",
    },
  ];

  const footerLinks = {
    shopping: [
      { label: "New Arrivals", href: "/product?sort=newest" },
      ...campaignTypes.map((t) => ({ label: t.label, href: `/deals/${t.slug}` })),
      ...(hasCombos ? [{ label: "Combo Packs", href: "/bundle-products" }] : []),
      { label: "All Products", href: "/product" },
      { label: "Wishlist", href: "/wishlist" },
    ],
    customerCare: [
      { label: "Track Your Order", href: "/track-order" },
      ...(hasFaqs ? [{ label: "Help & FAQs", href: "/faqs" }] : []),
      ...(hasStores ? [{ label: "Find Store Locations", href: "/find-store" }] : []),
      { label: "Corporate Enquiries", href: "/contact-us" },
      { label: "Contact Us", href: "/contact-us" },
    ],
    policies: policies.map((p) => ({ label: p.title, href: `/${p.slug}` })),
  };
  const SHORT = { terms: "Terms", "privacy-policy": "Privacy", "return-policy": "Return Policy", "shipping-policy": "Shipping" };

  const socialLinks = [
    {
      icon: FaFacebookF,
      href: facebook || "https://facebook.com",
      label: "Facebook",
    },
    {
      icon: FaInstagram,
      href: instagram || "https://instagram.com",
      label: "Instagram",
    },
    {
      icon: FaYoutube,
      href: youtube || "https://youtube.com",
      label: "YouTube",
    },
    {
      icon: FaLinkedinIn,
      href: linkedIn || "https://linkedin.com",
      label: "LinkedIn",
    },
  ].filter(Boolean);

  return (
    <footer className="w-full bg-[#1F1918] text-[#EDE3DE] font-sans border-t border-[#D48B80]/20 transition-colors">
      {/* 1. TOP SECTION: Trust Features Ribbon with Vertical Divider Lines */}
      <div className="border-b border-[#D48B80]/20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-700/60">
            {trustBadges.map((badge, idx) => {
              const Icon = badge.icon;
              return (
                <div
                  key={idx}
                  className="flex flex-col items-center text-center px-6 py-9 group hover:bg-[#2A2221]/50 transition-colors"
                >
                  {/* Subtle circular badge for icon */}
                  <div className="w-12 h-12 rounded-full border border-[#D48B80]/30 bg-[#2A2221] flex items-center justify-center text-primary mb-4.5 group-hover:border-primary group-hover:scale-105 transition-all">
                    <Icon size={20} strokeWidth={1.75} />
                  </div>
                  <h4 className="text-xs font-semibold text-white tracking-[0.2em] uppercase mb-2">
                    {badge.title}
                  </h4>
                  <p className="text-[12px] text-[#C4B3AB] leading-relaxed max-w-[240px]">
                    {badge.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 2. MIDDLE SECTION: Brand Overview & Tagline */}
      <div className="border-b border-[#D48B80]/20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 md:py-12">
          <div className="max-w-2xl ">
            {/* Logo */}
            <FooterLogoClient initialSettings={storeSettings} />

            {/* Sub-headline */}
            <h3 className="text-xl md:text-2xl font-medium text-white tracking-wide">
              Authentic Online Shopping in Bangladesh
            </h3>

            {/* Description */}
            <p className="text-xs sm:text-[13px] text-[#C4B3AB] leading-relaxed max-w-xl">
              {description}
            </p>

            {/* Social Icons row with circular borders */}
            <div className="flex items-center gap-2.5 pt-2">
              {socialLinks.map((social, sIdx) => {
                const SIcon = social.icon;
                return (
                  <a
                    key={sIdx}
                    href={social.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={social.label}
                    className="w-8 h-8 rounded-full border border-[#D48B80]/30 bg-[#2A2221] flex items-center justify-center text-[#EDE3DE] hover:text-white hover:border-primary hover:bg-primary transition-all duration-200"
                  >
                    <SIcon size={13} />
                  </a>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* 3. LOWER SECTION: Link Columns (Popular Categories, Customer Care, Contact) */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 md:py-14">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-10 lg:gap-12">
          {/* Column 1: Popular Categories / Shop */}
          <div>
            <h4 className="text-[11px] font-semibold text-[#FAF7F2] tracking-[0.22em] uppercase pb-3.5 mb-4 border-b border-[#D48B80]/20">
              Popular Categories
            </h4>
            <ul className="space-y-2.5 text-[12px] uppercase tracking-wider">
              {footerLinks.shopping.map((item, idx) => (
                <li key={idx}>
                  <Link
                    href={item.href}
                    className="text-[#C4B3AB] hover:text-primary transition-colors flex items-center justify-between py-0.5 group"
                  >
                    <span>{item.label}</span>
                    <ChevronRight
                      size={12}
                      className="opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all text-primary"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Column 2: Customer Service */}
          <div>
            <h4 className="text-[11px] font-semibold text-[#FAF7F2] tracking-[0.22em] uppercase pb-3.5 mb-4 border-b border-[#D48B80]/20">
              Customer Service
            </h4>
            <ul className="space-y-2.5 text-[12px] uppercase tracking-wider">
              {footerLinks.customerCare.map((item, idx) => (
                <li key={idx}>
                  <Link
                    href={item.href}
                    className="text-[#C4B3AB] hover:text-primary transition-colors flex items-center justify-between py-0.5 group"
                  >
                    <span>{item.label}</span>
                    <ChevronRight
                      size={12}
                      className="opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all text-primary"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Column 3: Policies & Legal */}
          {footerLinks.policies.length > 0 && (
          <div>
            <h4 className="text-[11px] font-semibold text-[#FAF7F2] tracking-[0.22em] uppercase pb-3.5 mb-4 border-b border-[#D48B80]/20">
              Policies & Legal
            </h4>
            <ul className="space-y-2.5 text-[12px] uppercase tracking-wider">
              {footerLinks.policies.map((item, idx) => (
                <li key={idx}>
                  <Link
                    href={item.href}
                    className="text-[#C4B3AB] hover:text-primary transition-colors flex items-center justify-between py-0.5 group"
                  >
                    <span>{item.label}</span>
                    <ChevronRight
                      size={12}
                      className="opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all text-primary"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          )}

          {/* Column 4: Contact Info */}
          <div>
            <h4 className="text-[11px] font-semibold text-[#FAF7F2] tracking-[0.22em] uppercase pb-3.5 mb-4 border-b border-[#D48B80]/20">
              Contact
            </h4>
            <div className="space-y-3.5 text-xs text-[#EDE3DE]">
              <div className="flex items-start gap-2.5">
                <MapPin size={14} className="text-primary shrink-0 mt-0.5" />
                <span className="leading-relaxed text-[#C4B3AB]">
                  {address}
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <Phone size={14} className="text-primary shrink-0" />
                <a
                  href={`tel:${phone_number.replace(/\s+/g, "")}`}
                  className="text-[#C4B3AB] hover:text-white transition tracking-wide"
                >
                  {phone_number}
                </a>
              </div>
              <div className="flex items-center gap-2.5">
                <Mail size={14} className="text-primary shrink-0" />
                <a
                  href={`mailto:${primary_email}`}
                  className="text-[#C4B3AB] hover:text-white transition"
                >
                  {primary_email}
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 4. BOTTOM COPYRIGHT BAR */}
      <div className="border-t border-[#D48B80]/20 py-6 bg-[#181212]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#C4B3AB]">
          <p>© {new Date().getFullYear()} Glow Korean Beauty. All Rights Reserved.</p>
          {policies.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[11px] uppercase tracking-wider text-[#C4B3AB]">
              {policies.map((p, i) => (
                <span key={p.slug} className="flex items-center gap-5">
                  {i > 0 && <span>•</span>}
                  <Link href={`/${p.slug}`} className="hover:text-[#FAF7F2] transition-colors">
                    {SHORT[p.slug] || p.title}
                  </Link>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </footer>
  );
}
