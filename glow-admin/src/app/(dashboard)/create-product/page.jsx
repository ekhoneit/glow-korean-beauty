'use client'

import SingleProductFields from "@/components/product/ProductVariant/SingleProductFields";
import VariantProductFields from "@/components/product/ProductVariant/VariantProductFields";
import ComboProductFields from "@/components/product/ProductVariant/ComboProductFields";
import OrderBumpSelector from "@/components/product/OrderBumpSelector";
import TinyEditor from "@/components/TinyEditor/Editor";
import CloudinaryImageInput from "@/components/ui/CloudinaryImageInput";
import ProductErrorModal from "@/components/modal/ProductModal/ProductErrorModal";
import { usePermission } from "@/context/PermissionProvider";
import { apiClient } from "@/lib/apiClient";
import { useBrands, useCollections, useMainCategories, useUnits, useVariantAttributes, useWarranties, useProducts } from "@/lib/dataFetch";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { ArrowLeft, FileDiff, Image, Images, RotateCcw, Sparkles, Check } from "lucide-react";
import Link from "next/link";
import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { useForm } from 'react-hook-form';
import toast from "react-hot-toast";
import { FaProductHunt } from "react-icons/fa";
import { IoIosArrowDown } from "react-icons/io";
import { useStockLocations, locationOptions } from "@/lib/stockLocations";
import QuickCreateModal, { CREATE_OPTION, CREATE_LABELS } from "@/components/product/QuickCreateModal";
import { toSlug } from "@/lib/slug";


