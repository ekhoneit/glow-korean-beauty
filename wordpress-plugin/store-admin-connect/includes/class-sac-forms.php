<?php
// WordPress mode (no WooCommerce): orders come from our order form shortcode or from a form plugin
// (Contact Form 7, Elementor Pro, WPForms, Fluent Forms). Products and prices live in the admin.
if (!defined('ABSPATH')) {
    exit;
}

class SAC_Forms
{
    public static function init()
    {
        add_shortcode('store_admin_order_form', [__CLASS__, 'shortcode']);
        add_action('wp_ajax_sac_place_order', [__CLASS__, 'ajax_place_order']);
        add_action('wp_ajax_nopriv_sac_place_order', [__CLASS__, 'ajax_place_order']);

        $source = SAC_Core::get('form_source');
        if ($source === 'cf7') {
            add_action('wpcf7_mail_sent', function ($form) {
                if (!class_exists('WPCF7_Submission')) {
                    return;
                }
                $sub = WPCF7_Submission::get_instance();
                if ($sub && self::form_allowed($form->id())) {
                    self::from_fields($sub->get_posted_data(), 'cf7-' . $form->id());
                }
            });
        } elseif ($source === 'elementor') {
            add_action('elementor_pro/forms/new_record', function ($record) {
                $fields = [];
                foreach ((array) $record->get('fields') as $id => $f) {
                    $fields[$id] = $f['value'] ?? '';
                    if (!empty($f['title'])) {
                        $fields[$f['title']] = $f['value'] ?? '';
                    }
                }
                $formId = $record->get_form_settings('id');
                if (self::form_allowed($formId)) {
                    self::from_fields($fields, 'el-' . $formId);
                }
            }, 10, 1);
        } elseif ($source === 'wpforms') {
            add_action('wpforms_process_complete', function ($fields, $entry, $form_data) {
                $out = [];
                foreach ((array) $fields as $id => $f) {
                    $out[(string) $id] = $f['value'] ?? '';
                    if (!empty($f['name'])) {
                        $out[$f['name']] = $f['value'] ?? '';
                    }
                }
                if (self::form_allowed($form_data['id'] ?? '')) {
                    self::from_fields($out, 'wpf-' . ($form_data['id'] ?? ''));
                }
            }, 10, 3);
        } elseif ($source === 'fluent') {
            add_action('fluentform/submission_inserted', function ($entryId, $formData, $form) {
                if (self::form_allowed($form->id ?? '')) {
                    self::from_fields((array) $formData, 'ff-' . $entryId);
                }
            }, 10, 3);
        }
    }

    private static function form_allowed($id)
    {
        $ids = array_filter(array_map('trim', explode(',', (string) SAC_Core::get('form_ids'))));
        return !$ids || in_array((string) $id, $ids, true);
    }

    /** a value from submitted fields by the name set in settings (exact name, then without case / spaces) */
    private static function pick($fields, $key)
    {
        $key = trim((string) $key);
        if ($key === '') {
            return '';
        }
        $norm = function ($s) {
            return strtolower(preg_replace('/[\s_\-]+/', '', (string) $s));
        };
        foreach ($fields as $k => $v) {
            if ((string) $k === $key || $norm($k) === $norm($key)) {
                if (is_array($v)) {
                    $v = implode(', ', array_filter(array_map('strval', $v)));
                }
                return trim(wp_strip_all_tags((string) $v));
            }
        }
        return '';
    }

    private static function shipping_for($city, $address)
    {
        $words = array_filter(array_map('trim', explode(',', mb_strtolower((string) SAC_Core::get('inside_words')))));
        $text = mb_strtolower($city . ' ' . $address);
        foreach ($words as $w) {
            if ($w !== '' && mb_strpos($text, $w) !== false) {
                return (float) SAC_Core::get('shipping_inside');
            }
        }
        return (float) SAC_Core::get('shipping_outside');
    }

