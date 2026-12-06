const axios = require('axios');
const BaseCourierService = require('./baseCourierService');
const courierConfig = require('./courierConfig');

/*
 * Steadfast API v1 (https://portal.packzy.com/api/v1). Every call sends Api-Key + Secret-Key;
 * there is no login or token.
 *
 * Lockout: Steadfast refuses a client for 60 minutes (429) after 10 failed calls (401) in
 * 5 minutes, correct keys included. So after a 401/403 every Steadfast call here pauses for
 * AUTH_PAUSE_MS, or until the keys are changed in Courier Setup, instead of hammering it.
 */
const AUTH_PAUSE_MS = 15 * 60 * 1000;
let authFailure = null; // { until, version, message }

const clip = (v, n) => (v === undefined || v === null ? '' : String(v).trim().slice(0, n));

/** One readable sentence for a Steadfast error answer */
function explain(status, data) {
    const said = data && typeof data === 'object' ? (data.message || data.error || '') : '';
    const tail = said ? ` Steadfast said: "${said}".` : '';
    if (status === 401) return `Steadfast rejected the API Key / Secret Key (401). Check them in Courier Setup.${tail}`;
    if (status === 403) return `Steadfast account is not allowed right now (403): an inactive account, or ownership (KYC) details need resubmitting.${tail}`;
    if (status === 429) return `Steadfast says too many requests (429). Wait a while and try again.${tail}`;
    if (status === 404) return `Not found on Steadfast (404).${tail}`;
    if (status === 422 || status === 400) {
        const errors = data?.errors ? Object.values(data.errors).flat().join(' ') : '';
        return `Steadfast refused the request (${status}). ${errors || said || ''}`.trim();
    }
    return `Steadfast answered ${status}.${tail}`;
}

class SteadfastService extends BaseCourierService {
    constructor() {
        super('STEADFAST');
    }

    get apiKey() {
        return courierConfig.get('steadfast').apiKey;
    }

    get secretKey() {
        return courierConfig.get('steadfast').secretKey;
    }

    get baseUrl() {
        return (courierConfig.get('steadfast').baseUrl || courierConfig.STEADFAST_URL).replace(/\/+$/, '');
    }

    /** Why calls are paused (wrong keys), or null */
    authPause() {
        if (!authFailure) return null;
        if (authFailure.version !== courierConfig.version('steadfast') || Date.now() >= authFailure.until) {
            authFailure = null;
            return null;
        }
        return authFailure;
    }

    clearAuthPause() {
        authFailure = null;
    }

    /**
     * Get Axios request headers with Steadfast authentication
     */
    _getHeaders() {
        if (!this.apiKey || !this.secretKey) {
            throw new Error("Steadfast is not set up. Add the API Key and Secret Key in Courier -> Courier Setup.");
        }
        return {
            'Api-Key': this.apiKey,
            'Secret-Key': this.secretKey,
            'Content-Type': 'application/json',
            'Accept': 'application/json'
        };
    }

    /**
     * Every Steadfast call goes through here.
     * Returns the response for 2xx/4xx-with-body the caller handles itself (handled: [codes]);
     * throws a readable error for anything else.
     */
    async request(method, path, { data, timeout = 15000, handled = [] } = {}) {
        const pause = this.authPause();
        if (pause) {
            const mins = Math.max(1, Math.ceil((pause.until - Date.now()) / 60000));
            throw Object.assign(new Error(`${pause.message} Steadfast calls are paused for ${mins} more min so the account is not locked; saving new keys in Courier Setup resumes them.`), { status: pause.status, paused: true });
        }
        const res = await axios({
            method, url: `${this.baseUrl}${path}`, data,
            headers: this._getHeaders(), timeout,
            validateStatus: (s) => s < 500,
        });
        if (res.status === 401 || res.status === 403) {
            const message = explain(res.status, res.data);
            authFailure = { until: Date.now() + AUTH_PAUSE_MS, version: courierConfig.version('steadfast'), message, status: res.status };
            console.error(`[steadfast] ${message} Pausing calls for ${AUTH_PAUSE_MS / 60000} min.`);
            throw Object.assign(new Error(message), { status: res.status });
        }
        if (res.status >= 400 && !handled.includes(res.status)) {
            throw Object.assign(new Error(explain(res.status, res.data)), { status: res.status, data: res.data });
        }
        return res;
    }

    /**
     * Clean and format 11-digit Bangladeshi mobile number
     */
    _formatPhoneNumber(phone) {
        if (!phone) return '';
        let cleaned = String(phone).replace(/\D/g, '');
        // +8801XXXXXXXXX / 8801XXXXXXXXX -> 01XXXXXXXXX
        if (cleaned.startsWith('880') && cleaned.length === 13) {
            cleaned = cleaned.substring(2);
        }
        return cleaned;
    }

