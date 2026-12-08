"use client";
import { useState, useMemo, useCallback, useEffect } from "react";
import { DEFAULT_PAGE_SIZE } from "@/components/shared/pagination";

/**
 * Client-side pagination for a list already in memory.
 * Rows per page starts at 10 and is changed from the table's rows-per-page dropdown.
 * @param {Array} allRecords - every row
 * (the second argument is ignored: every table starts at 10)
 */
export const usePagination = (allRecords = []) => {
    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize, setPageSizeState] = useState(DEFAULT_PAGE_SIZE);

    const paginationData = useMemo(() => {
        const totalRecords = allRecords.length;
        const totalPages = Math.ceil(totalRecords / pageSize) || 1;
        const validCurrentPage = Math.min(Math.max(1, currentPage), totalPages);

        const indexOfLastRecord = validCurrentPage * pageSize;
        const indexOfFirstRecord = indexOfLastRecord - pageSize;
        const currentRecords = allRecords.slice(indexOfFirstRecord, indexOfLastRecord);

        return {
            totalRecords,
            totalPages,
            currentRecords,
            indexOfFirstRecord: totalRecords > 0 ? indexOfFirstRecord + 1 : 0,
            indexOfLastRecord: Math.min(indexOfLastRecord, totalRecords),
            validCurrentPage,
        };
    }, [allRecords, currentPage, pageSize]);

    // keep the page inside range when the list shrinks
    useEffect(() => {
        if (paginationData.validCurrentPage !== currentPage) setCurrentPage(paginationData.validCurrentPage);
    }, [paginationData.validCurrentPage, currentPage]);

    const handlePageChange = useCallback((page) => {
        setCurrentPage(Math.max(1, Math.min(page, Math.ceil(allRecords.length / pageSize) || 1)));
    }, [allRecords.length, pageSize]);

    const setPageSize = useCallback((size) => {
        setPageSizeState(Math.max(1, Number(size) || DEFAULT_PAGE_SIZE));
        setCurrentPage(1);
    }, []);

    const resetToFirstPage = useCallback(() => setCurrentPage(1), []);

    return {
        ...paginationData,
        currentPage: paginationData.validCurrentPage,
        setCurrentPage: handlePageChange,
        resetToFirstPage,
        pageSize,
        setPageSize,
    };
};
