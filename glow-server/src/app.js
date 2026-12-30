// app.js
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');


const dashboardSummaryRoutes = require('./routes/dashboardSummaryRoute');
const mainCategoryRoutes = require('./routes/mainCategoryRoutes');
const categoryRoutes = require('./routes/categoryRoutes');
const subCategoryRoutes = require('./routes/subCategoryRoutes');
const brandRoutes = require('./routes/brandRoutes');
const unitRoutes = require('./routes/unitRoutes');
const variantAttributeRoutes = require('./routes/variantAttributesRoutes');
const warrantyRoutes = require('./routes/warrantyRoutes');
const productRoutes = require('./routes/productRoutes');
const customerRoutes = require('./routes/customerRoutes');
const orderRoutes = require('./routes/onlineOrderRoutes');
const invoiceRoutes = require('./routes/invoiceRoutes');
const discountRoutes = require('./routes/discountRoutes');
const paymentRoutes = require('./routes/paymentRoute');
const bundleRoutes = require('./routes/bundleRoutes');
const wishlistRoutes = require('./routes/wishlistRoutes');
const { withCampaigns } = require('./services/campaignPricing');
const loyaltyPointRoutes = require('./routes/loyaltyPointRoutes');
const emailRoutes = require('./routes/emailRoutes');
const blogRoutes = require('./routes/blogRoutes');
const storeRoutes = require('./routes/storeRoutes');
const contactRoutes = require('./routes/contactRoutes');
const policyRoutes = require('./routes/policyRoutes');
const agentActivityRoutes = require('./routes/agentActivityRoutes');
const faqRoutes = require('./routes/faqRoutes');
const promoRoutes = require('./routes/promoRoutes');
const topPickRoutes = require('./routes/topPickRoutes');
const heroRoutes = require('./routes/heroRoutes');
const heroSliderRoutes = require('./routes/heroSliderRoutes');
const aboutInfoRoutes = require('./routes/aboutUsRoute');
const missionVisionRoutes = require('./routes/missionVisionRoute');
const teamMemberRoutes = require('./routes/teamMemberRoute');
const teamMemberStatusRoutes = require('./routes/teamStatusRoute');
const ourClientRoutes = require('./routes/clientRoute');
const clientStatusRoutes = require('./routes/clientStatusRoute');
const bentoImageGalleryRoutes = require('./routes/bentoImageGalleryRoute');
const midBannerRoutes = require('./routes/midBannerRoute');
const enquiryUsRoutes = require('./routes/enquiryUsRoute');
const collectionRoutes = require('./routes/collectionRoutes');
const shipmentRoutes = require('./routes/shipmentRoutes');
const accountingRoutes = require('./routes/accountingRoutes');
const marketingRoutes = require('./routes/marketingRoutes');
const roiRoutes = require('./routes/roiRoutes');
const inventoryRoutes = require('./routes/inventoryRoutes');
const stockLocationRoutes = require('./routes/stockLocationRoutes');
const employeeSaleRoutes = require('./routes/employeeSaleRoutes');
const landingPageRoutes = require('./routes/landingPageRoutes');
const aiRoutes = require('./routes/aiRoutes');
const popupBannerRoutes = require('./routes/popupBannerRoutes');
const storeSettingRoutes = require('./routes/storeSettingRoutes');

const { getAllProductForAdmin } = require("./controllers/productController");
const authRoutes = require('./routes/authRoutes');
const adminAuthRoutes = require('./routes/adminAuthRoutes');
const adminRoutes = require('./routes/adminRoutes');
const rbacRoutes = require('./routes/rbacRoute');
const { authMiddleware } = require("./middlewares/authMiddleware");
const analyticsRoutes = require('./routes/analyticsRoutes');
const metaCapiRoutes = require('./routes/metaCapiRoutes');
const followUpRoutes = require('./routes/followUpRoutes');



const path = require('path');
const app = express();

