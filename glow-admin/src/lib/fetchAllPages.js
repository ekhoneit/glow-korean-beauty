import { fetcher } from "@/utils/authHeader";

const API_URL = process.env.NEXT_PUBLIC_API_URL;
const PAGE = 1000;

/**
 * Every row of a server-paged list, for exports: the table shows one page,
 * the download must hold all rows that match the filters.
 * @param {string} path   API path, e.g. "/api/accounting/transactions"
 * @param {object} params the page's filters (page / limit are replaced)
 * @param {(json) => { items: any[], pages: number }} pick where the rows and page count are in the response
 */
export async function fetchAllPages(path, params, pick) {
    const all = [];
    for (let page = 1; page <= 500; page++) {
        const sp = new URLSearchParams();
        Object.entries({ ...params, page, limit: PAGE }).forEach(([k, v]) => {
            if (v !== undefined && v !== null && v !== "" && v !== "all") sp.set(k, v);
        });
        const json = await fetcher(`${API_URL}${path}?${sp.toString()}`);
        const { items = [], pages = 1 } = pick(json) || {};
        all.push(...items);
        if (!items.length || page >= (Number(pages) || 1)) break;
    }
    return all;
}
