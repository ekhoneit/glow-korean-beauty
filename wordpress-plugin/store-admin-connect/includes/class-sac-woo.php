<?php
// WooCommerce mode: orders and products go to the admin; the admin's order status comes back here.
if (!defined('ABSPATH')) {
    exit;
}

class SAC_Woo
{
    // a WooCommerce order in these states is not a real order yet (or any more)
    const SKIP = ['pending', 'failed', 'cancelled', 'refunded', 'trash', 'checkout-draft', 'draft', 'auto-draft'];

    // admin status -> WooCommerce status
    const STATUS_MAP = [
        'Confirmed' => 'processing',
        'Hold' => 'on-hold',
        'Delivered' => 'completed',
        'Cancelled' => 'cancelled',
        'Returned' => 'cancelled',
    ];

    private static $products = [];

    public static function init()
    {
        // every way an order can become real: classic checkout, block checkout, payment done, admin-made / status change
        add_action('woocommerce_checkout_order_processed', [__CLASS__, 'maybe_send'], 20, 1);
        add_action('woocommerce_store_api_checkout_order_processed', function ($order) {
            self::maybe_send(is_object($order) ? $order->get_id() : $order);
        }, 20, 1);
        add_action('woocommerce_payment_complete', [__CLASS__, 'maybe_send'], 20, 1);
        add_action('woocommerce_order_status_changed', function ($id) {
            self::maybe_send($id);
        }, 20, 1);

        if (SAC_Core::get('send_products') === '1') {
            add_action('woocommerce_new_product', [__CLASS__, 'product_changed'], 20, 1);
            add_action('woocommerce_update_product', [__CLASS__, 'product_changed'], 20, 1);
            add_action('woocommerce_product_set_stock', function ($p) {
                self::product_changed($p->get_id());
            });
            add_action('woocommerce_variation_set_stock', function ($v) {
                self::product_changed($v->get_parent_id());
            });
        }
        add_action('wp_ajax_sac_bulk_products', [__CLASS__, 'ajax_bulk_products']);
    }

    // ------------------------------------------------------------ orders
    public static function maybe_send($order_id)
    {
        if (!SAC_Core::ready()) {
            return;
        }
        $order = wc_get_order($order_id);
        if (!$order || $order->get_meta('_sac_sent') || in_array($order->get_status(), self::SKIP, true)) {
            return;
        }
        if (is_a($order, 'WC_Order_Refund')) {
            return;
        }
        SAC_Core::enqueue_order($order->get_id(), self::order_payload($order));
    }

    public static function order_payload($order)
    {
        $items = [];
        foreach ($order->get_items() as $item) {
            /** @var WC_Order_Item_Product $item */
            $qty = max(1, (int) $item->get_quantity());
            $product = $item->get_product();
            $items[] = [
                'productId' => (string) $item->get_product_id(),
                'variantId' => $item->get_variation_id() ? (string) $item->get_variation_id() : '',
                'sku' => $product ? (string) $product->get_sku() : '',
                'name' => $item->get_name(),
                'quantity' => $qty,
                // price before cart coupons; coupons are the order discount
                'price' => round(((float) $item->get_subtotal()) / $qty, 2),
            ];
        }
        $name = trim(($order->get_shipping_first_name() ?: $order->get_billing_first_name()) . ' ' . ($order->get_shipping_last_name() ?: $order->get_billing_last_name()));
        $address = trim(implode(', ', array_filter([
            $order->get_shipping_address_1() ?: $order->get_billing_address_1(),
            $order->get_shipping_address_2() ?: $order->get_billing_address_2(),
        ])));
        $created = $order->get_date_created();
        $phone = method_exists($order, 'get_shipping_phone') && $order->get_shipping_phone() ? $order->get_shipping_phone() : $order->get_billing_phone();
        return [
            'id' => (string) $order->get_id(),
            'number' => (string) $order->get_order_number(),
            'createdAt' => $created ? $created->date('c') : gmdate('c'),
            'status' => $order->get_status(),
            'customer' => ['name' => $name ?: 'Customer', 'phone' => $phone, 'email' => $order->get_billing_email()],
            'address' => [
                'address' => $address,
                'city' => $order->get_shipping_city() ?: $order->get_billing_city(),
                'district' => $order->get_shipping_state() ?: $order->get_billing_state(),
            ],
            'items' => $items,
            'shippingCost' => (float) $order->get_shipping_total(),
            'discount' => (float) $order->get_discount_total(),
            'total' => (float) $order->get_total(),
            'paymentMethod' => $order->get_payment_method() === 'cod' || !$order->get_payment_method() ? 'cod' : 'online',
            'paid' => $order->is_paid() && $order->get_payment_method() !== 'cod',
            'note' => $order->get_customer_note(),
        ];
    }