const CreateProduct = () => {

    const [isSubmitting, setIsSubmitting] = useState(false);
    const [productType, setProductType] = useState("single");
    const { data: rawProductData = [] } = useProducts(1, 1000);
    const allProducts = Array.isArray(rawProductData) ? rawProductData : rawProductData?.products || [];
    const { data: variantData = [] } = useVariantAttributes();
    const { data: warrantyData = [] } = useWarranties();
    const { data: categoryData = [] } = useMainCategories();
    const { data: brandData = [] } = useBrands();
    const { data: unitData = [] } = useUnits();
    const { data: collectionsData = [] } = useCollections();
    const [selectedCollections, setSelectedCollections] = useState([]);
    const [isSlugEdited, setIsSlugEdited] = useState(false);
    const [isSkuEdited, setIsSkuEdited] = useState(false);
    const [selectedVariant, setSelectedVariant] = useState("");
    const [selectedValue, setSelectedValue] = useState("");
    const [images, setImages] = useState([]);
    const [warrantyEnabled, setWarrantyEnabled] = useState(false);
    const [expireEnabled, setExpireEnabled] = useState(false);
    const [variants, setVariants] = useState([]);
    const [comboItems, setComboItems] = useState([]);
    const [errorModal, setErrorModal] = useState({ isOpen: false, title: "", message: "", details: [] });

    // Order Bump states
    const [enableOrderBump, setEnableOrderBump] = useState(false);
    const [orderBumpProduct, setOrderBumpProduct] = useState(null);
    const [orderBumpTitle, setOrderBumpTitle] = useState("স্পেশাল অ্যাড-অন অফার! সাথে নিন আমাদের এই বিশেষ পণ্য");
    const [orderBumpSubtitle, setOrderBumpSubtitle] = useState("মূল পণ্যের সাথে একই পার্সেল ডেলিভারিতে পাচ্ছেন আকর্ষণীয় অতিরিক্ত ছাড়!");
    const [orderBumpDiscount, setOrderBumpDiscount] = useState(100);
    const [orderBumpPrice, setOrderBumpPrice] = useState("");

    const previousProductNameRef = useRef('');
    const previousProductTypeRef = useRef('single');
    const { hasPermission } = usePermission();


    const {
        register,
        handleSubmit,
        formState: { errors },
        reset,
        clearErrors,
        watch,
        setValue,
        getValues
    } = useForm({
        mode: "onChange",
        defaultValues: {
            visibility: "public",
            store: "Online",
            warehouse: "Online"
        }
    });
    // Quick-create popup from a dropdown: { kind, field, parent }
    const [quickCreate, setQuickCreate] = useState(null);
    // A newly created item is selected once its option is in the list
    const [pendingPick, setPendingPick] = useState(null);

    // register() for a dropdown that ends with "+ Create ...": choosing it opens the popup and keeps the old value
    const creatable = (field, kind, parent) => {
        const reg = register(field);
        return {
            ...reg,
            onChange: (e) => {
                if (e.target.value === CREATE_OPTION) {
                    e.target.value = getValues(field) || "";
                    setQuickCreate({ kind, field, parent });
                    return;
                }
                return reg.onChange(e);
            },
        };
    };
    const { locations: storeList } = useStockLocations("STORE");
    const { locations: warehouseList } = useStockLocations("WAREHOUSE");

    // Watch form values
    const watchedMainCategory = watch('mainCategory');
    const watchedCategory = watch('category');
    const watchedProductName = watch('productName');

    // Auto-generate SKU based on product name and product type (only if not manually edited)
    useEffect(() => {
        const currentProductName = watchedProductName?.trim();
        const currentProductType = productType;

        // Check if product name or product type has changed
        const productNameChanged = currentProductName !== previousProductNameRef.current;
        const productTypeChanged = currentProductType !== previousProductTypeRef.current;

        // Update refs
        previousProductNameRef.current = currentProductName;
        previousProductTypeRef.current = currentProductType;

        // Only auto-generate if SKU hasn't been manually edited OR product name/type changed
        if (!isSkuEdited || productNameChanged || productTypeChanged) {
            if (currentProductName && currentProductName !== '') {
                // Generate base SKU initials from product name words (e.g. "Burgundy Silk Katan..." -> "BSK")
                const words = currentProductName
                    .trim()
                    .replace(/[^a-zA-Z0-9\s]/g, '')
                    .split(/\s+/)
                    .filter(Boolean);

                let baseSKU = "";
                if (words.length >= 3) {
                    baseSKU = words.slice(0, 3).map(w => w[0]).join('');
                } else if (words.length === 2) {
                    baseSKU = words.map(w => w[0]).join('');
                } else if (words.length === 1) {
                    baseSKU = words[0].slice(0, 3);
                }

                baseSKU = (baseSKU || "PRD").toUpperCase();

                // Add prefix based on product type
                const skuPrefix = productType === "single" ? "SGL-" : "VAR-";
                const timestamp = Date.now().toString().slice(-6);
                const autoSKU = `${skuPrefix}${baseSKU}-${timestamp}`;

                setValue('sku', autoSKU);

                // Reset manual edit flag if product name or type changed
                if (productNameChanged || productTypeChanged) {
                    setIsSkuEdited(false);
                }
            } else {
                setValue('sku', '');
            }
        }
    }, [watchedProductName, productType, setValue, isSkuEdited]);

    const handleImageUpload = useCallback((url, index) => {
        setImages(prev => {
            const newImages = [...prev];
            newImages[index] = url;
            return newImages;
        });
        clearErrors("images");
    }, [clearErrors]);

    const handleImageRemove = useCallback((index) => {
        setImages(prev => prev.filter((_, i) => i !== index));
    }, []);

    // Handle manual SKU edit
    const handleSkuChange = (e) => {
        setIsSkuEdited(true);
        setValue('sku', e.target.value, { shouldValidate: true });
    };

    // ✅ SUBMIT HANDLER - Updated for variants
    const onSubmit = async (data) => {
        // Category is optional, but once a main category is picked the product is saved under a subcategory
        if (data.mainCategory && !data.subCategoryId) {
            toast.error(data.category ? "Select a subcategory, or set Main Category to \"No category\"" : "Select a category and subcategory, or set Main Category to \"No category\"");
            return;
        }

        // if (images.length === 0 || !images[0]) {
        //     toast.error("Please upload at least one main image before submitting.");
        //     return;
        // }

        // Validate variants if product type is variant
        if (productType === "variant") {
            if (variants.length === 0) {
                toast.error("Please add at least one variant for variant products.");
                return;
            }

            const isTracking = Boolean(data.trackQuantity);

            // Check if all variants have required fields
            const invalidVariants = variants.filter(v => {
                if (!v.sku || !v.price || !v.image) return true;
                if (isTracking && (v.quantity === undefined || v.quantity === null || v.quantity === '')) return true;
                return false;
            });

            if (invalidVariants.length > 0) {
                toast.error(isTracking
                    ? "All variants must have SKU, Price, Stock Quantity, and Image."
                    : "All variants must have SKU, Price, and Image."
                );
                return;
            }

            // Check for duplicate SKUs among variants
            const skuList = variants.map(v => (v.sku || "").trim().toLowerCase()).filter(Boolean);
            const duplicates = skuList.filter((item, index) => skuList.indexOf(item) !== index);
            if (duplicates.length > 0) {
                const uniqueDupes = [...new Set(duplicates)];
                setErrorModal({
                    isOpen: true,
                    title: "Duplicate SKU Detected",
                    message: "Duplicate SKUs found across your product variants. Each variant must have a unique SKU.\n\nPlease assign different SKUs for each variant before saving.",
                    details: uniqueDupes.map(sku => `Duplicate SKU: "${sku}"`)
                });
                return;
            }
        }

        try {
            setIsSubmitting(true);

            // Determine pricing & discount for Single product
            const regularPrice = data.regularPrice ? parseFloat(data.regularPrice) : (data.price ? parseFloat(data.price) : 0);
            const sellingPrice = data.sellingPrice ? parseFloat(data.sellingPrice) : regularPrice;
            const discountAmount = Math.max(0, regularPrice - sellingPrice);

            // Prepare base product payload
            const payload = {
                ...data,
                productType,
                // Convert numeric fields
                subCategoryId: data.subCategoryId ? parseInt(data.subCategoryId) : undefined,
                brandId: data.brandId ? parseInt(data.brandId) : undefined,
                unitId: data.unitId ? parseInt(data.unitId) : undefined,
                warrantyId: data.warrantyId ? parseInt(data.warrantyId) : undefined,
                price: sellingPrice,
                regularPrice: regularPrice > 0 ? regularPrice : null,
                costPrice: data.costPrice !== undefined && data.costPrice !== '' ? parseFloat(data.costPrice) : 0,
                quantity: data.quantity !== undefined && data.quantity !== '' && !isNaN(parseInt(data.quantity)) ? parseInt(data.quantity) : 0,
                tax: data.tax ? parseFloat(data.tax) : undefined,
                discountType: discountAmount > 0 ? 'Fixed' : null,
                discountValue: discountAmount > 0 ? discountAmount : 0,
                quantityAlert: data.quantityAlert ? parseInt(data.quantityAlert) : undefined,
                manufacturerData: data.manufacturerData ? new Date(data.manufacturerData).toISOString() : undefined,
                expireOn: data.expireOn ? new Date(data.expireOn).toISOString() : undefined,
                images: images.filter(img => img),
                insideDhakaDeliveryCharge: data.insideDhakaDeliveryCharge ? parseFloat(data.insideDhakaDeliveryCharge) : undefined,
                outsideDhakaDeliveryCharge: data.outsideDhakaDeliveryCharge ? parseFloat(data.outsideDhakaDeliveryCharge) : undefined,
                collectionIds: selectedCollections.length > 0 ? selectedCollections : undefined,
                // Order Bump payload
                orderBumpProductId: (enableOrderBump && orderBumpProduct) ? orderBumpProduct.id : null,
                orderBumpTitle: (enableOrderBump && orderBumpProduct) ? orderBumpTitle.trim() : null,
                orderBumpSubtitle: (enableOrderBump && orderBumpProduct) ? orderBumpSubtitle.trim() : null,
                orderBumpDiscount: (enableOrderBump && orderBumpProduct) ? (parseFloat(orderBumpDiscount) || 0) : 0,
                orderBumpPrice: (enableOrderBump && orderBumpProduct && orderBumpPrice) ? parseFloat(orderBumpPrice) : null,
                stockStatus: data.stockStatus || 'IN_STOCK',
                trackQuantity: Boolean(data.trackQuantity),
                preOrderMessage: data.preOrderMessage ? data.preOrderMessage.trim() : null,
                // Remove UI-only fields
                mainCategory: undefined,
                category: undefined,
                sellingPrice: undefined
            };

            // Add variants if product type is variant
            if (productType === "variant") {
                payload.variants = variants.map(v => {
                    const varRegular = v.regularPrice ? parseFloat(v.regularPrice) : parseFloat(v.price);
                    const varSelling = parseFloat(v.price);
                    return {
                        sku: v.sku,
                        price: varSelling,
                        regularPrice: varRegular > 0 ? varRegular : null,
                        costPrice: v.costPrice !== undefined && v.costPrice !== '' ? parseFloat(v.costPrice) : 0,
                        quantity: v.quantity !== undefined && v.quantity !== '' && !isNaN(parseInt(v.quantity)) ? parseInt(v.quantity) : 0,
                        attributes: v.attributes, // Object like { "Color": "Red", "Size": "M" }
                        image: v.image
                    };
                });

                const firstVarRegular = variants[0].regularPrice ? parseFloat(variants[0].regularPrice) : parseFloat(variants[0].price);
                const firstVarSelling = parseFloat(variants[0].price);

                payload.price = firstVarSelling;
                payload.regularPrice = firstVarRegular > 0 ? firstVarRegular : null;
                payload.discountType = null;
                payload.discountValue = 0;

                if (variants[0].costPrice) {
                    payload.costPrice = parseFloat(variants[0].costPrice);
                }
            } else if (productType === "combo") {
                if (!comboItems || comboItems.length === 0) {
                    toast.error("কম্বো প্রোডাক্টের জন্য অন্তত একটি সিঙ্গেল প্রোডাক্ট যোগ করুন");
                    setIsSubmitting(false);
                    return;
                }
                payload.comboItems = comboItems.map((item, idx) => ({
                    productId: parseInt(item.productId || item.id),
                    quantity: Math.max(1, parseInt(item.quantity) || 1),
                    sortOrder: idx
                }));
                payload.quantity = 0;
            }

            // Clean up undefined and empty values
            Object.keys(payload).forEach(key => {
                if (payload[key] === undefined || payload[key] === '') {
                    delete payload[key];
                }
            });

            console.log("Final Payload:", payload);

            await apiClient("/api/product", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            });

            toast.success("Product created successfully!");
            handleRefresh();
        } catch (error) {
            console.error("Error creating product:", error);
            const errMsg = error.message || "";
            if (errMsg.toLowerCase().includes("sku")) {
                setErrorModal({
                    isOpen: true,
                    title: "Duplicate SKU Error",
                    message: "A variant with this SKU already exists in the system or duplicate SKUs are used.\n\nPlease assign a unique and different SKU to each variant.",
                    details: [errMsg]
                });
            } else {
                toast.error(errMsg || "Failed to create product. Please try again.");
            }
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleRefresh = () => {
        reset({ visibility: "public", store: "Online", warehouse: "Online" });
        setImages([]);
        setSelectedCollections([]);
        setIsSlugEdited(false);
        setIsSkuEdited(false);
        setWarrantyEnabled(false);
        setExpireEnabled(false);
        setSelectedVariant("");
        setSelectedValue("");
        setVariants([]);
        setComboItems([]);
        setProductType("single");
        setEnableOrderBump(false);
        setOrderBumpProduct(null);
        setOrderBumpTitle("স্পেশাল অ্যাড-অন অফার! সাথে নিন আমাদের এই বিশেষ পণ্য");
        setOrderBumpSubtitle("মূল পণ্যের সাথে একই পার্সেল ডেলিভারিতে পাচ্ছেন আকর্ষণীয় অতিরিক্ত ছাড়!");
        setOrderBumpDiscount(100);
        setOrderBumpPrice("");
        previousProductNameRef.current = '';
        previousProductTypeRef.current = 'single';
    };

    // Extract main categories - ONLY ACTIVE
    const mainCategories = useMemo(() => {
        return categoryData
            .filter(mainCat => Boolean(mainCat.status))
            .map(mainCat => ({
                id: mainCat.id,
                name: mainCat.name,
                code: mainCat.code
            }));
    }, [categoryData]);

    // Extract categories based on selected main category - ONLY ACTIVE
    const availableCategories = useMemo(() => {
        if (!watchedMainCategory) return [];
        const selectedMainCategory = categoryData.find(mainCat => mainCat.id.toString() === watchedMainCategory && Boolean(mainCat.status));
        return (selectedMainCategory?.categories || []).filter(cat => Boolean(cat.status));
    }, [watchedMainCategory, categoryData]);

    // Extract subcategories based on selected category - ONLY ACTIVE
    const availableSubCategories = useMemo(() => {
        if (!watchedCategory) return [];
        const selectedCategory = availableCategories.find(cat => cat.id.toString() === watchedCategory && Boolean(cat.status));
        return (selectedCategory?.subCategories || []).filter(subCat => Boolean(subCat.status));
    }, [watchedCategory, availableCategories]);

    // Reset child category selections when parent changes
    useEffect(() => {
        if (watchedMainCategory) {
            setValue('category', '');
            setValue('subCategoryId', '');
        }
    }, [watchedMainCategory, setValue]);

    useEffect(() => {
        if (watchedCategory) {
            setValue('subCategoryId', '');
        }
    }, [watchedCategory, setValue]);

    // Slug follows the product name until it is typed by hand
    useEffect(() => {
        if (!isSlugEdited) setValue('slug', toSlug(watchedProductName), { shouldValidate: Boolean(watchedProductName) });
    }, [watchedProductName, isSlugEdited, setValue]);

    // Select the item just made in a quick-create popup as soon as its option is in the dropdown
    useEffect(() => {
        if (!pendingPick) return;
        const lists = { mainCategory: mainCategories, category: availableCategories, subCategoryId: availableSubCategories, brandId: brandData, unitId: unitData };
        if ((lists[pendingPick.field] || []).some((x) => String(x.id) === pendingPick.id)) {
            setValue(pendingPick.field, pendingPick.id, { shouldValidate: true, shouldDirty: true });
            setPendingPick(null);
        }
    }, [pendingPick, mainCategories, availableCategories, availableSubCategories, brandData, unitData, setValue]);

    // Warranty data filter
    const warrantyFilter = useMemo(() => {
        return warrantyData.filter(warranty => warranty.status === true);
    }, [warrantyData]);

    const handleWarrantyChange = (checked) => {
        setWarrantyEnabled(checked);
        if (!checked) setValue('warrantyId', '');
    };

    const handleExpireChange = (checked) => {
        setExpireEnabled(checked);
        if (!checked) {
            setValue('manufacturer', '');
            setValue('manufacturerData', '');
            setValue('expireOn', '');
        }
    };

    return (
        <ProtectedRoute >
            <div className="text-gray-800">
                <div className="md:flex justify-between gap-10">
                    <div className="mb-6">
                        <h2 className="text-2xl font-semibold font-philosopher">Create Product</h2>
                        <p className="text-sm text-gray-500">Create new product (single or variant)</p>
                    </div>
                    <div className="md:flex items-center justify-between mb-4 gap-10 space-y-3 md:space-y-0">
                        <button
                            title="Refresh"
                            onClick={handleRefresh}
                            className="h-9 w-9 inline-flex items-center justify-center border border-gray-200 rounded bg-white text-gray-600 hover:bg-gray-50 hover:text-gray-900 transition-colors cursor-pointer"
                            type="button"
                        >
                            <RotateCcw size={18} />
                        </button>
                        <Link
                            href="/products"
                            className="flex items-center gap-2 px-4 py-2 text-sm font-medium rounded bg-secound text-white hover:bg-secound-hover"
                        >
                            <ArrowLeft size={18} /> Back to Products
                        </Link>
                    </div>
                </div>

                <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
                    {/* Product Information Section */}
                    <div className="bg-white p-6 rounded shadow border border-gray-200">
                        <div className="flex items-center justify-between pb-4 border-b border-gray-200">
                            <h3 className="text-lg font-medium flex items-center gap-2">
                                <span className="text-yellow-500"><FaProductHunt /></span> Product Information
                            </h3>
                            <button type="button" className="text-gray-500 hover:text-gray-700">
                                <IoIosArrowDown />
                            </button>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-4">
                            {/* Store */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                    Store <span className="text-red-500">*</span>
                                </label>
                                <select
                                    {...register('store', { required: 'Store is required' })}
                                    className={`w-full p-2 border rounded focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25 transition ${errors.store ? 'border-red-500' : 'border-stone-300'}`}
                                >
                                    {locationOptions(storeList, watch('store')).map((name) => (
                                        <option key={name} value={name}>{name}</option>
                                    ))}
                                </select>
                                <p className="mt-1 text-xs text-gray-400">Add more in Inventory → Stores</p>
                                {errors.store && <p className="mt-1 text-sm text-red-500">{errors.store.message}</p>}
                            </div>

                            {/* Warehouse */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                    Warehouse <span className="text-red-500">*</span>
                                </label>
                                <select
                                    {...register('warehouse', { required: 'Warehouse is required' })}
                                    className={`w-full p-2 border rounded focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25 transition ${errors.warehouse ? 'border-red-500' : 'border-stone-300'}`}
                                >
                                    {locationOptions(warehouseList, watch('warehouse')).map((name) => (
                                        <option key={name} value={name}>{name}</option>
                                    ))}
                                </select>
                                <p className="mt-1 text-xs text-gray-400">Add more in Inventory → Warehouses</p>
                                {errors.warehouse && <p className="mt-1 text-sm text-red-500">{errors.warehouse.message}</p>}
                            </div>

                            {/* Product Name */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                    Product Name <span className="text-red-500">*</span>
                                </label>
                                <input
                                    {...register('productName', {
                                        required: 'Product name is required',
                                        minLength: { value: 2, message: 'Product name must be at least 2 characters' }
                                    })}
                                    placeholder="Enter your product name"
                                    className={`w-full p-2 border rounded focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25 transition ${errors.productName ? 'border-red-500' : 'border-stone-300'
                                        }`}
                                />
                            </div>

                            {/* Slug */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                    Slug <span className="text-red-500">*</span>
                                </label>
                                <input
                                    {...register('slug', {
                                        required: 'Slug is required',
                                        pattern: {
                                            value: /^[a-z0-9-]+$/,
                                            message: 'Slug can only contain lowercase letters, numbers, and hyphens'
                                        }
                                    })}
                                    placeholder="Auto-generated from product name"
                                    className={`w-full p-2 border rounded focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25 transition ${errors.slug ? 'border-red-500' : 'border-stone-300'}`}
                                    onChange={(e) => {
                                        // Typed or pasted text (even a full product name) becomes a slug
                                        setIsSlugEdited(true);
                                        setValue('slug', toSlug(e.target.value, { typing: true }), { shouldValidate: true });
                                    }}
                                    onBlur={(e) => setValue('slug', toSlug(e.target.value), { shouldValidate: true })}
                                />
                                <p className="mt-1 text-xs text-gray-400">Made from the product name; edit it here if needed</p>
                                {errors.slug && <p className="mt-1 text-sm text-red-500">{errors.slug.message}</p>}
                            </div>
                            {/* SKU - Editable but auto-generated */}
                            {productType === "single" && (
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">
                                        SKU <span className="text-red-500">*</span>
                                    </label>
                                    <input
                                        {...register('sku', {
                                            required: 'SKU is required',
                                            minLength: { value: 3, message: 'SKU must be at least 3 characters' }
                                        })}
                                        placeholder="Auto-generated from product name"
                                        className={`w-full p-2 border rounded focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25 transition ${errors.sku ? 'border-red-500' : 'border-stone-300'}`}
                                        onChange={handleSkuChange}
                                    />
                                    {errors.sku && <p className="mt-1 text-sm text-red-500">{errors.sku.message}</p>}
                                </div>
                            )}

                            {/* Selling Type */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                    Selling Type <span className="text-red-500">*</span>
                                </label>
                                <select
                                    {...register('sellingType', { required: 'Selling type is required' })}
                                    className={`w-full p-2 border rounded focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25 transition ${errors.sellingType ? 'border-red-500' : 'border-stone-300'}`}
                                >
                                    <option value="">Select</option>
                                    <option value="retail">Online</option>
                                </select>
                                {errors.sellingType && <p className="mt-1 text-sm text-red-500">{errors.sellingType.message}</p>}
                            </div>

                            {/* Visibility Status */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                    Visibility Status
                                </label>
                                <select
                                    {...register('visibility')}
                                    defaultValue="public"
                                    className="w-full p-2 border rounded focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25 transition border-stone-300 bg-white"
                                >
                                    <option value="public">Published (Visible)</option>
                                    <option value="unpublish">Unpublished (Hidden)</option>
                                </select>
                            </div>

                            {/* Main Category */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                    Main Category
                                </label>
                                <select
                                    {...creatable('mainCategory', 'mainCategory')}
                                    className="w-full p-2 border rounded focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25 transition border-stone-300"
                                >
                                    <option value="">No category</option>
                                    {mainCategories.map((item) => (
                                        <option key={item.id} value={item.id}>
                                            {item.name}
                                        </option>
                                    ))}
                                    {hasPermission('main_category.create') && <option value={CREATE_OPTION}>{CREATE_LABELS.mainCategory}</option>}
                                </select>
                                <p className="mt-1 text-xs text-gray-400">Optional: without a category the product still shows in All Products</p>
                                {errors.mainCategory && <p className="mt-1 text-sm text-red-500">{errors.mainCategory.message}</p>}
                            </div>

                            {/* Category */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                    Category {watchedMainCategory && <span className="text-red-500">*</span>}
                                </label>
                                <select
                                    {...creatable('category', 'category', { id: Number(watchedMainCategory), name: mainCategories.find((m) => String(m.id) === String(watchedMainCategory))?.name })}
                                    className={`w-full p-2 border rounded focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25 transition ${errors.category ? 'border-red-500' : 'border-stone-300'} ${!watchedMainCategory ? 'bg-gray-50 cursor-not-allowed' : ''}`}
                                    disabled={!watchedMainCategory}
                                >
                                    <option value="">{watchedMainCategory ? 'Select Category' : 'Select a main category first'}</option>
                                    {availableCategories.map((item) => (
                                        <option key={item.id} value={item.id}>
                                            {item.name}
                                        </option>
                                    ))}
                                    {watchedMainCategory && hasPermission('category.create') && <option value={CREATE_OPTION}>{CREATE_LABELS.category}</option>}
                                </select>
                                {errors.category && <p className="mt-1 text-sm text-red-500">{errors.category.message}</p>}
                            </div>

                            {/* Subcategory */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                    Subcategory {watchedMainCategory && <span className="text-red-500">*</span>}
                                </label>
                                <select
                                    {...creatable('subCategoryId', 'subCategory', { id: Number(watchedCategory), name: availableCategories.find((c) => String(c.id) === String(watchedCategory))?.name })}
                                    className={`w-full p-2 border rounded focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25 transition ${errors.subCategoryId ? 'border-red-500' : 'border-stone-300'} ${!watchedCategory ? 'bg-gray-50 cursor-not-allowed' : ''}`}
                                    disabled={!watchedCategory}
                                >
                                    <option value="">{watchedCategory ? 'Select Sub category' : 'Select a category first'}</option>
                                    {availableSubCategories.map((item) => (
                                        <option key={item.id} value={item.id}>
                                            {item.name}
                                        </option>
                                    ))}
                                    {watchedCategory && hasPermission('sub_category.create') && <option value={CREATE_OPTION}>{CREATE_LABELS.subCategory}</option>}
                                </select>
                                {errors.subCategoryId && <p className="mt-1 text-sm text-red-500">{errors.subCategoryId.message}</p>}
                            </div>

                            {/* Brand */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">Brand</label>
                                <select {...creatable('brandId', 'brand')} className="w-full p-2 border border-stone-300 rounded focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25 transition">
                                    <option value="">Select Brand</option>
                                    {brandData?.map((item) => (
                                        <option key={item.id} value={item.id}>{item.name}</option>
                                    ))}
                                    {hasPermission('brand.create') && <option value={CREATE_OPTION}>{CREATE_LABELS.brand}</option>}
                                </select>
                            </div>

                            {/* Unit */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                    Unit
                                </label>
                                <select
                                    {...creatable('unitId', 'unit')}
                                    className="w-full p-2 border rounded focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25 transition border-stone-300"
                                >
                                    <option value="">Select unit</option>
                                    {unitData?.map((item) => (
                                        <option key={item.id} value={item.id}>{item.name}</option>
                                    ))}
                                    {hasPermission('unit.create') && <option value={CREATE_OPTION}>{CREATE_LABELS.unit}</option>}
                                </select>
                                {errors.unitId && <p className="mt-1 text-sm text-red-500">{errors.unitId.message}</p>}
                            </div>
                        </div>

                        {/* Collections (Multi-select) */}
                        <div className="mt-6 p-4 bg-slate-50 rounded-lg border border-slate-200">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-2.5">
                                <label className="block text-sm font-semibold text-gray-800 flex items-center gap-1.5">
                                    <Sparkles size={16} className="text-amber-500" />
                                    Assign to Collections (Optional)
                                </label>
                                <span className="text-xs text-gray-500">Select one or multiple collections (e.g. Eid Collection, Summer Collection)</span>
                            </div>

                            {collectionsData.length === 0 ? (
                                <p className="text-xs text-gray-400 italic">No collections created yet. You can create collections dynamically in the Collections menu.</p>
                            ) : (
                                <div className="flex flex-wrap gap-2 pt-1">
                                    {collectionsData.map((col) => {
                                        const isSelected = selectedCollections.includes(col.id);
                                        return (
                                            <button
                                                key={col.id}
                                                type="button"
                                                onClick={() => {
                                                    setSelectedCollections(prev =>
                                                        prev.includes(col.id)
                                                            ? prev.filter(id => id !== col.id)
                                                            : [...prev, col.id]
                                                    );
                                                }}
                                                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-all cursor-pointer ${
                                                    isSelected
                                                        ? "bg-amber-100 text-amber-900 border-amber-400 shadow-sm"
                                                        : "bg-white text-gray-700 border-gray-200 hover:border-amber-300 hover:bg-amber-50/50"
                                                }`}
                                            >
                                                <span className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center ${
                                                    isSelected ? "bg-amber-500 border-amber-600 text-white" : "border-gray-300"
                                                }`}>
                                                    {isSelected && <Check size={10} strokeWidth={3} />}
                                                </span>
                                                {col.name}
                                                {!col.status && (
                                                    <span className="text-[10px] text-gray-400 italic">(draft)</span>
                                                )}
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        {/* Description */}
                        <div className="mt-6">
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                Description
                            </label>
                            <TinyEditor
                                value={watch('description')}
                                onChange={(content) => setValue('description', content, { shouldValidate: true })}
                            />
                            {errors.description && <p className="mt-1 text-sm text-red-500">{errors.description.message}</p>}
                        </div>
                    </div>

                    {/* Pricing and Stocks */}
                    <div className="bg-white p-6 rounded shadow border border-gray-200">
                        <div className="flex items-center justify-between pb-4 border-b border-gray-200">
                            <h3 className="text-lg font-medium flex items-center gap-2">
                                <span className="text-yellow-500"><FaProductHunt /></span>
                                Pricing & Stocks
                            </h3>
                            <button type="button" className="text-gray-500 hover:text-gray-700">
                                <IoIosArrowDown />
                            </button>
                        </div>

                        {/* Product Type Selection */}
                        <div className="flex items-center gap-6 mt-6 text-lg font-exo font-medium">
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="radio"
                                    value="single"
                                    checked={productType === "single"}
                                    onChange={() => {
                                        setProductType("single");
                                        setVariants([]);
                                    }}
                                />
                                Single Product
                            </label>
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="radio"
                                    value="variant"
                                    checked={productType === "variant"}
                                    onChange={() => setProductType("variant")}
                                />
                                Variant Product
                            </label>
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="radio"
                                    value="combo"
                                    checked={productType === "combo"}
                                    onChange={() => {
                                        setProductType("combo");
                                        setVariants([]);
                                    }}
                                />
                                Combo Product
                            </label>
                        </div>

                        <div className="mt-6">
                            {productType === "single" ? (
                                <SingleProductFields
                                    register={register}
                                    errors={errors}
                                    watch={watch}
                                />
                            ) : productType === "variant" ? (
                                <VariantProductFields
                                    register={register}
                                    errors={errors}
                                    variantData={variantData}
                                    selectedVariant={selectedVariant}
                                    setSelectedVariant={setSelectedVariant}
                                    selectedValue={selectedValue}
                                    setSelectedValue={setSelectedValue}
                                    variants={variants}
                                    setVariants={setVariants}
                                />
                            ) : (
                                <ComboProductFields
                                    allProducts={allProducts}
                                    comboItems={comboItems}
                                    setComboItems={setComboItems}
                                    register={register}
                                    errors={errors}
                                />
                            )}
                        </div>
                    </div>

                    {/* Images Section - Only for single products */}
                    {productType === "single" && (
                        <div className="bg-white p-6 rounded shadow border border-gray-200">
                            <div className="flex items-center justify-between pb-4 border-b border-gray-200">
                                <h3 className="text-lg font-medium flex items-center gap-2">
                                    <span className="text-yellow-500"><Images /></span> Images
                                </h3>
                                <button type="button" className="text-gray-500 hover:text-gray-700">
                                    <IoIosArrowDown />
                                </button>
                            </div>

                            <div className="mt-4">
                                <label className="block text-sm font-medium text-gray-700 mb-3">
                                    Product Images <span className="text-red-500">*</span>
                                </label>

                                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-4 2xl:grid-cols-5 gap-4">
                                    {[0, 1, 2, 3, 4].map((index) => (
                                        <div key={index} className="border border-stone-300 rounded-lg p-3 text-center">
                                            <div className="flex flex-col items-center justify-center h-32">
                                                {images[index] ? (
                                                    <div className="relative w-full h-full">
                                                        <img
                                                            src={images[index]}
                                                            alt={`Product ${index + 1}`}
                                                            className="w-full h-full object-cover rounded"
                                                        />
                                                        <button
                                                            type="button"
                                                            onClick={() => handleImageRemove(index)}
                                                            className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full w-5 h-5 flex items-center justify-center text-xs"
                                                        >
                                                            ×
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <>
                                                        <Image size={32} className="text-gray-400 mb-2" />
                                                        <p className="text-sm text-gray-600 mb-1">
                                                            {index === 0 ? 'Main Image' : `Image ${index + 1}`}
                                                        </p>
                                                        <CloudinaryImageInput
                                                            label="Upload"
                                                            onUpload={(url) => handleImageUpload(url, index)}
                                                            required={index === 0}
                                                        />
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>

                                <div className="mt-4 p-3 bg-purple-50 rounded-lg border border-purple-200">
                                    <p className="text-sm font-semibold text-purple-800 mb-2">
                                        Image Upload Guidelines
                                    </p>

                                    <ul className="text-xs text-purple-700 space-y-1">
                                        <li>• Main image is required and will be used as the product thumbnail.</li>
                                        <li>• <strong>Recommended:</strong> Use <strong>WebP</strong> images for better performance and faster page loading.</li>
                                        <li>• Supported formats: JPG, PNG, WebP ( Recommended : file size: 2MB per image).</li>
                                        <li>• You can upload up to 5 images in total.</li>
                                    </ul>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Delivery Charge Section - NEW */}
                    <div className="bg-white p-6 rounded shadow border border-gray-200">
                        <div className="flex items-center justify-between pb-4 border-b border-gray-200">
                            <h3 className="text-lg font-medium flex items-center gap-2">
                                <span className="text-yellow-500"><FaProductHunt /></span> Delivery Charge
                            </h3>
                            <button type="button" className="text-gray-500 hover:text-gray-700">
                                <IoIosArrowDown />
                            </button>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-4">
                            {/* Inside Dhaka Delivery Charge */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                    Inside Dhaka Delivery Charge
                                </label>
                                <input
                                    {...register('insideDhakaDeliveryCharge')}
                                    type="number"
                                    step="0.01"
                                    placeholder="Enter delivery charge for inside Dhaka"
                                    className="w-full p-2 border border-stone-300 rounded focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25 transition"
                                />
                                <p className="text-xs text-gray-500 mt-1">Delivery charge for orders inside Dhaka city. Leave empty to use the store charge from Settings → Delivery Charge.</p>
                            </div>

                            {/* Outside Dhaka Delivery Charge */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                    Outside Dhaka Delivery Charge
                                </label>
                                <input
                                    {...register('outsideDhakaDeliveryCharge')}
                                    type="number"
                                    step="0.01"
                                    placeholder="Enter delivery charge for outside Dhaka"
                                    className="w-full p-2 border border-stone-300 rounded focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25 transition"
                                />
                                <p className="text-xs text-gray-500 mt-1">Delivery charge for orders outside Dhaka city. Leave empty to use the store charge from Settings → Delivery Charge.</p>
                            </div>
                        </div>
                    </div>

                    {/* Custom Fields */}
                    <div className="bg-white p-6 rounded shadow border border-gray-200">
                        <div className="flex items-center justify-between pb-4 border-b border-gray-200">
                            <h3 className="text-lg font-medium flex items-center gap-2">
                                <span className="text-yellow-500"><FileDiff /></span> Custom Field
                            </h3>
                            <button type="button" className="text-gray-500 hover:text-gray-700">
                                <IoIosArrowDown />
                            </button>
                        </div>

                        <div className="bg-stone-100 py-3 px-5 rounded flex gap-4 mt-4">
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={warrantyEnabled}
                                    onChange={(e) => handleWarrantyChange(e.target.checked)}
                                    className="cursor-pointer"
                                />
                                <span className="text-sm font-medium">Warranty</span>
                            </label>
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={expireEnabled}
                                    onChange={(e) => handleExpireChange(e.target.checked)}
                                    className="cursor-pointer"
                                />
                                <span className="text-sm font-medium">Expire</span>
                            </label>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mt-4">
                            {/* Warranty */}
                            <div>
                                <label className="block text-sm font-medium">
                                    Warranty {warrantyEnabled && <span className="text-rose-500">*</span>}
                                </label>
                                <select
                                    {...register('warrantyId', { required: warrantyEnabled ? 'Warranty is required' : false })}
                                    disabled={!warrantyEnabled}
                                    className={`pl-3 pr-3 py-2 bg-white border ${errors.warrantyId ? "border-red-500" : "border-stone-300"} rounded w-full focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25 transition mt-2 ${!warrantyEnabled ? 'bg-gray-100 cursor-not-allowed' : ''}`}
                                >
                                    <option value="">Select Warranty</option>
                                    {warrantyFilter.map((item) => (
                                        <option key={item.id} value={item.id}>{item.name}</option>
                                    ))}
                                </select>
                                {errors.warrantyId && <p className="text-red-500 text-xs mt-1">{errors.warrantyId.message}</p>}
                            </div>

                            {/* Manufacturer */}
                            <div>
                                <label className="block text-sm font-medium">
                                    Manufacturer {expireEnabled && <span className="text-rose-500">*</span>}
                                </label>
                                <input
                                    {...register('manufacturer', { required: expireEnabled ? 'Manufacturer is required' : false })}
                                    type="text"
                                    placeholder="Enter Manufacturer"
                                    disabled={!expireEnabled}
                                    className={`pl-3 pr-3 py-2 bg-white border ${errors.manufacturer ? "border-red-500" : "border-stone-300"} rounded w-full focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25 transition mt-2 ${!expireEnabled ? 'bg-gray-100 cursor-not-allowed' : ''}`}
                                />
                                {errors.manufacturer && <p className="text-red-500 text-xs mt-1">{errors.manufacturer.message}</p>}
                            </div>

                            {/* Manufacturer Date */}
                            <div>
                                <label className="block text-sm font-medium">
                                    Manufacturer Date {expireEnabled && <span className="text-rose-500">*</span>}
                                </label>
                                <input
                                    {...register('manufacturerData', { required: expireEnabled ? 'Manufacturer date is required' : false })}
                                    type="date"
                                    disabled={!expireEnabled}
                                    className={`pl-3 pr-3 py-2 bg-white border ${errors.manufacturerData ? "border-red-500" : "border-stone-300"} rounded w-full focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25 transition mt-2 ${!expireEnabled ? 'bg-gray-100 cursor-not-allowed' : ''}`}
                                />
                                {errors.manufacturerData && <p className="text-red-500 text-xs mt-1">{errors.manufacturerData.message}</p>}
                            </div>

                            {/* Expire On */}
                            <div>
                                <label className="block text-sm font-medium">
                                    Expire On {expireEnabled && <span className="text-rose-500">*</span>}
                                </label>
                                <input
                                    {...register('expireOn', { required: expireEnabled ? 'Expire date is required' : false })}
                                    type="datetime-local"
                                    disabled={!expireEnabled}
                                    className={`pl-3 pr-3 py-2 bg-white border ${errors.expireOn ? "border-red-500" : "border-stone-300"} rounded w-full focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25 transition mt-2 ${!expireEnabled ? 'bg-gray-100 cursor-not-allowed' : ''}`}
                                />
                                {errors.expireOn && <p className="text-red-500 text-xs mt-1">{errors.expireOn.message}</p>}
                            </div>
                        </div>
                    </div>

                    {/* Order Bump Upsell Section */}
                    <OrderBumpSelector
                        enableOrderBump={enableOrderBump}
                        setEnableOrderBump={setEnableOrderBump}
                        orderBumpProduct={orderBumpProduct}
                        setOrderBumpProduct={setOrderBumpProduct}
                        orderBumpTitle={orderBumpTitle}
                        setOrderBumpTitle={setOrderBumpTitle}
                        orderBumpSubtitle={orderBumpSubtitle}
                        setOrderBumpSubtitle={setOrderBumpSubtitle}
                        orderBumpDiscount={orderBumpDiscount}
                        setOrderBumpDiscount={setOrderBumpDiscount}
                        orderBumpPrice={orderBumpPrice}
                        setOrderBumpPrice={setOrderBumpPrice}
                        allProducts={allProducts}
                    />

                    {/* Submit Button */}
                    <div className="flex justify-end pt-4">
                        {hasPermission('product.create') && (
                            <button
                                type="submit"
                                disabled={isSubmitting}
                                className={`px-4 py-2 rounded bg-secound text-white hover:bg-secound-hover transition ${isSubmitting ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'
                                    }`}
                            >
                                {isSubmitting ? 'Creating Product...' : 'Create Product'}
                            </button>
                        )}
                    </div>
                </form>

                {/* Duplicate SKU & Error Notification Modal */}
                <ProductErrorModal
                    isOpen={errorModal.isOpen}
                    onClose={() => setErrorModal(prev => ({ ...prev, isOpen: false }))}
                    title={errorModal.title}
                    message={errorModal.message}
                    details={errorModal.details}
                />
            </div>
            {quickCreate && (
                <QuickCreateModal
                    kind={quickCreate.kind}
                    parent={quickCreate.parent}
                    onClose={() => setQuickCreate(null)}
                    onCreated={(item) => {
                        if (item?.id) setPendingPick({ field: quickCreate.field, id: String(item.id) });
                        setQuickCreate(null);
                    }}
                />
            )}
        </ProtectedRoute>
    );
};

export default CreateProduct;