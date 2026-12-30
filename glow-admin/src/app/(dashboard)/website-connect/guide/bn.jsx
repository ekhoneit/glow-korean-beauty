import Link from "next/link";
import { ArrowLeft, BookOpenText } from "lucide-react";

const API_URL = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/+$/, "");

function Section({ id, title, children }) {
  return (
    <section id={id} className="bg-white rounded-lg border border-slate-200 p-5 scroll-mt-20">
      <h2 className="text-[15px] font-bold text-slate-900 mb-3">{title}</h2>
      <div className="space-y-2.5 text-[13px] leading-relaxed text-slate-700">{children}</div>
    </section>
  );
}

const Code = ({ children }) => (
  <pre className="p-3 rounded bg-slate-900 text-slate-100 text-[11.5px] leading-relaxed overflow-x-auto whitespace-pre">{children}</pre>
);
const K = ({ children }) => <code className="px-1 py-px rounded bg-slate-100 text-[12px] text-slate-800">{children}</code>;
const Steps = ({ children }) => <ol className="list-decimal pl-5 space-y-1.5">{children}</ol>;

const TOC = [
  ["what", "১. এটা কী কাজ করে"],
  ["plugin", "★ WordPress প্লাগইন — সবচেয়ে সহজ উপায়"],
  ["woo", "২. WooCommerce key দিয়ে যুক্ত করা (প্লাগইন ছাড়া)"],
  ["webhook", "৩. অর্ডার সাথে সাথে আনা (WooCommerce Webhook)"],
  ["products", "৪. প্রোডাক্ট সিঙ্ক"],
  ["orders", "৫. অর্ডার সিঙ্ক — কোনো অর্ডার মিস হবে না"],
  ["status", "৬. অর্ডারের স্ট্যাটাস ওয়েবসাইটে ফেরত যাওয়া"],
  ["custom", "৭. Next.js / Node / অন্য ওয়েবসাইট (ডেভেলপারের জন্য)"],
  ["fields", "৮. কোন ঘরে কী দিতে হবে — এক নজরে"],
  ["problems", "৯. সমস্যা হলে কী করবেন"],
];

