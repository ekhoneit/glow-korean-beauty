// src/controllers/storeSettingController.js
const prisma = require('../utils/db');
const { successResponse, errorResponse } = require('../utils/responseHandler');

const DEFAULT_SETTINGS = {
  id: 1,
  siteTitle: 'Glow Korean Beauty',
  logo: '/glowbeauty-logo.webp',
  footerLogo: '/glowbeauty-logo.webp',
  favicon: '/favicon.ico',
  navbarLogoBg: false,
  footerLogoBg: false,
  primaryColor: '#0c7c40',
  secondaryColor: '#153008',
  checkDuplicateOrder: true,
  duplicateOrderWindowHours: 24,
  duplicateOrderMessage: "আপনি সম্প্রতি একটি অর্ডার করেছেন। আমাদের টিম সেটি প্রসেস করছে। অর্ডারে কোনো পরিবর্তন করতে চাইলে অনুগ্রহ করে আমাদের সাথে যোগাযোগ করুন।",
  gtmId: "",
  pixelId: "",
  pixelTestEventCode: "",
  facebookDomainVerification: "",
  tiktokPixelId: "",
  insideDhakaDeliveryCharge: 80,
  outsideDhakaDeliveryCharge: 150
};

// Accepts the code alone or the whole <meta name="facebook-domain-verification" content="..." /> tag
const cleanVerificationCode = (value) => {
  const text = String(value || "").trim();
  const fromTag = /content\s*=\s*["']([^"']*)["']/i.exec(text);
  return (fromTag ? fromTag[1] : text).replace(/[^A-Za-z0-9_-]/g, "");
};

// TikTok Pixel ID: accepts the ID alone or the whole base code (ttq.load('ID')); "" when not valid
const cleanTiktokPixelId = (value) => {
  const text = String(value || "").trim();
  const fromCode = /ttq\.load\(\s*['"]([A-Za-z0-9]+)['"]/.exec(text);
  const id = (fromCode ? fromCode[1] : text).replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return /^[A-Z0-9]{10,40}$/.test(id) ? id : "";
};

// a delivery charge must be a non-negative number; anything else keeps the default
const toCharge = (value, fallback) => {
  const n = parseFloat(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : fallback;
};

// Get Store Settings (Public for Storefront and Admin)
const getStoreSettings = async (req, res) => {
  try {
    let settings = await prisma.storeSetting.findUnique({
      where: { id: 1 }
    });

    if (!settings) {
      settings = await prisma.storeSetting.create({
        data: DEFAULT_SETTINGS
      });
    }

    // capiEnabled: lets the storefront relay browser events to the Conversions API (no secret in it)
    const capiEnabled = await require('../services/metaCapi').isEnabled().catch(() => false);
    return successResponse(res, 'Store settings fetched successfully', { ...settings, capiEnabled });
  } catch (error) {
    console.error('Get store settings error:', error);
    return errorResponse(res, 'Failed to fetch store settings', 500);
  }
};

// Update Store Settings (Admin)
const updateStoreSettings = async (req, res) => {
  try {
    const {
      siteTitle,
      logo,
      footerLogo,
      favicon,
      navbarLogoBg,
      footerLogoBg,
      primaryColor,
      secondaryColor,
      checkDuplicateOrder,
      duplicateOrderWindowHours,
      duplicateOrderMessage,
      gtmId,
      pixelId,
      pixelTestEventCode,
      facebookDomainVerification,
      tiktokPixelId,
      insideDhakaDeliveryCharge,
      outsideDhakaDeliveryCharge
    } = req.body;

    const dataToUpdate = {};
    if (gtmId !== undefined) dataToUpdate.gtmId = gtmId?.trim() || "";
    if (pixelId !== undefined) dataToUpdate.pixelId = pixelId?.trim() || "";
    if (pixelTestEventCode !== undefined) dataToUpdate.pixelTestEventCode = pixelTestEventCode?.trim() || "";
    if (tiktokPixelId !== undefined) {
      const id = cleanTiktokPixelId(tiktokPixelId);
      if (String(tiktokPixelId || "").trim() && !id) return errorResponse(res, "That is not a TikTok Pixel ID. Copy it from TikTok Ads Manager -> Tools -> Events.", 400);
      dataToUpdate.tiktokPixelId = id;
    }
    if (facebookDomainVerification !== undefined) dataToUpdate.facebookDomainVerification = cleanVerificationCode(facebookDomainVerification);
    if (siteTitle !== undefined) dataToUpdate.siteTitle = siteTitle.trim() || 'Glow Korean Beauty';
    if (logo !== undefined) dataToUpdate.logo = logo || null;
    if (footerLogo !== undefined) dataToUpdate.footerLogo = footerLogo || null;
    if (favicon !== undefined) dataToUpdate.favicon = favicon || null;
    if (navbarLogoBg !== undefined) dataToUpdate.navbarLogoBg = Boolean(navbarLogoBg);
    if (footerLogoBg !== undefined) dataToUpdate.footerLogoBg = Boolean(footerLogoBg);
    if (primaryColor !== undefined) dataToUpdate.primaryColor = primaryColor || '#0c7c40';
    if (secondaryColor !== undefined) dataToUpdate.secondaryColor = secondaryColor || '#153008';
    if (checkDuplicateOrder !== undefined) dataToUpdate.checkDuplicateOrder = Boolean(checkDuplicateOrder);
    if (duplicateOrderWindowHours !== undefined) dataToUpdate.duplicateOrderWindowHours = Math.max(1, parseInt(duplicateOrderWindowHours) || 24);
    if (insideDhakaDeliveryCharge !== undefined) dataToUpdate.insideDhakaDeliveryCharge = toCharge(insideDhakaDeliveryCharge, DEFAULT_SETTINGS.insideDhakaDeliveryCharge);
    if (outsideDhakaDeliveryCharge !== undefined) dataToUpdate.outsideDhakaDeliveryCharge = toCharge(outsideDhakaDeliveryCharge, DEFAULT_SETTINGS.outsideDhakaDeliveryCharge);
    if (duplicateOrderMessage !== undefined) dataToUpdate.duplicateOrderMessage = duplicateOrderMessage?.trim() || null;

    const updated = await prisma.storeSetting.upsert({
      where: { id: 1 },
      create: {
        id: 1,
        ...DEFAULT_SETTINGS,
        ...dataToUpdate
      },
      update: dataToUpdate
    });

    return successResponse(res, 'Store settings updated successfully', updated);
  } catch (error) {
    console.error('Update store settings error:', error);
    return errorResponse(res, error.message || 'Failed to update store settings', 500);
  }
};

module.exports = {
  getStoreSettings,
  updateStoreSettings
};
