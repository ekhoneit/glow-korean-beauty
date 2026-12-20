"use client";

// Marketer's page: link each product to the Meta / Google campaigns running for it — their daily spend comes by itself.
import { useState } from "react";
import useSWR from "swr";
import { Megaphone } from "lucide-react";
import CampaignLinks from "@/components/marketing/CampaignLinks";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { usePermission } from "@/context/PermissionProvider";
import { fetcher } from "@/utils/authHeader";
import MarketerResults from "@/components/marketing/MarketerResults";
import { PageHeader, DateRangePicker, initialRange, input, label } from "@/components/inventory/InventoryUI";

const API_URL = process.env.NEXT_PUBLIC_API_URL;

export default function AdSpendPage() {
    const { hasPermission } = usePermission();
    const canEnter = hasPermission(["marketing.ad_spend_create", "marketing.ad_spend_manage"]);
    const canManage = hasPermission("marketing.ad_spend_manage");

    // one filter bar on top drives the linked-campaign cost and the results
    const [range, setRange] = useState(initialRange("yesterday"));
    const [filterProduct, setFilterProduct] = useState("");
    const { data: productData } = useSWR(`${API_URL}/api/marketing/products`, fetcher, { revalidateOnFocus: false });
    const products = productData?.data || [];

    return (
        <ProtectedRoute requiredPermission={["marketing.ad_spend_create", "marketing.ad_spend_manage", "marketing.pnl_view"]}>
            <div className="pb-12 text-gray-800">
                <PageHeader icon={Megaphone} title="Ad Spend" subtitle="Link each product to its Meta / Google campaigns: their daily spend comes by itself." />

                <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 mb-6 grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-4 items-start">
                    <div>
                        <span className={label}>Period</span>
                        <DateRangePicker value={range} onChange={setRange} />
                    </div>
                    <div>
                        <label className={label}>Product</label>
                        <select value={filterProduct} onChange={(e) => setFilterProduct(e.target.value)} className={`${input} cursor-pointer`}>
                            <option value="">All products</option>
                            {products.map((p) => <option key={p.id} value={p.id}>{p.productName}</option>)}
                        </select>
                    </div>
                    <p className="text-[11px] text-gray-400 md:max-w-[220px] md:self-center">Ad cost and results follow this period and product.</p>
                </div>

                <CampaignLinks range={range} products={products} canEnter={canEnter} canManage={canManage} />

                <MarketerResults range={range} productId={filterProduct} />

            </div>
        </ProtectedRoute>
    );
}