export default function GuideBn({ toggle }) {
  return (
    <div className="pb-16 space-y-4">
      <div>
        <div className="flex items-center justify-between gap-2"><Link href="/website-connect" className="inline-flex items-center gap-1 text-[12px] text-primary font-semibold hover:underline"><ArrowLeft size={13} /> Website Connect</Link>{toggle}</div>
        <div className="flex items-center gap-2 text-primary text-[11px] font-semibold uppercase tracking-wider mt-3 mb-1"><BookOpenText size={13} /> ব্যবহার নির্দেশিকা</div>
        <h1 className="text-xl font-bold text-slate-900 tracking-tight">Website Connect — ম্যানুয়াল</h1>
        <p className="text-[12.5px] text-slate-500 mt-0.5">আপনার আগের ওয়েবসাইট যেমন আছে তেমনই থাকবে। শুধু প্রোডাক্ট, অর্ডার, কুরিয়ার, ফলো-আপ আর হিসাব এই অ্যাডমিন প্যানেল থেকে চলবে।</p>
      </div>

      <nav className="bg-white rounded-lg border border-slate-200 p-4 grid sm:grid-cols-2 gap-1.5">
        {TOC.map(([id, t]) => (
          <a key={id} href={`#${id}`} className="text-[12.5px] text-primary font-semibold hover:underline">{t}</a>
        ))}
      </nav>

      <Section id="what" title="১. এটা কী কাজ করে">
        <ul className="list-disc pl-5 space-y-1.5">
          <li><b>প্রোডাক্ট সিঙ্ক:</b> একটি বাটনে ক্লিক করলে ওয়েবসাইটের সব প্রোডাক্ট — নাম, বিবরণ, দাম, ডিসকাউন্ট দাম, স্টক, ছবি, ক্যাটাগরি আর ভ্যারিয়েন্ট (সাইজ/কালার) — এই অ্যাডমিনে চলে আসবে।</li>
          <li><b>লাইভ অর্ডার:</b> ওয়েবসাইটে কেউ অর্ডার করলে সাথে সাথে এখানে &quot;Online Orders&quot; আর &quot;All Orders&quot; (ফলো-আপ) এ চলে আসবে। Fraud check, অর্ডার ডিস্ট্রিবিউশন, স্টক — সব নিজে থেকে হবে।</li>
          <li><b>মিস হওয়া অর্ডার:</b> কোনো কারণে (ইন্টারনেট, সার্ভার বন্ধ) কোনো অর্ডার না এলে কয়েক মিনিট পর পর নিজে থেকে চেক করে সেটা নিয়ে আসবে। একই অর্ডার কখনো দুইবার আসবে না।</li>
          <li><b>স্ট্যাটাস ফেরত:</b> এখানে অর্ডার Confirmed / Delivered / Cancelled করলে ওয়েবসাইটের অর্ডারও আপডেট হবে।</li>
        </ul>
        <p className="p-2.5 rounded border border-amber-200 bg-amber-50 text-[12px] text-amber-900">ওয়েবসাইট থেকে আসা অর্ডারের দাম ওয়েবসাইটে কাস্টমার যা দিয়েছে তাই থাকে — এখানকার ক্যাম্পেইন বা ডিসকাউন্ট দিয়ে দাম বদলায় না। অর্ডারের নোটে লেখা থাকে কোন ওয়েবসাইটের কত নম্বর অর্ডার। এই নোট শুধু ভেতরের, কুরিয়ারে যায় না।</p>
      </Section>

      <Section id="plugin" title="★ WordPress প্লাগইন — সবচেয়ে সহজ উপায়">
        <p>WordPress সাইট হলে (WooCommerce থাকুক বা না থাকুক) প্লাগইন দিন। কোনো key বা webhook হাতে বানাতে হয় না, আর অর্ডার পাঠাতে না পারলে প্লাগইন ৫ মিনিট পর পর আবার পাঠায় — অর্ডার হারায় না।</p>
        <Steps>
          <li>এখানে <b>ওয়েবসাইট যুক্ত করুন</b> → ধরন <b>WordPress প্লাগইন</b> → নাম আর ওয়েবসাইটের ঠিকানা দিয়ে সেভ।</li>
          <li><a href="/downloads/store-admin-connect.zip" download className="text-primary font-semibold underline">store-admin-connect.zip</a> ডাউনলোড করুন।</li>
          <li>WordPress → <b>Plugins → Add New → Upload Plugin</b> → zip বেছে Install → <b>Activate</b>।</li>
          <li>WordPress → <b>Settings → Store Admin Connect</b>:
            <ul className="list-disc pl-5 mt-1 space-y-1">
              <li><b>ওয়েবসাইট কোন ধরনের?</b> — WooCommerce থাকলে <b>WooCommerce</b>, না থাকলে <b>শুধু WordPress</b>।</li>
              <li><b>Admin API URL</b> আর <b>API key</b> — এখানে connection এর <b>Key ও সেটআপ লিংক</b> থেকে কপি করুন।</li>
            </ul>
          </li>
          <li><b>সেভ করুন ও যুক্ত করুন</b> চাপুন। সবুজ &quot;যুক্ত&quot; দেখালে কাজ শেষ।</li>
        </Steps>
        <p className="pt-1"><b>WooCommerce মোডে</b></p>
        <ul className="list-disc pl-5 space-y-1 text-[12.5px]">
          <li>প্লাগইনের <b>সব প্রোডাক্ট এখনই পাঠান</b> বাটন একবার চাপুন — অথবা এখানকার <b>Product sync</b>। দুটোই একই কাজ করে।</li>
          <li>এরপর অর্ডার হলে সাথে সাথে আসে, প্রোডাক্ট বানালে/বদলালে নিজে থেকে আসে। এখানে স্ট্যাটাস বদলালে WooCommerce অর্ডারও বদলায়।</li>
        </ul>
        <p className="pt-1"><b>শুধু WordPress মোডে</b> (WooCommerce নেই) — প্রোডাক্ট আর দাম এই অ্যাডমিন থেকে আসে। অর্ডার নেওয়ার দুই উপায়:</p>
        <ul className="list-disc pl-5 space-y-1 text-[12.5px]">
          <li><b>প্লাগইনের অর্ডার ফর্ম:</b> যেকোনো পেজে <K>[store_admin_order_form]</K> লিখুন — অ্যাডমিনের সব প্রোডাক্ট ড্রপডাউনে আসবে, দাম আর ডেলিভারি চার্জসহ মোট দেখাবে। একটি প্রোডাক্টের ল্যান্ডিং পেজে <K>[store_admin_order_form sku=&quot;SKU&quot;]</K>।</li>
          <li><b>আপনার আগের ফর্ম:</b> Contact Form 7, Elementor Pro, WPForms বা Fluent Forms বেছে নিন, তারপর কোন ঘরে নাম, মোবাইল, ঠিকানা, প্রোডাক্ট আছে তার নাম মিলিয়ে দিন (প্রতিটা ঘরের নিচে বাংলায় লেখা আছে)। প্রোডাক্টের ঘরে অ্যাডমিনের প্রোডাক্টের <b>SKU বা হুবহু নাম</b> থাকতে হবে।</li>
          <li>ঢাকার ভিতরে / বাইরে ডেলিভারি চার্জ প্লাগইনের সেটিংসে দিন।</li>
        </ul>
        <p className="text-[12px] text-slate-500">প্লাগইনের নিচে &quot;শেষ পাঠানো অর্ডার&quot; তালিকায় প্রতিটা অর্ডার অ্যাডমিনে গেছে কিনা, এখানকার অর্ডার নম্বর আর এখনকার স্ট্যাটাস দেখা যায়।</p>
      </Section>

      <Section id="woo" title="২. WooCommerce key দিয়ে যুক্ত করা (প্লাগইন ছাড়া)">
        <p><b>ধাপ ১ — WordPress এ key বানানো</b></p>
        <Steps>
          <li>WordPress অ্যাডমিনে লগইন করুন।</li>
          <li><b>WooCommerce → Settings → Advanced → REST API</b> এ যান, <b>Add key</b> চাপুন।</li>
          <li>Description এ যেকোনো নাম দিন (যেমন: Admin Panel), User এ নিজের অ্যাডমিন ইউজার, <b>Permissions: Read/Write</b> দিন।</li>
          <li><b>Generate API key</b> চাপুন। দুটি key দেখাবে: <K>ck_…</K> (Consumer key) আর <K>cs_…</K> (Consumer secret)। এখনই কপি করে রাখুন — পরে আর দেখাবে না।</li>
        </Steps>
        <p className="pt-1"><b>ধাপ ২ — এখানে যুক্ত করা</b></p>
        <Steps>
          <li>বাম মেনু থেকে <b>Website Connect</b> → <b>ওয়েবসাইট যুক্ত করুন</b>।</li>
          <li>নাম দিন, ধরন <b>WooCommerce (key দিয়ে)</b> বেছে নিন, ওয়েবসাইটের ঠিকানা দিন (যেমন <K>https://www.example.com</K>)।</li>
          <li>Consumer key আর Consumer secret বসিয়ে <b>Save</b> করুন।</li>
          <li><b>Test connection</b> চাপুন। সবুজ মেসেজে ওয়েবসাইটের প্রোডাক্ট আর অর্ডারের সংখ্যা দেখালে ঠিক আছে।</li>
        </Steps>
        <p className="text-[12px] text-slate-500">ওয়েবসাইট অবশ্যই https (SSL) হতে হবে। WordPress এ <b>Settings → Permalinks</b> &quot;Plain&quot; থাকলে REST API কাজ করে না — &quot;Post name&quot; করে দিন।</p>
      </Section>

      <Section id="webhook" title="৩. অর্ডার সাথে সাথে আনা (WooCommerce Webhook)">
        <p>Webhook দিলে অর্ডার হওয়ার সাথে সাথে চলে আসে। না দিলেও অর্ডার আসবে, তবে &quot;Missed order check&quot; এর সময় পর পর (যেমন ১০ মিনিট)।</p>
        <Steps>
          <li>এখানে connection এর নিচে <b>Key ও সেটআপ লিংক</b> খুলুন। <b>Webhook delivery URL</b> আর <b>Webhook secret</b> কপি করুন।</li>
          <li>WordPress এ <b>WooCommerce → Settings → Advanced → Webhooks → Add webhook</b>।</li>
          <li>Name: যেকোনো, Status: <b>Active</b>, Topic: <b>Order created</b>।</li>
          <li>Delivery URL এ কপি করা URL, Secret এ কপি করা secret বসান। API version: WP REST API Integration v3। <b>Save webhook</b>।</li>
          <li>আরেকটা webhook একইভাবে বানান, Topic: <b>Order updated</b> (অনলাইন পেমেন্ট পরে সম্পন্ন হলে যেন অর্ডার আসে)।</li>
          <li>চাইলে <b>Product created</b> আর <b>Product updated</b> webhook ও দিন — তাহলে ওয়েবসাইটে নতুন প্রোডাক্ট দিলে বা দাম বদলালে এখানেও সাথে সাথে বদলাবে।</li>
        </Steps>
      </Section>

      <Section id="products" title="৪. প্রোডাক্ট সিঙ্ক">
        <Steps>
          <li>Connection এর <b>Product sync</b> বাটনে চাপুন। কাজ পেছনে চলে — পেজে কতটা হলো দেখাবে, পেজ বন্ধ করলেও চলবে।</li>
          <li>শেষ হলে <b>All Products</b> এ সব প্রোডাক্ট পাবেন। ক্যাটাগরি না থাকলে ওয়েবসাইটের নামেই Main Category → Category → Sub Category তৈরি হয়।</li>
          <li>আবার সিঙ্ক করলে নতুন কপি হয় না — আগেরটাই আপডেট হয় (নাম, দাম, বিবরণ, স্টক, নতুন ছবি)।</li>
        </Steps>
        <ul className="list-disc pl-5 space-y-1 text-[12.5px]">
          <li>এখানে আগে থেকে একই <b>SKU</b> এর প্রোডাক্ট থাকলে নতুন বানায় না, সেটার সাথেই যুক্ত করে।</li>
          <li>ওয়েবসাইটে যে প্রোডাক্ট Draft, এখানে সেটা লুকানো (hidden) অবস্থায় আসে।</li>
          <li><b>স্টকও সিঙ্ক করবে</b> বন্ধ রাখলে প্রথমবার স্টক আসে, পরে আর বদলায় না — তখন স্টক এখান থেকেই চালান।</li>
          <li><b>ছবি কপি</b> চালু থাকলে ছবি এই অ্যাডমিনের Cloudinary তে হালকা কিন্তু পরিষ্কার WebP (২০০ KB এর কম) হয়ে কপি হয়; পুরোনো সাইট বন্ধ হলেও ছবি থাকে।</li>
          <li>এখানে হাতে বদলানো Sub Category, ছবি (ওয়েবসাইটের ছবি না বদলালে) আর প্রোডাক্ট চালু/বন্ধ অবস্থা সিঙ্কে নষ্ট হয় না।</li>
        </ul>
      </Section>

      <Section id="orders" title="৫. অর্ডার সিঙ্ক — কোনো অর্ডার মিস হবে না">
        <ul className="list-disc pl-5 space-y-1.5">
          <li><b>নিজে থেকে:</b> &quot;Missed order check&quot; এ যত মিনিট দেবেন, তত মিনিট পর পর ওয়েবসাইট দেখে না-আসা অর্ডার নিয়ে আসে।</li>
          <li><b>হাতে:</b> <b>Order sync</b> চাপুন। পুরোনো কোনো সময় থেকে আনতে চাইলে নিচে তারিখ বেছে নিয়ে চাপুন।</li>
          <li>যে অর্ডার আগে এসেছে তা আবার আসে না। কোনো অর্ডার আসতে ব্যর্থ হলে পরের বার আবার চেষ্টা হয়, কারণ <b>সিঙ্ক হিস্টোরি</b> তে লেখা থাকে।</li>
          <li>WooCommerce এর এই অর্ডারগুলো আনা হয় না: <b>Pending payment</b> (টাকা দেয়নি), Failed, Cancelled, Refunded, Draft। Pending payment পরে Processing হলে তখন চলে আসে।</li>
          <li>কাস্টমার মোবাইল নম্বর দিয়ে চেনা হয় — একই নম্বর আগে থাকলে সেই কাস্টমারের অধীনে নতুন ঠিকানাসহ অর্ডার বসে।</li>
          <li>অর্ডারে এমন প্রোডাক্ট থাকলে যেটা এখনো সিঙ্ক হয়নি, সেটা লুকানো প্রোডাক্ট হিসেবে তৈরি হয় যেন অর্ডার না হারায়। পরে প্রোডাক্ট সিঙ্ক করলে ঠিক হয়ে যায়।</li>
        </ul>
      </Section>

      <Section id="status" title="৬. অর্ডারের স্ট্যাটাস ওয়েবসাইটে ফেরত যাওয়া">
        <p>প্রতি মিনিটে বদলানো স্ট্যাটাস ওয়েবসাইটে পাঠানো হয় (<b>অর্ডারের স্ট্যাটাস ওয়েবসাইটে ফেরত পাঠাবে</b> চালু থাকলে)।</p>
        <table className="w-full text-[12.5px] border border-slate-200">
          <thead className="bg-slate-50"><tr><th className="text-left p-2 border-b">এখানে</th><th className="text-left p-2 border-b">WooCommerce এ</th></tr></thead>
          <tbody>
            {[["Confirmed", "Processing"], ["Hold", "On hold"], ["Delivered", "Completed"], ["Cancelled", "Cancelled"], ["Returned", "Cancelled"]].map(([a, b]) => (
              <tr key={a}><td className="p-2 border-b">{a}</td><td className="p-2 border-b">{b}</td></tr>
            ))}
          </tbody>
        </table>
        <p className="text-[12px] text-slate-500">কুরিয়ারের ট্র্যাকিং নম্বর থাকলে WooCommerce অর্ডারের প্রাইভেট নোটে লেখা হয়। অন্য স্ট্যাটাস (Packaging, In courier ইত্যাদি) পাঠানো হয় না।</p>
      </Section>

      <Section id="custom" title="৭. Next.js / Node / অন্য ওয়েবসাইট (ডেভেলপারের জন্য)">
        <p>এই অংশটা ওয়েবসাইটের ডেভেলপারকে পাঠান। দুই ভাবে যুক্ত করা যায় — দুটো একসাথে ব্যবহার করাই সবচেয়ে ভালো।</p>

        <p className="pt-1"><b>ক) অর্ডার হলে ওয়েবসাইট নিজে পাঠাবে (লাইভ)</b> — শুধু সার্ভার থেকে, ব্রাউজার থেকে নয়।</p>
        <Code>{`POST ${API_URL}/api/v1/orders
x-api-key: <Website Connect এর API key>
Content-Type: application/json

{
  "id": "1045",                 // আপনার সাইটের অর্ডার id (একই id দুইবার পাঠালে নতুন অর্ডার হয় না)
  "number": "1045",
  "createdAt": "2026-12-30T10:20:00Z",
  "status": "processing",
  "customer": { "name": "Rahim", "phone": "01711XXXXXX", "email": "" },
  "address": { "address": "House 5, Road 2", "city": "Mirpur", "district": "Dhaka" },
  "items": [
    { "productId": "p-77", "variantId": "", "sku": "SERUM-30", "name": "Serum 30ml", "quantity": 2, "price": 1200 }
  ],
  "shippingCost": 80,
  "discount": 100,
  "total": 2380,
  "paymentMethod": "cod",       // cod অথবা online
  "paid": false,
  "note": "সন্ধ্যায় কল দিন"
}`}</Code>
        <p className="text-[12px]">উত্তর: <K>201</K> নতুন অর্ডার, <K>200</K> + <K>duplicate: true</K> আগেই এসেছে। <K>orderNumber</K> হলো এখানকার অর্ডার নম্বর। ভুল হলে <K>400/422</K> সাথে কারণ।</p>
        <Code>{`GET ${API_URL}/api/v1/orders/1045      → status, courier, trackingCode, due
GET ${API_URL}/api/v1/ping             → key ঠিক আছে কিনা`}</Code>

        <p className="pt-1"><b>খ) প্রোডাক্ট পাঠানো</b> (একবারে সর্বোচ্চ ২০০টি; একই id আবার পাঠালে আপডেট হয়)</p>
        <Code>{`POST ${API_URL}/api/v1/products
x-api-key: <API key>

{ "products": [
  { "id": "p-77", "name": "Serum", "sku": "SERUM", "description": "...",
    "regularPrice": 1500, "salePrice": 1200, "stock": 20, "published": true,
    "images": ["https://.../1.jpg"], "categoryPath": ["Skin Care", "Serum"],
    "variants": [ { "id": "v-1", "sku": "SERUM-30", "regularPrice": 1500, "salePrice": 1200,
                    "stock": 8, "attributes": { "Size": "30ml" } } ] }
] }`}</Code>

        <p className="pt-1"><b>গ) আমরা টেনে আনব (মিস হওয়া অর্ডার আর প্রোডাক্ট সিঙ্কের জন্য)</b> — দুটি GET লিংক বানান আর Website Connect এ বসান:</p>
        <ul className="list-disc pl-5 space-y-1 text-[12.5px]">
          <li><b>Products URL</b>: <K>?page=1&amp;limit=100</K> নেবে, উপরের মতো প্রোডাক্টের array দেবে (অথবা <K>{`{ "data": [...] }`}</K>)। শেষ পাতায় ১০০ এর কম দিলে থামে।</li>
          <li><b>Orders URL</b>: <K>?since=ISO-তারিখ&amp;page=1&amp;limit=100</K> নেবে, সেই সময়ের পরের অর্ডারগুলো উপরের অর্ডারের মতো array তে দেবে।</li>
          <li>লিংক পাসওয়ার্ড চাইলে <b>Auth header</b> ঘরে দিন, যেমন <K>Authorization: Bearer abc123</K>।</li>
        </ul>

        <p className="pt-1"><b>ঘ) স্ট্যাটাস জানানো</b> — <b>Status update URL</b> দিলে স্ট্যাটাস বদলালে আমরা POST করব:</p>
        <Code>{`POST <Status update URL>
X-Signature: hex( HMAC-SHA256(body, Webhook secret) )

{ "event": "order.status_changed", "externalId": "1045", "orderNumber": "ORD-202612-000010",
  "status": "Delivered", "previousStatus": "Confirmed", "courier": "STEADFAST",
  "trackingCode": "ABC123", "at": "2026-12-31T08:00:00Z" }

// Node.js এ যাচাই:
const ok = crypto.createHmac('sha256', SECRET).update(rawBody).digest('hex') === req.headers['x-signature'];`}</Code>
        <p className="text-[12px] text-slate-500">স্ট্যাটাসের নাম: Pending, Confirmed, Hold, Processing, ReadyToShip, InCourier, Shipped, Delivered, Cancelled, Returned। আপনার সার্ভার ২০ সেকেন্ডের মধ্যে 2xx না দিলে পরের মিনিটে আবার পাঠানো হয়।</p>
      </Section>

      <Section id="fields" title="৮. কোন ঘরে কী দিতে হবে — এক নজরে">
        <table className="w-full text-[12.5px] border border-slate-200">
          <thead className="bg-slate-50"><tr><th className="text-left p-2 border-b w-48">ঘর</th><th className="text-left p-2 border-b">কী দেবেন / কী কাজ</th></tr></thead>
          <tbody>
            {[
              ["Connection এর নাম", "নিজের বোঝার জন্য নাম। অর্ডারের নোটে দেখায়।"],
              ["ওয়েবসাইট কোন ধরনের", "WooCommerce অথবা Next.js / Node / অন্য। পরে বদলানো যায় না — দরকার হলে নতুন connection বানান।"],
              ["Website URL", "ওয়েবসাইটের মূল ঠিকানা, https সহ।"],
              ["Consumer key / secret", "শুধু WooCommerce — REST API থেকে পাওয়া ck_ আর cs_ key। খালি রাখলে আগের সেভ করা key থাকে।"],
              ["Products URL / Orders URL", "শুধু অন্য সাইট — যেখান থেকে প্রোডাক্ট / অর্ডার JSON আকারে পাওয়া যায়।"],
              ["Auth header", "ওই URL গুলো পাসওয়ার্ড চাইলে।"],
              ["Status update URL", "স্ট্যাটাস বদলালে আমরা যেখানে জানাব।"],
              ["Missed order check", "কত মিনিট পর পর না-আসা অর্ডার খুঁজবে। ০ = বন্ধ।"],
              ["স্টকও সিঙ্ক করবে", "সিঙ্কে স্টকের সংখ্যা বদলাবে কিনা।"],
              ["প্রোডাক্টের ছবি এখানে কপি করবে", "ছবি এই অ্যাডমিনের সার্ভারে কপি হবে কিনা।"],
              ["স্ট্যাটাস ফেরত পাঠাবে", "এখানকার স্ট্যাটাস ওয়েবসাইটে যাবে কিনা।"],
              ["Connection চালু", "বন্ধ করলে কিছু আসবে-যাবে না, তবে ডাটা থাকবে।"],
              ["API key", "ওয়েবসাইট নিজে অর্ডার / প্রোডাক্ট পাঠালে লাগে। গোপন রাখুন। ফাঁস হলে নতুন বানান (পুরোনোটা সাথে সাথে বন্ধ)।"],
              ["Webhook secret", "WooCommerce webhook এর Secret / আমাদের স্ট্যাটাস মেসেজের সই যাচাই।"],
            ].map(([a, b]) => (
              <tr key={a} className="align-top"><td className="p-2 border-b font-semibold">{a}</td><td className="p-2 border-b">{b}</td></tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section id="problems" title="৯. সমস্যা হলে কী করবেন">
        <ul className="list-disc pl-5 space-y-1.5">
          <li><b>401 / 403 (key refused):</b> Consumer key/secret ভুল বা Read/Write দেওয়া হয়নি। নতুন key বানিয়ে আবার বসান।</li>
          <li><b>404:</b> Website URL ভুল, অথবা WordPress Permalinks &quot;Plain&quot;। &quot;Post name&quot; করুন।</li>
          <li><b>অর্ডার আসছে না:</b> Connection চালু আছে কিনা, Webhook Active কিনা দেখুন। <b>Order sync</b> চাপুন, তারপর <b>সিঙ্ক হিস্টোরি</b> তে কারণ দেখুন।</li>
          <li><b>&quot;no valid mobile number&quot;:</b> ওয়েবসাইটের চেকআউটে মোবাইল নম্বর বাধ্যতামূলক করুন।</li>
          <li><b>ছবি আসছে না:</b> ওয়েবসাইটের ছবি পাবলিক লিংক কিনা দেখুন। কপি ব্যর্থ হলে ওয়েবসাইটের লিংকই রাখা হয়।</li>
          <li>Connection মুছে ফেললে আগের আসা প্রোডাক্ট আর অর্ডার মুছে যায় না।</li>
        </ul>
      </Section>
    </div>
  );
}