    /** every 5 minutes: orders of the last 3 days that never went to the queue (a hook did not run) */
    public static function sweep_missed()
    {
        $orders = wc_get_orders([
            'limit' => 100,
            'date_created' => '>' . (time() - 3 * DAY_IN_SECONDS),
            'status' => array_diff(array_keys(wc_get_order_statuses()), array_map(function ($s) {
                return 'wc-' . $s;
            }, self::SKIP)),
            'meta_query' => [['key' => '_sac_sent', 'compare' => 'NOT EXISTS']],
            'return' => 'ids',
        ]);
        foreach ($orders as $id) {
            self::maybe_send($id);
        }
    }

    public static function mark_sent($order_id, $admin_number)
    {
        $order = wc_get_order($order_id);
        if ($order) {
            $order->update_meta_data('_sac_sent', 1);
            if ($admin_number) {
                $order->update_meta_data('_sac_admin_order', $admin_number);
            }
            $order->save_meta_data();
        }
    }

    /** status from the admin -> the WooCommerce order */
    public static function apply_status($external_id, $status, $tracking)
    {
        $order = wc_get_order($external_id);
        if (!$order) {
            return false;
        }
        $target = self::STATUS_MAP[$status] ?? null;
        $note = 'Admin: ' . $status . ($tracking ? ' — tracking ' . $tracking : '');
        if ($target && $order->get_status() !== $target) {
            // keep our own hook from sending the order again
            $order->update_meta_data('_sac_sent', 1);
            $order->update_status($target, $note);
        } else {
            $order->add_order_note($note);
        }
        return true;
    }

    // ------------------------------------------------------------ products
    public static function product_changed($product_id)
    {
        if (!SAC_Core::ready() || !$product_id || isset(self::$products[$product_id])) {
            return;
        }
        if (empty(self::$products)) {
            SAC_Core::queue_job([__CLASS__, 'flush_products']);
        }
        self::$products[$product_id] = true;
    }

    public static function flush_products()
    {
        $list = [];
        foreach (array_keys(self::$products) as $id) {
            $p = self::product_payload($id);
            if ($p) {
                $list[] = $p;
            }
        }
        self::$products = [];
        if ($list) {
            SAC_Core::api('POST', '/products', ['products' => $list], 60);
        }
    }

