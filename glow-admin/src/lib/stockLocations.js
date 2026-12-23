// Stores and warehouses that hold stock (Inventory -> Stores / Warehouses).
// "Online" is the built-in default location and is always the first item of each list.
import useSWR from "swr";
import { fetcher } from "@/utils/authHeader";

const API_URL = process.env.NEXT_PUBLIC_API_URL;
const EMPTY = [];
export const DEFAULT_LOCATION = "Online";

export const LOCATION_TYPES = {
    STORE: { key: "store", label: "Store", plural: "Stores", href: "/store" },
    WAREHOUSE: { key: "warehouse", label: "Warehouse", plural: "Warehouses", href: "/warehouse" },
};

// type: "STORE" | "WAREHOUSE"; withStock adds products / units held at each location
export const useStockLocations = (type, { withStock = false } = {}) => {
    const qs = new URLSearchParams({ type, ...(withStock ? { withStock: "1" } : {}) });
    const { data, isLoading, mutate, error } = useSWR(`${API_URL}/api/stock-locations?${qs}`, fetcher, { revalidateOnFocus: true });
    const list = Array.isArray(data) ? data : EMPTY;
    return { locations: list, isLoading: isLoading && !data, mutate, error };
};

// Names to offer in a product form: Online, every active location, and the product's current value
// (so an old or inactive name is never silently replaced on save)
export const locationOptions = (locations, current) => {
    const names = [DEFAULT_LOCATION, ...locations.filter((l) => !l.isDefault && l.isActive && !l.unlisted).map((l) => l.name)];
    const cur = String(current || "").trim();
    if (cur && !names.some((n) => n.toLowerCase() === cur.toLowerCase())) names.push(cur);
    return names;
};
