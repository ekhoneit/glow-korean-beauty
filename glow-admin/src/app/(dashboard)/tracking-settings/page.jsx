"use client";

import { useState, useEffect } from "react";
import toast from "react-hot-toast";
import { Activity, Check, Tag, Facebook, ShieldCheck } from "lucide-react";
import LoadingSpinner from "@/components/LoadingSpinner/LoadingSpinner";
import { useStoreSetting, useUpdateStoreSetting } from "@/hooks/useStoreSetting";
import GaConnectionCard from "@/components/tracking/GaConnectionCard";
import CapiConnectionCard from "@/components/tracking/CapiConnectionCard";
import MetaAdsConnectionCard from "@/components/tracking/MetaAdsConnectionCard";
import TikTokAdsConnectionCard from "@/components/tracking/TikTokAdsConnectionCard";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { FaTiktok } from "react-icons/fa";
import { usePermission } from "@/context/PermissionProvider";

const PAGE_PERMISSIONS = ["cms.update", "analytics.ga_connect", "analytics.capi_manage", "marketing.ads_manager_connect"];

export default function TrackingSettingsPage() {
  return (
    <ProtectedRoute requiredPermission={PAGE_PERMISSIONS}>
      <TrackingSettings />
    </ProtectedRoute>
  );
}

