<?php
// Settings, the send queue (retried until the admin has the order) and the calls to the admin API.
if (!defined('ABSPATH')) {
    exit;
}

class SAC_Core
{
    const OPTION = 'sac_settings';
    const CRON = 'sac_retry_queue';
    const MAX_ATTEMPTS = 60;

    private static $shutdown_jobs = [];

    public static function init()
    {
        add_filter('cron_schedules', function ($s) {
            $s['sac_five_minutes'] = ['interval' => 300, 'display' => 'Every 5 minutes (Store Admin Connect)'];
            return $s;
        });
        add_action(self::CRON, [__CLASS__, 'retry_queue']);
        if (!wp_next_scheduled(self::CRON)) {
            wp_schedule_event(time() + 60, 'sac_five_minutes', self::CRON);
        }
        // send after the page has gone to the visitor, so checkout never waits for the admin
        add_action('shutdown', [__CLASS__, 'run_shutdown_jobs'], 1);
        if (get_option('sac_db_version') !== SAC_VERSION) {
            self::create_table();
        }
    }

    public static function activate()
    {
        self::create_table();
        // the 5-minute retry is scheduled on the next page load (init), once its interval is known
    }

    public static function deactivate()
    {
        wp_clear_scheduled_hook(self::CRON);
    }

    private static function create_table()
    {
        global $wpdb;
        require_once ABSPATH . 'wp-admin/includes/upgrade.php';
        $t = $wpdb->prefix . 'sac_queue';
        $charset = $wpdb->get_charset_collate();
        dbDelta("CREATE TABLE $t (
            id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
            kind varchar(20) NOT NULL,
            ref varchar(64) NOT NULL,
            payload longtext NOT NULL,
            status varchar(20) NOT NULL DEFAULT 'pending',
            attempts int(11) NOT NULL DEFAULT 0,
            last_error text NULL,
            admin_order varchar(64) NULL,
            remote_status varchar(40) NULL,
            created_at datetime NOT NULL,
            updated_at datetime NOT NULL,
            PRIMARY KEY  (id),
            KEY kind_ref (kind, ref),
            KEY status (status)
        ) $charset;");
        update_option('sac_db_version', SAC_VERSION);
    }

    // ------------------------------------------------------------ settings
    public static function defaults()
    {
        return [
            'mode' => 'woocommerce',
            'api_url' => '',
            'api_key' => '',
            'webhook_secret' => '',
            'connected_name' => '',
            'send_products' => '1',
            // WordPress mode
            'form_source' => 'shortcode',
            'form_ids' => '',
            'f_name' => 'name',
            'f_phone' => 'phone',
            'f_address' => 'address',
            'f_city' => 'city',
            'f_product' => 'product',
            'f_quantity' => 'quantity',
            'f_note' => 'note',
            'default_sku' => '',
            'shipping_inside' => '70',
            'shipping_outside' => '130',
            'inside_words' => 'dhaka,ঢাকা',
            'success_text' => 'ধন্যবাদ! আপনার অর্ডার নেওয়া হয়েছে। আমাদের প্রতিনিধি শিগগিরই কল করবেন।',
        ];
    }

    public static function get($key = null)
    {
        $s = wp_parse_args((array) get_option(self::OPTION, []), self::defaults());
        return $key ? ($s[$key] ?? '') : $s;
    }

    public static function mode()
    {
        $m = self::get('mode');
        if ($m === 'woocommerce' && !class_exists('WooCommerce')) {
            // WooCommerce turned off: keep working as a plain WordPress site
            return 'wordpress';
        }
        return $m === 'wordpress' ? 'wordpress' : 'woocommerce';
    }

    public static function ready()
    {
        return self::get('api_url') && self::get('api_key');
    }

    // ------------------------------------------------------------ admin API
    public static function api($method, $path, $body = null, $timeout = 15)
    {
        $url = rtrim(self::get('api_url'), '/') . '/api/v1' . $path;
        $args = [
            'method' => $method,
            'timeout' => $timeout,
            'headers' => ['x-api-key' => self::get('api_key'), 'Content-Type' => 'application/json', 'Accept' => 'application/json'],
        ];
        if ($body !== null) {
            $args['body'] = wp_json_encode($body);
        }
        $res = wp_remote_request($url, $args);
        if (is_wp_error($res)) {
            return ['ok' => false, 'code' => 0, 'error' => $res->get_error_message(), 'data' => null];
        }
        $code = (int) wp_remote_retrieve_response_code($res);
        $data = json_decode(wp_remote_retrieve_body($res), true);
        return [
            'ok' => $code >= 200 && $code < 300,
            'code' => $code,
            'error' => $code >= 300 ? (is_array($data) && !empty($data['message']) ? $data['message'] : 'HTTP ' . $code) : '',
            'data' => $data,
        ];
    }

    /** tell the admin this site's links; it answers with the secret it signs status messages with */
    public static function register()
    {
        $base = rest_url('storeadmin/v1/');
        $mode = self::mode();
        $r = self::api('POST', '/register', [
            'mode' => $mode,
            'version' => SAC_VERSION,
            'siteUrl' => home_url('/'),
            'statusWebhookUrl' => $base . 'status',
            'productsUrl' => $mode === 'woocommerce' ? $base . 'products' : null,
            'ordersUrl' => $mode === 'woocommerce' ? $base . 'orders' : null,
        ]);
        if ($r['ok']) {
            $s = self::get();
            $s['webhook_secret'] = $r['data']['webhookSecret'] ?? $s['webhook_secret'];
            $s['connected_name'] = $r['data']['connection'] ?? '';
            update_option(self::OPTION, $s);
        }
        return $r;
    }