    public static function product_payload($id)
    {
        $p = wc_get_product($id);
        if (!$p || $p->get_status() === 'trash' || $p->is_type('variation')) {
            return null;
        }
        $images = [];
        $ids = array_filter(array_merge([$p->get_image_id()], $p->get_gallery_image_ids()));
        foreach ($ids as $img) {
            $u = wp_get_attachment_url($img);
            if ($u) {
                $images[] = $u;
            }
        }
        $path = [];
        $terms = get_the_terms($p->get_id(), 'product_cat');
        if ($terms && !is_wp_error($terms)) {
            $term = $terms[0];
            while ($term && count($path) < 5) {
                array_unshift($path, html_entity_decode($term->name));
                $term = $term->parent ? get_term($term->parent, 'product_cat') : null;
            }
        }
        $variants = [];
        if ($p->is_type('variable')) {
            foreach ($p->get_children() as $vid) {
                $v = wc_get_product($vid);
                if (!$v) {
                    continue;
                }
                $attrs = [];
                foreach ($v->get_variation_attributes() as $k => $val) {
                    $attrs[wc_attribute_label(str_replace('attribute_', '', $k), $p)] = $val;
                }
                $variants[] = [
                    'id' => (string) $vid,
                    'sku' => (string) $v->get_sku(),
                    'regularPrice' => (float) ($v->get_regular_price() ?: $v->get_price()),
                    'salePrice' => (float) ($v->get_sale_price() ?: $v->get_price()),
                    'stock' => $v->managing_stock() ? (int) $v->get_stock_quantity() : null,
                    'attributes' => $attrs,
                    'image' => $v->get_image_id() ? wp_get_attachment_url($v->get_image_id()) : null,
                ];
            }
        }
        return [
            'id' => (string) $p->get_id(),
            'name' => html_entity_decode($p->get_name()),
            'sku' => (string) $p->get_sku(),
            'description' => $p->get_description() ?: $p->get_short_description(),
            'regularPrice' => (float) ($p->get_regular_price() ?: $p->get_price()),
            'salePrice' => (float) ($p->get_sale_price() ?: $p->get_price()),
            'stock' => $p->managing_stock() ? (int) $p->get_stock_quantity() : null,
            'inStock' => $p->get_stock_status() !== 'outofstock',
            'images' => $images,
            'categoryPath' => $path,
            'published' => $p->get_status() === 'publish',
            'variants' => $variants,
        ];
    }

    /** product ids page by page (bulk send + the admin's Product sync button) */
    public static function product_ids($page, $limit)
    {
        return wc_get_products([
            'limit' => $limit,
            'page' => $page,
            'status' => ['publish', 'draft', 'private', 'pending'],
            'type' => ['simple', 'variable', 'external', 'grouped'],
            'orderby' => 'ID',
            'order' => 'ASC',
            'return' => 'ids',
        ]);
    }

    public static function ajax_bulk_products()
    {
        check_ajax_referer('sac_admin', 'nonce');
        if (!current_user_can('manage_woocommerce') && !current_user_can('manage_options')) {
            wp_send_json_error(['message' => 'অনুমতি নেই'], 403);
        }
        $page = max(1, (int) ($_POST['page'] ?? 1));
        $ids = self::product_ids($page, 50);
        $list = array_values(array_filter(array_map([__CLASS__, 'product_payload'], $ids)));
        $r = $list ? SAC_Core::api('POST', '/products', ['products' => $list], 120) : ['ok' => true, 'data' => ['data' => []]];
        if (!$r['ok']) {
            wp_send_json_error(['message' => $r['error']]);
        }
        wp_send_json_success([
            'sent' => count($list),
            'more' => count($ids) === 50,
            'result' => $r['data']['data'] ?? null,
        ]);
    }

    /** orders since a time (the admin's missed-order check) */
    public static function orders_since($since, $page, $limit)
    {
        $ids = wc_get_orders([
            'limit' => $limit,
            'page' => $page,
            'date_created' => '>' . $since,
            'orderby' => 'date',
            'order' => 'ASC',
            'return' => 'ids',
        ]);
        $out = [];
        foreach ($ids as $id) {
            $o = wc_get_order($id);
            if ($o && !is_a($o, 'WC_Order_Refund') && !in_array($o->get_status(), self::SKIP, true)) {
                $out[] = self::order_payload($o);
            }
        }
        return ['list' => $out, 'count' => count($ids)];
    }
}

// the admin has the order: remember it on the WooCommerce order
add_action('sac_order_sent', function ($ref, $admin_number) {
    if (SAC_Core::mode() === 'woocommerce' && function_exists('wc_get_order')) {
        SAC_Woo::mark_sent($ref, $admin_number);
    }
}, 10, 2);
