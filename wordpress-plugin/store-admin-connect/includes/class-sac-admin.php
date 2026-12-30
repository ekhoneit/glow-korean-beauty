<?php
// Settings page (WordPress admin → Settings → Store Admin Connect). Every field has a short Bangla help line.
if (!defined('ABSPATH')) {
    exit;
}

class SAC_Admin
{
    public static function init()
    {
        add_action('admin_menu', function () {
            add_options_page('Store Admin Connect', 'Store Admin Connect', 'manage_options', 'store-admin-connect', [__CLASS__, 'page']);
        });
        add_action('admin_post_sac_save', [__CLASS__, 'save']);
        add_action('admin_post_sac_test', [__CLASS__, 'test']);
        add_action('admin_post_sac_resend', [__CLASS__, 'resend']);
        add_action('admin_enqueue_scripts', function ($hook) {
            if ($hook === 'settings_page_store-admin-connect') {
                wp_enqueue_style('sac-hind-siliguri', 'https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&display=swap', [], null);
            }
        });
        add_filter('plugin_action_links_' . plugin_basename(SAC_FILE), function ($links) {
            array_unshift($links, '<a href="' . esc_url(admin_url('options-general.php?page=store-admin-connect')) . '">Settings</a>');
            return $links;
        });
    }

    private static function back($msg, $type = 'success')
    {
        set_transient('sac_notice_' . get_current_user_id(), ['msg' => $msg, 'type' => $type], 60);
        wp_safe_redirect(admin_url('options-general.php?page=store-admin-connect'));
        exit;
    }

    public static function save()
    {
        if (!current_user_can('manage_options')) {
            wp_die('No access');
        }
        check_admin_referer('sac_save');
        $s = SAC_Core::get();
        $text = ['mode', 'api_url', 'form_source', 'form_ids', 'f_name', 'f_phone', 'f_address', 'f_city', 'f_product', 'f_quantity', 'f_note', 'default_sku', 'inside_words', 'success_text'];
        foreach ($text as $k) {
            if (isset($_POST[$k])) {
                $s[$k] = sanitize_text_field(wp_unslash($_POST[$k]));
            }
        }
        $s['mode'] = $s['mode'] === 'wordpress' ? 'wordpress' : 'woocommerce';
        $s['api_url'] = esc_url_raw(rtrim($s['api_url'], '/'));
        // an empty key keeps the saved one
        $key = trim(sanitize_text_field(wp_unslash($_POST['api_key'] ?? '')));
        if ($key !== '') {
            $s['api_key'] = $key;
        }
        $s['send_products'] = isset($_POST['send_products']) ? '1' : '0';
        $s['shipping_inside'] = (string) max(0, (float) ($_POST['shipping_inside'] ?? 0));
        $s['shipping_outside'] = (string) max(0, (float) ($_POST['shipping_outside'] ?? 0));
        update_option(SAC_Core::OPTION, $s);
        delete_transient('sac_catalog');

        if (!SAC_Core::ready()) {
            self::back('সেভ হয়েছে। Admin API URL আর API key দিলে সংযোগ চালু হবে।', 'warning');
        }
        $r = SAC_Core::register();
        if ($r['ok']) {
            self::back('সেভ হয়েছে, অ্যাডমিন প্যানেলের সাথে যুক্ত হয়েছে (' . esc_html($r['data']['connection'] ?? '') . ')।');
        }
        self::back('সেভ হয়েছে, কিন্তু অ্যাডমিনের সাথে যুক্ত হয়নি: ' . esc_html($r['error']), 'error');
    }

    public static function test()
    {
        if (!current_user_can('manage_options')) {
            wp_die('No access');
        }
        check_admin_referer('sac_test');
        $r = SAC_Core::register();
        if ($r['ok']) {
            self::back('সংযোগ ঠিক আছে: ' . esc_html($r['data']['connection'] ?? ''));
        }
        self::back('সংযোগ হয়নি: ' . esc_html($r['error']), 'error');
    }

    public static function resend()
    {
        if (!current_user_can('manage_options')) {
            wp_die('No access');
        }
        check_admin_referer('sac_resend');
        $n = SAC_Core::resend_failed();
        SAC_Core::retry_queue();
        self::back(sprintf('%d টি অর্ডার আবার পাঠানো হয়েছে।', (int) $n));
    }

    private static function hint($t)
    {
        echo '<p class="sac-hint">' . wp_kses_post($t) . '</p>';
    }

