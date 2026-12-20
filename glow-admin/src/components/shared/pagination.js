"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

export const PAGE_SIZE_OPTIONS = [5, 10, 20, 30, 50, 100, 250, 500, 1000];
export const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 1000;

/** Rows-per-page picker: preset sizes plus a custom number */
export function PageSizeSelect({ value, onChange, className = "" }) {
    const isPreset = PAGE_SIZE_OPTIONS.includes(Number(value));
    const [custom, setCustom] = useState(!isPreset);
    const [draft, setDraft] = useState(String(value || DEFAULT_PAGE_SIZE));

    useEffect(() => {
        setDraft(String(value || DEFAULT_PAGE_SIZE));
        if (!PAGE_SIZE_OPTIONS.includes(Number(value))) setCustom(true);
    }, [value]);

    const applyDraft = () => {
        const n = parseInt(draft, 10);
        if (!Number.isFinite(n) || n < 1) {
            setDraft(String(value || DEFAULT_PAGE_SIZE));
            return;
        }
        const size = Math.min(MAX_PAGE_SIZE, n);
        setDraft(String(size));
        if (size !== Number(value)) onChange(size);
    };

    return (
        <div className={`flex items-center gap-1.5 text-xs text-gray-600 ${className}`}>
            <span className="whitespace-nowrap">Rows per page</span>
            <select
                value={custom ? "custom" : String(value)}
                onChange={(e) => {
                    if (e.target.value === "custom") {
                        setCustom(true);
                        return;
                    }
                    setCustom(false);
                    onChange(Number(e.target.value));
                }}
                className="h-7 pl-1.5 pr-1 border border-gray-300 rounded bg-white text-gray-800 text-xs cursor-pointer focus:outline-none focus:border-primary"
            >
                {PAGE_SIZE_OPTIONS.map((n) => (
                    <option key={n} value={n}>{n}</option>
                ))}
                <option value="custom">Custom</option>
            </select>
            {custom && (
                <input
                    type="number"
                    min="1"
                    max={MAX_PAGE_SIZE}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={applyDraft}
                    onKeyDown={(e) => {
                        if (e.key === "Enter") {
                            e.preventDefault();
                            applyDraft();
                        }
                    }}
                    className="w-16 h-7 px-1.5 border border-gray-300 rounded text-xs text-gray-800 focus:outline-none focus:border-primary"
                    aria-label="Custom rows per page"
                />
            )}
        </div>
    );
}

const Pagination = ({
    currentPage,
    totalPages,
    onPageChange,
    totalRecords,
    indexOfFirstRecord,
    indexOfLastRecord,
    pageSize,
    onPageSizeChange,
    label = "entries",
    className = "",
    placement = "bottom", // "top": rows-per-page + count above the table; "bottom": page buttons
    hideSize = false, // bottom bar when the rows-per-page picker is already shown on top
}) => {
    const withSize = typeof onPageSizeChange === "function";

    if (placement === "top") {
        if (!withSize || !totalRecords) return null;
        return (
            <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 ${className}`}>
                <PageSizeSelect value={pageSize} onChange={onPageSizeChange} />
                <span className="text-xs text-gray-500">
                    Showing {indexOfFirstRecord}–{indexOfLastRecord} of {totalRecords} {label}
                </span>
            </div>
        );
    }

    const showSize = withSize && !hideSize;
    if (showSize ? !totalRecords : totalPages <= 1) return null;

    const handlePageChange = (page) => {
        if (page >= 1 && page <= totalPages) {
            onPageChange(page);
        }
    };

    const getPageNumbers = () => {
        if (totalPages <= 5) {
            return Array.from({ length: totalPages }, (_, i) => i + 1);
        }

        let startPage = Math.max(1, currentPage - 1);
        let endPage = Math.min(totalPages, currentPage + 1);

        if (currentPage <= 2) {
            startPage = 1;
            endPage = 3;
        } else if (currentPage >= totalPages - 1) {
            startPage = totalPages - 2;
            endPage = totalPages;
        }

        const pages = [];
        if (startPage > 1) {
            pages.push(1);
            if (startPage > 2) pages.push("ellipsis-start");
        }
        for (let i = startPage; i <= endPage; i++) {
            pages.push(i);
        }
        if (endPage < totalPages) {
            if (endPage < totalPages - 1) pages.push("ellipsis-end");
            pages.push(totalPages);
        }
        return pages;
    };

    const pageNumbers = getPageNumbers();

    return (
        <div className={`flex flex-col md:flex-row justify-between items-center px-4 py-6 gap-4 ${className}`}>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                {showSize && <PageSizeSelect value={pageSize} onChange={onPageSizeChange} />}
                <p className="text-sm text-gray-600">
                    Showing {indexOfFirstRecord} to {indexOfLastRecord} of {totalRecords} {label}
                </p>
            </div>
            {totalPages > 1 && (
                <div className="flex flex-wrap gap-2 items-center">
                    <button
                        type="button"
                        disabled={currentPage === 1}
                        onClick={() => handlePageChange(currentPage - 1)}
                        className="p-2 bg-white hover:bg-primary-hover border border-gray-200 hover:border-primary-hover rounded-full cursor-pointer disabled:cursor-not-allowed"
                        aria-label="Previous page"
                    >
                        <ChevronLeft size={16} />
                    </button>

                    {pageNumbers.map((page, index) => {
                        if (page === "ellipsis-start" || page === "ellipsis-end") {
                            return (
                                <span key={`ellipsis-${index}`} className="px-2 py-1 text-gray-500">
                                    ...
                                </span>
                            );
                        }
                        return (
                            <button
                                type="button"
                                key={page}
                                onClick={() => handlePageChange(page)}
                                className={`px-3 py-1 rounded-full transition-colors font-medium ${currentPage === page
                                    ? "bg-primary border border-primary text-white"
                                    : "bg-white text-black hover:text-white hover:bg-primary border border-gray-200 hover:border-primary"
                                    }`}
                            >
                                {page}
                            </button>
                        );
                    })}

                    <button
                        type="button"
                        disabled={currentPage === totalPages}
                        onClick={() => handlePageChange(currentPage + 1)}
                        className="p-2 bg-white hover:bg-primary hover:text-white border border-gray-200 hover:border-primary-hover rounded-full cursor-pointer disabled:cursor-not-allowed"
                        aria-label="Next page"
                    >
                        <ChevronRight size={16} />
                    </button>
                </div>
            )}
        </div>
    );
};

/**
 * Pagination for a list paged by the server: give it the page, size and total,
 * it works out the "showing x to y" numbers.
 */
export function ServerPagination({ page, pageSize, total, onPageChange, onPageSizeChange, label, className = "border border-gray-100 px-5 py-3 rounded-lg", placement, hideSize }) {
    const totalRecords = Number(total) || 0;
    const totalPages = Math.max(1, Math.ceil(totalRecords / (pageSize || DEFAULT_PAGE_SIZE)));
    const first = totalRecords ? (page - 1) * pageSize + 1 : 0;
    const last = Math.min(page * pageSize, totalRecords);
    return (
        <Pagination
            currentPage={page}
            totalPages={totalPages}
            onPageChange={onPageChange}
            totalRecords={totalRecords}
            indexOfFirstRecord={first}
            indexOfLastRecord={last}
            pageSize={pageSize}
            onPageSizeChange={onPageSizeChange}
            label={label}
            className={className}
            placement={placement}
            hideSize={hideSize}
        />
    );
}

export default Pagination;