    /** a form plugin's submission -> an order (price comes from the admin's product) */
    public static function from_fields($fields, $ref_prefix)
    {
        if (!SAC_Core::ready()) {
            return null;
        }
        $phone = SAC_Core::local_phone(self::pick($fields, SAC_Core::get('f_phone')));
        if (strlen($phone) < 10) {
            return null; // not an order form (no mobile number)
        }
        $product = self::pick($fields, SAC_Core::get('f_product')) ?: SAC_Core::get('default_sku');
        if ($product === '') {
            return null;
        }
        $qty = max(1, (int) self::pick($fields, SAC_Core::get('f_quantity')) ?: 1);
        $city = self::pick($fields, SAC_Core::get('f_city'));
        $address = self::pick($fields, SAC_Core::get('f_address'));
        $ref = $ref_prefix . '-' . substr(md5($phone . '|' . $product . '|' . microtime(true)), 0, 10);
        $payload = [
            'id' => $ref,
            'number' => $ref,
            'createdAt' => gmdate('c'),
            'status' => 'new',
            'customer' => ['name' => self::pick($fields, SAC_Core::get('f_name')) ?: 'Customer', 'phone' => $phone],
            'address' => ['address' => $address, 'city' => $city, 'district' => $city],
            'items' => [['sku' => $product, 'name' => $product, 'quantity' => $qty, 'price' => 0]],
            'shippingCost' => self::shipping_for($city, $address),
            'discount' => 0,
            'paymentMethod' => 'cod',
            'paid' => false,
            'note' => self::pick($fields, SAC_Core::get('f_note')),
        ];
        return SAC_Core::enqueue_order($ref, $payload);
    }

    // ------------------------------------------------------------ order form shortcode
    private static function catalog()
    {
        $cached = get_transient('sac_catalog');
        if (is_array($cached)) {
            return $cached;
        }
        $r = SAC_Core::api('GET', '/catalog', null, 15);
        $list = $r['ok'] && !empty($r['data']['data']) ? $r['data']['data'] : [];
        set_transient('sac_catalog', $list, $r['ok'] ? 10 * MINUTE_IN_SECONDS : MINUTE_IN_SECONDS);
        return $list;
    }

