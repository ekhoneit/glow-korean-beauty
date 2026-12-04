"use client";

import Image from "next/image";
import { loaderFor } from "@/lib/imageLoader";
import Link from "next/link";
import { useStoreSettings } from "@/lib/dataFetch";

export default function FooterLogoClient({ initialSettings = null }) {
  const { storeSettings } = useStoreSettings(initialSettings);
  const settings = storeSettings || initialSettings;

  const logoSrc = settings?.footerLogo || settings?.logo || "/glowbeauty.png";
  const hasBg = Boolean(settings?.footerLogoBg);

  return (
    <Link href="/" className="inline-block group mb-3">
      <div
        className={`relative transition-all ${
          hasBg
            ? "w-48 sm:w-60 h-16 sm:h-20 bg-white rounded-xl shadow-xs border border-white/20 flex items-center justify-center p-2"
            : "w-44 sm:w-56 h-12 sm:h-14 bg-transparent flex items-center justify-start"
        }`}
      >
        <Image
          src={logoSrc}
          alt={settings?.siteTitle || "Glow Korean Beauty"}
          fill
          priority={false}
          sizes="(max-width: 640px) 192px, 240px"
          loader={loaderFor(logoSrc)}
          className={`object-contain transition-transform duration-200 group-hover:scale-[1.03] ${
            hasBg ? "object-center p-1.5" : "object-left"
          }`}
        />
      </div>
    </Link>
  );
}
