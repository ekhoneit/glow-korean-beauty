"use client";

import { useAdminLang, LangToggle } from "@/lib/adminLang";
import GuideEn from "./en";
import GuideBn from "./bn";

export default function WebsiteConnectGuide() {
  const [lang, setLang] = useAdminLang();
  const toggle = <LangToggle lang={lang} setLang={setLang} />;
  return lang === "bn" ? <GuideBn toggle={toggle} /> : <GuideEn toggle={toggle} />;
}
