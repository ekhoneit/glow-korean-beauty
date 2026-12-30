<?php
/**
 * Plugin Name: Store Admin Connect
 * Description: ওয়েবসাইটের অর্ডার আর প্রোডাক্ট অ্যাডমিন প্যানেলে পাঠায়। WooCommerce অথবা শুধু WordPress (ফর্ম / শর্টকোড) — দুইভাবেই চলে।
 * Version: 1.0.0
 * Requires at least: 5.8
 * Requires PHP: 7.4
 * Author: Store Admin
 * Text Domain: store-admin-connect
 */

if (!defined('ABSPATH')) {
    exit;
}

define('SAC_VERSION', '1.0.0');
define('SAC_FILE', __FILE__);
define('SAC_DIR', plugin_dir_path(__FILE__));

require_once SAC_DIR . 'includes/class-sac-core.php';
require_once SAC_DIR . 'includes/class-sac-admin.php';
require_once SAC_DIR . 'includes/class-sac-woo.php';
require_once SAC_DIR . 'includes/class-sac-forms.php';
require_once SAC_DIR . 'includes/class-sac-rest.php';

register_activation_hook(__FILE__, ['SAC_Core', 'activate']);
register_deactivation_hook(__FILE__, ['SAC_Core', 'deactivate']);

add_action('plugins_loaded', function () {
    SAC_Core::init();
    SAC_Admin::init();
    SAC_Rest::init();
    if (SAC_Core::mode() === 'woocommerce') {
        SAC_Woo::init();
    } else {
        SAC_Forms::init();
    }
});
