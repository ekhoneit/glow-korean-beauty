import HomeHero from "@/components/Home/HomeHero";
import ShopCategorySection from "@/components/Home/ShopCategorySection";
import NewArrivalSection from "@/components/Home/NewArrivalSection";
import CollectionsSection from "@/components/Home/CollectionsSection";
import BentoGallerySection from "@/components/Home/BentoGallerySection";
import CategoryProductsSection from "@/components/Home/CategoryProductsSection";
import AllProductsSection from "@/components/Home/AllProductsSection";
import MidBannerSection from "@/components/Home/MidBannerSection";
import CampaignSections from "@/components/Home/CampaignSections";
import { apiClient } from "@/lib/apiClient";

// ISR: visitors always get ready-made HTML instantly; it is rebuilt in the background
// at most every 30s. Hero sliders and bento also re-sync on the client, so CMS edits show at once.
export const revalidate = 30;

export const metadata = {
  description: "Glow Korean Beauty is your premier authentic Korean skincare and cosmetic destination in Bangladesh. 100% genuine products directly imported from Seoul.",
  alternates: {
    canonical: process.env.NEXT_PUBLIC_SITE_URL,
  },
};

export default async function HomePage() {
  let heroSliders = [];
  let categories = [];
  let groupedProducts = {};
  let newArrivalProducts = [];
  let allProducts = [];
  let collections = [];
  let bentoCards = [];
  let midBanners = [];
  let campaignSections = [];

  /* eslint-disable react-hooks/immutability -- server component: the parallel fetches fill this render's own local variables */
  // All 8 API calls run in parallel (they used to run one after another)
  const failed = [];
  await Promise.all([
    // 1. Fetch hero sliders (from CMS)
    (async () => {
      try {
        const heroRes = await apiClient("/api/hero-sliders", {
          next: { revalidate: 30, tags: ["hero-sliders"] },
        });
        if (Array.isArray(heroRes)) {
          heroSliders = heroRes;
        } else if (heroRes?.data && Array.isArray(heroRes.data)) {
          heroSliders = heroRes.data;
        }
      } catch (err) {
        if (err?.digest !== "DYNAMIC_SERVER_USAGE" && !err?.message?.includes("Dynamic server usage")) {
          console.warn("HomePage: Could not fetch hero sliders:", err.message);
          failed.push("hero sliders");
        }
      }

    })(),

    // 2. Fetch Categories
    (async () => {
      try {
        const catRes = await apiClient("/api/categories", {
          next: { revalidate: 15, tags: ["categories"] },
        });
        if (Array.isArray(catRes)) {
          categories = catRes;
        } else if (catRes?.data && Array.isArray(catRes.data)) {
          categories = catRes.data;
        } else if (catRes?.categories && Array.isArray(catRes.categories)) {
          categories = catRes.categories;
        }
      } catch (err) {
        if (err?.digest !== "DYNAMIC_SERVER_USAGE" && !err?.message?.includes("Dynamic server usage")) {
          console.warn("HomePage: Could not fetch categories:", err.message);
          failed.push("categories");
        }
      }

    })(),

    // 3. Fetch Grouped Products by Category (/api/product/grouped)
    (async () => {
      try {
        const groupedRes = await apiClient("/api/product/grouped", {
          next: { revalidate: 15, tags: ["products"] },
        });
        groupedProducts = groupedRes?.data || groupedRes || {};
      } catch (err) {
        if (err?.digest !== "DYNAMIC_SERVER_USAGE" && !err?.message?.includes("Dynamic server usage")) {
          console.warn("HomePage: Could not fetch grouped products:", err.message);
          failed.push("grouped products");
        }
      }

    })(),

    // 4. Fetch New Arrival Products (/api/product/new)
    (async () => {
      try {
        const newRes = await apiClient("/api/product/new", {
          next: { revalidate: 15, tags: ["products"] },
        });
        if (Array.isArray(newRes)) {
          newArrivalProducts = newRes;
        } else if (newRes?.data?.products && Array.isArray(newRes.data.products)) {
          newArrivalProducts = newRes.data.products;
        } else if (newRes?.products && Array.isArray(newRes.products)) {
          newArrivalProducts = newRes.products;
        }
      } catch (err) {
        if (err?.digest !== "DYNAMIC_SERVER_USAGE" && !err?.message?.includes("Dynamic server usage")) {
          console.warn("HomePage: Could not fetch new products:", err.message);
          failed.push("new products");
        }
      }

    })(),

    // 5. Fetch Collections (/api/collections)
    (async () => {
      try {
        const colRes = await apiClient("/api/collections", {
          next: { revalidate: 15, tags: ["collections"] },
        });
        if (Array.isArray(colRes)) {
          collections = colRes;
        } else if (colRes?.data && Array.isArray(colRes.data)) {
          collections = colRes.data;
        }
      } catch (err) {
        if (err?.digest !== "DYNAMIC_SERVER_USAGE" && !err?.message?.includes("Dynamic server usage")) {
          console.warn("HomePage: Could not fetch collections:", err.message);
          failed.push("collections");
        }
      }

    })(),

    // 6. Fetch Bento Image Gallery (/api/bento-gallery)
    (async () => {
      try {
        const bentoRes = await apiClient("/api/bento-gallery", {
          next: { revalidate: 30, tags: ["bento-gallery"] },
        });
        if (Array.isArray(bentoRes)) {
          bentoCards = bentoRes;
        } else if (bentoRes?.data && Array.isArray(bentoRes.data)) {
          bentoCards = bentoRes.data;
        }
      } catch (err) {
        if (err?.digest !== "DYNAMIC_SERVER_USAGE" && !err?.message?.includes("Dynamic server usage")) {
          console.warn("HomePage: Could not fetch bento gallery:", err.message);
          failed.push("bento gallery");
        }
      }

    })(),

    // 7. Fetch Mid Banners (/api/mid-banner)
    (async () => {
      try {
        const midRes = await apiClient("/api/mid-banner", {
          next: { revalidate: 15, tags: ["mid-banner"] },
        });
        if (Array.isArray(midRes)) {
          midBanners = midRes;
        } else if (midRes?.data && Array.isArray(midRes.data)) {
          midBanners = midRes.data;
        }
      } catch (err) {
        if (err?.digest !== "DYNAMIC_SERVER_USAGE" && !err?.message?.includes("Dynamic server usage")) {
          console.warn("HomePage: Could not fetch mid banners:", err.message);
          failed.push("mid banners");
        }
      }

    })(),

    // 8. Fetch All Products (Catalog) (/api/product?limit=20)
    (async () => {
      try {
        const prodRes = await apiClient("/api/product?limit=20", {
          next: { revalidate: 15, tags: ["products"] },
        });
        if (Array.isArray(prodRes)) {
          allProducts = prodRes;
        } else if (prodRes?.products && Array.isArray(prodRes.products)) {
          allProducts = prodRes.products;
        } else if (
          prodRes?.data?.products &&
          Array.isArray(prodRes.data.products)
        ) {
          allProducts = prodRes.data.products;
        }
      } catch (err) {
        if (err?.digest !== "DYNAMIC_SERVER_USAGE" && !err?.message?.includes("Dynamic server usage")) {
          console.warn("HomePage: Could not fetch all products:", err.message);
          failed.push("all products");
        }
      }
    })(),

    // 9. One section per running discount campaign, with the products it prices
    (async () => {
      try {
        const live = await apiClient("/api/discount-campaign/live", {
          next: { revalidate: 30, tags: ["campaigns"] },
        });
        const campaigns = Array.isArray(live?.campaigns) ? live.campaigns : Array.isArray(live?.data?.campaigns) ? live.data.campaigns : [];
        campaignSections = await Promise.all(
          campaigns.map(async (campaign) => {
            const r = await apiClient(`/api/product?campaignId=${campaign.id}&limit=20`, {
              next: { revalidate: 30, tags: ["products", "campaigns"] },
            });
            const list = Array.isArray(r?.products) ? r.products : Array.isArray(r?.data?.products) ? r.data.products : Array.isArray(r) ? r : [];
            // a product another (stronger) campaign prices belongs to that campaign's section
            return { campaign, products: list.filter((p) => p.campaignInfo?.id === campaign.id).slice(0, 15) };
          }),
        );
        campaignSections = campaignSections.filter((s) => s.products.length > 0);
      } catch (err) {
        if (err?.digest !== "DYNAMIC_SERVER_USAGE" && !err?.message?.includes("Dynamic server usage")) {
          console.warn("HomePage: Could not fetch campaigns:", err.message);
          failed.push("campaigns");
        }
      }
    })(),
  ]);

  // If any API call failed, do not cache this render: Next keeps serving the last good page
  // (and a build fails instead of deploying an empty homepage). No demo/placeholder content is ever shown.
  if (failed.length > 0) {
    throw new Error("HomePage: API unavailable (" + failed.join(", ") + "), keeping previous page");
  }

  // Build category showcase list
  const activeCategories = (categories || []).filter((c) => c.status !== false);

  const categoryShowcase = activeCategories
    .map((category) => {
      let catProducts = groupedProducts[category.name] || [];
      if (!catProducts || catProducts.length === 0) {
        catProducts = allProducts.filter(
          (p) =>
            p.subCategory?.category?.id === category.id ||
            p.subCategory?.category?.name?.toLowerCase() ===
              category.name?.toLowerCase() ||
            p.category?.id === category.id ||
            p.categoryName?.toLowerCase() === category.name?.toLowerCase(),
        );
      }
      return {
        category,
        products: catProducts,
      };
    })
    .filter((item) => item.products && item.products.length > 0);

  const firstMidBanner = midBanners.length > 0 ? midBanners[0] : null;
  const secondMidBanner = midBanners.length > 1 ? midBanners[1] : null;

  return (
    <div className="w-full bg-white pb-16 space-y-2">
      {/* 1. Hero Slider Banner (Supports CMS upload: Title, text, product img, button OR full cover pic) */}
      <HomeHero
        heroSliders={heroSliders}
        featuredProducts={allProducts.slice(0, 8)}
      />

      {/* 2. Shop By Category (Redesigned with soft K-Beauty aesthetic) */}
      <ShopCategorySection categories={categories} />

      {/* 2b. Running discount campaigns: one section each (admin → Discounts) */}
      <CampaignSections sections={campaignSections} />

      {/* 3. New Arrivals Section (1-row horizontal carousel with auto-scroll and dynamic left/right arrow visibility) */}
      <NewArrivalSection
        products={
          newArrivalProducts.length > 0
            ? newArrivalProducts
            : allProducts.slice(0, 15)
        }
      />

      {/* 4. Curated Collections Showcase */}
      {collections && collections.length > 0 && (
        <CollectionsSection collections={collections} />
      )}

      {/* 5. First Mid Banner (From CMS Banner (Mid) Management) */}
      {firstMidBanner && (
        <MidBannerSection banner={firstMidBanner} />
      )}

      {/* 6. Bento Image Gallery (K-Beauty Inspiration & Visual Showcase) */}
      {bentoCards && bentoCards.length > 0 && (
        <BentoGallerySection bentoCards={bentoCards} />
      )}

      {/* 7. Category-Wise Product Showcases with interspersed mid banner if available */}
      {categoryShowcase.map(({ category, products }, idx) => (
        <div key={category.id} className="space-y-4">
          <CategoryProductsSection
            categoryName={category.name}
            title={category.name}
            subtitle="EXPLORE ROUTINE"
            products={products}
          />
          {/* If there is a second mid banner, place it between category showcases */}
          {idx === 1 && secondMidBanner && (
            <MidBannerSection banner={secondMidBanner} />
          )}
        </div>
      ))}

      {/* 8. All Products (The Full Catalogue - untouched per request) */}
      <AllProductsSection products={allProducts} />
    </div>
  );
}