    /**
     * [store_admin_order_form]                 every product in a dropdown
     * [store_admin_order_form sku="SERUM-30"]  one fixed product (landing page)
     * [store_admin_order_form title="অর্ডার করুন" button="অর্ডার কনফার্ম করুন"]
     */
    public static function shortcode($atts)
    {
        $a = shortcode_atts(['sku' => '', 'title' => 'অর্ডার করতে নিচের তথ্য দিন', 'button' => 'অর্ডার কনফার্ম করুন'], $atts);
        wp_enqueue_style('sac-hind-siliguri', 'https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&display=swap', [], null);
        $products = self::catalog();
        if ($a['sku'] !== '') {
            $products = array_values(array_filter($products, function ($p) use ($a) {
                if (strcasecmp((string) $p['sku'], $a['sku']) === 0) {
                    return true;
                }
                foreach ($p['variants'] as $v) {
                    if (strcasecmp((string) $v['sku'], $a['sku']) === 0) {
                        return true;
                    }
                }
                return false;
            }));
        }
        if (!$products) {
            return '<p style="font-family:\'Hind Siliguri\',sans-serif">প্রোডাক্ট লোড হয়নি। একটু পরে আবার চেষ্টা করুন।</p>';
        }
        $options = [];
        foreach ($products as $p) {
            if (!empty($p['variants'])) {
                foreach ($p['variants'] as $v) {
                    $options[] = ['value' => 'v:' . $v['id'], 'label' => $p['name'] . ' — ' . $v['label'], 'price' => $v['price']];
                }
            } else {
                $options[] = ['value' => 'p:' . $p['id'], 'label' => $p['name'], 'price' => $p['price']];
            }
        }
        $uid = 'sac' . wp_rand(1000, 9999);
        $inside = (float) SAC_Core::get('shipping_inside');
        $outside = (float) SAC_Core::get('shipping_outside');
        ob_start();
        ?>
        <form id="<?php echo esc_attr($uid); ?>" class="sac-form" style="font-family:'Hind Siliguri',sans-serif;max-width:520px;margin:0 auto;padding:18px;border:1px solid #e5e7eb;border-radius:6px;background:#fff">
            <h3 style="margin:0 0 12px;font-size:18px;font-weight:700"><?php echo esc_html($a['title']); ?></h3>
            <style>
                #<?php echo esc_attr($uid); ?> label{display:block;font-size:14px;font-weight:600;margin:10px 0 4px}
                #<?php echo esc_attr($uid); ?> input,#<?php echo esc_attr($uid); ?> select,#<?php echo esc_attr($uid); ?> textarea{width:100%;padding:9px 10px;border:1px solid #d1d5db;border-radius:4px;font-family:inherit;font-size:15px;box-sizing:border-box}
                #<?php echo esc_attr($uid); ?> button{margin-top:14px;width:100%;padding:11px;border:0;border-radius:4px;background:#B88348;color:#fff;font-weight:700;font-size:16px;font-family:inherit;cursor:pointer}
                #<?php echo esc_attr($uid); ?> .sac-sum{margin-top:12px;font-size:14px;line-height:1.7;background:#f9fafb;border:1px solid #eee;border-radius:4px;padding:8px 10px}
                #<?php echo esc_attr($uid); ?> .sac-msg{margin-top:10px;font-size:14px}
            </style>
            <label>আপনার নাম *</label>
            <input name="name" required placeholder="পূর্ণ নাম">
            <label>মোবাইল নম্বর *</label>
            <input name="phone" required inputmode="tel" placeholder="01XXXXXXXXX">
            <label>সম্পূর্ণ ঠিকানা *</label>
            <textarea name="address" required rows="2" placeholder="বাসা, রোড, এলাকা, থানা"></textarea>
            <label>ডেলিভারি এলাকা *</label>
            <select name="area" required>
                <option value="inside">ঢাকার ভিতরে (৳<?php echo esc_html($inside); ?>)</option>
                <option value="outside">ঢাকার বাইরে (৳<?php echo esc_html($outside); ?>)</option>
            </select>
            <label>প্রোডাক্ট *</label>
            <select name="product" required>
                <?php foreach ($options as $o) : ?>
                    <option value="<?php echo esc_attr($o['value']); ?>" data-price="<?php echo esc_attr($o['price']); ?>"><?php echo esc_html($o['label'] . ' — ৳' . $o['price']); ?></option>
                <?php endforeach; ?>
            </select>
            <label>পরিমাণ</label>
            <input name="quantity" type="number" min="1" max="50" value="1">
            <label>নোট (ইচ্ছামতো)</label>
            <input name="note" placeholder="যেমন: সন্ধ্যায় কল দিন">
            <div class="sac-sum"></div>
            <button type="submit"><?php echo esc_html($a['button']); ?></button>
            <div class="sac-msg"></div>
        </form>
        <script>
        (function(){
            var f=document.getElementById(<?php echo wp_json_encode($uid); ?>);if(!f)return;
            var ship={inside:<?php echo wp_json_encode($inside); ?>,outside:<?php echo wp_json_encode($outside); ?>};
            function sum(){var o=f.product.options[f.product.selectedIndex];var p=parseFloat(o?o.dataset.price:0)||0;var q=Math.max(1,parseInt(f.quantity.value)||1);var s=ship[f.area.value]||0;
                f.querySelector('.sac-sum').innerHTML='প্রোডাক্ট: ৳'+(p*q)+'<br>ডেলিভারি চার্জ: ৳'+s+'<br><b>মোট: ৳'+(p*q+s)+'</b> (ক্যাশ অন ডেলিভারি)';}
            ['change','input'].forEach(function(e){f.addEventListener(e,sum)});sum();
            f.addEventListener('submit',function(e){e.preventDefault();var b=f.querySelector('button'),m=f.querySelector('.sac-msg');b.disabled=true;m.style.color='#374151';m.textContent='পাঠানো হচ্ছে…';
                var d=new FormData(f);d.append('action','sac_place_order');d.append('nonce',<?php echo wp_json_encode(wp_create_nonce('sac_order')); ?>);
                fetch(<?php echo wp_json_encode(admin_url('admin-ajax.php')); ?>,{method:'POST',body:d,credentials:'same-origin'}).then(function(r){return r.json()}).then(function(r){
                    if(r&&r.success){f.innerHTML='<div style="padding:14px;text-align:center;font-size:16px;line-height:1.7">'+r.data.message+'</div>';}
                    else{b.disabled=false;m.style.color='#be123c';m.textContent=(r&&r.data&&r.data.message)||'অর্ডার পাঠানো যায়নি, আবার চেষ্টা করুন।';}
                }).catch(function(){b.disabled=false;m.style.color='#be123c';m.textContent='ইন্টারনেট সমস্যা, আবার চেষ্টা করুন।';});
            });
        })();
        </script>
        <?php
        return ob_get_clean();
    }