    private static function text($name, $label, $hint, $placeholder = '', $type = 'text')
    {
        $v = SAC_Core::get($name);
        if ($name === 'api_key') {
            $placeholder = $v ? substr($v, 0, 6) . '•••••••• (সেভ করা)' : 'sk_…';
            $v = '';
        }
        echo '<tr><th><label for="sac_' . esc_attr($name) . '">' . esc_html($label) . '</label></th><td>';
        echo '<input class="regular-text" type="' . esc_attr($type) . '" id="sac_' . esc_attr($name) . '" name="' . esc_attr($name) . '" value="' . esc_attr($v) . '" placeholder="' . esc_attr($placeholder) . '" autocomplete="off">';
        self::hint($hint);
        echo '</td></tr>';
    }

    public static function page()
    {
        $s = SAC_Core::get();
        $woo_on = class_exists('WooCommerce');
        $mode = $s['mode'];
        $notice = get_transient('sac_notice_' . get_current_user_id());
        delete_transient('sac_notice_' . get_current_user_id());
        $counts = SAC_Core::counts();
        ?>
        <div class="wrap sac-wrap">
            <style>
                .sac-wrap, .sac-wrap input, .sac-wrap select, .sac-wrap textarea, .sac-wrap button { font-family: 'Hind Siliguri', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; }
                .sac-wrap h1 { font-weight: 700; }
                .sac-hint { margin: 4px 0 0; font-size: 12.5px; color: #64748b; line-height: 1.5; }
                .sac-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 6px; padding: 14px 18px; margin: 14px 0; max-width: 980px; }
                .sac-card h2 { margin: 0 0 6px; font-size: 16px; }
                .sac-tag { display: inline-block; padding: 1px 6px; border-radius: 4px; font-size: 11px; font-weight: 600; border: 1px solid; }
                .sac-ok { background: #ecfdf5; color: #047857; border-color: #a7f3d0; }
                .sac-wait { background: #fffbeb; color: #b45309; border-color: #fde68a; }
                .sac-bad { background: #fff1f2; color: #be123c; border-color: #fecdd3; }
                .sac-mode-only { display: none; }
                .sac-wrap .button-primary { background: #B88348; border-color: #B88348; }
                .sac-wrap .button-primary:hover { background: #a37038; border-color: #a37038; }
                .sac-table td, .sac-table th { font-size: 12.5px; }
                .sac-code { background: #f1f5f9; padding: 2px 6px; border-radius: 4px; font-family: monospace; }
            </style>
            <h1>Store Admin Connect</h1>
            <p class="sac-hint" style="font-size:13.5px">এই ওয়েবসাইটের অর্ডার (আর WooCommerce হলে প্রোডাক্ট) আপনার অ্যাডমিন প্যানেলে পাঠায়। অ্যাডমিনে অর্ডারের স্ট্যাটাস বদলালে এখানেও আপডেট হয়। কোনো অর্ডার পাঠাতে না পারলে ৫ মিনিট পর পর আবার চেষ্টা করে — অর্ডার হারায় না।</p>

            <?php if ($notice) : ?>
                <div class="notice notice-<?php echo esc_attr($notice['type']); ?> is-dismissible"><p><?php echo wp_kses_post($notice['msg']); ?></p></div>
            <?php endif; ?>

            <div class="sac-card">
                <h2>অবস্থা</h2>
                <?php if ($s['connected_name']) : ?>
                    <span class="sac-tag sac-ok">যুক্ত: <?php echo esc_html($s['connected_name']); ?></span>
                <?php else : ?>
                    <span class="sac-tag sac-wait">এখনো যুক্ত হয়নি</span>
                <?php endif; ?>
                &nbsp; <span class="sac-tag sac-ok">পাঠানো: <?php echo (int) $counts['sent']; ?></span>
                &nbsp; <span class="sac-tag sac-wait">অপেক্ষায়: <?php echo (int) $counts['pending']; ?></span>
                &nbsp; <span class="sac-tag sac-bad">ব্যর্থ: <?php echo (int) $counts['failed']; ?></span>
                <?php if ($mode === 'woocommerce' && !$woo_on) : ?>
                    <p class="sac-hint" style="color:#be123c">WooCommerce চালু নেই — প্লাগইন এখন WordPress মোডে চলছে।</p>
                <?php endif; ?>
            </div>

            <form method="post" action="<?php echo esc_url(admin_url('admin-post.php')); ?>">
                <?php wp_nonce_field('sac_save'); ?>
                <input type="hidden" name="action" value="sac_save">

                <div class="sac-card">
                    <h2>১. অ্যাডমিন প্যানেলের সাথে সংযোগ</h2>
                    <table class="form-table" role="presentation">
                        <tr>
                            <th><label for="sac_mode">ওয়েবসাইট কোন ধরনের?</label></th>
                            <td>
                                <select id="sac_mode" name="mode">
                                    <option value="woocommerce" <?php selected($mode, 'woocommerce'); ?>>WooCommerce (দোকান আছে)</option>
                                    <option value="wordpress" <?php selected($mode, 'wordpress'); ?>>শুধু WordPress (ফর্ম / অর্ডার ফর্ম)</option>
                                </select>
                                <?php self::hint('WooCommerce দিয়ে প্রোডাক্ট আর কার্ট থাকলে <b>WooCommerce</b>। WooCommerce ছাড়া সাইটে (ল্যান্ডিং পেজ, ফর্ম দিয়ে অর্ডার) <b>শুধু WordPress</b> — তখন প্রোডাক্ট আর দাম অ্যাডমিন থেকে আসে।'); ?>
                            </td>
                        </tr>
                        <?php
                        self::text('api_url', 'Admin API URL', 'অ্যাডমিন প্যানেল → Website Connect → <b>Key ও সেটআপ লিংক</b> এর <b>API base URL</b> থেকে শুরুর অংশ, শেষে /api/v1 ছাড়া। যেমন: https://api.example.com', 'https://api.example.com', 'url');
                        self::text('api_key', 'API key', 'একই জায়গার <b>API key</b> (sk_ দিয়ে শুরু)। অ্যাডমিনে Connection বানানোর সময় ধরন <b>WordPress plugin</b> বেছে নিন। আগে সেভ করা থাকলে খালি রাখুন।');
                        ?>
                    </table>
                </div>

                <div class="sac-card sac-mode-only" data-mode="woocommerce">
                    <h2>২. WooCommerce</h2>
                    <table class="form-table" role="presentation">
                        <tr>
                            <th>প্রোডাক্ট পাঠাবে</th>
                            <td>
                                <label><input type="checkbox" name="send_products" value="1" <?php checked($s['send_products'], '1'); ?>> প্রোডাক্ট বানালে, বদলালে বা স্টক বদলালে অ্যাডমিনে পাঠাবে</label>
                                <?php self::hint('বন্ধ রাখলে প্রোডাক্ট শুধু নিচের বাটন বা অ্যাডমিনের Product sync বাটনে যাবে। অর্ডার সব সময় যায়।'); ?>
                            </td>
                        </tr>
                    </table>
                    <p class="sac-hint">অর্ডার নিজে থেকে যায়: চেকআউট হলে, অনলাইন পেমেন্ট সম্পন্ন হলে, অথবা আপনি নিজে অর্ডার বানালে। Pending payment, Failed, Cancelled অর্ডার যায় না।</p>
                </div>

                <div class="sac-card sac-mode-only" data-mode="wordpress">
                    <h2>২. অর্ডার কোথা থেকে আসবে</h2>
                    <table class="form-table" role="presentation">
                        <tr>
                            <th><label for="sac_form_source">অর্ডার ফর্ম</label></th>
                            <td>
                                <select id="sac_form_source" name="form_source">
                                    <option value="shortcode" <?php selected($s['form_source'], 'shortcode'); ?>>এই প্লাগইনের অর্ডার ফর্ম (শর্টকোড)</option>
                                    <option value="cf7" <?php selected($s['form_source'], 'cf7'); ?>>Contact Form 7</option>
                                    <option value="elementor" <?php selected($s['form_source'], 'elementor'); ?>>Elementor Pro Form</option>
                                    <option value="wpforms" <?php selected($s['form_source'], 'wpforms'); ?>>WPForms</option>
                                    <option value="fluent" <?php selected($s['form_source'], 'fluent'); ?>>Fluent Forms</option>
                                </select>
                                <?php self::hint('<b>শর্টকোড</b>: যেকোনো পেজে <span class="sac-code">[store_admin_order_form]</span> বসান — অ্যাডমিনের সব প্রোডাক্ট ড্রপডাউনে আসবে। একটি প্রোডাক্টের ল্যান্ডিং পেজে <span class="sac-code">[store_admin_order_form sku="SKU"]</span>। শর্টকোড সব মোডেই কাজ করে।<br>অন্য ফর্ম প্লাগইন বেছে নিলে নিচে তার ঘরগুলোর নাম মিলিয়ে দিন।'); ?>
                            </td>
                        </tr>
                    </table>

                    <table class="form-table sac-fields" role="presentation">
                        <?php
                        self::text('form_ids', 'কোন ফর্ম (ID)', 'শুধু এই ফর্মগুলো অর্ডার হিসেবে যাবে, কমা দিয়ে আলাদা করুন (যেমন: 12, 45)। খালি রাখলে মোবাইল নম্বর আর প্রোডাক্ট থাকা সব ফর্ম যাবে।', '12, 45');
                        self::text('f_name', 'নামের ঘর', 'ফর্মে নামের ঘরের নাম / ID / লেবেল। Contact Form 7 এ যেমন <span class="sac-code">your-name</span>।', 'your-name');
                        self::text('f_phone', 'মোবাইলের ঘর *', 'মোবাইল নম্বরের ঘর। এটা ছাড়া অর্ডার যায় না।', 'your-phone');
                        self::text('f_address', 'ঠিকানার ঘর', 'পূর্ণ ঠিকানার ঘর।', 'your-address');
                        self::text('f_city', 'এলাকা / জেলার ঘর', 'থাকলে দিন — এটা দেখে ঢাকার ভিতরে না বাইরে ডেলিভারি চার্জ ঠিক হয়।', 'your-city');
                        self::text('f_product', 'প্রোডাক্টের ঘর', 'যে ঘরে প্রোডাক্টের SKU বা হুবহু নাম থাকে (অ্যাডমিনের প্রোডাক্টের সাথে মিলতে হবে)। ফর্মে প্রোডাক্টের ঘর না থাকলে নিচের <b>ডিফল্ট প্রোডাক্ট SKU</b> দিন।', 'product');
                        self::text('f_quantity', 'পরিমাণের ঘর', 'না থাকলে ১টি ধরা হয়।', 'quantity');
                        self::text('f_note', 'নোটের ঘর', 'কাস্টমারের নোট (অ্যাডমিনে ভেতরের নোটে যায়, কুরিয়ারে নয়)।', 'your-message');
                        self::text('default_sku', 'ডিফল্ট প্রোডাক্ট SKU', 'এক প্রোডাক্টের ল্যান্ডিং পেজের ফর্মে প্রোডাক্টের ঘর না থাকলে এই SKU এর প্রোডাক্ট ধরা হবে।', 'SERUM-30');
                        ?>
                    </table>

                    <table class="form-table" role="presentation">
                        <?php
                        self::text('shipping_inside', 'ঢাকার ভিতরে ডেলিভারি চার্জ', 'টাকায়। শর্টকোড ফর্ম আর অন্য ফর্ম দুটোতেই লাগে।', '70', 'number');
                        self::text('shipping_outside', 'ঢাকার বাইরে ডেলিভারি চার্জ', 'টাকায়।', '130', 'number');
                        self::text('inside_words', 'ঢাকার ভিতর বোঝার শব্দ', 'ঠিকানা বা এলাকায় এই শব্দ থাকলে ঢাকার ভিতরের চার্জ। কমা দিয়ে আলাদা।', 'dhaka,ঢাকা');
                        self::text('success_text', 'অর্ডারের পর মেসেজ', 'শর্টকোড ফর্মে অর্ডার হলে কাস্টমার এই লেখা দেখবে।');
                        ?>
                    </table>
                    <p class="sac-hint">দাম অ্যাডমিনের প্রোডাক্ট থেকে নেওয়া হয় — ফর্মে দাম লাগে না।</p>
                </div>

                <p><button type="submit" class="button button-primary button-large">সেভ করুন ও যুক্ত করুন</button></p>
            </form>

            <div class="sac-card">
                <h2>কাজের বাটন</h2>
                <form method="post" action="<?php echo esc_url(admin_url('admin-post.php')); ?>" style="display:inline-block;margin-right:6px">
                    <?php wp_nonce_field('sac_test'); ?><input type="hidden" name="action" value="sac_test">
                    <button class="button">সংযোগ পরীক্ষা</button>
                </form>
                <form method="post" action="<?php echo esc_url(admin_url('admin-post.php')); ?>" style="display:inline-block;margin-right:6px">
                    <?php wp_nonce_field('sac_resend'); ?><input type="hidden" name="action" value="sac_resend">
                    <button class="button">ব্যর্থ অর্ডার আবার পাঠান</button>
                </form>
                <?php if ($mode === 'woocommerce' && $woo_on) : ?>
                    <button type="button" class="button" id="sac-bulk">সব প্রোডাক্ট এখনই পাঠান</button>
                    <span id="sac-bulk-msg" class="sac-hint" style="display:inline-block;margin-left:8px"></span>
                    <?php self::hint('প্রথমবার একবার চাপুন — সব প্রোডাক্ট (ছবি, দাম, স্টক, ভ্যারিয়েন্ট) অ্যাডমিনে যাবে। অনেক প্রোডাক্ট হলে কয়েক মিনিট লাগতে পারে, পেজ খোলা রাখুন।'); ?>
                <?php endif; ?>
            </div>

            <div class="sac-card">
                <h2>শেষ পাঠানো অর্ডার</h2>
                <table class="widefat striped sac-table">
                    <thead><tr><th>সময় (UTC)</th><th>ওয়েবসাইটের অর্ডার</th><th>অবস্থা</th><th>অ্যাডমিনের অর্ডার</th><th>অ্যাডমিনে স্ট্যাটাস</th><th>চেষ্টা</th><th>সমস্যা</th></tr></thead>
                    <tbody>
                    <?php $rows = SAC_Core::recent(30); if (!$rows) : ?>
                        <tr><td colspan="7">এখনো কোনো অর্ডার পাঠানো হয়নি।</td></tr>
                    <?php else : foreach ($rows as $r) :
                        $cls = $r->status === 'sent' ? 'sac-ok' : ($r->status === 'failed' ? 'sac-bad' : 'sac-wait');
                        $lbl = $r->status === 'sent' ? 'পাঠানো' : ($r->status === 'failed' ? 'ব্যর্থ' : 'অপেক্ষায়'); ?>
                        <tr>
                            <td><?php echo esc_html($r->created_at); ?></td>
                            <td>#<?php echo esc_html($r->ref); ?></td>
                            <td><span class="sac-tag <?php echo esc_attr($cls); ?>"><?php echo esc_html($lbl); ?></span></td>
                            <td><?php echo esc_html($r->admin_order ?: '—'); ?></td>
                            <td><?php echo esc_html($r->remote_status ?: '—'); ?></td>
                            <td><?php echo (int) $r->attempts; ?></td>
                            <td style="color:#be123c"><?php echo esc_html($r->last_error ?: ''); ?></td>
                        </tr>
                    <?php endforeach; endif; ?>
                    </tbody>
                </table>
                <?php self::hint('অপেক্ষায় = অ্যাডমিন সাময়িক পাওয়া যায়নি, ৫ মিনিট পর পর আবার চেষ্টা হবে। ব্যর্থ = অ্যাডমিন অর্ডারটা নেয়নি (কারণ পাশে লেখা) — ঠিক করে “ব্যর্থ অর্ডার আবার পাঠান” চাপুন।'); ?>
            </div>
        </div>
        <script>
        (function(){
            var sel=document.getElementById('sac_mode');
            function show(){document.querySelectorAll('.sac-mode-only').forEach(function(el){el.style.display=el.dataset.mode===sel.value?'block':'none';});
                var src=document.getElementById('sac_form_source');var f=document.querySelector('.sac-fields');if(src&&f){f.style.display=src.value==='shortcode'?'none':'';}}
            sel.addEventListener('change',show);var src=document.getElementById('sac_form_source');if(src)src.addEventListener('change',show);show();
            var b=document.getElementById('sac-bulk');if(!b)return;var msg=document.getElementById('sac-bulk-msg');
            b.addEventListener('click',function(){b.disabled=true;var total=0;
                function run(page){msg.textContent='পাঠানো হচ্ছে… '+total+' টি';var d=new FormData();d.append('action','sac_bulk_products');d.append('page',page);d.append('nonce',<?php echo wp_json_encode(wp_create_nonce('sac_admin')); ?>);
                    fetch(ajaxurl,{method:'POST',body:d,credentials:'same-origin'}).then(function(r){return r.json()}).then(function(r){
                        if(!r.success){msg.style.color='#be123c';msg.textContent='থেমে গেছে: '+((r.data&&r.data.message)||'');b.disabled=false;return;}
                        total+=r.data.sent;if(r.data.more){run(page+1);}else{msg.style.color='#047857';msg.textContent='শেষ — '+total+' টি প্রোডাক্ট পাঠানো হয়েছে।';b.disabled=false;}
                    }).catch(function(){msg.style.color='#be123c';msg.textContent='ইন্টারনেট সমস্যা, আবার চাপুন।';b.disabled=false;});}
                run(1);});
        })();
        </script>
        <?php
    }
}