    // ------------------------------------------------------------ queue
    private static function table()
    {
        global $wpdb;
        return $wpdb->prefix . 'sac_queue';
    }

    /** put an order in the queue (once per ref) and send it after the page is done */
    public static function enqueue_order($ref, $payload)
    {
        global $wpdb;
        $t = self::table();
        $id = $wpdb->get_var($wpdb->prepare("SELECT id FROM $t WHERE kind = 'order' AND ref = %s", (string) $ref));
        if ($id) {
            return (int) $id;
        }
        $now = current_time('mysql', true);
        $wpdb->insert($t, ['kind' => 'order', 'ref' => (string) $ref, 'payload' => wp_json_encode($payload), 'status' => 'pending', 'created_at' => $now, 'updated_at' => $now]);
        $id = (int) $wpdb->insert_id;
        self::$shutdown_jobs[] = $id;
        return $id;
    }

    /** send one queued order now (used by the order form, which shows the admin's order number) */
    public static function send_row($id)
    {
        global $wpdb;
        $t = self::table();
        $row = $wpdb->get_row($wpdb->prepare("SELECT * FROM $t WHERE id = %d", $id));
        if (!$row || $row->status === 'sent') {
            return $row;
        }
        $payload = json_decode($row->payload, true);
        $r = self::api('POST', '/orders', $payload, 20);
        $data = [
            'attempts' => (int) $row->attempts + 1,
            'updated_at' => current_time('mysql', true),
        ];
        if ($r['ok']) {
            $data['status'] = 'sent';
            $data['last_error'] = null;
            $data['admin_order'] = $r['data']['data']['orderNumber'] ?? null;
            $data['remote_status'] = $r['data']['data']['status'] ?? 'Pending';
            do_action('sac_order_sent', $row->ref, $data['admin_order']);
        } else {
            // 4xx = the admin refused this order (wrong data): try a few times only; network / 5xx: keep trying
            $refused = $r['code'] >= 400 && $r['code'] < 500 && $r['code'] !== 401 && $r['code'] !== 429;
            $data['status'] = $refused && $data['attempts'] >= 3 ? 'failed' : 'pending';
            if ($data['attempts'] >= self::MAX_ATTEMPTS) {
                $data['status'] = 'failed';
            }
            $data['last_error'] = $r['error'];
        }
        $wpdb->update($t, $data, ['id' => $row->id]);
        return $wpdb->get_row($wpdb->prepare("SELECT * FROM $t WHERE id = %d", $id));
    }

    public static function queue_job($callable)
    {
        self::$shutdown_jobs[] = $callable;
    }

    public static function run_shutdown_jobs()
    {
        if (!self::$shutdown_jobs || !self::ready()) {
            return;
        }
        if (function_exists('fastcgi_finish_request')) {
            fastcgi_finish_request();
        }
        $jobs = self::$shutdown_jobs;
        self::$shutdown_jobs = [];
        foreach ($jobs as $job) {
            try {
                if (is_int($job)) {
                    self::send_row($job);
                } elseif (is_callable($job)) {
                    call_user_func($job);
                }
            } catch (\Throwable $e) {
                // the cron sends it again
            }
        }
    }

    /** every 5 minutes: send what is still waiting, and pick up orders the hooks missed */
    public static function retry_queue()
    {
        if (!self::ready()) {
            return;
        }
        if (self::mode() === 'woocommerce') {
            SAC_Woo::sweep_missed();
        }
        global $wpdb;
        $t = self::table();
        $ids = $wpdb->get_col("SELECT id FROM $t WHERE kind = 'order' AND status = 'pending' ORDER BY id ASC LIMIT 50");
        foreach ($ids as $id) {
            self::send_row((int) $id);
        }
    }

    public static function set_remote_status($ref, $status)
    {
        global $wpdb;
        $wpdb->update(self::table(), ['remote_status' => substr($status, 0, 40), 'updated_at' => current_time('mysql', true)], ['kind' => 'order', 'ref' => (string) $ref]);
    }

    public static function recent($limit = 30)
    {
        global $wpdb;
        $t = self::table();
        return $wpdb->get_results($wpdb->prepare("SELECT * FROM $t ORDER BY id DESC LIMIT %d", $limit));
    }

    public static function counts()
    {
        global $wpdb;
        $t = self::table();
        $rows = $wpdb->get_results("SELECT status, COUNT(*) AS n FROM $t GROUP BY status", OBJECT_K);
        return [
            'sent' => isset($rows['sent']) ? (int) $rows['sent']->n : 0,
            'pending' => isset($rows['pending']) ? (int) $rows['pending']->n : 0,
            'failed' => isset($rows['failed']) ? (int) $rows['failed']->n : 0,
        ];
    }

    public static function resend_failed()
    {
        global $wpdb;
        $t = self::table();
        return $wpdb->query("UPDATE $t SET status = 'pending', attempts = 0 WHERE status = 'failed'");
    }

    // ------------------------------------------------------------ helpers
    public static function local_phone($p)
    {
        $d = preg_replace('/\D+/', '', (string) $p);
        if (strpos($d, '880') === 0) {
            $d = substr($d, 2);
        }
        if (strlen($d) === 10 && $d[0] === '1') {
            $d = '0' . $d;
        }
        return $d;
    }
}