    public static function ajax_place_order()
    {
        check_ajax_referer('sac_order', 'nonce');
        $name = sanitize_text_field(wp_unslash($_POST['name'] ?? ''));
        $phone = SAC_Core::local_phone(sanitize_text_field(wp_unslash($_POST['phone'] ?? '')));
        $address = sanitize_textarea_field(wp_unslash($_POST['address'] ?? ''));
        $area = ($_POST['area'] ?? '') === 'inside' ? 'inside' : 'outside';
        $product = sanitize_text_field(wp_unslash($_POST['product'] ?? ''));
        $qty = min(50, max(1, (int) ($_POST['quantity'] ?? 1)));
        $note = sanitize_text_field(wp_unslash($_POST['note'] ?? ''));
        if ($name === '' || $address === '') {
            wp_send_json_error(['message' => 'নাম আর ঠিকানা দিন।']);
        }
        if (!preg_match('/^01[3-9]\d{8}$/', $phone)) {
            wp_send_json_error(['message' => 'সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)।']);
        }
        if (!preg_match('/^(p|v):(\d+)$/', $product, $m)) {
            wp_send_json_error(['message' => 'প্রোডাক্ট বেছে নিন।']);
        }
        // the same person ordering the same product within 2 minutes is a double click
        $dupKey = 'sac_dup_' . md5($phone . $product);
        if (get_transient($dupKey)) {
            wp_send_json_success(['message' => esc_html(SAC_Core::get('success_text'))]);
        }
        $ref = 'wp-' . gmdate('ymdHis') . '-' . wp_rand(100, 999);
        $item = ['name' => '', 'quantity' => $qty, 'price' => 0];
        if ($m[1] === 'v') {
            $item['localVariantId'] = (int) $m[2];
        } else {
            $item['localProductId'] = (int) $m[2];
        }
        $id = SAC_Core::enqueue_order($ref, [
            'id' => $ref,
            'number' => $ref,
            'createdAt' => gmdate('c'),
            'status' => 'new',
            'customer' => ['name' => $name, 'phone' => $phone],
            'address' => ['address' => $address, 'city' => $area === 'inside' ? 'Dhaka' : '', 'district' => $area === 'inside' ? 'Dhaka' : ''],
            'items' => [$item],
            'shippingCost' => (float) SAC_Core::get($area === 'inside' ? 'shipping_inside' : 'shipping_outside'),
            'discount' => 0,
            'paymentMethod' => 'cod',
            'paid' => false,
            'note' => $note,
        ]);
        set_transient($dupKey, 1, 2 * MINUTE_IN_SECONDS);
        // send now so the customer sees the order number; if the admin is down the queue sends it later
        $row = SAC_Core::send_row($id);
        $msg = esc_html(SAC_Core::get('success_text'));
        if ($row && $row->status === 'sent' && $row->admin_order) {
            $msg .= '<br><b>অর্ডার নম্বর: ' . esc_html($row->admin_order) . '</b>';
        }
        wp_send_json_success(['message' => $msg]);
    }
}
