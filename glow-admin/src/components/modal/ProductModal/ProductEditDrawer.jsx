'use client';

import { useState, useMemo, useCallback, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { X, Images, FileDiff, Loader2 } from 'lucide-react';
import { FaProductHunt } from 'react-icons/fa';
import { IoIosArrowDown } from 'react-icons/io';
import { toast } from 'react-hot-toast';
import { apiClient } from '@/lib/apiClient';
import {
    useBrands,
    useCollections,
    useMainCategories,
    useUnits,
    useVariantAttributes,
    useWarranties,
    useProducts,
} from '@/lib/dataFetch';
import CloudinaryImageInput from '@/components/ui/CloudinaryImageInput';
import SingleProductFields from '@/components/product/ProductVariant/SingleProductFields';
import TinyEditor from '@/components/TinyEditor/Editor';
import VariantProductFields from "@/components/product/ProductVariant/VariantProductFields";
import ComboProductFields from "@/components/product/ProductVariant/ComboProductFields";
import OrderBumpSelector from "@/components/product/OrderBumpSelector";
import ProductErrorModal from "@/components/modal/ProductModal/ProductErrorModal";
import { motion, AnimatePresence } from 'framer-motion';
import { Sparkles, Check } from 'lucide-react';
import { useStockLocations, locationOptions } from "@/lib/stockLocations";
import QuickCreateModal, { CREATE_OPTION, CREATE_LABELS } from "@/components/product/QuickCreateModal";
import { usePermission } from "@/context/PermissionProvider";
import { toSlug } from "@/lib/slug";


const ProductEditDrawer = ({ isOpen, onClose, product, onSuccess }) => {

    const [isSubmitting, setIsSubmitting] = useState(false);
    const [productType, setProductType] = useState('single');
    const [isSlugEdited, setIsSlugEdited] = useState(false);
    const [images, setImages] = useState([]);
    const [selectedCollections, setSelectedCollections] = useState([]);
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

    const { data: rawProductData = [] } = useProducts(1, 1000);
    const allProducts = useMemo(() => {
        return Array.isArray(rawProductData) ? rawProductData : rawProductData?.products || [];
    }, [rawProductData]);

    const { data: variantData = [], isLoading: isLoadingVariants } = useVariantAttributes();
    const { data: warrantyData = [], isLoading: isLoadingWarranties } = useWarranties();
    const { data: categoryData = [], isLoading: isLoadingCategories } = useMainCategories();
    const { data: brandData = [], isLoading: isLoadingBrands } = useBrands();
    const { data: unitData = [], isLoading: isLoadingUnits } = useUnits();
    const { data: collectionsData = [], isLoading: isLoadingCollections } = useCollections();

    const {
        register,
        handleSubmit,
        formState: { errors },
        reset,
        clearErrors,
        setError,
        watch,
        setValue,
        getValues,
    } = useForm({
        mode: 'onChange'
    });
    const { hasPermission } = usePermission();
    // Quick-create popup from a dropdown: { kind, field, parent }; pendingPick selects the new item once it is listed
    const [quickCreate, setQuickCreate] = useState(null);
    const [pendingPick, setPendingPick] = useState(null);

    // register() for a dropdown that ends with "+ Create ..."; changing a parent clears its children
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
                if (field === 'mainCategory') { setValue('category', ''); setValue('subCategoryId', ''); }
                if (field === 'category') setValue('subCategoryId', '');
                return reg.onChange(e);
            },
        };
    };
    const { locations: storeList } = useStockLocations("STORE");
    const { locations: warehouseList } = useStockLocations("WAREHOUSE");

    const watchedMainCategory = watch('mainCategory');
    const watchedCategory = watch('category');
    const watchedProductName = watch('productName');

    useEffect(() => {
        if (product && isOpen) {
            const mainCategoryId = product.subCategory?.category?.mainCategory?.id?.toString() || '';
            const categoryId = product.subCategory?.category?.id?.toString() || '';

            let regPrice = product.regularPrice != null && product.regularPrice !== ''
                ? parseFloat(product.regularPrice)
                : '';
            let sellPrice = product.price != null && product.price !== '' ? parseFloat(product.price) : '';

            // If product has discountValue but no regularPrice stored, regularPrice was (price + discountValue)
            if (regPrice === '' && sellPrice !== '' && product.discountValue && Number(product.discountValue) > 0) {
                if (product.discountType === 'Percentage') {
                    regPrice = Math.round((sellPrice * 100) / (100 - Number(product.discountValue)));
                } else {
                    regPrice = sellPrice + Number(product.discountValue);
                }
            } else if (regPrice === '' && sellPrice !== '') {
                regPrice = sellPrice;
            }

            reset({
                store: product.store || 'Online',
                warehouse: product.warehouse || 'Online',
                sku: product.sku || '',
                productName: product.productName || '',
                slug: product.slug || '',
                sellingType: product.sellingType || 'retail',
                mainCategory: mainCategoryId,
                category: categoryId,
                subCategoryId: product.subCategoryId?.toString() || '',
                brandId: product.brandId?.toString() || '',
                unitId: product.unitId?.toString() || '',
                description: product.description || '',
                regularPrice: regPrice !== '' ? regPrice : '',
                sellingPrice: sellPrice !== '' ? sellPrice : '',
                price: sellPrice !== '' ? sellPrice : '',
                costPrice: product.costPrice ?? '',
                quantity: product.quantity ?? '',
                quantityAlert: product.quantityAlert ?? '',
                stockStatus: product.stockStatus || 'IN_STOCK',
                trackQuantity: Boolean(product.trackQuantity),
                preOrderMessage: product.preOrderMessage || '',
                taxType: product.taxType || 'exclusive',
                tax: product.tax ?? '',
                discountType: (product.discountType && Number(product.discountValue) > 0) ? product.discountType : '',
                discountValue: (product.discountType && Number(product.discountValue) > 0) ? product.discountValue : '',
                manufacturer: product.manufacturer || '',
                warrantyId: product.warrantyId?.toString() || '',
                insideDhakaDeliveryCharge: product.insideDhakaDeliveryCharge ?? '',
                outsideDhakaDeliveryCharge: product.outsideDhakaDeliveryCharge ?? '',
                visibility: product.visibility || 'public',
            });

            if (Array.isArray(product.images)) {
                setImages(product.images.slice(0, 5));
            } else {
                setImages([]);
            }

            setWarrantyEnabled(!!product.warrantyId);
            setExpireEnabled(!!(product.manufacturer || product.manufacturerData || product.expireOn));

            if (product.manufacturerData) {
                const manufacturerDate = new Date(product.manufacturerData).toISOString().split('T')[0];
                setValue('manufacturerData', manufacturerDate);
            } else {
                setValue('manufacturerData', '');
            }

            if (product.expireOn) {
                const expireDate = new Date(product.expireOn).toISOString().slice(0, 16);
                setValue('expireOn', expireDate);
            } else {
                setValue('expireOn', '');
            }

            const isVariantProduct = product.productType === "variant" ||
                (product.productVariants && product.productVariants.length > 0);
            const isComboProduct = product.productType === "combo" ||
                (product.comboItems && product.comboItems.length > 0);

            if (isVariantProduct) {
                setProductType('variable');
            } else if (isComboProduct) {
                setProductType('combo');
            } else {
                setProductType('single');
            }

            if (isComboProduct && product.comboItems?.length > 0) {
                setComboItems(product.comboItems);
            } else {
                setComboItems([]);
            }

            if (isVariantProduct && product.productVariants?.length > 0) {
                const loadedVariants = product.productVariants.map(v => {
                    const varSelling = v.price != null ? v.price.toString() : '';
                    const varRegular = v.regularPrice != null ? v.regularPrice.toString() : varSelling;
                    return {
                        id: v.id,
                        attributes: v.attributes,
                        sku: v.sku,
                        regularPrice: varRegular,
                        price: varSelling,
                        costPrice: v.costPrice != null ? v.costPrice.toString() : '',
                        quantity: v.quantity != null ? v.quantity.toString() : '',
                        image: v.image,
                        isDefault: v.isDefault
                    };
                });
                setVariants(loadedVariants);
            } else {
                setVariants([]);
            }

            const initialCollectionIds = Array.isArray(product.collections)
                ? product.collections.map(c => c.collectionId || c.collection?.id).filter(Boolean)
                : [];
            setSelectedCollections(initialCollectionIds);

            // Populate Order Bump fields
            if (product.orderBumpProduct || product.orderBumpProductId) {
                setEnableOrderBump(true);
                setOrderBumpProduct(product.orderBumpProduct || allProducts.find(p => p.id === product.orderBumpProductId) || null);
                setOrderBumpTitle(product.orderBumpTitle || "স্পেশাল অ্যাড-অন অফার! সাথে নিন আমাদের এই বিশেষ পণ্য");
                setOrderBumpSubtitle(product.orderBumpSubtitle || "মূল পণ্যের সাথে একই পার্সেল ডেলিভারিতে পাচ্ছেন আকর্ষণীয় অতিরিক্ত ছাড়!");
                setOrderBumpDiscount(product.orderBumpDiscount != null ? parseFloat(product.orderBumpDiscount) : 100);
                setOrderBumpPrice(product.orderBumpPrice != null ? product.orderBumpPrice.toString() : "");
            } else {
                setEnableOrderBump(false);
                setOrderBumpProduct(null);
                setOrderBumpTitle("স্পেশাল অ্যাড-অন অফার! সাথে নিন আমাদের এই বিশেষ পণ্য");
                setOrderBumpSubtitle("মূল পণ্যের সাথে একই পার্সেল ডেলিভারিতে পাচ্ছেন আকর্ষণীয় অতিরিক্ত ছাড়!");
                setOrderBumpDiscount(100);
                setOrderBumpPrice("");
            }

            setIsSlugEdited(false);
        }

        if (!isOpen) {
            reset();
            setImages([]);
            setVariants([]);
            setComboItems([]);
            setSelectedCollections([]);
            setWarrantyEnabled(false);
            setExpireEnabled(false);
            setEnableOrderBump(false);
            setOrderBumpProduct(null);
            setOrderBumpTitle("স্পেশাল অ্যাড-অন অফার! সাথে নিন আমাদের এই বিশেষ পণ্য");
            setOrderBumpSubtitle("মূল পণ্যের সাথে একই পার্সেল ডেলিভারিতে পাচ্ছেন আকর্ষণীয় অতিরিক্ত ছাড়!");
            setOrderBumpDiscount(100);
            setOrderBumpPrice("");
            setProductType('single');
            setIsSlugEdited(false);
        }
    }, [product?.id, isOpen]);

    // Escape key listener & prevent body scroll
    useEffect(() => {
        const handleKeyDown = (e) => {
            if (e.key === 'Escape' && isOpen) {
                onClose?.();
            }
        };
        if (isOpen) {
            window.addEventListener('keydown', handleKeyDown);
            document.body.style.overflow = 'hidden';
        }
        return () => {
            window.removeEventListener('keydown', handleKeyDown);
            document.body.style.overflow = '';
        };
    }, [isOpen, onClose]);

    // The slug is NOT remade when the name changes: the product keeps its link. It changes only when typed here.

    const mainCategories = useMemo(() => {
        return categoryData
            .filter((mainCat) => Boolean(mainCat.status) || mainCat.id.toString() === product?.subCategory?.category?.mainCategory?.id?.toString())
            .map((mainCat) => ({
                id: mainCat.id,
                name: mainCat.name + (!mainCat.status ? " (Inactive)" : ""),
                code: mainCat.code,
                status: mainCat.status
            }));
    }, [categoryData, product]);

    const availableCategories = useMemo(() => {
        if (!watchedMainCategory) return [];
        const selectedMainCategory = categoryData.find(
            (mainCat) => mainCat.id.toString() === watchedMainCategory && (Boolean(mainCat.status) || mainCat.id.toString() === product?.subCategory?.category?.mainCategory?.id?.toString())
        );
        return (selectedMainCategory?.categories || [])
            .filter((cat) => Boolean(cat.status) || cat.id.toString() === product?.subCategory?.category?.id?.toString())
            .map((cat) => ({
                ...cat,
                name: cat.name + (!cat.status ? " (Inactive)" : "")
            }));
    }, [watchedMainCategory, categoryData, product]);

    const availableSubCategories = useMemo(() => {
        if (!watchedCategory) return [];
        const selectedCategory = availableCategories.find((cat) => cat.id.toString() === watchedCategory);
        return (selectedCategory?.subCategories || [])
            .filter((subCat) => Boolean(subCat.status) || subCat.id.toString() === product?.subCategoryId?.toString())
            .map((subCat) => ({
                ...subCat,
                name: subCat.name + (!subCat.status ? " (Inactive)" : "")
            }));
    }, [watchedCategory, availableCategories, product]);

    const warrantyFilter = useMemo(() => {
        return warrantyData.filter((w) => w.status === true);
    }, [warrantyData]);

    // Select the item just made in a quick-create popup as soon as its option is in the dropdown
    useEffect(() => {
        if (!pendingPick) return;
        const lists = { mainCategory: mainCategories, category: availableCategories, subCategoryId: availableSubCategories, brandId: brandData, unitId: unitData };
        if ((lists[pendingPick.field] || []).some((x) => String(x.id) === pendingPick.id)) {
            if (pendingPick.field === 'mainCategory') { setValue('category', ''); setValue('subCategoryId', ''); }
            if (pendingPick.field === 'category') setValue('subCategoryId', '');
            setValue(pendingPick.field, pendingPick.id, { shouldValidate: true, shouldDirty: true });
            setPendingPick(null);
        }
    }, [pendingPick, mainCategories, availableCategories, availableSubCategories, brandData, unitData, setValue]);

    const handleProductTypeChange = (type) => {
        if (type !== productType) {
            setProductType(type);
        }
    };

    const handleImageUpload = useCallback((url, index) => {
        setImages((prev) => {
            const newImages = [...prev];
            if (index < 0) return prev;
            if (index < newImages.length) {
                newImages[index] = url;
            } else {
                for (let i = newImages.length; i <= index; i++) {
                    newImages[i] = newImages[i] || '';
                }
                newImages[index] = url;
            }
            return newImages.slice(0, 5);
        });
        clearErrors('images');
    }, [clearErrors]);

    const handleImageRemove = useCallback((index) => {
        setImages((prev) => prev.filter((_, i) => i !== index));
    }, []);

    const handleWarrantyChange = (checked) => {
        setWarrantyEnabled(checked);
        if (!checked) {
            setValue('warrantyId', '');
        }
    };

    const handleExpireChange = (checked) => {
        setExpireEnabled(checked);
        if (!checked) {
            setValue('manufacturer', '');
            setValue('manufacturerData', '');
            setValue('expireOn', '');
        }
    };

    const validateImagesBeforeSubmit = () => {
        if (productType === 'single') {
            if (images.length === 0 || !images[0]) {
                setError('images', { type: 'required', message: 'Please upload at least one main image.' });
                toast.error('Please upload at least one main image before submitting.');
                return false;
            }
        }
        return true;
    };

    const validateVariantsBeforeSubmit = (data) => {
        if (productType !== 'variable') return true;

        if (variants.length === 0) {
            toast.error('Please add at least one variant');
            return false;
        }

        const isTracking = Boolean(data?.trackQuantity);

        for (let i = 0; i < variants.length; i++) {
            const variant = variants[i];

            if (!variant.sku || !variant.price || !variant.image) {
                toast.error(`Variant ${i + 1}: SKU, Selling Price, and Image are required`);
                return false;
            }

            if (isTracking && (variant.quantity === undefined || variant.quantity === '' || isNaN(parseInt(variant.quantity)))) {
                toast.error(`Variant ${i + 1}: Stock quantity is required when stock tracking is enabled`);
                return false;
            }

            if (!variant.attributes || Object.keys(variant.attributes).length === 0) {
                toast.error(`Variant ${i + 1}: Please select variant attributes`);
                return false;
            }
        }

        const skus = variants.map(v => (v.sku || "").trim().toLowerCase()).filter(Boolean);
        const uniqueSkus = new Set(skus);
        if (skus.length !== uniqueSkus.size) {
            const duplicates = skus.filter((item, index) => skus.indexOf(item) !== index);
            const uniqueDupes = [...new Set(duplicates)];
            setErrorModal({
                isOpen: true,
                title: "Duplicate SKU Detected",
                message: "Duplicate SKUs found across your product variants. Each variant must have a unique SKU.\n\nPlease assign different SKUs for each variant before saving.",
                details: uniqueDupes.map(sku => `Duplicate SKU: "${sku}"`)
            });
            return false;
        }

        const combinations = variants.map(v => JSON.stringify(v.attributes));
        const uniqueCombinations = new Set(combinations);
        if (combinations.length !== uniqueCombinations.size) {
            toast.error('Duplicate variant combinations found. Each variant must be unique');
            return false;
        }

        return true;
    };

    const onSubmit = async (data) => {
        // Category is optional, but once a main category is picked the product is saved under a subcategory
        if (data.mainCategory && !data.subCategoryId) {
            toast.error(data.category ? 'Select a subcategory, or set Main Category to "No category"' : 'Select a category and subcategory, or set Main Category to "No category"');
            return;
        }
        if (!validateImagesBeforeSubmit()) return;

        if (productType === 'variable' && !validateVariantsBeforeSubmit(data)) {
            return;
        }

        try {
            setIsSubmitting(true);

            let payload;

            const regularPrice = data.regularPrice ? parseFloat(data.regularPrice) : (data.price ? parseFloat(data.price) : 0);
            const sellingPrice = data.sellingPrice !== undefined && data.sellingPrice !== '' ? parseFloat(data.sellingPrice) : regularPrice;
            const discountAmount = Math.max(0, regularPrice - sellingPrice);

            if (productType === 'variable') {
                const firstVarRegular = variants[0]?.regularPrice ? parseFloat(variants[0].regularPrice) : (variants[0]?.price ? parseFloat(variants[0].price) : regularPrice);
                const firstVarSelling = variants[0]?.price ? parseFloat(variants[0].price) : firstVarRegular;

                payload = {
                    store: data.store,
                    warehouse: data.warehouse,
                    productName: data.productName,
                    slug: data.slug,
                    sellingType: data.sellingType,
                    visibility: data.visibility || 'public',
                    subCategoryId: data.subCategoryId ? parseInt(data.subCategoryId) : null,
                    brandId: data.brandId ? parseInt(data.brandId) : null,
                    unitId: data.unitId ? parseInt(data.unitId) : null,
                    description: data.description,
                    taxType: data.taxType,
                    tax: data.tax ? parseFloat(data.tax) : undefined,
                    discountType: null,
                    discountValue: 0,
                    warrantyId: warrantyEnabled && data.warrantyId ? parseInt(data.warrantyId) : undefined,
                    manufacturer: expireEnabled ? data.manufacturer : undefined,
                    manufacturerData: expireEnabled && data.manufacturerData
                        ? new Date(data.manufacturerData).toISOString()
                        : undefined,
                    expireOn: expireEnabled && data.expireOn
                        ? new Date(data.expireOn).toISOString()
                        : undefined,
                    productType: 'variant',
                    images: images.filter(Boolean),
                    quantity: 0,
                    stockStatus: data.stockStatus || 'IN_STOCK',
                    trackQuantity: Boolean(data.trackQuantity),
                    preOrderMessage: data.preOrderMessage || null,
                    price: firstVarSelling,
                    regularPrice: firstVarRegular > 0 ? firstVarRegular : null,
                    insideDhakaDeliveryCharge: data.insideDhakaDeliveryCharge === '' || data.insideDhakaDeliveryCharge == null ? null : parseFloat(data.insideDhakaDeliveryCharge),
                    outsideDhakaDeliveryCharge: data.outsideDhakaDeliveryCharge === '' || data.outsideDhakaDeliveryCharge == null ? null : parseFloat(data.outsideDhakaDeliveryCharge),
                    collectionIds: selectedCollections,
                    variants: variants.map(v => {
                        const varRegular = v.regularPrice ? parseFloat(v.regularPrice) : parseFloat(v.price);
                        const varSelling = parseFloat(v.price);
                        return {
                            id: v.id,
                            sku: v.sku,
                            price: varSelling,
                            regularPrice: varRegular > 0 ? varRegular : null,
                            costPrice: v.costPrice !== undefined && v.costPrice !== '' ? parseFloat(v.costPrice) : undefined,
                            quantity: v.quantity !== undefined && v.quantity !== '' && !isNaN(parseInt(v.quantity)) ? parseInt(v.quantity) : 0,
                            attributes: v.attributes,
                            image: v.image,
                            isDefault: v.isDefault || false
                        };
                    })
                };
            } else if (productType === 'combo') {
                if (!comboItems || comboItems.length === 0) {
                    toast.error("কম্বো প্রোডাক্টের জন্য অন্তত একটি সিঙ্গেল প্রোডাক্ট যোগ করুন");
                    setIsSubmitting(false);
                    return;
                }
                payload = {
                    ...data,
                    subCategoryId: data.subCategoryId ? parseInt(data.subCategoryId) : null,
                    brandId: data.brandId ? parseInt(data.brandId) : null,
                    unitId: data.unitId ? parseInt(data.unitId) : null,
                    warrantyId: warrantyEnabled && data.warrantyId ? parseInt(data.warrantyId) : undefined,
                    price: sellingPrice,
                    regularPrice: regularPrice > 0 ? regularPrice : null,
                    costPrice: data.costPrice !== undefined && data.costPrice !== '' ? parseFloat(data.costPrice) : undefined,
                    quantity: 0,
                    tax: data.tax ? parseFloat(data.tax) : undefined,
                    discountType: discountAmount > 0 ? 'Fixed' : null,
                    discountValue: discountAmount > 0 ? discountAmount : 0,
                    quantityAlert: data.quantityAlert ? parseInt(data.quantityAlert) : undefined,
                    manufacturerData: expireEnabled && data.manufacturerData
                        ? new Date(data.manufacturerData).toISOString()
                        : undefined,
                    expireOn: expireEnabled && data.expireOn
                        ? new Date(data.expireOn).toISOString()
                        : undefined,
                    images: images.filter(Boolean),
                    productType: 'combo',
                    comboItems: comboItems.map((item, idx) => ({
                        productId: parseInt(item.productId || item.id),
                        quantity: Math.max(1, parseInt(item.quantity) || 1),
                        sortOrder: idx
                    })),
                    insideDhakaDeliveryCharge: data.insideDhakaDeliveryCharge === '' || data.insideDhakaDeliveryCharge == null ? null : parseFloat(data.insideDhakaDeliveryCharge),
                    outsideDhakaDeliveryCharge: data.outsideDhakaDeliveryCharge === '' || data.outsideDhakaDeliveryCharge == null ? null : parseFloat(data.outsideDhakaDeliveryCharge),
                    collectionIds: selectedCollections,
                    mainCategory: undefined,
                    category: undefined,
                    sellingPrice: undefined
                };
            } else {
                payload = {
                    ...data,
                    subCategoryId: data.subCategoryId ? parseInt(data.subCategoryId) : null,
                    brandId: data.brandId ? parseInt(data.brandId) : null,
                    unitId: data.unitId ? parseInt(data.unitId) : null,
                    warrantyId: warrantyEnabled && data.warrantyId ? parseInt(data.warrantyId) : undefined,
                    price: sellingPrice,
                    regularPrice: regularPrice > 0 ? regularPrice : null,
                    costPrice: data.costPrice !== undefined && data.costPrice !== '' ? parseFloat(data.costPrice) : undefined,
                    quantity: data.quantity !== undefined && data.quantity !== '' && !isNaN(parseInt(data.quantity)) ? parseInt(data.quantity) : 0,
                    tax: data.tax ? parseFloat(data.tax) : undefined,
                    discountType: discountAmount > 0 ? 'Fixed' : null,
                    discountValue: discountAmount > 0 ? discountAmount : 0,
                    quantityAlert: data.quantityAlert ? parseInt(data.quantityAlert) : undefined,
                    manufacturerData: expireEnabled && data.manufacturerData
                        ? new Date(data.manufacturerData).toISOString()
                        : undefined,
                    expireOn: expireEnabled && data.expireOn
                        ? new Date(data.expireOn).toISOString()
                        : undefined,
                    images: images.filter(Boolean),
                    productType: 'single',
                    insideDhakaDeliveryCharge: data.insideDhakaDeliveryCharge === '' || data.insideDhakaDeliveryCharge == null ? null : parseFloat(data.insideDhakaDeliveryCharge),
                    outsideDhakaDeliveryCharge: data.outsideDhakaDeliveryCharge === '' || data.outsideDhakaDeliveryCharge == null ? null : parseFloat(data.outsideDhakaDeliveryCharge),
                    collectionIds: selectedCollections,
                    mainCategory: undefined,
                    category: undefined,
                    sellingPrice: undefined
                };
            }

            // Append Order Bump configuration
            payload.orderBumpProductId = (enableOrderBump && orderBumpProduct) ? orderBumpProduct.id : null;
            payload.orderBumpTitle = (enableOrderBump && orderBumpProduct) ? orderBumpTitle.trim() : null;
            payload.orderBumpSubtitle = (enableOrderBump && orderBumpProduct) ? orderBumpSubtitle.trim() : null;
            payload.orderBumpDiscount = (enableOrderBump && orderBumpProduct) ? (parseFloat(orderBumpDiscount) || 0) : 0;
            payload.orderBumpPrice = (enableOrderBump && orderBumpProduct && orderBumpPrice) ? parseFloat(orderBumpPrice) : null;

            Object.keys(payload).forEach((key) => {
                if (
                    payload[key] === undefined ||
                    payload[key] === '' ||
                    (Array.isArray(payload[key]) && payload[key].length === 0)
                ) {
                    delete payload[key];
                }
            });

            const response = await apiClient(`/api/product/${product.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (response && typeof response.json === 'function') {
                const json = await response.json().catch(() => null);
                if (response.ok) {
                    toast.success('Product updated successfully!');
                    onSuccess?.();
                    onClose?.();
                } else {
                    const msg = (json && json.message) || 'Failed to update product. Please try again.';
                    toast.error(msg);
                }
            } else {
                toast.success('Product updated successfully!');
                onSuccess?.();
                onClose?.();
            }
        } catch (error) {
            console.error('Error updating product:', error);
            const errMsg = error.message || "";
            if (errMsg.toLowerCase().includes("sku")) {
                setErrorModal({
                    isOpen: true,
                    title: "Duplicate SKU Error",
                    message: "A variant with this SKU already exists in the system or duplicate SKUs are used.\n\nPlease assign a unique and different SKU to each variant.",
                    details: [errMsg]
                });
            } else {
                toast.error(errMsg || 'Failed to update product. Please try again.');
            }
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <>
        <AnimatePresence>
            {isOpen && product && (
                <div key="edit-drawer-container" className="fixed inset-0 z-[70] overflow-hidden">
                    {/* Backdrop Overlay */}
                    <motion.div
                        className="fixed inset-0 bg-black/45 backdrop-blur-xs transition-opacity"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.25 }}
                        onClick={() => onClose?.()}
                    />

                    {/* Sliding Drawer Panel (Half Screen on Desktop) */}
                    <motion.div
                        className="fixed inset-y-0 right-0 w-full md:w-[65vw] lg:w-[55vw] xl:w-[70vw] bg-white shadow-2xl flex flex-col h-full border-l border-gray-200 z-[70] overflow-hidden"
                        initial={{ x: '100%' }}
                        animate={{ x: 0 }}
                        exit={{ x: '100%' }}
                        transition={{ type: 'spring', damping: 30, stiffness: 300 }}
                    >
                        {/* Header (Sticky at top) */}
                        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 bg-white sticky top-0 z-20 shrink-0">
                            <div className="flex items-center gap-3">
                                <div className="p-2 bg-primary/10 text-primary rounded">
                                    <FaProductHunt className="text-xl" />
                                </div>
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h2 className="text-lg font-bold text-gray-900 font-philosopher">Edit Product</h2>
                                        {productType === 'variable' && (
                                            <span className="px-2 py-0.5 bg-purple-100 text-purple-800 text-xs font-medium rounded">
                                                Variant Product
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-xs text-gray-500 line-clamp-1 max-w-md">
                                        {product?.productName || 'Update product information'}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => onClose?.()}
                                className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded transition-colors duration-200 cursor-pointer"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        {/* Form - Scrollable */}
                        <form id="product-edit-form" onSubmit={handleSubmit(onSubmit)} className="flex-1 overflow-y-auto p-6 space-y-6">
                    {/* Product Information */}
                    <div className="bg-white p-6 rounded shadow border border-gray-200">
                        <div className="flex items-center justify-between pb-4 border-b border-gray-200">
                            <h3 className="text-lg font-medium flex items-center gap-2">
                                <span className="text-yellow-500"><FaProductHunt /></span>
                                Product Information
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
                                    className={`w-full p-2 border rounded focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary ${errors.store ? 'border-red-500' : 'border-gray-300'}`}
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
                                    className={`w-full p-2 border rounded focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary ${errors.warehouse ? 'border-red-500' : 'border-gray-300'}`}
                                >
                                    {locationOptions(warehouseList, watch('warehouse')).map((name) => (
                                        <option key={name} value={name}>{name}</option>
                                    ))}
                                </select>
                                <p className="mt-1 text-xs text-gray-400">Add more in Inventory → Warehouses</p>
                                {errors.warehouse && <p className="mt-1 text-sm text-red-500">{errors.warehouse.message}</p>}
                            </div>

                            {/* SKU - Only for single products */}
                            {productType === 'single' && (
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">
                                        SKU <span className="text-red-500">*</span>
                                    </label>
                                    <input
                                        {...register('sku', {
                                            required: 'SKU is required',
                                            minLength: { value: 3, message: 'SKU must be at least 3 characters' }
                                        })}
                                        readOnly
                                        placeholder="Enter product SKU"
                                        className={`w-full p-2 border rounded bg-gray-50 focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary disabled:cursor-not-allowed ${errors.sku ? 'border-red-500' : 'border-gray-300'}`}
                                    />
                                    {errors.sku && <p className="mt-1 text-sm text-red-500">{errors.sku.message}</p>}
                                </div>
                            )}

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
                                    className={`w-full p-2 border rounded focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary ${errors.productName ? 'border-red-500' : 'border-gray-300'}`}
                                />
                                {errors.productName && <p className="mt-1 text-sm text-red-500">{errors.productName.message}</p>}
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
                                    className={`w-full p-2 border rounded focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary ${errors.slug ? 'border-red-500' : 'border-gray-300'}`}
                                    onChange={(e) => {
                                        // Typed or pasted text (even a full product name) becomes a slug
                                        setIsSlugEdited(true);
                                        setValue('slug', toSlug(e.target.value, { typing: true }), { shouldValidate: true });
                                    }}
                                    onBlur={(e) => setValue('slug', toSlug(e.target.value), { shouldValidate: true })}
                                />
                                {errors.slug && <p className="mt-1 text-sm text-red-500">{errors.slug.message}</p>}
                            </div>

                            {/* Selling Type */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                    Selling Type <span className="text-red-500">*</span>
                                </label>
                                <select
                                    {...register('sellingType', { required: 'Selling type is required' })}
                                    className={`w-full p-2 border rounded focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary ${errors.sellingType ? 'border-red-500' : 'border-gray-300'}`}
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
                                    className="w-full p-2 border rounded focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary border-gray-300 bg-white"
                                >
                                    <option value="public">Published</option>
                                    <option value="unpublish">Unpublished</option>
                                </select>
                            </div>

                            {/* Main Category */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                    Main Category
                                </label>
                                {isLoadingCategories ? (
                                    <div className="w-full p-2 border border-gray-300 rounded bg-gray-50 flex items-center justify-center gap-2">
                                        <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
                                        <span className="text-sm text-gray-500">Loading...</span>
                                    </div>
                                ) : (
                                    <select
                                        {...creatable('mainCategory', 'mainCategory')}
                                        className="w-full p-2 border rounded focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary border-gray-300"
                                    >
                                        <option value="">No category</option>
                                        {mainCategories.map((item) => (
                                            <option key={item.id} value={item.id}>{item.name}</option>
                                        ))}
                                        {hasPermission('main_category.create') && <option value={CREATE_OPTION}>{CREATE_LABELS.mainCategory}</option>}
                                    </select>
                                )}
                                {errors.mainCategory && <p className="mt-1 text-sm text-red-500">{errors.mainCategory.message}</p>}
                            </div>

                            {/* Category */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                    Category {watchedMainCategory && <span className="text-red-500">*</span>}
                                </label>
                                {isLoadingCategories ? (
                                    <div className="w-full p-2 border border-gray-300 rounded bg-gray-50 flex items-center justify-center gap-2">
                                        <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
                                        <span className="text-sm text-gray-500">Loading...</span>
                                    </div>
                                ) : (
                                    <select
                                        {...creatable('category', 'category', { id: Number(watchedMainCategory), name: mainCategories.find((m) => String(m.id) === String(watchedMainCategory))?.name })}
                                        className={`w-full p-2 border rounded focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary ${errors.category ? 'border-red-500' : 'border-gray-300'} ${!watchedMainCategory ? 'bg-gray-100 cursor-not-allowed' : ''}`}
                                        disabled={!watchedMainCategory}
                                    >
                                        <option value="">Select Category</option>
                                        {availableCategories.map((item) => (
                                            <option key={item.id} value={item.id}>{item.name}</option>
                                        ))}
                                        {watchedMainCategory && hasPermission('category.create') && <option value={CREATE_OPTION}>{CREATE_LABELS.category}</option>}
                                    </select>
                                )}
                                {errors.category && <p className="mt-1 text-sm text-red-500">{errors.category.message}</p>}
                                {!watchedMainCategory && <p className="text-xs text-gray-500 mt-1">Please select a main category first</p>}
                            </div>

                            {/* Subcategory */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                    Subcategory {watchedMainCategory && <span className="text-red-500">*</span>}
                                </label>
                                {isLoadingCategories ? (
                                    <div className="w-full p-2 border border-gray-300 rounded bg-gray-50 flex items-center justify-center gap-2">
                                        <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
                                        <span className="text-sm text-gray-500">Loading...</span>
                                    </div>
                                ) : (
                                    <select
                                        {...creatable('subCategoryId', 'subCategory', { id: Number(watchedCategory), name: availableCategories.find((c) => String(c.id) === String(watchedCategory))?.name })}
                                        className={`w-full p-2 border rounded focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary ${errors.subCategoryId ? 'border-red-500' : 'border-gray-300'} ${!watchedCategory ? 'bg-gray-100 cursor-not-allowed' : ''}`}
                                        disabled={!watchedCategory}
                                    >
                                        <option value="">Select Sub category</option>
                                        {availableSubCategories.map((item) => (
                                            <option key={item.id} value={item.id}>{item.name}</option>
                                        ))}
                                        {watchedCategory && hasPermission('sub_category.create') && <option value={CREATE_OPTION}>{CREATE_LABELS.subCategory}</option>}
                                    </select>
                                )}
                                {errors.subCategoryId && <p className="mt-1 text-sm text-red-500">{errors.subCategoryId.message}</p>}
                                {!watchedCategory && <p className="text-xs text-gray-500 mt-1">Please select a category first</p>}
                            </div>

                            {/* Brand */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">Brand</label>
                                {isLoadingBrands ? (
                                    <div className="w-full p-2 border border-gray-300 rounded bg-gray-50 flex items-center justify-center gap-2">
                                        <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
                                        <span className="text-sm text-gray-500">Loading...</span>
                                    </div>
                                ) : (
                                    <select
                                        {...creatable('brandId', 'brand')}
                                        className="w-full p-2 border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary"
                                    >
                                        <option value="">Select Brand</option>
                                        {brandData?.map((item) => (
                                            <option key={item.id} value={item.id}>{item.name}</option>
                                        ))}
                                        {hasPermission('brand.create') && <option value={CREATE_OPTION}>{CREATE_LABELS.brand}</option>}
                                    </select>
                                )}
                            </div>

                            {/* Unit */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                    Unit
                                </label>
                                {isLoadingUnits ? (
                                    <div className="w-full p-2 border border-gray-300 rounded bg-gray-50 flex items-center justify-center gap-2">
                                        <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
                                        <span className="text-sm text-gray-500">Loading...</span>
                                    </div>
                                ) : (
                                    <select
                                        {...creatable('unitId', 'unit')}
                                        className="w-full p-2 border rounded focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary border-gray-300"
                                    >
                                        <option value="">Select unit</option>
                                        {unitData?.map((item) => (
                                            <option key={item.id} value={item.id}>{item.name}</option>
                                        ))}
                                        {hasPermission('unit.create') && <option value={CREATE_OPTION}>{CREATE_LABELS.unit}</option>}
                                    </select>
                                )}
                                {errors.unitId && <p className="mt-1 text-sm text-red-500">{errors.unitId.message}</p>}
                            </div>
                        </div>

                        {/* Collections (Multi-select) */}
                        <div className="mt-6 p-4 bg-slate-50 rounded border border-slate-200">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-2.5">
                                <label className="block text-sm font-semibold text-gray-800 flex items-center gap-1.5">
                                    <Sparkles size={16} className="text-amber-500" />
                                    Collections (Optional)
                                </label>
                                <span className="text-xs text-gray-500">Select one or multiple collections (e.g. Eid Collection, Summer Collection)</span>
                            </div>

                            {isLoadingCollections ? (
                                <div className="flex items-center gap-2 text-xs text-gray-500">
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading collections...
                                </div>
                            ) : collectionsData.length === 0 ? (
                                <p className="text-xs text-gray-400 italic">No collections found. You can create collections in the Collections menu.</p>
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

                        <div className="flex items-center gap-6 mt-6 text-base font-exo font-medium flex-wrap">
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="radio"
                                    value="single"
                                    checked={productType === 'single'}
                                    onChange={() => handleProductTypeChange('single')}
                                />
                                Single Product
                            </label>
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="radio"
                                    value="variable"
                                    checked={productType === 'variable'}
                                    onChange={() => handleProductTypeChange('variable')}
                                />
                                Variant Product
                            </label>
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="radio"
                                    value="combo"
                                    checked={productType === 'combo'}
                                    onChange={() => handleProductTypeChange('combo')}
                                />
                                Combo Product
                            </label>
                        </div>

                        <div className="mt-6">
                            {productType === 'single' ? (
                                <SingleProductFields register={register} errors={errors} watch={watch} />
                            ) : productType === 'variable' ? (
                                <VariantProductFields
                                    variants={variants}
                                    setVariants={setVariants}
                                    variantData={variantData}
                                    isLoadingVariants={isLoadingVariants}
                                    register={register}
                                    errors={errors}
                                    watch={watch}
                                />
                            ) : (
                                <ComboProductFields
                                    allProducts={allProducts}
                                    comboItems={comboItems}
                                    setComboItems={setComboItems}
                                    register={register}
                                    errors={errors}
                                    currentProductId={product?.id}
                                />
                            )}
                        </div>
                    </div>

                    {/* Images - Only for single products */}
                    {productType === 'single' && (
                        <div className="bg-white p-6 rounded shadow border border-gray-200">
                            <div className="flex items-center justify-between pb-4 border-b border-gray-200">
                                <h3 className="text-lg font-medium flex items-center gap-2">
                                    <span className="text-yellow-500"><Images /></span>
                                    Images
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
                                        <div key={index} className="border border-gray-300 rounded p-3 text-center">
                                            <div className="flex flex-col items-center justify-center h-32">
                                                {images[index] ? (
                                                    <div className="relative w-full h-full">
                                                        <img src={images[index]} alt={`Product ${index + 1}`} className="w-full h-full object-cover rounded" />
                                                        <button
                                                            type="button"
                                                            onClick={() => handleImageRemove(index)}
                                                            className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full w-5 h-5 flex items-center justify-center text-xs hover:bg-red-600"
                                                        >
                                                            ×
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <>
                                                        <Images size={32} className="text-gray-400 mb-2" />
                                                        <p className="text-sm text-gray-600 mb-1">{index === 0 ? 'Main Image' : `Image ${index + 1}`}</p>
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

                                {errors.images && <p className="mt-2 text-sm text-red-500">{errors.images.message}</p>}

                                <div className="mt-4 p-3 bg-purple-50 rounded border border-purple-200">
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

                    {/* Delivery Charge */}
                    <div className="bg-white p-6 rounded shadow border border-gray-200">
                        <div className="flex items-center justify-between pb-4 border-b border-gray-200">
                            <h3 className="text-lg font-medium flex items-center gap-2">
                                <span className="text-yellow-500"><FaProductHunt /></span>
                                Delivery Charge
                            </h3>
                            <button type="button" className="text-gray-500 hover:text-gray-700">
                                <IoIosArrowDown />
                            </button>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-4">
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                    Inside Dhaka Delivery Charge
                                </label>
                                <input
                                    {...register('insideDhakaDeliveryCharge')}
                                    type="number"
                                    step="0.01"
                                    placeholder="Enter delivery charge for inside Dhaka"
                                    className="w-full p-2 border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary"
                                />
                                <p className="text-xs text-gray-500 mt-1">Delivery charge for orders inside Dhaka city. Leave empty to use the store charge from Settings → Delivery Charge.</p>
                            </div>

                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                    Outside Dhaka Delivery Charge
                                </label>
                                <input
                                    {...register('outsideDhakaDeliveryCharge')}
                                    type="number"
                                    step="0.01"
                                    placeholder="Enter delivery charge for outside Dhaka"
                                    className="w-full p-2 border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary"
                                />
                                <p className="text-xs text-gray-500 mt-1">Delivery charge for orders outside Dhaka city. Leave empty to use the store charge from Settings → Delivery Charge.</p>
                            </div>
                        </div>
                    </div>

                    {/* Custom Field */}
                    <div className="bg-white p-6 rounded shadow border border-gray-200">
                        <div className="flex items-center justify-between pb-4 border-b border-gray-200">
                            <h3 className="text-lg font-medium flex items-center gap-2">
                                <span className="text-yellow-500"><FileDiff /></span>
                                Custom Field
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
                                {isLoadingWarranties ? (
                                    <div className="w-full p-2 border border-gray-300 rounded bg-gray-50 flex items-center justify-center gap-2 mt-2">
                                        <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
                                        <span className="text-sm text-gray-500">Loading...</span>
                                    </div>
                                ) : (
                                    <select
                                        {...register('warrantyId', {
                                            required: warrantyEnabled ? 'Warranty is required' : false
                                        })}
                                        disabled={!warrantyEnabled}
                                        className={`w-full p-2 border rounded focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary mt-2 ${errors.warrantyId ? 'border-red-500' : 'border-gray-300'} ${!warrantyEnabled ? 'bg-gray-100 cursor-not-allowed' : ''}`}
                                    >
                                        <option value="">Select Warranty</option>
                                        {warrantyFilter.map((item) => (
                                            <option key={item.id} value={item.id}>{item.name}</option>
                                        ))}
                                    </select>
                                )}
                                {errors.warrantyId && <p className="text-red-500 text-xs mt-1">{errors.warrantyId.message}</p>}
                            </div>

                            {/* Manufacturer */}
                            <div>
                                <label className="block text-sm font-medium">
                                    Manufacturer {expireEnabled && <span className="text-rose-500">*</span>}
                                </label>
                                <input
                                    {...register('manufacturer', {
                                        required: expireEnabled ? 'Manufacturer is required' : false
                                    })}
                                    type="text"
                                    placeholder="Enter Manufacturer"
                                    disabled={!expireEnabled}
                                    className={`w-full p-2 border rounded focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary mt-2 ${errors.manufacturer ? 'border-red-500' : 'border-gray-300'} ${!expireEnabled ? 'bg-gray-100 cursor-not-allowed' : ''}`}
                                />
                                {errors.manufacturer && <p className="text-red-500 text-xs mt-1">{errors.manufacturer.message}</p>}
                            </div>

                            {/* Manufacturer Date */}
                            <div>
                                <label className="block text-sm font-medium">
                                    Manufacturer Date {expireEnabled && <span className="text-rose-500">*</span>}
                                </label>
                                <input
                                    {...register('manufacturerData', {
                                        required: expireEnabled ? 'Manufacturer date is required' : false
                                    })}
                                    type="date"
                                    disabled={!expireEnabled}
                                    className={`w-full p-2 border rounded focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary mt-2 ${errors.manufacturerData ? 'border-red-500' : 'border-gray-300'} ${!expireEnabled ? 'bg-gray-100 cursor-not-allowed' : ''}`}
                                />
                                {errors.manufacturerData && <p className="text-red-500 text-xs mt-1">{errors.manufacturerData.message}</p>}
                            </div>

                            {/* Expire On */}
                            <div>
                                <label className="block text-sm font-medium">
                                    Expire On {expireEnabled && <span className="text-rose-500">*</span>}
                                </label>
                                <input
                                    {...register('expireOn', {
                                        required: expireEnabled ? 'Expire date is required' : false
                                    })}
                                    type="datetime-local"
                                    disabled={!expireEnabled}
                                    className={`w-full p-2 border rounded focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary mt-2 ${errors.expireOn ? 'border-red-500' : 'border-gray-300'} ${!expireEnabled ? 'bg-gray-100 cursor-not-allowed' : ''}`}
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
                        currentProductId={product?.id}
                    />

                        </form>

                        {/* Sticky Drawer Footer */}
                        <div className="px-6 py-4 border-t border-gray-200 bg-gray-50 flex items-center justify-end gap-3 shrink-0 z-20">
                            <button
                                type="button"
                                onClick={() => onClose?.()}
                                className="px-4 py-2 rounded border border-gray-300 text-gray-700 bg-white hover:bg-gray-100 font-medium text-sm transition cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                form="product-edit-form"
                                disabled={isSubmitting}
                                className={`px-4 py-2 rounded bg-secound text-white hover:bg-secound-hover font-medium text-sm transition flex items-center gap-2 ${isSubmitting ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'}`}
                            >
                                {isSubmitting ? (
                                    <>
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                        <span>Updating...</span>
                                    </>
                                ) : (
                                    'Update Product'
                                )}
                            </button>
                        </div>
                    </motion.div>
                </div>
            )}
        </AnimatePresence>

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

        {/* Duplicate SKU & Error Notification Modal */}
        <ProductErrorModal
            isOpen={errorModal.isOpen}
            onClose={() => setErrorModal(prev => ({ ...prev, isOpen: false }))}
            title={errorModal.title}
            message={errorModal.message}
            details={errorModal.details}
        />
        </>
    );
};

export default ProductEditDrawer;