    /**
     * Create shipment / consignment on Steadfast (POST /create_order)
     */
    async createShipment({
        invoice,
        recipientName,
        recipientPhone,
        recipientAddress,
        codAmount = 0,
        note = '',
        deliveryType = 0,
        alternativePhone = '',
        itemDescription = '',
        totalLot,
    }) {
        try {
            const formattedPhone = this._formatPhoneNumber(recipientPhone);

            if (!invoice) {
                throw new Error("Invoice / Order number is required for Steadfast shipment creation.");
            }
            // Steadfast: letters, digits, hyphens and underscores only, up to 100 characters
            const inv = String(invoice).trim();
            if (!/^[A-Za-z0-9_-]{1,100}$/.test(inv)) {
                throw new Error(`Invoice "${inv}" can only have letters, digits, - and _ (max 100) for Steadfast.`);
            }
            if (!recipientName || recipientName.trim().length === 0) {
                throw new Error("Recipient name is required.");
            }
            if (!/^01\d{9}$/.test(formattedPhone)) {
                throw new Error(`Valid 11-digit recipient phone number (01XXXXXXXXX) is required. Provided: ${recipientPhone}`);
            }
            if (!recipientAddress || recipientAddress.trim().length === 0) {
                throw new Error("Recipient address is required.");
            }
            const cod = Math.max(0, parseFloat(codAmount) || 0);
            if (cod > 1000000) throw new Error("Steadfast COD amount can be at most 1,000,000.");

            const payload = {
                invoice: inv,
                recipient_name: clip(recipientName, 100),
                recipient_phone: formattedPhone,
                recipient_address: clip(recipientAddress, 490),
                cod_amount: cod,
                note: clip(note, 480),
                delivery_type: deliveryType === 1 ? 1 : 0,
            };
            const alt = this._formatPhoneNumber(alternativePhone);
            if (/^01\d{9}$/.test(alt) && alt !== formattedPhone) payload.alternative_phone = alt;
            if (itemDescription) payload.item_description = clip(itemDescription, 255);
            if (Number(totalLot) > 0) payload.total_lot = Math.floor(Number(totalLot));

            const response = await this.request('post', '/create_order', { data: payload, handled: [400, 422] });
            const body = response.data || {};

            if (body.status === 200 && body.consignment) {
                const consignment = body.consignment;
                return {
                    success: true,
                    consignmentId: String(consignment.consignment_id || ''),
                    trackingCode: String(consignment.tracking_code || ''),
                    trackingLink: consignment.tracking_link || null,
                    invoice: String(consignment.invoice || inv),
                    courierStatus: consignment.status || 'in_review',
                    normalizedStatus: this.normalizeStatus(consignment.status || 'in_review'),
                    serviceAlert: body.service_alert || null,
                    raw: body
                };
            }

            // Refused: {"status": 400, "code"?: "...", "message"?: "...", "errors": {field: [..]}}
            if (body.code === 'SERVICE_TEMPORARILY_SUSPENDED') {
                throw new Error(`Courier service to this address is suspended right now: ${body.message || 'service disruption'}. Do not retry until it is lifted.`);
            }
            if (body.code === 'SERVICE_AVAILABILITY_UNAVAILABLE') {
                throw new Error('Steadfast could not check service availability just now. Send the same order again in a moment.');
            }
            const errors = body.errors && typeof body.errors === 'object' ? Object.values(body.errors).flat().join(' ') : '';
            throw new Error(errors || body.message || 'Failed to create consignment in Steadfast');
        } catch (error) {
            console.error("Steadfast createShipment error:", error.message);
            throw new Error(`Steadfast API Error: ${error.message}`);
        }
    }

    /** Status answer -> our shape (one place for the four status lookups) */
    _statusResult(data) {
        const deliveryStatus = data?.delivery_status || 'unknown';
        return {
            success: true,
            deliveryStatus,
            normalizedStatus: this.normalizeStatus(deliveryStatus),
            isReturned: this.isReturnedStatus(deliveryStatus),
            raw: data
        };
    }

    async _status(path, label) {
        try {
            const response = await this.request('get', path, { timeout: 10000 });
            if (response.data?.status !== 200) throw new Error(response.data?.message || 'No status in the answer');
            return this._statusResult(response.data);
        } catch (error) {
            console.error(`Steadfast ${label} error:`, error.message);
            throw new Error(`Steadfast status check failed: ${error.message}`);
        }
    }

