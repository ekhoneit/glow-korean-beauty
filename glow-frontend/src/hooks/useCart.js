"use client";

import { useState, useEffect, useCallback } from "react";
import toast from "react-hot-toast";
import { trackAddToCart, trackRemoveFromCart } from "@/utils/dataLayer";

const CART_STORAGE_KEY = "glowbeauty_cart";
const BUY_NOW_KEY = "glowbeauty_buy_now_item";

export const useCart = () => {
    const [cart, setCart] = useState([]);
    const [loading, setLoading] = useState(true);

    const loadCart = useCallback(() => {
        try {
            const stored = localStorage.getItem(CART_STORAGE_KEY);
            setCart(stored ? JSON.parse(stored) : []);
        } catch (_) {
            setCart([]);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadCart();
        const handleUpdate = () => loadCart();
        window.addEventListener("storage", handleUpdate);
        window.addEventListener("cartUpdated", handleUpdate);
        return () => {
            window.removeEventListener("storage", handleUpdate);
            window.removeEventListener("cartUpdated", handleUpdate);
        };
    }, [loadCart]);

    const addToCart = useCallback((product, quantity = 1, variantId = null) => {
        try {
            const stored = localStorage.getItem(CART_STORAGE_KEY);
            const localCart = stored ? JSON.parse(stored) : [];

            const targetVariantId = variantId || product.variantId || null;
            const existingIndex = localCart.findIndex(item => {
                if (targetVariantId && item.variantId) {
                    return item.productId === product.id && item.variantId === targetVariantId;
                }
                return item.productId === product.id && !item.variantId;
            });

            const finalPrice = parseFloat(product.price || 0);
            const origPrice = parseFloat(product.originalPrice || product.price || 0);
            const discountAmt = product.discountAmount !== undefined ? parseFloat(product.discountAmount) : Math.max(0, origPrice - finalPrice);

            const cartItem = {
                id: product.id,
                productId: product.id,
                slug: product.slug,
                productName: product.productName || product.name,
                price: finalPrice,
                originalPrice: origPrice,
                discountAmount: discountAmt,
                discountValue: parseFloat(product.discountValue || 0),
                discountType: product.discountType || "Percentage",
                campaignName: product.campaignName || null,
                campaignId: product.campaignId || null,
                images: Array.isArray(product.images) ? product.images : [product.images || product.image].filter(Boolean),
                quantity: quantity,
                status: product.status,
                sku: product.sku,
                stockQuantity: product.stockQuantity ?? product.quantity ?? null,
                insideDhakaDeliveryCharge: product.insideDhakaDeliveryCharge ?? null,
                outsideDhakaDeliveryCharge: product.outsideDhakaDeliveryCharge ?? null,
                // Order Bump fields
                orderBumpProductId: product.orderBumpProductId || null,
                orderBumpProduct: product.orderBumpProduct || null,
                orderBumpTitle: product.orderBumpTitle || null,
                orderBumpSubtitle: product.orderBumpSubtitle || null,
                orderBumpDiscount: product.orderBumpDiscount != null ? parseFloat(product.orderBumpDiscount) : 0,
                orderBumpPrice: product.orderBumpPrice != null ? parseFloat(product.orderBumpPrice) : null,
                ...(targetVariantId && {
                    variantId: targetVariantId,
                    variantAttributes: product.variantAttributes,
                    variantType: product.variantType,
                    productType: "variant",
                }),
                productVariants: product.productVariants || [],
            };

            if (existingIndex > -1) {
                localCart[existingIndex].quantity += quantity;
            } else {
                localCart.push(cartItem);
            }

            localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(localCart));
            setCart(localCart);
            window.dispatchEvent(new CustomEvent("cartUpdated"));

            // Track add_to_cart event in DataLayer for GTM / Meta Pixel
            try {
                trackAddToCart(cartItem, quantity);
            } catch (e) {
                console.warn("[DataLayer] Add to cart track warning:", e);
            }

            toast.success("Added to cart!");
            return true;
        } catch (err) {
            toast.error("Failed to add to cart");
            return false;
        }
    }, []);

    const setBuyNowItem = useCallback((product, quantity = 1, variantId = null) => {
        try {
            const targetVariantId = variantId || product.variantId || null;
            const finalPrice = parseFloat(product.price || 0);
            const origPrice = parseFloat(product.originalPrice || product.price || 0);
            const discountAmt = product.discountAmount !== undefined ? parseFloat(product.discountAmount) : Math.max(0, origPrice - finalPrice);

            const buyNowItem = {
                id: product.id,
                productId: product.id,
                slug: product.slug,
                productName: product.productName || product.name,
                price: finalPrice,
                originalPrice: origPrice,
                discountAmount: discountAmt,
                discountValue: parseFloat(product.discountValue || 0),
                discountType: product.discountType || "Percentage",
                campaignName: product.campaignName || null,
                campaignId: product.campaignId || null,
                images: Array.isArray(product.images) ? product.images : [product.images || product.image].filter(Boolean),
                quantity: quantity,
                status: product.status,
                sku: product.sku,
                stockQuantity: product.stockQuantity ?? product.quantity ?? null,
                insideDhakaDeliveryCharge: product.insideDhakaDeliveryCharge ?? null,
                outsideDhakaDeliveryCharge: product.outsideDhakaDeliveryCharge ?? null,
                // Order Bump fields
                orderBumpProductId: product.orderBumpProductId || null,
                orderBumpProduct: product.orderBumpProduct || null,
                orderBumpTitle: product.orderBumpTitle || null,
                orderBumpSubtitle: product.orderBumpSubtitle || null,
                orderBumpDiscount: product.orderBumpDiscount != null ? parseFloat(product.orderBumpDiscount) : 0,
                orderBumpPrice: product.orderBumpPrice != null ? parseFloat(product.orderBumpPrice) : null,
                ...(targetVariantId && {
                    variantId: targetVariantId,
                    variantAttributes: product.variantAttributes,
                    variantType: product.variantType,
                    productType: "variant",
                }),
                productVariants: product.productVariants || [],
            };
            localStorage.setItem(BUY_NOW_KEY, JSON.stringify(buyNowItem));
            // Buy Now is also an add to cart for Meta / GTM
            try {
                trackAddToCart(buyNowItem, quantity);
            } catch (_) { /* tracking never blocks checkout */ }
            return true;
        } catch (_) {
            return false;
        }
    }, []);

    const getBuyNowItem = useCallback(() => {
        try {
            const stored = localStorage.getItem(BUY_NOW_KEY);
            return stored ? JSON.parse(stored) : null;
        } catch (_) {
            return null;
        }
    }, []);

    const clearBuyNowItem = useCallback(() => {
        try {
            localStorage.removeItem(BUY_NOW_KEY);
        } catch (_) {}
    }, []);

    const updateQuantity = useCallback((index, newQuantity) => {
        try {
            const stored = localStorage.getItem(CART_STORAGE_KEY);
            const localCart = stored ? JSON.parse(stored) : [];
            if (index >= 0 && index < localCart.length) {
                if (newQuantity <= 0) {
                    localCart.splice(index, 1);
                } else {
                    localCart[index].quantity = newQuantity;
                }
                localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(localCart));
                setCart(localCart);
                window.dispatchEvent(new CustomEvent("cartUpdated"));
            }
        } catch (_) {}
    }, []);

    const removeFromCart = useCallback((index) => {
        try {
            const stored = localStorage.getItem(CART_STORAGE_KEY);
            const localCart = stored ? JSON.parse(stored) : [];
            if (index >= 0 && index < localCart.length) {
                const removedItem = localCart[index];
                localCart.splice(index, 1);
                localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(localCart));
                setCart(localCart);
                window.dispatchEvent(new CustomEvent("cartUpdated"));

                // Track remove_from_cart event in DataLayer
                try {
                    trackRemoveFromCart(removedItem);
                } catch (e) {}

                toast.success("Removed from cart");
            }
        } catch (_) {}
    }, []);

    const clearCart = useCallback(() => {
        try {
            localStorage.removeItem(CART_STORAGE_KEY);
            setCart([]);
            window.dispatchEvent(new CustomEvent("cartUpdated"));
        } catch (_) {}
    }, []);

    const getCartCount = useCallback(() => {
        return cart.reduce((total, item) => total + (item.quantity || 1), 0);
    }, [cart]);

    const getCartTotal = useCallback(() => {
        return cart.reduce((total, item) => {
            const price = parseFloat(item.price || 0);
            const qty = item.quantity || 1;
            return total + price * qty;
        }, 0);
    }, [cart]);

    const isInCart = useCallback((productId, variantId = null) => {
        return cart.some(item => {
            if (variantId && item.variantId) {
                return (item.productId === productId || item.id === productId) && item.variantId === variantId;
            }
            return (item.productId === productId || item.id === productId);
        });
    }, [cart]);

    // A combo pack (BundleProduct) is one cart line: its own price, sent to the order as a bundle
    const bundleLine = (bundle, quantity) => {
        const finalPrice = parseFloat(bundle.finalPrice ?? bundle.price ?? 0);
        const origPrice = parseFloat(bundle.price ?? finalPrice);
        return {
            id: `bundle-${bundle.id}`,
            bundleId: bundle.id,
            isBundle: true,
            productName: bundle.name,
            name: bundle.name,
            price: finalPrice,
            originalPrice: origPrice,
            discountAmount: Math.max(0, origPrice - finalPrice),
            discountValue: parseFloat(bundle.discountValue || 0),
            discountType: bundle.discountType || "Fixed",
            images: [bundle.image].filter(Boolean),
            quantity,
            bundleProducts: (bundle.bundleItems || []).map((bi) => ({ name: bi.product?.productName, quantity: bi.quantity || 1 })),
        };
    };

    const addBundleToCart = useCallback((bundle, quantity = 1) => {
        try {
            const stored = localStorage.getItem(CART_STORAGE_KEY);
            const localCart = stored ? JSON.parse(stored) : [];
            const at = localCart.findIndex((i) => i.isBundle && i.bundleId === bundle.id);
            if (at > -1) localCart[at].quantity += quantity;
            else localCart.push(bundleLine(bundle, quantity));
            localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(localCart));
            setCart(localCart);
            window.dispatchEvent(new CustomEvent("cartUpdated"));
            try { trackAddToCart(bundleLine(bundle, quantity), quantity); } catch (_) {}
            toast.success("Added to cart!");
            return true;
        } catch (_) {
            toast.error("Failed to add to cart");
            return false;
        }
    }, []);

    const setBuyNowBundle = useCallback((bundle, quantity = 1) => {
        try {
            localStorage.setItem(BUY_NOW_KEY, JSON.stringify(bundleLine(bundle, quantity)));
            return true;
        } catch (_) {
            return false;
        }
    }, []);

    return {
        cart,
        loading,
        addToCart,
        addBundleToCart,
        setBuyNowBundle,
        setBuyNowItem,
        getBuyNowItem,
        clearBuyNowItem,
        updateQuantity,
        removeFromCart,
        clearCart,
        getCartCount,
        getCartTotal,
        isInCart,
        refreshCart: loadCart,
    };
};
