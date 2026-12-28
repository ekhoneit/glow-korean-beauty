"use client";

import { Images, Star, X } from "lucide-react";
import CloudinaryImageInput from "@/components/ui/CloudinaryImageInput";

// Most images one product keeps (the product page scrolls the thumbnails when there are many)
export const MAX_PRODUCT_IMAGES = 15;

/**
 * Product images: every uploaded image plus one empty slot to add the next, up to MAX_PRODUCT_IMAGES.
 * The first image is the main image (thumbnail); "Make main" moves another one to the front.
 * forVariant: a variant product, where these are extra gallery images next to each variant's own image.
 */
export default function ProductImagesManager({ images = [], setImages, error, forVariant = false }) {
    const list = images.filter(Boolean);
    const canAdd = list.length < MAX_PRODUCT_IMAGES;

    const add = (url) => setImages(() => [...list, url].slice(0, MAX_PRODUCT_IMAGES));
    const remove = (i) => setImages(() => list.filter((_, k) => k !== i));
    const makeMain = (i) => setImages(() => [list[i], ...list.filter((_, k) => k !== i)]);

    return (
        <div className="bg-white p-6 rounded shadow border border-gray-200">
            <div className="flex items-center justify-between pb-4 border-b border-gray-200">
                <h3 className="text-lg font-medium flex items-center gap-2">
                    <span className="text-yellow-500"><Images /></span> Images
                </h3>
                <span className="text-xs text-gray-500">{list.length} / {MAX_PRODUCT_IMAGES}</span>
            </div>

            <div className="mt-4">
                <label className="block text-sm font-medium text-gray-700 mb-3">
                    {forVariant ? "Product Gallery Images (optional)" : <>Product Images <span className="text-red-500">*</span></>}
                </label>

                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6 gap-4">
                    {list.map((src, index) => (
                        <div key={src + index} className={`border rounded p-2 text-center ${index === 0 ? "border-secound" : "border-stone-300"}`}>
                            <div className="relative h-32">
                                <img src={src} alt={`Product ${index + 1}`} className="w-full h-full object-cover rounded" />
                                <button
                                    type="button"
                                    title="Remove"
                                    onClick={() => remove(index)}
                                    className="absolute -top-2 -right-2 bg-red-500 hover:bg-red-600 text-white rounded-full w-5 h-5 flex items-center justify-center cursor-pointer"
                                >
                                    <X size={12} />
                                </button>
                            </div>
                            <div className="mt-2 h-6 flex items-center justify-center">
                                {index === 0 ? (
                                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-secound">
                                        <Star size={12} className="fill-current" /> Main image
                                    </span>
                                ) : (
                                    <button type="button" onClick={() => makeMain(index)} className="text-xs text-gray-600 hover:text-secound underline underline-offset-2 cursor-pointer">
                                        Make main
                                    </button>
                                )}
                            </div>
                        </div>
                    ))}

                    {canAdd && (
                        <div className="border border-dashed border-stone-300 rounded p-3 text-center">
                            <div className="flex flex-col items-center justify-center h-32">
                                <Images size={28} className="text-gray-400 mb-2" />
                                <p className="text-sm text-gray-600 mb-1">{list.length === 0 && !forVariant ? "Main Image" : "Add image"}</p>
                                {/* key: a fresh input after each upload, so the next file can be picked */}
                                <CloudinaryImageInput key={list.length} label={list.length === 0 && !forVariant ? "Upload" : "Upload (optional)"} onUpload={add} />
                            </div>
                        </div>
                    )}
                </div>

                {error && <p className="mt-2 text-sm text-red-500">{error}</p>}

                <div className="mt-4 p-3 bg-purple-50 rounded border border-purple-200">
                    <p className="text-sm font-semibold text-purple-800 mb-2">Image Upload Guidelines</p>
                    <ul className="text-xs text-purple-700 space-y-1">
                        {forVariant ? (
                            <li>• Each variant keeps its own image above; these extra images show with them on the product page.</li>
                        ) : (
                            <li>• The main image is required and is used as the product thumbnail.</li>
                        )}
                        <li>• <strong>Recommended:</strong> Use <strong>WebP</strong> images for faster page loading.</li>
                        <li>• Supported formats: JPG, PNG, WebP (about 2MB per image).</li>
                        <li>• Up to {MAX_PRODUCT_IMAGES} images. With many images the product page shows up / down buttons beside the thumbnails.</li>
                    </ul>
                </div>
            </div>
        </div>
    );
}
