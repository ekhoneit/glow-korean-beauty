<?php
// Links the admin calls: order status (signed), and in WooCommerce mode the product / order lists for its sync buttons.
if (!defined('ABSPATH')) {
    exit;
}

class SAC_Rest
{
    public static function init()
    {
        add_action('rest_api_init', [__CLASS__, 'routes']);
    }

    public static function routes()
    {
        register_rest_route('storeadmin/v1', '/status', [
            'methods' => 'POST',
            'callback' => [__CLASS__, 'status'],
            'permission_callback' => '__return_true', // checked by signature below
        ]);
        register_rest_route('storeadmin/v1', '/products', [
            'methods' => 'GET',
            'callback' => [__CLASS__, 'products'],
            'permission_callback' => [__CLASS__, 'key_ok'],
        ]);
        register_rest_route('storeadmin/v1', '/orders', [
            'methods' => 'GET',
            'callback' => [__CLASS__, 'orders'],
            'permission_callback' => [__CLASS__, 'key_ok'],
        ]);
        register_rest_route('storeadmin/v1', '/ping', [
            'methods' => 'GET',
            'callback' => function () {
                return ['ok' => true, 'mode' => SAC_Core::mode(), 'version' => SAC_VERSION];
            },
            'permission_callback' => [__CLASS__, 'key_ok'],
        ]);
    }

    /** the admin sends the same API key it gave this site */
    public static function key_ok($req)
    {
        $key = (string) $req->get_header('x_store_admin_key');
        $mine = (string) SAC_Core::get('api_key');
        return $mine !== '' && $key !== '' && hash_equals($mine, $key);
    }

    public static function status($req)
    {
        $secret = (string) SAC_Core::get('webhook_secret');
        $body = $req->get_body();
        $sig = (string) $req->get_header('x_signature');
        if ($secret === '' || $sig === '' || !hash_equals(hash_hmac('sha256', $body, $secret), $sig)) {
            return new WP_REST_Response(['ok' => false, 'message' => 'bad signature'], 401);
        }
        $d = json_decode($body, true);
        $ext = isset($d['externalId']) ? (string) $d['externalId'] : '';
        $status = isset($d['status']) ? (string) $d['status'] : '';
        if ($ext === '' || $status === '') {
            return new WP_REST_Response(['ok' => false], 400);
        }
        SAC_Core::set_remote_status($ext, $status);
        if (SAC_Core::mode() === 'woocommerce') {
            SAC_Woo::apply_status($ext, $status, $d['trackingCode'] ?? '');
        }
        do_action('sac_status_changed', $ext, $status, $d);
        return ['ok' => true];
    }

    public static function products($req)
    {
        if (SAC_Core::mode() !== 'woocommerce') {
            return [];
        }
        $page = max(1, (int) $req->get_param('page'));
        $limit = min(100, max(1, (int) ($req->get_param('limit') ?: 100)));
        $ids = SAC_Woo::product_ids($page, $limit);
        return array_values(array_filter(array_map(['SAC_Woo', 'product_payload'], $ids)));
    }

    public static function orders($req)
    {
        if (SAC_Core::mode() !== 'woocommerce') {
            return [];
        }
        $since = strtotime((string) $req->get_param('since')) ?: time() - DAY_IN_SECONDS;
        $page = max(1, (int) $req->get_param('page'));
        $limit = min(100, max(1, (int) ($req->get_param('limit') ?: 100)));
        $r = SAC_Woo::orders_since($since, $page, $limit);
        // a full page tells the admin to ask for the next one
        $list = $r['list'];
        if ($r['count'] === $limit && count($list) < $limit) {
            while (count($list) < $limit) {
                $list[] = ['id' => '', 'skip' => true];
            }
        }
        return $list;
    }
}