app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors());
// Keep the raw bytes for the Steadfast webhook: its X-Signature is an HMAC of the exact body
app.use(express.json({
  limit: '5mb',
  verify: (req, _res, buf) => {
    if (req.originalUrl && req.originalUrl.startsWith('/api/shipments/webhook')) req.rawBody = buf;
    // WooCommerce signs the exact body of its webhooks (Website Connect)
    if (req.originalUrl && req.originalUrl.startsWith('/api/v1/webhooks')) req.rawBody = buf;
  },
}));
app.use(morgan('dev'));
// storefront catalog/content answers kept 60s in memory; any write clears them
app.use(require('./middlewares/publicCache').publicCache);

app.get('/', (req, res) => res.json({ ok: true, message: 'Glow Korean Beauty E-commerce server is running powered by Ahmed Siyan' }));



app.use('/api/dashboard', dashboardSummaryRoutes);
app.use('/api/main-categories', mainCategoryRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/sub-categories', subCategoryRoutes);
app.use('/api/brands', brandRoutes);
app.use('/api/collections', withCampaigns, collectionRoutes);
app.use('/api/unit', unitRoutes);
app.use('/api/variant-attributes', variantAttributeRoutes);
app.use('/api/warranty', warrantyRoutes);
app.use('/api/products', authMiddleware, getAllProductForAdmin);  //only for admin api
app.use('/api/product', withCampaigns, productRoutes);
app.use('/api/customer', customerRoutes);
app.use('/api/order', orderRoutes);
app.use('/api/invoice', invoiceRoutes);
app.use('/api/discount-campaign', discountRoutes);
app.use('/api/bundle-product', bundleRoutes);
app.use('/api/wishlist', withCampaigns, wishlistRoutes);
app.use('/api/loyalty-points', loyaltyPointRoutes);
app.use('/api/emails', emailRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/admin-auth', adminAuthRoutes);
app.use('/api/admin-user', adminRoutes);
app.use('/api/rbac', rbacRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/shipments', shipmentRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/capi', metaCapiRoutes);
app.use('/api/ads-manager', require('./routes/adsManagerRoutes'));
app.use('/api/accounting', accountingRoutes);
app.use('/api/marketing', marketingRoutes);
app.use('/api/roi', roiRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/stock-locations', stockLocationRoutes);
app.use('/api/employee-sales', employeeSaleRoutes);
app.use('/api/follow-ups', followUpRoutes);
app.use('/api/order-distribution', require('./routes/orderDistributionRoutes'));
// Website Connect: the client's own website (WooCommerce / Next.js / Node) sends products and orders here
app.use('/api/integrations', require('./routes/integrationRoutes').admin);
app.use('/api/v1', require('./routes/integrationRoutes').v1);
app.use('/api/landing-page', landingPageRoutes);
app.use('/api/ai', aiRoutes);

// CMS API
app.use('/api/hero', heroRoutes);
app.use('/api/hero-sliders', heroSliderRoutes);
app.use('/api/blog', blogRoutes);
app.use('/api/our-store', storeRoutes);
app.use('/api/contact', contactRoutes);
app.use('/api/policies', policyRoutes);
app.use('/api/agent-activity', agentActivityRoutes);
app.use('/api/faqs', faqRoutes);
app.use('/api/promos', promoRoutes);
app.use('/api/top-picks', topPickRoutes);
app.use('/api/about-us', aboutInfoRoutes);
app.use('/api/mission-vision', missionVisionRoutes);
app.use('/api/team-member', teamMemberRoutes);
app.use('/api/member-status', teamMemberStatusRoutes);
app.use('/api/our-client', ourClientRoutes);
app.use('/api/client-status', clientStatusRoutes);
app.use('/api/bento-gallery', bentoImageGalleryRoutes);
app.use('/api/mid-banner', midBannerRoutes);
app.use('/api/enquiry-us', enquiryUsRoutes);
app.use('/api/popup-banner', popupBannerRoutes);
app.use('/api/store-settings', storeSettingRoutes);


app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(500).json({ error: 'Server error' });
});


module.exports = app;












