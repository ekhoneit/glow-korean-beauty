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
  ["what", "1. What it does"],
  ["plugin", "★ WordPress plugin — the easiest way"],
  ["woo", "2. Connect WooCommerce with keys (no plugin)"],
  ["webhook", "3. Instant orders (WooCommerce webhook)"],
  ["products", "4. Product sync"],
  ["orders", "5. Order sync — no order is missed"],
  ["status", "6. Order status back to the website"],
  ["custom", "7. Next.js / Node / other website (for the developer)"],
  ["fields", "8. What goes in each field"],
  ["problems", "9. If something goes wrong"],
];

export default function GuideEn({ toggle }) {
  return (
    <div className="pb-16 space-y-4">
      <div>
        <div className="flex items-center justify-between gap-2">
          <Link href="/website-connect" className="inline-flex items-center gap-1 text-[12px] text-primary font-semibold hover:underline"><ArrowLeft size={13} /> Website Connect</Link>
          {toggle}
        </div>
        <div className="flex items-center gap-2 text-primary text-[11px] font-semibold uppercase tracking-wider mt-3 mb-1"><BookOpenText size={13} /> User guide</div>
        <h1 className="text-xl font-bold text-slate-900 tracking-tight">Website Connect — Manual</h1>
        <p className="text-[12.5px] text-slate-500 mt-0.5">Your existing website stays as it is. Products, orders, courier, follow-up and accounts run from this admin panel.</p>
      </div>

      <nav className="bg-white rounded-lg border border-slate-200 p-4 grid sm:grid-cols-2 gap-1.5">
        {TOC.map(([id, t]) => (
          <a key={id} href={`#${id}`} className="text-[12.5px] text-primary font-semibold hover:underline">{t}</a>
        ))}
      </nav>

      <Section id="what" title="1. What it does">
        <ul className="list-disc pl-5 space-y-1.5">
          <li><b>Product sync:</b> one click brings every product of the website — name, description, price, sale price, stock, pictures, categories and variants (size / colour) — into this admin.</li>
          <li><b>Live orders:</b> an order on the website arrives instantly in &quot;Online Orders&quot; and &quot;All Orders&quot; (follow-up). Fraud check, order distribution and stock all work as usual.</li>
          <li><b>Missed orders:</b> if an order does not come in for any reason (internet, server down), it is picked up automatically every few minutes. The same order never comes twice.</li>
          <li><b>Status back:</b> marking an order Confirmed / Delivered / Cancelled here also updates the website&apos;s order.</li>
        </ul>
        <p className="p-2.5 rounded border border-amber-200 bg-amber-50 text-[12px] text-amber-900">An order from the website keeps the price the customer paid there — this admin&apos;s campaigns or discounts do not change it. The order note says which website and which order number it came from. That note is internal and never goes to the courier.</p>
      </Section>

      <Section id="plugin" title="★ WordPress plugin — the easiest way">
        <p>For a WordPress site (with or without WooCommerce), use the plugin. No keys or webhooks to make by hand, and if an order can&apos;t be sent the plugin tries again every 5 minutes — no order is lost.</p>
        <Steps>
          <li>Here: <b>Connect website</b> → type <b>WordPress plugin</b> → enter a name and the website address and save.</li>
          <li>Download <a href="/downloads/store-admin-connect.zip" download className="text-primary font-semibold underline">store-admin-connect.zip</a>.</li>
          <li>WordPress → <b>Plugins → Add New → Upload Plugin</b> → choose the zip → Install → <b>Activate</b>.</li>
          <li>WordPress → <b>Settings → Store Admin Connect</b>:
            <ul className="list-disc pl-5 mt-1 space-y-1">
              <li><b>What kind of website?</b> — <b>WooCommerce</b> if the site has WooCommerce, otherwise <b>WordPress only</b>.</li>
              <li><b>Admin API URL</b> and <b>API key</b> — copy them from this connection&apos;s <b>Keys &amp; setup links</b>.</li>
            </ul>
          </li>
          <li>Click <b>Save and connect</b>. A green &quot;connected&quot; tag means you are done.</li>
        </Steps>
        <p className="pt-1"><b>WooCommerce mode</b></p>
        <ul className="list-disc pl-5 space-y-1 text-[12.5px]">
          <li>Click the plugin&apos;s <b>Send all products now</b> once — or <b>Product sync</b> here. Both do the same.</li>
          <li>After that, orders arrive instantly and new / changed products come by themselves. Changing a status here changes the WooCommerce order too.</li>
        </ul>
        <p className="pt-1"><b>WordPress only mode</b> (no WooCommerce) — products and prices come from this admin. Two ways to take orders:</p>
        <ul className="list-disc pl-5 space-y-1 text-[12.5px]">
          <li><b>The plugin&apos;s order form:</b> put <K>[store_admin_order_form]</K> on any page — all products of this admin appear in a dropdown with the total including delivery. For one product&apos;s landing page: <K>[store_admin_order_form sku=&quot;SKU&quot;]</K>.</li>
          <li><b>Your existing form:</b> choose Contact Form 7, Elementor Pro, WPForms or Fluent Forms, then type which field holds the name, mobile, address and product (each field has a help line). The product field must hold this admin&apos;s product <b>SKU or exact name</b>.</li>
          <li>Set the inside / outside Dhaka delivery charge in the plugin settings.</li>
        </ul>
        <p className="text-[12px] text-slate-500">The plugin&apos;s &quot;Last sent orders&quot; list shows whether each order reached the admin, its order number here and its current status.</p>
      </Section>

      <Section id="woo" title="2. Connect WooCommerce with keys (no plugin)">
        <p><b>Step 1 — make keys in WordPress</b></p>
        <Steps>
          <li>Log in to the WordPress admin.</li>
          <li>Go to <b>WooCommerce → Settings → Advanced → REST API</b> and click <b>Add key</b>.</li>
          <li>Description: any name (e.g. Admin Panel); User: your admin user; <b>Permissions: Read/Write</b>.</li>
          <li>Click <b>Generate API key</b>. Two keys appear: <K>ck_…</K> (Consumer key) and <K>cs_…</K> (Consumer secret). Copy them now — they are not shown again.</li>
        </Steps>
        <p className="pt-1"><b>Step 2 — connect here</b></p>
        <Steps>
          <li>Left menu → <b>Website Connect</b> → <b>Connect website</b>.</li>
          <li>Enter a name, choose <b>WooCommerce (with keys)</b> and the website address (e.g. <K>https://www.example.com</K>).</li>
          <li>Paste the Consumer key and Consumer secret and <b>Save</b>.</li>
          <li>Click <b>Test connection</b>. A green message with the site&apos;s product and order counts means it works.</li>
        </Steps>
        <p className="text-[12px] text-slate-500">The website must use https (SSL). If WordPress <b>Settings → Permalinks</b> is &quot;Plain&quot;, the REST API does not work — switch it to &quot;Post name&quot;.</p>
      </Section>

      <Section id="webhook" title="3. Instant orders (WooCommerce webhook)">
        <p>With a webhook, orders arrive the moment they are placed. Without it they still arrive, after the &quot;Missed order check&quot; interval (e.g. 10 minutes).</p>
        <Steps>
          <li>Open <b>Keys &amp; setup links</b> under the connection here. Copy the <b>Webhook delivery URL</b> and the <b>Webhook secret</b>.</li>
          <li>WordPress → <b>WooCommerce → Settings → Advanced → Webhooks → Add webhook</b>.</li>
          <li>Name: anything; Status: <b>Active</b>; Topic: <b>Order created</b>.</li>
          <li>Delivery URL: the copied URL; Secret: the copied secret; API version: WP REST API Integration v3. <b>Save webhook</b>.</li>
          <li>Make another one the same way with Topic <b>Order updated</b> (so orders paid online later also come in).</li>
          <li>Optionally add <b>Product created</b> and <b>Product updated</b> webhooks — new products and price changes then update here instantly.</li>
        </Steps>
      </Section>

      <Section id="products" title="4. Product sync">
        <Steps>
          <li>Click the connection&apos;s <b>Product sync</b> button. It runs in the background — the page shows progress, and closing the page is fine.</li>
          <li>When it finishes, all products are in <b>All Products</b>. Missing categories are made from the website&apos;s names as Main Category → Category → Sub Category.</li>
          <li>Syncing again does not make copies — it updates the same products (name, price, description, stock, new pictures).</li>
        </Steps>
        <ul className="list-disc pl-5 space-y-1 text-[12.5px]">
          <li>If a product with the same <b>SKU</b> is already here, it is linked instead of making a new one.</li>
          <li>Draft products on the website arrive hidden here.</li>
          <li>With <b>Sync stock too</b> off, stock comes in once and then stays — run stock from here.</li>
          <li>With <b>Copy product pictures here</b> on, pictures are copied to this admin&apos;s Cloudinary as light, clear WebP (under 200 KB) and stay even if the old site goes away.</li>
          <li>A sub category, pictures (unless the site&apos;s pictures change) and on/off state changed by hand here are not overwritten by a sync.</li>
        </ul>
      </Section>

      <Section id="orders" title="5. Order sync — no order is missed">
        <ul className="list-disc pl-5 space-y-1.5">
          <li><b>Automatic:</b> every &quot;Missed order check&quot; minutes the website is checked and orders that did not come in are brought in.</li>
          <li><b>By hand:</b> click <b>Order sync</b>. To bring orders from an earlier time, pick the date below it first.</li>
          <li>Orders already here never come again. A failed order is tried again next time; the reason is in <b>Sync history</b>.</li>
          <li>These WooCommerce orders are not brought in: <b>Pending payment</b> (not paid), Failed, Cancelled, Refunded, Draft. A pending order comes in once it becomes Processing.</li>
          <li>Customers are matched by mobile number — an existing number gets the new order with its new address.</li>
          <li>An order with a product not synced yet makes a hidden product so the order is not lost. A later product sync fixes it.</li>
        </ul>
      </Section>

      <Section id="status" title="6. Order status back to the website">
        <p>Changed statuses are sent every minute (when <b>Send order status back to the website</b> is on).</p>
        <table className="w-full text-[12.5px] border border-slate-200">
          <thead className="bg-slate-50"><tr><th className="text-left p-2 border-b">Here</th><th className="text-left p-2 border-b">In WooCommerce</th></tr></thead>
          <tbody>
            {[["Confirmed", "Processing"], ["Hold", "On hold"], ["Delivered", "Completed"], ["Cancelled", "Cancelled"], ["Returned", "Cancelled"]].map(([a, b]) => (
              <tr key={a}><td className="p-2 border-b">{a}</td><td className="p-2 border-b">{b}</td></tr>
            ))}
          </tbody>
        </table>
        <p className="text-[12px] text-slate-500">The courier tracking number, when there is one, is written in the WooCommerce order&apos;s private note. Other statuses (Packaging, In courier …) are not sent.</p>
      </Section>

      <Section id="custom" title="7. Next.js / Node / other website (for the developer)">
        <p>Send this part to the website&apos;s developer. There are two ways to connect — using both is best.</p>

        <p className="pt-1"><b>a) The website sends each order (live)</b> — from the server only, never from the browser.</p>
        <Code>{`POST ${API_URL}/api/v1/orders
x-api-key: <API key from Website Connect>
Content-Type: application/json

{
  "id": "1045",                 // your order id (the same id sent twice never makes a second order)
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
  "paymentMethod": "cod",       // cod or online
  "paid": false,
  "note": "Please call in the evening"
}`}</Code>
        <p className="text-[12px]">Answer: <K>201</K> new order, <K>200</K> + <K>duplicate: true</K> already here. <K>orderNumber</K> is the order number here. Errors: <K>400/422</K> with the reason.</p>
        <Code>{`GET ${API_URL}/api/v1/orders/1045      → status, courier, trackingCode, due
GET ${API_URL}/api/v1/ping             → is the key right`}</Code>

        <p className="pt-1"><b>b) Send products</b> (up to 200 per call; the same id again updates it)</p>
        <Code>{`POST ${API_URL}/api/v1/products
x-api-key: <API key>

{ "products": [
  { "id": "p-77", "name": "Serum", "sku": "SERUM", "description": "...",
    "regularPrice": 1500, "salePrice": 1200, "stock": 20, "published": true,
    "images": ["https://.../1.jpg"], "categoryPath": ["Skin Care", "Serum"],
    "variants": [ { "id": "v-1", "sku": "SERUM-30", "regularPrice": 1500, "salePrice": 1200,
                    "stock": 8, "attributes": { "Size": "30ml" } } ] }
] }`}</Code>

        <p className="pt-1"><b>c) We read from you (for missed orders and Product sync)</b> — make two GET links and put them in Website Connect:</p>
        <ul className="list-disc pl-5 space-y-1 text-[12.5px]">
          <li><b>Products URL</b>: takes <K>?page=1&amp;limit=100</K>, returns an array of products like above (or <K>{`{ "data": [...] }`}</K>). A last page with fewer than 100 stops it.</li>
          <li><b>Orders URL</b>: takes <K>?since=ISO-date&amp;page=1&amp;limit=100</K>, returns the orders after that time in the order format above.</li>
          <li>If the links need a password, put it in <b>Auth header</b>, e.g. <K>Authorization: Bearer abc123</K>.</li>
        </ul>

        <p className="pt-1"><b>d) Status updates</b> — with a <b>Status update URL</b> we POST when a status changes:</p>
        <Code>{`POST <Status update URL>
X-Signature: hex( HMAC-SHA256(body, Webhook secret) )

{ "event": "order.status_changed", "externalId": "1045", "orderNumber": "ORD-202612-000010",
  "status": "Delivered", "previousStatus": "Confirmed", "courier": "STEADFAST",
  "trackingCode": "ABC123", "at": "2026-12-31T08:00:00Z" }

// check it in Node.js:
const ok = crypto.createHmac('sha256', SECRET).update(rawBody).digest('hex') === req.headers['x-signature'];`}</Code>
        <p className="text-[12px] text-slate-500">Status names: Pending, Confirmed, Hold, Processing, ReadyToShip, InCourier, Shipped, Delivered, Cancelled, Returned. If your server does not answer 2xx within 20 seconds, it is sent again the next minute.</p>
      </Section>

      <Section id="fields" title="8. What goes in each field">
        <table className="w-full text-[12.5px] border border-slate-200">
          <thead className="bg-slate-50"><tr><th className="text-left p-2 border-b w-48">Field</th><th className="text-left p-2 border-b">What to enter / what it does</th></tr></thead>
          <tbody>
            {[
              ["Connection name", "A name for yourself. Shows in the order note."],
              ["What kind of website?", "WordPress plugin, WooCommerce (with keys) or Next.js / Node / other. Can't be changed later — make a new connection if needed."],
              ["Website URL", "The site's main address, with https."],
              ["Consumer key / secret", "WooCommerce with keys only — the ck_ and cs_ keys from REST API. Empty keeps the saved keys."],
              ["Products URL / Orders URL", "Other sites only — where products / orders are given as JSON."],
              ["Auth header", "If those links need a password."],
              ["Status update URL", "Where we report status changes."],
              ["Missed order check", "How many minutes between checks for orders that did not come in. 0 = off."],
              ["Sync stock too", "Whether a sync changes stock numbers."],
              ["Copy product pictures here", "Whether pictures are copied to this admin's storage."],
              ["Send order status back", "Whether statuses here go to the website."],
              ["Connection on", "Off: nothing comes or goes, data stays."],
              ["API key", "Needed by the plugin or when the website sends orders / products itself. Keep it secret. If it leaks, make a new one (the old one stops at once)."],
              ["Webhook secret", "The WooCommerce webhook's Secret / checks the signature of our status messages."],
            ].map(([a, b]) => (
              <tr key={a} className="align-top"><td className="p-2 border-b font-semibold">{a}</td><td className="p-2 border-b">{b}</td></tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section id="problems" title="9. If something goes wrong">
        <ul className="list-disc pl-5 space-y-1.5">
          <li><b>401 / 403 (key refused):</b> wrong Consumer key / secret, or not Read/Write. Make a new key and paste it again.</li>
          <li><b>404:</b> wrong Website URL, or WordPress Permalinks set to &quot;Plain&quot;. Switch to &quot;Post name&quot;.</li>
          <li><b>Orders not coming:</b> check the connection is on and the webhook is Active. Click <b>Order sync</b>, then read the reason in <b>Sync history</b>.</li>
          <li><b>&quot;no valid mobile number&quot;:</b> make the mobile number required at the website&apos;s checkout.</li>
          <li><b>Pictures missing:</b> check the website&apos;s pictures are public links. If copying fails, the website&apos;s link is kept.</li>
          <li>Deleting a connection does not delete the products and orders that already came in.</li>
        </ul>
      </Section>
    </div>
  );
}