function TrackingSettings() {
  const { hasPermission } = usePermission();
  const { settings, isLoading, mutate } = useStoreSetting();
  const { updateSettings } = useUpdateStoreSetting();

  const [formData, setFormData] = useState({ gtmId: "", pixelId: "", tiktokPixelId: "", facebookDomainVerification: "" });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (settings) {
      setFormData({
        gtmId: settings.gtmId || "",
        pixelId: settings.pixelId || "",
        tiktokPixelId: settings.tiktokPixelId || "",
        facebookDomainVerification: settings.facebookDomainVerification || "",
      });
    }
  }, [settings]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (formData.gtmId && !/^GTM-[A-Z0-9]+$/i.test(formData.gtmId)) {
      toast.error("GTM ID must look like GTM-XXXXXXX");
      return;
    }
    if (formData.pixelId && !/^\d{6,20}$/.test(formData.pixelId)) {
      toast.error("Meta Pixel ID should contain digits only");
      return;
    }
    if (formData.tiktokPixelId && !/^[A-Z0-9]{10,40}$/.test(formData.tiktokPixelId)) {
      toast.error("TikTok Pixel ID should be letters and digits only (e.g. CXXXXXXXXXXXXXXXXXXX)");
      return;
    }
    setSaving(true);
    try {
      // Only tracking fields are sent — backend does a partial update.
      await updateSettings({ gtmId: formData.gtmId, pixelId: formData.pixelId, tiktokPixelId: formData.tiktokPixelId, facebookDomainVerification: formData.facebookDomainVerification });
      toast.success("Tracking settings saved!");
      mutate();
    } catch (err) {
      toast.error(err.message || "Failed to update tracking settings");
    } finally {
      setSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-[400px] flex items-center justify-center">
        <LoadingSpinner />
      </div>
    );
  }

  const inputCls =
    "w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-md text-sm font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary";

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-16">
      <div>
        <div className="flex items-center gap-2 text-primary text-xs font-semibold uppercase tracking-wider mb-1">
          <Activity size={14} /> Marketing & Tracking
        </div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Pixel, GTM & Google Analytics</h1>
        <p className="text-sm text-slate-500 mt-1">
          Connect your Meta Pixel, TikTok Pixel, Conversions API, GTM container and Google Analytics reports. Changes take effect right away, without a redeploy.
        </p>
      </div>

      {hasPermission("cms.update") && (
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="bg-white rounded-lg border border-slate-200 p-5 sm:p-6 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
              <Facebook size={16} className="text-primary" /> Facebook Meta Pixel ID
            </label>
            <StatusPill active={!!settings?.pixelId} />
          </div>
          <input
            type="text"
            inputMode="numeric"
            placeholder="e.g. 1104521979241113"
            value={formData.pixelId}
            onChange={(e) => setFormData({ ...formData, pixelId: e.target.value.trim() })}
            className={inputCls}
          />
          <p className="text-xs text-slate-500 leading-relaxed font-hind">
            আপনার ফেসবুক মেটা পিক্সেল আইডিটি (যেমন: <b>1104521979241113</b>) এখানে দিয়ে সেভ করলেই স্বয়ংক্রিয়ভাবে সরাসরি ব্রাউজার ও এক্সটেনশনে ফেসবুক ইভেন্ট ফায়ার হওয়া শুরু করবে।
          </p>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 p-5 sm:p-6 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
              <FaTiktok size={15} className="text-slate-900" /> TikTok Pixel ID
            </label>
            <StatusPill active={!!settings?.tiktokPixelId} />
          </div>
          <input
            type="text"
            placeholder="e.g. CXXXXXXXXXXXXXXXXXXX"
            value={formData.tiktokPixelId}
            onChange={(e) => {
              // paste the ID or the whole TikTok base code; only the ID is kept
              const text = e.target.value;
              const fromCode = /ttq\.load\(\s*['"]([A-Za-z0-9]+)['"]/.exec(text);
              setFormData({ ...formData, tiktokPixelId: (fromCode ? fromCode[1] : text).replace(/[^A-Za-z0-9]/g, "").toUpperCase() });
            }}
            className={inputCls}
          />
          <p className="text-xs text-slate-500 leading-relaxed font-hind">
            TikTok Ads Manager → Tools → Events → Web Events থেকে Pixel ID (অথবা পুরো base code) পেস্ট করে সেভ করুন। এরপর ওয়েবসাইটে PageView, ViewContent, AddToCart, InitiateCheckout আর CompletePayment (অর্ডার) ইভেন্ট নিজে থেকে TikTok-এ যাবে।
          </p>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 p-5 sm:p-6 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
              <ShieldCheck size={16} className="text-primary" /> Facebook Domain Verification
            </label>
            <StatusPill active={!!settings?.facebookDomainVerification} />
          </div>
          <input
            type="text"
            placeholder='<meta name="facebook-domain-verification" content="..." />'
            value={formData.facebookDomainVerification}
            onChange={(e) => {
              // paste the whole meta tag or just the code; only the code is kept
              const text = e.target.value;
              const fromTag = /content\s*=\s*["']([^"']*)["']/i.exec(text);
              setFormData({ ...formData, facebookDomainVerification: (fromTag ? fromTag[1] : text).replace(/[^A-Za-z0-9_-]/g, "") });
            }}
            className={inputCls}
          />
          <p className="text-xs text-slate-500 leading-relaxed font-hind">
            Meta Business Settings → Brand Safety → Domains থেকে পাওয়া পুরো meta ট্যাগটি এখানে পেস্ট করে সেভ করুন। কোডটি নিজে থেকে আলাদা হয়ে ওয়েবসাইটে বসে যাবে। ১ মিনিট পর Meta-তে <b>Verify</b> চাপুন।
          </p>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 p-5 sm:p-6 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
              <Tag size={16} className="text-primary" /> Google Tag Manager (GTM) Container ID
            </label>
            <StatusPill active={!!settings?.gtmId} />
          </div>
          <input
            type="text"
            placeholder="e.g. GTM-XXXXXXX"
            value={formData.gtmId}
            onChange={(e) => setFormData({ ...formData, gtmId: e.target.value.trim().toUpperCase() })}
            className={inputCls}
          />
          <p className="text-xs text-slate-500 leading-relaxed font-hind">
            এখানে আপনার মার্কেটিং টিমের GTM ID (যেমন: <b>GTM-XXXXXXX</b>) বসিয়ে সেভ করলেই ওয়েবসাইট রিলোড ছাড়াই ফেসবুক পিক্সেল ও গুগল ট্র্যাকিং লাইভ চালু হয়ে যাবে।
          </p>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 h-9 rounded bg-secound text-white text-sm font-semibold hover:bg-secound-hover disabled:opacity-60 transition-colors cursor-pointer"
          >
            <Check size={16} /> {saving ? "Saving..." : "Save Tracking Settings"}
          </button>
        </div>
      </form>
      )}

      {hasPermission("analytics.capi_manage") && <CapiConnectionCard />}
      {hasPermission("marketing.ads_manager_connect") && <MetaAdsConnectionCard />}
      {hasPermission("marketing.ads_manager_connect") && <TikTokAdsConnectionCard />}
      {hasPermission("analytics.ga_connect") && <GaConnectionCard />}
    </div>
  );
}

function StatusPill({ active }) {
  return active ? (
    <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">Connected</span>
  ) : (
    <span className="text-[11px] font-semibold text-slate-500 bg-slate-50 border border-slate-200 px-2 py-0.5 rounded">Not set</span>
  );
}