    /**
     * Status by consignment ID (GET /status_by_cid/{id})
     */
    async getStatusByConsignmentId(consignmentId) {
        if (!consignmentId) throw new Error("Consignment ID is required.");
        return this._status(`/status_by_cid/${encodeURIComponent(consignmentId)}`, `status for CID ${consignmentId}`);
    }

    /**
     * Status by tracking code (GET /status_by_trackingcode/{code})
     */
    async getStatusByTrackingCode(trackingCode) {
        if (!trackingCode) throw new Error("Tracking code is required.");
        return this._status(`/status_by_trackingcode/${encodeURIComponent(trackingCode)}`, `status for tracking ${trackingCode}`);
    }

    /**
     * Status by invoice (GET /status_by_invoice/{invoice})
     */
    async getStatusByInvoice(invoice) {
        if (!invoice) throw new Error("Invoice number is required.");
        return this._status(`/status_by_invoice/${encodeURIComponent(invoice)}`, `status for invoice ${invoice}`);
    }

    /**
     * Every tracking step of a parcel (GET /trackings_by_invoice/{invoice})
     */
    async getTrackingsByInvoice(invoice) {
        const response = await this.request('get', `/trackings_by_invoice/${encodeURIComponent(invoice)}`, { timeout: 10000 });
        return Array.isArray(response.data?.tracking) ? response.data.tracking : [];
    }

    /**
     * Get current merchant account balance (GET /get_balance)
     */
    async getBalance() {
        try {
            const response = await this.request('get', '/get_balance', { timeout: 10000 });
            if (response.data && response.data.status === 200) {
                return {
                    success: true,
                    balance: parseFloat(response.data.current_balance) || 0,
                    raw: response.data
                };
            }
            throw new Error(response.data?.message || "Unable to fetch balance from Steadfast.");
        } catch (error) {
            console.error("Steadfast getBalance error:", error.message);
            throw new Error(`Steadfast balance check failed: ${error.message}`);
        }
    }

    /**
     * Customer delivery record (GET /fraud_check/score/{phone}).
     * Ratios are whole percents of FINISHED parcels and null when nothing has finished.
     * delivered_count / cancelled_count are null ("not shown") unless the merchant books regularly.
     * 429 = the per-merchant check limit is used up (handled by the caller).
     */
    async fraudScore(phone) {
        const response = await this.request('get', `/fraud_check/score/${encodeURIComponent(phone)}`, { handled: [429] });
        if (response.status === 429) {
            throw Object.assign(new Error(explain(429, response.data).replace('Wait a while and try again.', 'The fraud-check limit is used up for now (it grows with how many parcels you book).')), { status: 429 });
        }
        if (!response.data || typeof response.data !== 'object' || !('delivery_ratio' in response.data)) {
            throw new Error(response.data?.message || 'Unexpected answer from Steadfast');
        }
        return response.data;
    }

    /**
     * Normalize Steadfast delivery statuses to standard system ShipmentStatus.
     * "*_approval_pending" is the rider's word, not Steadfast's yet: the parcel is still in
     * progress, so nothing is settled until delivered / partial_delivered / cancelled.
     */
    normalizeStatus(rawStatus) {
        if (!rawStatus) return 'Pending';
        // Webhooks send "Partial Delivered"; the status API sends partial_delivered
        const lower = String(rawStatus).toLowerCase().trim().replace(/[\s-]+/g, '_');

        if (lower.endsWith('_approval_pending')) return 'InTransit';
        // partial_delivered_return_*: part was delivered, only the rest comes back
        if (lower.startsWith('partial_delivered')) return 'PartialDelivered';
        if (lower.includes('return')) return 'Returned';
        if (lower === 'in_review') return 'InReview';
        if (lower === 'pending') return 'Pending';
        if (lower === 'delivered') return 'Delivered';
        if (lower === 'partial_delivered') return 'PartialDelivered';
        if (lower === 'cancelled') return 'Cancelled';
        if (lower === 'hold' || lower === 'exceptional') return 'Hold';
        if (lower === 'in_transit' || lower === 'picked' || lower === 'received_by_hub') return 'InTransit';

        return 'InTransit';
    }

    /**
     * Confirmed return or cancellation, where items should go back to inventory.
     * Not for "*_approval_pending" (unconfirmed).
     */
    isReturnedStatus(status) {
        if (!status) return false;
        const lower = String(status).toLowerCase().trim().replace(/[\s-]+/g, '_');
        if (lower.endsWith('_approval_pending') || lower.startsWith('partial_delivered')) return false;
        return lower.includes('return') || lower.includes('cancel');
    }
}

SteadfastService.explain = explain;
module.exports = SteadfastService;
