// Stock Adjustment was merged into Manage Stock (same stock editor, plus filters and export)
import { redirect } from "next/navigation";

export default function StockAdjustmentPage() {
    redirect("/manage-stock");
}
