"use client";

// After a successful order: the order in full, what happens next, and where to get help.
import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Copy, Check, Calendar, MapPin, Phone, Truck, ArrowRight, Loader2, Users, AlertCircle, Home, ChevronRight } from "lucide-react";
import Container from "@/components/Shared/Container";
import OrderItemsSummary from "@/components/Order/OrderItemsSummary";
import { getStoreContact } from "@/lib/storeContact";

const apiUrl = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000").replace(/\/+$/, "");

export default function ThankYouClient() {
  const params = useSearchParams();
  const orderNumber = (params.get("order") || "").trim();
  const [order, setOrder] = useState(null);
  const [mine, setMine] = useState(null); // what the customer typed at checkout, kept on this device
  const [contact, setContact] = useState(null);
  const [state, setState] = useState("loading");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    getStoreContact().then(setContact);
    try {
      const c = JSON.parse(sessionStorage.getItem("last_checkout") || "null");
      if (c && c.orderNumber && String(c.orderNumber).toUpperCase() === orderNumber.toUpperCase()) setMine(c);
    } catch (_) {}
    if (!orderNumber) {
      setState("missing");
      return;
    }
    fetch(`${apiUrl}/api/order/track-status/${encodeURIComponent(orderNumber)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        const o = j?.data || j; // the API sends the order as the body itself
        if (o && o.orderNumber) {
          setOrder(o);
          setState("ok");
        } else setState("missing");
      })
      .catch(() => setState("missing"));
  }, [orderNumber]);

  const copy = () => {
    navigator.clipboard?.writeText(orderNumber);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const trackHref = `/track-order?orderId=${encodeURIComponent(orderNumber)}`;
  const date = order?.orderDate ? new Date(order.orderDate).toLocaleString("en-GB", { day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" }) : "";

  return (
    <Container className="py-3 md:py-6 font-outfit">
      <nav className="flex items-center gap-1.5 text-xs text-gray-400 mb-5 font-medium">
        <Link href="/" className="hover:text-gray-800 flex items-center gap-1.5"><Home className="w-3.5 h-3.5" /> Home</Link>
        <ChevronRight className="w-3 h-3" />
        <span className="text-gray-800">Order Placed</span>
      </nav>

      {state === "loading" && (
        <div className="min-h-[40vh] flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-[#D48B80]" /></div>
      )}

      {state === "missing" && (
        <div className="min-h-[40vh] flex flex-col items-center justify-center text-center gap-3">
          <AlertCircle className="w-10 h-10 text-[#D48B80]" />
          <h1 className="text-xl font-bold text-gray-900">We could not load this order</h1>
          <p className="text-sm text-gray-500 max-w-md">If you just placed an order, it is saved. Track it with your order number or call us.</p>
          <div className="flex gap-3 mt-2">
            <Link href="/track-order" className="px-5 py-2.5 bg-[#D48B80] text-white text-xs font-bold uppercase rounded-lg hover:bg-[#BF756A]">Track order</Link>
            <Link href="/" className="px-5 py-2.5 border border-gray-200 text-gray-800 text-xs font-bold uppercase rounded-lg hover:bg-gray-50">Home</Link>
          </div>
        </div>
      )}

      {state === "ok" && order && (
        <div className="max-w-5xl mx-auto">
          {/* success banner */}
          <div className="text-center mb-8">
            <div className="mx-auto w-16 h-16 rounded-full bg-emerald-50 flex items-center justify-center mb-4">
              <CheckCircle2 className="w-9 h-9 text-emerald-600" />
            </div>
            <h1 className="text-2xl md:text-3xl font-bold text-gray-900">ধন্যবাদ! আপনার অর্ডারটি সম্পন্ন হয়েছে</h1>
            <p className="text-sm md:text-base text-gray-500 mt-2">Thank you for your order. Our team will call you shortly to confirm it.</p>
            <div className="mt-4 inline-flex flex-wrap items-center justify-center gap-3 text-sm">
              <button type="button" onClick={copy} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#D48B80]/10 text-[#BF756A] font-mono font-bold cursor-pointer">
                {order.orderNumber} {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
              {date && <span className="inline-flex items-center gap-1 text-gray-500"><Calendar className="w-3.5 h-3.5" />{date}</span>}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* order */}
            <div className="lg:col-span-7 space-y-6">
              <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6">
                <OrderItemsSummary order={order} />
              </div>

              <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6">
                <p className="text-[10px] font-bold tracking-widest uppercase text-gray-400 mb-3">Delivery details</p>
                <div className="space-y-2 text-sm text-gray-700">
                  <p className="flex items-start gap-2"><MapPin className="w-4 h-4 text-[#D48B80] mt-0.5 shrink-0" />
                    <span>
                      <b className="text-gray-900">{mine?.recipientName || order.shippingInfo?.recipientName}</b>
                      <br />
                      {mine?.address || order.shippingInfo?.area}
                    </span>
                  </p>
                  {(mine?.phoneNumber || order.shippingInfo?.phone) && (
                    <p className="flex items-center gap-2"><Phone className="w-4 h-4 text-[#D48B80] shrink-0" />{mine?.phoneNumber || order.shippingInfo?.phone}</p>
                  )}
                </div>
              </div>
            </div>

            {/* next steps + help */}
            <div className="lg:col-span-5 space-y-6">
              <div className="bg-gray-50 rounded-2xl border border-gray-200 p-5 sm:p-6">
                <p className="text-[10px] font-bold tracking-widest uppercase text-gray-400 mb-3">What happens next</p>
                <ol className="space-y-3 text-sm text-gray-700">
                  <li className="flex gap-2"><span className="w-5 h-5 rounded-full bg-[#D48B80] text-white text-[11px] font-bold flex items-center justify-center shrink-0">1</span>আমাদের টিম ফোন করে অর্ডারটি কনফার্ম করবে।</li>
                  <li className="flex gap-2"><span className="w-5 h-5 rounded-full bg-[#D48B80] text-white text-[11px] font-bold flex items-center justify-center shrink-0">2</span>অর্ডার কুরিয়ারে পাঠানো হবে।</li>
                  <li className="flex gap-2"><span className="w-5 h-5 rounded-full bg-[#D48B80] text-white text-[11px] font-bold flex items-center justify-center shrink-0">3</span>পণ্য হাতে পেয়ে মূল্য পরিশোধ করবেন।</li>
                </ol>
                <Link href={trackHref} className="mt-5 w-full flex items-center justify-center gap-2 py-3 bg-[#D48B80] hover:bg-[#BF756A] text-white text-xs sm:text-sm font-bold rounded-xl uppercase tracking-wider transition-colors">
                  <Truck className="w-4 h-4" /> Track your order
                </Link>
                <Link href="/" className="mt-2.5 w-full flex items-center justify-center gap-2 py-3 bg-white border border-gray-200 text-gray-800 text-xs sm:text-sm font-bold rounded-xl hover:bg-gray-100 uppercase tracking-wider transition-colors">
                  Continue shopping <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>

              {contact && (contact.phone || contact.facebookGroup) && (
                <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6">
                  <p className="text-[10px] font-bold tracking-widest uppercase text-gray-400 mb-2">Need help?</p>
                  <p className="text-sm text-gray-600 mb-4">
                    {contact.facebookGroup ? "প্রোডাক্ট সম্পর্কে তথ্য জানতে এবং নিত্যনতুন আপডেট পেতে আমাদের ফেসবুক গ্রুপে জয়েন করুন।" : "কোনো সমস্যা হলে এই নম্বরে যোগাযোগ করুন।"}
                  </p>
                  {contact.facebookGroup && (
                    <a href={contact.facebookGroup} target="_blank" rel="noopener noreferrer" className="w-full flex items-center justify-center gap-2 py-3 mb-2.5 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-bold transition-colors">
                      <Users className="w-4 h-4" /> Join our Facebook group
                    </a>
                  )}
                  {contact.phone && (
                    <a href={contact.phoneHref} className="w-full flex items-center justify-center gap-2 py-3 rounded-xl border-2 border-emerald-200 bg-emerald-50 text-emerald-800 text-sm font-bold">
                      <Phone className="w-4 h-4" /> {contact.phone}
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </Container>
  );
}
