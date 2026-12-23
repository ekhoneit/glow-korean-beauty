const prisma = require('../utils/db.js');
const { generateNumber } = require('../utils/generateNumber.js');
const { errorResponse, successResponse } = require("../utils/responseHandler");
const { setStockContext, stockContextOp, actorOf } = require("../utils/stockContext");
const { readAdvanceInput, applyOrderAdvance, ADVANCE_METHODS } = require("../utils/orderAdvance");
const { confirmStamp } = require("../utils/orderConfirm");
const agentTime = require("../services/agentTime");
const { isAdminRequest, priceStoreItems } = require("../services/orderPricing");
const axios = require('axios');
// Abandoned/failed orders are handled via FollowUpTask

const normalizeOrderStatus = (status) => {
    if (!status) return undefined;
    const s = String(status).toLowerCase().replace(/[\s\-_]/g, '');
    const map = {
        pending: "Pending",
        confirmed: "Confirmed",
        processing: "Processing",
        readytoship: "ReadyToShip",
        incourier: "InCourier",
        shiplater: "ShipLater",
        hold: "Hold",
        returned: "Returned",
        preorder: "PreOrder",
        shipped: "Shipped",
        shipping: "Shipped",
        delivered: "Delivered",
        cancelled: "Cancelled",
        cancel: "Cancelled",
        missing: "Missing",
        lost: "Lost",
        fake: "Fake",
        trash: "Trash"
    };
    return map[s] || status;
};

const orderSource = require("../services/orderSource");

const createOrder = async (req, res) => {
    try {
        const orderNumber = await generateNumber("ORDER");

        let {
            customerId,
            shippingAddressId,
            orderDate,
            totalAmount,
            discount = 0,
            voucher_promo = 0,
            tax = 0,
            shippingCost = 0,
            grandTotal,
            paidAmount = 0,
            dueAmount,
            note = "",
            status = "Pending",
            paymentMethod = "COD",
            items = [],
            bundleItems = [],
            couponCode = null,
            couponDiscount = 0,
            pointsToRedeem = 0,
            pointsDiscount = 0
        } = req.body;

        // ============================================
        // BASIC VALIDATION
        // ============================================

        let customerIdInt = customerId ? parseInt(customerId) : null;
        let shippingAddressIdInt = shippingAddressId ? parseInt(shippingAddressId) : null;

        // Auto-create/find customer & address if customer info is provided (e.g. from Landing Page or Quick Checkout)
        if ((!customerIdInt || !shippingAddressIdInt) && req.body.customer && req.body.customer.phone) {
            const custPhone = String(req.body.customer.phone).replace(/\D/g, "");
            const custName = req.body.customer.fullName || req.body.shippingAddress?.recipientName || "Guest Customer";
            const custAddress = req.body.customer.address || req.body.shippingAddress?.address || "Address not provided";
            const custCity = req.body.customer.city || req.body.shippingAddress?.city || "Dhaka";

            let existingCustomer = await prisma.customer.findFirst({
                where: { phone: custPhone },
                include: { customerAddresses: true }
            });

            if (!existingCustomer) {
                const customerCode = await generateNumber("CUSTOMER");
                existingCustomer = await prisma.customer.create({
                    data: {
                        customerCode,
                        fullName: custName,
                        phone: custPhone,
                        status: true
                    },
                    include: { customerAddresses: true }
                });
            }

            customerIdInt = existingCustomer.id;

            // Check or create customerAddress
            let defaultAddress = existingCustomer.customerAddresses?.[0];
            if (!defaultAddress) {
                defaultAddress = await prisma.customerAddress.create({
                    data: {
                        customerId: customerIdInt,
                        recipientName: custName,
                        phoneNumber: custPhone,
                        address: custAddress,
                        upazila: custCity,
                        district: custCity,
                        division: "Dhaka",
                        city: custCity,
                        country: "Bangladesh",
                        type: "Home",
                        isDefault: true
                    }
                });
            }
            shippingAddressIdInt = defaultAddress.id;
        }

        if (!customerIdInt || !shippingAddressIdInt) {
            return errorResponse(res, "Customer ID and shipping address are required", 400);
        }

        if (items.length === 0 && bundleItems.length === 0) {
            return errorResponse(res, "Order must contain at least one item", 400);
        }

        const pointsToRedeemInt = parseInt(pointsToRedeem || 0);
        const pointsDiscountFloat = parseFloat(pointsDiscount || 0);

        // Verify customer exists
        const customer = await prisma.customer.findUnique({
            where: { id: customerIdInt }
        });

        if (!customer) {
            return errorResponse(res, "Customer not found", 404);
        }

        // Verify shipping address
        const address = await prisma.customerAddress.findFirst({
            where: {
                id: shippingAddressIdInt,
                customerId: customerIdInt
            }
        });

        if (!address) {
            return errorResponse(res, "Invalid shipping address for this customer", 400);
        }

        // ============================================
        // CHECK DUPLICATE ORDER (Configured via Admin)
        // Also checks Device / User-Agent & Phone
        // ============================================
        try {
            const storeSetting = await prisma.storeSetting.findUnique({ where: { id: 1 } });
            const isDuplicateCheckActive = storeSetting ? storeSetting.checkDuplicateOrder !== false : true;

            if (isDuplicateCheckActive) {
                const windowHours = storeSetting?.duplicateOrderWindowHours || 24;
                const cutoffDate = new Date(Date.now() - windowHours * 60 * 60 * 1000);

                // Candidate phone numbers
                const checkPhones = [
                    customer.phone,
                    address.phoneNumber,
                    req.body.phoneNumber,
                    req.body.phone
                ].filter(Boolean);

                // Extract exact client IP & User-Agent
                const currentUserAgent = (req.headers['user-agent'] || req.body.userAgent || '').trim();
                const currentIp = (
                    // behind Cloudflare the real visitor IP is in cf-connecting-ip (x-forwarded-for holds the edge IP)
                    req.headers['cf-connecting-ip'] ||
                    req.headers['true-client-ip'] ||
                    req.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
                    req.headers['x-real-ip'] ||
                    req.socket?.remoteAddress ||
                    req.connection?.remoteAddress ||
                    req.ip ||
                    ''
                ).trim();

                const orConditions = [];

                // Condition A: Same customer or same phone number
                if (customerIdInt) orConditions.push({ customerId: customerIdInt });
                if (checkPhones.length > 0) {
                    orConditions.push({ customer: { phone: { in: checkPhones } } });
                    orConditions.push({ shippingAddress: { phoneNumber: { in: checkPhones } } });
                }

                // Condition B: same IP + same browser (User-Agent)
                // MUST match BOTH Same IP AND Same Device User-Agent simultaneously
                const hasValidIp = currentIp && currentIp.length > 2;
                const hasValidAgent = currentUserAgent && currentUserAgent.length > 10;

                if (hasValidIp && hasValidAgent) {
                    orConditions.push({
                        AND: [
                            {
                                note: {
                                    contains: `[IP: ${currentIp}]`
                                }
                            },
                            {
                                note: {
                                    contains: `[Device: ${currentUserAgent}]`
                                }
                            }
                        ]
                    });
                } else if (hasValidAgent) {
                    // Fallback to exact device match if IP is local/empty
                    orConditions.push({
                        note: {
                            contains: `[Device: ${currentUserAgent}]`
                        }
                    });
                }

                if (orConditions.length > 0) {
                    const recentDuplicateOrder = await prisma.onlineOrder.findFirst({
                        where: {
                            createdAt: { gte: cutoffDate },
                            OR: orConditions
                        },
                        orderBy: { createdAt: 'desc' },
                        select: {
                            id: true,
                            orderNumber: true,
                            createdAt: true,
                            note: true
                        }
                    });

                    if (recentDuplicateOrder) {
                        const orderTime = new Date(recentDuplicateOrder.createdAt).getTime();
                        const unlockTime = orderTime + (windowHours * 60 * 60 * 1000);
                        const msRemaining = Math.max(0, unlockTime - Date.now());
                        const totalMinutesRemaining = Math.ceil(msRemaining / (60 * 1000));
                        const hoursRemaining = Math.floor(totalMinutesRemaining / 60);
                        const minutesRemaining = totalMinutesRemaining % 60;

                        // Bengali numerals converter
                        const toBn = (num) => String(num).replace(/[0-9]/g, d => "০১২৩৪৫৬৭৮৯"[d]);

                        let remainingTimeBn = "";
                        if (hoursRemaining > 0 && minutesRemaining > 0) {
                            remainingTimeBn = `${toBn(hoursRemaining)} ঘণ্টা ${toBn(minutesRemaining)} মিনিট`;
                        } else if (hoursRemaining > 0) {
                            remainingTimeBn = `${toBn(hoursRemaining)} ঘণ্টা`;
                        } else {
                            remainingTimeBn = `${toBn(Math.max(1, minutesRemaining))} মিনিট`;
                        }

                        const defaultMsg = `আপনি ইতিমধ্যে একটি অর্ডার (অর্ডার নম্বর: #${recentDuplicateOrder.orderNumber}) সম্পন্ন করেছেন যা বর্তমানে প্রসেসিং রয়েছে। অনুগ্রহ করে ${remainingTimeBn} পর পুনরায় অর্ডার করুন।`;
                        let customMsg = storeSetting?.duplicateOrderMessage?.trim();
                        // If null, empty, or previous English default string, use Bengali defaultMsg
                        if (!customMsg || customMsg.toLowerCase().includes("you recently placed an order") || customMsg.toLowerCase().includes("our team is processing it")) {
                            customMsg = defaultMsg;
                        }
                        const formattedMsg = customMsg.replace(/#ORD-[A-Za-z0-9-]+/gi, `#${recentDuplicateOrder.orderNumber}`);

                        return res.status(409).json({
                            success: false,
                            isDuplicate: true,
                            code: "DUPLICATE_ORDER",
                            orderNumber: recentDuplicateOrder.orderNumber,
                            message: formattedMsg,
                            remainingTimeBn: remainingTimeBn,
                            windowHours: windowHours,
                            recentOrder: recentDuplicateOrder
                        });
                    }
                }
            }
        } catch (dupErr) {
            console.error("Duplicate order verification error:", dupErr.message);
            // Non-blocking in case of DB read error
        }

        // Check if order originates from a Landing Page
        const isLandingPageOrder = (req.body.source === "Landing Page") || 
            (req.body.note && typeof req.body.note === "string" && req.body.note.includes("Landing Page Order"));

        // ============================================
        // VALIDATE REGULAR PRODUCTS ONLY (Not Bundles)
        // Landing Page orders bypass stockout validation so marketing ads continue to convert
        // ============================================
        const validatedItems = [];
        for (const item of items) {
            if (!item.productId) {
                return errorResponse(res, "Product ID is required for all items", 400);
            }

            const productId = parseInt(item.productId);
            const requestedQty = parseInt(item.quantity || 1);
            const productVariantId = item.productVariantId ? parseInt(item.productVariantId) : null;

            let product;
            if (productVariantId) {
                product = await prisma.product.findUnique({
                    where: { id: productId },
                    include: {
                        productVariants: {
                            where: { id: productVariantId }
                        }
                    }
                });
            } else {
                product = await prisma.product.findUnique({
                    where: { id: productId },
                    include: {
                        comboItems: {
                            include: {
                                product: true
                            }
                        }
                    }
                });
            }

            if (!product) {
                return errorResponse(res, `Product with ID ${productId} not found`, 404);
            }

            const isTracked = product.trackQuantity === true;

            if (productVariantId) {
                const variant = product.productVariants?.[0];
                if (!variant) {
                    return errorResponse(res, `Variant with ID ${productVariantId} not found`, 404);
                }

                // Keep inventory tracking enabled without blocking customer checkout
                validatedItems.push({
                    ...item,
                    productId,
                    productVariantId,
                    sku: variant.sku || item.sku || product.sku,
                    variant,
                    isVariant: true,
                    // Always count stock (may go negative) — trackQuantity only controls blocking, never counting
                    stockToUpdate: true,
                    actualPrice: parseFloat(variant.price || product.price),
                    _product: product,
                });
            } else {
                const productStock = parseInt(product.quantity || 0);

                // Keep inventory tracking enabled without blocking customer checkout
                validatedItems.push({
                    ...item,
                    productId,
                    productVariantId: null,
                    isVariant: false,
                    isCombo: product.productType === 'combo' && product.comboItems?.length > 0,
                    comboItems: product.comboItems || [],
                    stockToUpdate: product.productType !== 'variant' && product.productType !== 'combo',
                    actualPrice: parseFloat(product.price),
                    _product: product,
                });
            }
        }

        // Storefront orders: item prices (product discount + live campaign) come from the server, not the browser.
        // Admin / POS orders and landing-page offers keep the prices they were given.
        if (validatedItems.length && !isLandingPageOrder && !(await isAdminRequest(req))) {
            const { lineDelta, regularDelta } = await priceStoreItems(validatedItems);
            if (lineDelta || regularDelta) {
                totalAmount = Math.max(0, parseFloat(totalAmount || 0) + regularDelta);
                discount = Math.max(0, parseFloat(discount || 0) + regularDelta - lineDelta);
                grandTotal = Math.max(0, parseFloat(grandTotal || 0) + lineDelta);
                dueAmount = Math.max(0, parseFloat(dueAmount || 0) + lineDelta);
            }
        }

        // ============================================
        // VALIDATE BUNDLES - Only check if bundle exists, no stock validation
        // ============================================
        const validatedBundles = [];
        for (const bundleItem of bundleItems) {
            if (!bundleItem.bundleId) {
                return errorResponse(res, "Bundle ID is required for bundle items", 400);
            }

            const bundleId = parseInt(bundleItem.bundleId);
            const bundle = await prisma.bundleProduct.findUnique({
                where: { id: bundleId },
                include: {
                    bundleItems: {
                        include: {
                            product: { include: { comboItems: { select: { productId: true, quantity: true } } } }
                        }
                    }
                }
            });

            const nowB = new Date();
            if (!bundle || !bundle.status || (bundle.startDate && bundle.startDate > nowB) || (bundle.endDate && bundle.endDate < nowB)) {
                return errorResponse(res, `This combo pack is not available now`, 404);
            }

            // ✅ No stock validation for bundles. The price is the combo's own price, never the one the browser sent.
            const bQty = Math.max(1, parseInt(bundleItem.quantity || 1));
            const bPrice = parseFloat(bundle.finalPrice || 0);
            const bOrig = parseFloat(bundle.price || bPrice);
            validatedBundles.push({
                ...bundleItem,
                quantity: bQty,
                unitPrice: bPrice,
                price: bPrice,
                originalPrice: bOrig,
                discount: Math.max(0, bOrig - bPrice) * bQty,
                lineTotal: bPrice * bQty,
                bundleId,
                bundleData: bundle
            });
        }

        // ============================================
        // VALIDATE COUPON
        // ============================================
        let validatedCoupon = null;
        let calculatedCouponDiscount = 0;

        if (couponCode) {
            validatedCoupon = await prisma.coupon.findFirst({
                where: {
                    code: couponCode.toUpperCase(),
                    active: true,
                    OR: [
                        { startAt: { lte: new Date() } },
                        { startAt: null }
                    ],
                    OR: [
                        { endAt: { gte: new Date() } },
                        { endAt: null }
                    ]
                }
            });

            if (!validatedCoupon) {
                return errorResponse(res, "Invalid or expired coupon code", 400);
            }

            if (validatedCoupon.minOrderAmount && parseFloat(totalAmount) < parseFloat(validatedCoupon.minOrderAmount)) {
                return errorResponse(
                    res,
                    `Minimum order amount of ৳${validatedCoupon.minOrderAmount} required for this coupon`,
                    400
                );
            }

            if (validatedCoupon.discountType === 'Percentage') {
                calculatedCouponDiscount = (parseFloat(totalAmount) * parseFloat(validatedCoupon.discountValue)) / 100;
                if (validatedCoupon.maxDiscountAmount && calculatedCouponDiscount > parseFloat(validatedCoupon.maxDiscountAmount)) {
                    calculatedCouponDiscount = parseFloat(validatedCoupon.maxDiscountAmount);
                }
            } else if (validatedCoupon.discountType === 'Fixed') {
                calculatedCouponDiscount = parseFloat(validatedCoupon.discountValue);
            }
        }

        // ============================================
        // TRANSACTION - All DB operations
        // ============================================
        const order = await prisma.$transaction(async (tx) => {
            // ============================================
            // 1. PROCESS LOYALTY POINTS REDEMPTION (if any)
            // ============================================
            if (pointsToRedeemInt > 0) {
                let loyaltyAccount = await tx.loyaltyPoints.findUnique({
                    where: { customerId: customerIdInt }
                });

                if (!loyaltyAccount) {
                    loyaltyAccount = await tx.loyaltyPoints.create({
                        data: {
                            customerId: customerIdInt,
                            balance: 0,
                            lifetimeEarned: 0,
                            lifetimeRedeemed: 0
                        }
                    });
                }

                if (pointsToRedeemInt < 500) {
                    throw new Error("Minimum 500 points required to redeem");
                }

                if (loyaltyAccount.balance < pointsToRedeemInt) {
                    throw new Error(`Insufficient points balance. Available: ${loyaltyAccount.balance} points`);
                }

                if (pointsDiscountFloat !== pointsToRedeemInt) {
                    throw new Error(`Invalid points discount calculation. ${pointsToRedeemInt} points should equal ৳${pointsToRedeemInt}`);
                }

                const payableAmount = parseFloat(grandTotal) - calculatedCouponDiscount;
                if (pointsDiscountFloat > payableAmount) {
                    throw new Error(`Cannot redeem ${pointsToRedeemInt} points. Maximum redeemable: ${Math.floor(payableAmount)} points`);
                }

                const newBalance = loyaltyAccount.balance - pointsToRedeemInt;
                await tx.loyaltyPoints.update({
                    where: { id: loyaltyAccount.id },
                    data: {
                        balance: newBalance,
                        lifetimeRedeemed: { increment: pointsToRedeemInt },
                        updatedAt: new Date()
                    }
                });
            }

            // ============================================
            // 2. CREATE ORDER
            // ============================================
            const voucherPromoTotal = calculatedCouponDiscount + pointsDiscountFloat;
            const finalGrandTotal = parseFloat(grandTotal) - pointsDiscountFloat;
            const finalDueAmount = parseFloat(dueAmount) - pointsDiscountFloat;

            // Ensure status is a valid OrderStatus enum
            const orderStatus = normalizeOrderStatus(status) || "Pending";

            // Compute paymentStatus from paidAmount and dueAmount
            const numPaid = parseFloat(paidAmount || 0);
            const computedPaymentStatus =
                finalDueAmount <= 0 && numPaid > 0 ? "Paid" :
                    numPaid > 0 ? "Partial" : "Unpaid";
            const validPaymentStatuses = ["Unpaid", "Paid", "Partial", "Refunded", "COD"];
            const orderPaymentStatus = (req.body.paymentStatus && validPaymentStatuses.includes(req.body.paymentStatus))
                ? req.body.paymentStatus
                : computedPaymentStatus;

            const clientUserAgent = (req.headers['user-agent'] || req.body.userAgent || '').trim();
            const clientIp = (
                // behind Cloudflare the real visitor IP is in cf-connecting-ip (x-forwarded-for holds the edge IP)
                req.headers['cf-connecting-ip'] ||
                req.headers['true-client-ip'] ||
                req.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
                req.headers['x-real-ip'] ||
                req.socket?.remoteAddress ||
                req.connection?.remoteAddress ||
                req.ip ||
                ''
            ).trim();

            const deviceMeta = clientUserAgent ? `[Device: ${clientUserAgent}]` : '';
            const ipMeta = clientIp ? `[IP: ${clientIp}]` : '';

            let finalNote = note || '';
            if (validatedCoupon) finalNote += `\nCoupon Code: ${couponCode.toUpperCase()}`;
            if (pointsToRedeemInt > 0) finalNote += `\nRedeemed ${pointsToRedeemInt} loyalty points`;
            if (deviceMeta) finalNote += `\n${deviceMeta}`;
            if (ipMeta) finalNote += `\n${ipMeta}`;
            finalNote = finalNote.trim() || null;
            if (finalNote && finalNote.length > 5000) {
                finalNote = finalNote.substring(0, 5000);
            }

            const newOrder = await tx.onlineOrder.create({
                data: {
                    orderNumber,
                    customerId: customerIdInt,
                    shippingAddressId: shippingAddressIdInt,
                    orderDate: orderDate ? new Date(orderDate) : new Date(),
                    paymentMethod,
                    totalAmount: parseFloat(totalAmount),
                    discount: parseFloat(discount),
                    voucher_promo: voucherPromoTotal,
                    tax: parseFloat(tax),
                    shippingCost: parseFloat(shippingCost),
                    grandTotal: finalGrandTotal,
                    paidAmount: parseFloat(paidAmount),
                    dueAmount: finalDueAmount,
                    // whatever is paid when the order is placed was paid before delivery
                    ...(numPaid > 0 && {
                        advanceAmount: numPaid,
                        advanceMethod: ADVANCE_METHODS.includes(req.body.advanceMethod) ? req.body.advanceMethod : null,
                        advanceReference: req.body.advanceReference ? String(req.body.advanceReference).trim().slice(0, 120) : null,
                        advanceAt: new Date(),
                    }),
                    note: finalNote,
                    status: orderStatus,
                    paymentStatus: orderPaymentStatus,
                    pointsRedeemed: pointsToRedeemInt > 0 ? pointsToRedeemInt : null,
                    pointsRedeemedValue: pointsDiscountFloat > 0 ? pointsDiscountFloat : null,
                    orderSource: orderSource.fromOrderBody(req.body),
                },
            });

            // ============================================
            // 3. CREATE LOYALTY TRANSACTION RECORD (if points redeemed)
            // ============================================
            if (pointsToRedeemInt > 0) {
                const loyaltyAccount = await tx.loyaltyPoints.findUnique({
                    where: { customerId: customerIdInt }
                });

                if (loyaltyAccount) {
                    await tx.loyaltyTransaction.create({
                        data: {
                            loyaltyPointsId: loyaltyAccount.id,
                            customerId: customerIdInt,
                            orderId: newOrder.id,
                            type: 'REDEEMED',
                            points: -pointsToRedeemInt,
                            balanceAfter: loyaltyAccount.balance - pointsToRedeemInt,
                            description: `Redeemed ${pointsToRedeemInt} points for order #${orderNumber}`,
                            metadata: {
                                orderNumber,
                                redemptionValue: pointsDiscountFloat,
                                previousBalance: loyaltyAccount.balance
                            }
                        }
                    });
                }
            }

            // ============================================
            // 4. CREATE ORDER ITEMS FOR REGULAR PRODUCTS
            // ============================================
            if (validatedItems.length > 0) {
                const orderItemsData = validatedItems.map((item) => {
                    const qty = parseInt(item.quantity || 1);
                    const unitPrice = parseFloat(item.unitPrice || item.actualPrice);
                    const itemDiscount = parseFloat(item.discount || 0);
                    const itemTax = parseFloat(item.tax || 0);
                    const lineTotal = parseFloat(item.lineTotal || (unitPrice * qty));

                    const orderItemData = {
                        onlineOrderId: newOrder.id,
                        productId: item.productId,
                        sku: item.sku || null,
                        quantity: qty,
                        unitPrice: unitPrice,
                        discount: itemDiscount,
                        tax: itemTax,
                        lineTotal: lineTotal,
                    };

                    if (item.isVariant && item.productVariantId) {
                        orderItemData.productVariantId = item.productVariantId;
                    }

                    return orderItemData;
                });

                await tx.orderItem.createMany({
                    data: orderItemsData,
                });

                // Update inventory for regular items only (and deduct combo items for combo products)
                await setStockContext(tx, { type: 'SALE', refType: 'order', refId: newOrder.id, refLabel: `Order #${newOrder.orderNumber}`, by: actorOf(req) });
                for (const item of validatedItems) {
                    const qty = parseInt(item.quantity || 1);

                    if (item.isVariant && item.productVariantId && item.stockToUpdate) {
                        await tx.productVariant.update({
                            where: { id: item.productVariantId },
                            data: { quantity: { decrement: qty } }
                        });
                    } else if (item.isCombo && item.comboItems && item.comboItems.length > 0) {
                        // Deduct stock from each single component product in the combo
                        for (const cItem of item.comboItems) {
                            const cQty = parseInt(cItem.quantity || 1) * qty;
                            if (cItem.productId) {
                                await tx.product.update({
                                    where: { id: cItem.productId },
                                    data: { quantity: { decrement: cQty } }
                                });
                            }
                        }
                    } else if (!item.isVariant && item.stockToUpdate) {
                        await tx.product.update({
                            where: { id: item.productId },
                            data: { quantity: { decrement: qty } }
                        });
                    }
                }
            }

            // ============================================
            // 5. CREATE BUNDLE ORDER ITEMS & PRODUCT ORDER ITEMS
            //    No stock check (like every order), but the bundle's products ARE counted:
            //    cancel / return / status changes restore every order item, so the sale
            //    must take them out too or stock would grow on every returned bundle.
            // ============================================
            if (validatedBundles.length > 0) {
                await setStockContext(tx, { type: 'SALE', refType: 'order', refId: newOrder.id, refLabel: `Order #${newOrder.orderNumber}`, by: actorOf(req) });
                for (const bundleItem of validatedBundles) {
                    const bundle = bundleItem.bundleData;
                    const bundleQuantity = parseInt(bundleItem.quantity || 1);

                    // Calculate bundle-level discount ratio
                    const bundleOriginalPrice = parseFloat(bundleItem.originalPrice || bundle.price || 0);
                    const bundleFinalPrice = parseFloat(bundleItem.unitPrice || bundleItem.price || 0);
                    const discountRatio = bundleOriginalPrice > 0 ? bundleFinalPrice / bundleOriginalPrice : 1;

                    // 5.1 Create BundleOrderItem record
                    await tx.bundleOrderItem.create({
                        data: {
                            onlineOrderId: newOrder.id,
                            bundleId: bundleItem.bundleId,
                            quantity: bundleQuantity,
                            unitPrice: parseFloat(bundleItem.unitPrice || bundleItem.price || 0),
                            discount: parseFloat(bundleItem.discount || 0),
                            tax: parseFloat(bundleItem.tax || 0),
                            lineTotal: parseFloat(bundleItem.lineTotal || bundleItem.price || 0),
                        }
                    });

                    // 5.2 Create OrderItem for each product in the bundle
                    // ✅ This ensures product info is stored in orderItems
                    if (bundle.bundleItems && bundle.bundleItems.length > 0) {
                        for (const bi of bundle.bundleItems) {
                            const product = bi.product;
                            const itemQuantity = parseInt(bi.quantity || 1) * bundleQuantity;
                            const productPrice = parseFloat(product.price || 0);

                            // Apply bundle discount to each product
                            const discountedPrice = productPrice * discountRatio;

                            // Calculate product discount
                            const productDiscount = (productPrice - discountedPrice) * itemQuantity;

                            // Calculate VAT if needed
                            let itemTax = 0;
                            if (product.taxType && product.taxType.toLowerCase() === "exclusive" && product.tax) {
                                const taxRate = parseFloat(product.tax || 0);
                                itemTax = (discountedPrice * itemQuantity * taxRate) / 100;
                            }

                            const lineTotal = (discountedPrice * itemQuantity) + itemTax;

                            // Create OrderItem for this bundle product
                            await tx.orderItem.create({
                                data: {
                                    onlineOrderId: newOrder.id,
                                    productId: bi.productId,
                                    sku: product.sku || null,
                                    quantity: itemQuantity,
                                    unitPrice: discountedPrice,
                                    discount: productDiscount,
                                    tax: itemTax,
                                    lineTotal: lineTotal,
                                    productVariantId: bi.productVariantId || null,
                                }
                            });

                            // Take it out of stock the same way the restore code puts it back
                            if (bi.productVariantId) {
                                await tx.productVariant.update({ where: { id: bi.productVariantId }, data: { quantity: { decrement: itemQuantity } } });
                            } else if (product.productType === 'combo' && product.comboItems?.length > 0) {
                                for (const cItem of product.comboItems) {
                                    if (cItem.productId) {
                                        await tx.product.update({ where: { id: cItem.productId }, data: { quantity: { decrement: parseInt(cItem.quantity || 1) * itemQuantity } } });
                                    }
                                }
                            } else if (product.productType !== 'variant') {
                                await tx.product.update({ where: { id: bi.productId }, data: { quantity: { decrement: itemQuantity } } });
                            }
                        }
                    }

                }
            }

            // ============================================
            // 6. UPDATE COUPON USAGE
            // ============================================
            if (validatedCoupon) {
                await tx.coupon.update({
                    where: { id: validatedCoupon.id },
                    data: { redeemedCount: { increment: 1 } }
                });
            }

            return newOrder;
        }, {
            timeout: 15000,
        });

        // ============================================
        // FETCH COMPLETE ORDER DATA
        // ============================================
        const completeOrder = await prisma.onlineOrder.findUnique({
            where: { id: order.id },
            include: {
                orderItems: {
                    include: {
                        product: {
                            select: {
                                id: true,
                                productName: true,
                                sku: true,
                                images: true,
                                price: true,
                                regularPrice: true
                            }
                        },
                        productVariant: true
                    }
                },
                bundleOrderItems: {
                    include: {
                        bundle: {
                            include: {
                                bundleItems: {
                                    include: {
                                        product: true
                                    }
                                }
                            }
                        }
                    }
                },
                customer: {
                    select: {
                        id: true,
                        customerCode: true,
                        fullName: true,
                        email: true,
                        phone: true
                    }
                },
                shippingAddress: true
            },
        });

        // ============================================
        // LIVE FOLLOW-UP QUEUE SYNC (Move Failed Order -> Pending Confirmation)
        // ============================================
        try {
            const ordPhone = completeOrder.customer?.phone || completeOrder.shippingAddress?.phoneNumber || "";
            // Failed-order tasks store the phone as local 01XXXXXXXXX, while customers may
            // type +880/880 prefixes — match every variant so the task is always cleared.
            const toLocal = (p) => {
                const d = String(p || "").replace(/\D/g, "");
                return d.startsWith("880") ? d.slice(2) : d;
            };
            const phoneVariants = [...new Set(
                [completeOrder.customer?.phone, completeOrder.shippingAddress?.phoneNumber]
                    .filter(Boolean)
                    .flatMap((p) => [String(p), toLocal(p)])
                    .filter(Boolean)
            )];
            if (phoneVariants.length) {
                await prisma.followUpTask.deleteMany({
                    where: {
                        customerPhone: { in: phoneVariants },
                        bucket: { in: ["FAILED_ORDER", "ABANDONED_CART"] },
                    },
                });
            }
            const { computeCustomerMetrics } = require('./followUpController');
            const history = await computeCustomerMetrics(ordPhone, completeOrder.customerId);
            await prisma.followUpTask.create({
                data: {
                    taskCode: `FU-${completeOrder.id}-PEN`,
                    bucket: "PENDING_CONFIRMATION",
                    followUpType: "Order Confirmation",
                    customerId: completeOrder.customerId || null,
                    customerName: completeOrder.customer?.fullName || completeOrder.shippingAddress?.recipientName || "Customer",
                    customerPhone: ordPhone || "N/A",
                    customerEmail: completeOrder.customer?.email || null,
                    customerHistoryBadge: history.badge,
                    deliverySuccessRate: history.successRate,
                    orderId: completeOrder.id,
                    orderNumber: completeOrder.orderNumber,
                    cartItems: (completeOrder.orderItems || []).map((it) => ({
                        productId: it.productId,
                        productName: it.product?.productName || "Item",
                        quantity: it.quantity,
                        price: Number(it.unitPrice || it.product?.price || 0),
                    })),
                    totalAmount: Number(completeOrder.grandTotal || 0),
                    orderDate: completeOrder.orderDate || completeOrder.createdAt,
                    assignedAgentId: null,
                    assignedAgentName: null,
                    status: "Pending",
                    nextFollowUpAt: new Date(),
                },
            });
        } catch (fuErr) {
            console.warn("Follow-up create on order failed:", fuErr.message);
        }

        // Courier fraud check in the background: ready when the team opens the order
        require('../services/courier/fraudCheckService').checkInBackground(
            completeOrder.customer?.phone || completeOrder.shippingAddress?.phoneNumber,
            completeOrder.id
        );

        // ============================================
        // SEND ORDER CONFIRMATION EMAIL (NON-BLOCKING)
        // ============================================
        sendOrderConfirmationEmail(completeOrder).catch(error => {
            console.error(`Background email sending failed for order #${completeOrder.orderNumber}:`, error.message);
        });

        // Meta Conversions API Purchase (background; only for storefront orders, which send metaTracking)
        require('../services/metaCapi').trackPurchase(completeOrder, req, req.body?.metaTracking);

        // ============================================
        // SUCCESS RESPONSE
        // ============================================
        let successMessage = "Order created successfully";
        if (validatedCoupon) {
            successMessage += ` with coupon ${couponCode}`;
        }
        if (pointsToRedeemInt > 0) {
            successMessage += ` and ${pointsToRedeemInt} loyalty points redeemed (৳${pointsDiscountFloat} discount)`;
        }

        return successResponse(res, completeOrder, successMessage);

    } catch (error) {
        console.error("Order creation error:", error);
        return errorResponse(res, error.message || "Failed to create order", 500);
    }
};


// ============================================
// SEPARATE FUNCTION FOR EMAIL SENDING
// ============================================
async function sendOrderConfirmationEmail(orderData) {
    try {
        const { sendOrderConfirmationDirect } = require('./emailController');
        if (typeof sendOrderConfirmationDirect === 'function') {
            await sendOrderConfirmationDirect(orderData);
            console.log(`Order confirmation email sent for order #${orderData.orderNumber}`);
            return;
        }

        const emailData = {
            orderNumber: orderData.orderNumber,
            customer: {
                fullName: orderData.customer?.fullName,
                email: orderData.customer?.email,
                phone: orderData.customer?.phone
            },
            shippingAddress: {
                recipientName: orderData.shippingAddress?.recipientName,
                phoneNumber: orderData.shippingAddress?.phoneNumber,
                address: orderData.shippingAddress?.address,
                upazila: orderData.shippingAddress?.upazila,
                postalCode: orderData.shippingAddress?.postalCode,
                district: orderData.shippingAddress?.district,
                city: orderData.shippingAddress?.city,
                country: orderData.shippingAddress?.country
            },
            orderItems: (orderData.orderItems || []).map(item => {
                const variant = item.productVariant || null;
                const vAttrs = variant?.attributes ? (typeof variant.attributes === 'string' ? JSON.parse(variant.attributes) : variant.attributes) : null;
                const vDetails = vAttrs ? Object.values(vAttrs).join(' - ') : (variant?.color || variant?.size || null);
                const rawName = item.product?.productName || 'Product';
                const displayName = vDetails && !rawName.toLowerCase().includes(String(vDetails).toLowerCase())
                    ? `${rawName} (${vDetails})`
                    : rawName;
                const finalSku = item.sku || variant?.sku || item.product?.sku || 'N/A';

                return {
                    product: {
                        productName: displayName,
                        sku: finalSku
                    },
                    productName: displayName,
                    sku: finalSku,
                    quantity: item.quantity,
                    unitPrice: parseFloat(item.unitPrice || 0),
                    lineTotal: parseFloat(item.lineTotal || 0)
                };
            }),
            orderDate: orderData.orderDate,
            totalAmount: parseFloat(orderData.totalAmount || 0),
            discount: parseFloat(orderData.discount || 0),
            voucher_promo: parseFloat(orderData.voucher_promo || 0),
            tax: parseFloat(orderData.tax || 0),
            shippingCost: parseFloat(orderData.shippingCost || 0),
            grandTotal: parseFloat(orderData.grandTotal || 0),
            paidAmount: parseFloat(orderData.paidAmount || 0),
            dueAmount: parseFloat(orderData.dueAmount || 0),
            note: orderData.note,
            paymentMethod: orderData.paymentMethod,
            status: orderData.status
        };

        if (orderData.bundleOrderItems?.length > 0) {
            emailData.bundleItems = orderData.bundleOrderItems.map(bundleItem => ({
                bundleName: bundleItem.bundle?.name,
                quantity: bundleItem.quantity,
                unitPrice: parseFloat(bundleItem.unitPrice || 0),
                lineTotal: parseFloat(bundleItem.lineTotal || 0)
            }));
        }

        const apiBase = process.env.API_URL || 'http://localhost:5000';
        await axios.post(`${apiBase}/api/emails/order-confirmation`, emailData, {
            headers: { 'Content-Type': 'application/json' },
            timeout: 10000
        });

        console.log(`Order confirmation email sent for order #${orderData.orderNumber}`);
    } catch (error) {
        console.error(`Failed to send order confirmation email for order #${orderData.orderNumber}:`, error.message);
    }
}


// ============================================
//         KEEP ONLY EXISTING FUNCTIONS
// ============================================

const getAllOrder = async (req, res) => {
    try {
        const { 
            page = 1, 
            limit = 20, 
            search, 
            status, 
            paymentStatus 
        } = req.query;

        const skip = (parseInt(page) - 1) * parseInt(limit);
        const take = parseInt(limit);

        // Build where clause
        const where = {};

        if (search) {
            where.OR = [
                { orderNumber: { contains: search, } },
                { customer: { fullName: { contains: search, } } },
                { customer: { email: { contains: search, } } },
                { customer: { phone: { contains: search, } } }
            ];
        }

        if (status && status !== 'all') {
            where.status = normalizeOrderStatus(status);
        }

        if (paymentStatus && paymentStatus !== 'all') {
            where.paymentStatus = paymentStatus;
        }

        // Get total count
        const total = await prisma.onlineOrder.count({ where });

        // Get paginated orders
        const orders = await prisma.onlineOrder.findMany({
            where,
            include: {
                customer: {
                    select: {
                        id: true,
                        fullName: true,
                        email: true,
                        phone: true
                    }
                },
                shippingAddress: true,
                shipment: true,
                orderItems: {
                    include: {
                        product: {
                            select: {
                                id: true,
                                productName: true,
                                sku: true,
                                images: true
                            }
                        },
                        productVariant: true
                    },
                },
            },
            orderBy: { createdAt: "desc" },
            skip,
            take,
        });

        return successResponse(res, {
            orders,
            pagination: {
                currentPage: parseInt(page),
                limit: parseInt(limit),
                totalItems: total,
                totalPages: Math.ceil(total / parseInt(limit)),
            }
        });

    } catch (error) {
        console.error("Error fetching orders:", error);
        return errorResponse(res, error.message, 500);
    }
};

const getOrderById = async (req, res) => {
    try {
        const { id } = req.params;
        const order = await prisma.onlineOrder.findUnique({
            where: { id: Number(id) },
            include: {
                customer: true,
                orderItems: {
                    include: {
                        product: {
                            select: {
                                id: true,
                                productName: true,
                                sku: true,
                                images: true
                            }
                        },
                        productVariant: true
                    },
                },
                bundleOrderItems: {
                    include: {
                        bundle: {
                            include: {
                                bundleItems: {
                                    include: {
                                        product: true
                                    }
                                }
                            }
                        }
                    }
                },
                shippingAddress: true,
                shipment: true
            },
        });

        if (!order) return errorResponse(res, "Order not found", 404);
        return successResponse(res, "Order fetched successfully", order);
    } catch (error) {
        console.error("Error fetching order:", error);
        return errorResponse(res, error.message, 500);
    }
};

const isRestoredStatus = (s) => {
    if (!s) return false;
    const norm = normalizeOrderStatus(s);
    return norm === "Returned" || norm === "Cancelled";
};

const updateOrder = async (req, res) => {
    try {
        const { id } = req.params;
        const {
            totalAmount,
            discount,
            tax,
            shippingCost,
            grandTotal,
            paidAmount,
            dueAmount,
            note,
            status,
            items
        } = req.body;

        const existingOrder = await prisma.onlineOrder.findUnique({
            where: { id: Number(id) },
            select: {
                id: true,
                orderNumber: true,
                status: true,
                confirmedAt: true,
                paidAmount: true,
                orderItems: {
                    select: {
                        productId: true,
                        productVariantId: true,
                        quantity: true,
                        product: {
                            select: {
                                productType: true,
                                trackQuantity: true,
                                comboItems: {
                                    select: {
                                        productId: true,
                                        quantity: true,
                                        product: { select: { trackQuantity: true } }
                                    }
                                }
                            }
                        }
                    }
                },
                shipment: {
                    select: {
                        id: true,
                        status: true,
                        isStockRestored: true
                    }
                }
            },
        });

        if (!existingOrder) return errorResponse(res, "Order not found", 404);

        // ---- Courier-controlled statuses are locked ----
        // "Courier Submitted" and everything after it come only from Steadfast/Pathao.
        if (status !== undefined) {
            const nextNorm = normalizeOrderStatus(status);
            const curNorm = normalizeOrderStatus(existingOrder.status);
            if (nextNorm !== curNorm) {
                if (["InCourier", "Shipped"].includes(nextNorm)) {
                    return errorResponse(res, "This status is set automatically when the parcel is submitted to Steadfast / Pathao.", 400);
                }
                const shipmentActive = existingOrder.shipment && !["Cancelled", "Returned"].includes(existingOrder.shipment.status);
                if (shipmentActive) {
                    return errorResponse(res, "This order is with the courier — its status updates automatically from Steadfast / Pathao.", 409);
                }
            }
        }

        const updatedOrder = await prisma.$transaction(async (tx) => {
            // Only update items if items array is provided in the request
            if (items && items.length > 0) {
                await tx.orderItem.deleteMany({ where: { onlineOrderId: Number(id) } });

                await tx.orderItem.createMany({
                    data: items.map((item) => ({
                        onlineOrderId: Number(id),
                        productId: item.productId,
                        productVariantId: item.productVariantId || null,
                        quantity: item.quantity,
                        unitPrice: item.unitPrice,
                        discount: item.discount || 0,
                        tax: item.tax || 0,
                        lineTotal: (item.unitPrice * item.quantity) - (item.discount || 0) + (item.tax || 0),
                        variantAttributes: item.variantAttributes || null
                    })),
                });
            }

            const normalizedStatus = status !== undefined ? normalizeOrderStatus(status) : undefined;
            const confirmFields = await confirmStamp(req, existingOrder, normalizedStatus, "ONLINE_ORDERS");

            // =========================================================================
            // STOCK MANAGEMENT ON STATUS TRANSITIONS (Return & Cancel)
            // =========================================================================
            if (normalizedStatus !== undefined) {
                const currentStatusNorm = normalizeOrderStatus(existingOrder.status);
                const nextStatusNorm = normalizedStatus;

                if (currentStatusNorm !== nextStatusNorm) {
                    const isCurrentlyRestored = isRestoredStatus(currentStatusNorm) || Boolean(existingOrder.shipment?.isStockRestored);
                    const willBeRestored = isRestoredStatus(nextStatusNorm);

                    // 1. Moving from Active status -> Returned / Cancelled (Restore stock back into inventory)
                    if (!isCurrentlyRestored && willBeRestored) {
                        await setStockContext(tx, { type: 'SALE_RESTORE', refType: 'order', refId: existingOrder.id, refLabel: `Order #${existingOrder.orderNumber} → ${nextStatusNorm}`, by: actorOf(req) });
                        for (const item of existingOrder.orderItems) {
                            const qty = parseInt(item.quantity || 1);
                            if (item.productVariantId) {
                                await tx.productVariant.update({
                                    where: { id: item.productVariantId },
                                    data: { quantity: { increment: qty } }
                                });
                            } else if (item.product?.productType === 'combo' && item.product?.comboItems?.length > 0) {
                                for (const cItem of item.product.comboItems) {
                                    const cQty = parseInt(cItem.quantity || 1) * qty;
                                    await tx.product.update({
                                        where: { id: cItem.productId },
                                        data: { quantity: { increment: cQty } }
                                    });
                                }
                            } else if (item.productId) {
                                await tx.product.update({
                                    where: { id: item.productId },
                                    data: { quantity: { increment: qty } }
                                });
                            }
                        }

                        if (existingOrder.shipment) {
                            await tx.shipment.update({
                                where: { id: existingOrder.shipment.id },
                                data: {
                                    isStockRestored: true,
                                    stockRestoredAt: new Date()
                                }
                            });
                        }
                    }
                    // 2. Moving from Returned / Cancelled back to Active status (Deduct stock from inventory again)
                    else if (isCurrentlyRestored && !willBeRestored) {
                        await setStockContext(tx, { type: 'SALE', refType: 'order', refId: existingOrder.id, refLabel: `Order #${existingOrder.orderNumber} → ${nextStatusNorm}`, by: actorOf(req) });
                        for (const item of existingOrder.orderItems) {
                            const qty = parseInt(item.quantity || 1);
                            if (item.productVariantId) {
                                await tx.productVariant.update({
                                    where: { id: item.productVariantId },
                                    data: { quantity: { decrement: qty } }
                                });
                            } else if (item.product?.productType === 'combo' && item.product?.comboItems?.length > 0) {
                                for (const cItem of item.product.comboItems) {
                                    const cQty = parseInt(cItem.quantity || 1) * qty;
                                    await tx.product.update({
                                        where: { id: cItem.productId },
                                        data: { quantity: { decrement: cQty } }
                                    });
                                }
                            } else if (item.productId) {
                                await tx.product.update({
                                    where: { id: item.productId },
                                    data: { quantity: { decrement: qty } }
                                });
                            }
                        }

                        if (existingOrder.shipment) {
                            await tx.shipment.update({
                                where: { id: existingOrder.shipment.id },
                                data: {
                                    isStockRestored: false,
                                    stockRestoredAt: null
                                }
                            });
                        }
                    }
                }
            }

            // Update the order with provided fields
            return tx.onlineOrder.update({
                where: { id: Number(id) },
                data: {
                    ...(totalAmount !== undefined && { totalAmount }),
                    ...(discount !== undefined && { discount }),
                    ...(tax !== undefined && { tax }),
                    ...(shippingCost !== undefined && { shippingCost }),
                    ...(grandTotal !== undefined && { grandTotal }),
                    ...(paidAmount !== undefined && { paidAmount }),
                    ...(dueAmount !== undefined && { dueAmount }),
                    // a new total keeps what was already paid (advance included)
                    ...(grandTotal !== undefined && paidAmount === undefined && dueAmount === undefined && {
                        dueAmount: Math.max(0, Number(grandTotal) - Number(existingOrder.paidAmount || 0)),
                    }),
                    ...(note !== undefined && { note }),
                    ...(normalizedStatus !== undefined && { status: normalizedStatus }),
                    ...confirmFields,
                },
                include: {
                    orderItems: items && items.length > 0 ? {
                        include: {
                            product: true,
                            productVariant: true
                        }
                    } : true,
                },
            });
        });

        // Live sync FollowUpTask bucket on order status change (Confirmed / Cancelled / Returned)
        if (updatedOrder?.status) {
            try {
                const st = updatedOrder.status;
                if (st === "Confirmed") {
                    await prisma.followUpTask.updateMany({
                        where: { orderId: updatedOrder.id },
                        data: {
                            bucket: "CONFIRMED",
                            followUpType: "Confirmed Order",
                            status: "Converted",
                            recoveredRevenue: Number(updatedOrder.grandTotal || 0),
                        },
                    });
                } else if (["Cancelled", "Returned"].includes(st)) {
                    await prisma.followUpTask.updateMany({
                        where: { orderId: updatedOrder.id },
                        data: {
                            bucket: "CANCELLED",
                            followUpType: "Cancelled Order",
                            status: "Pending",
                        },
                    });
                } else if (st === "Fake") {
                    // nobody should call a fake order: park it in the Fake tab, out of the call list
                    await prisma.followUpTask.updateMany({
                        where: { orderId: updatedOrder.id },
                        data: { bucket: "FAKE", followUpType: "Fake Order", status: "Archived" },
                    });
                } else if (st === "Trash") {
                    await prisma.followUpTask.updateMany({
                        where: { orderId: updatedOrder.id, status: { notIn: ["Converted", "Archived"] } },
                        data: { status: "Archived" },
                    });
                }
            } catch (fuSyncErr) {
                console.warn("Follow-up status sync warning:", fuSyncErr.message);
            }
        }

        if (status !== undefined && normalizeOrderStatus(status) !== normalizeOrderStatus(existingOrder.status)) {
            agentTime.closeHandle(req.user, { orderId: existingOrder.id, toStatus: normalizeOrderStatus(status) });
        }
        return successResponse(res, updatedOrder, "Order updated successfully");
    } catch (error) {
        console.error("Error updating order:", error);
        return errorResponse(res, error.message, 500);
    }
};


// Deletes one order inside a transaction: puts its stock back (unless that already happened on
// cancel / return), then removes the order with its items, bundle lines and follow-up records.
// A parcel already booked with a courier is NOT cancelled at the courier.
const removeOrder = async (tx, existingOrder, req) => {
    const currentStatus = normalizeOrderStatus(existingOrder.status);
    const isRestored = isRestoredStatus(currentStatus) || Boolean(existingOrder.shipment?.isStockRestored);

    // If deleting an order whose stock hasn't been restored yet, restore stock to inventory
    if (!isRestored && existingOrder.orderItems?.length > 0) {
        await setStockContext(tx, { type: 'SALE_RESTORE', refType: 'order', refId: existingOrder.id, refLabel: `Order #${existingOrder.orderNumber} deleted`, by: actorOf(req) });
        for (const item of existingOrder.orderItems) {
            const qty = parseInt(item.quantity || 1);
            if (item.productVariantId) {
                await tx.productVariant.update({
                    where: { id: item.productVariantId },
                    data: { quantity: { increment: qty } }
                });
            } else if (item.product?.productType === 'combo' && item.product?.comboItems?.length > 0) {
                // checkout deducted the combo's component products, so put those back
                for (const cItem of item.product.comboItems) {
                    await tx.product.update({
                        where: { id: cItem.productId },
                        data: { quantity: { increment: parseInt(cItem.quantity || 1) * qty } }
                    });
                }
            } else if (item.productId) {
                await tx.product.update({
                    where: { id: item.productId },
                    data: { quantity: { increment: qty } }
                });
            }
        }
    }

    const id = existingOrder.id;
    // items would otherwise stay behind with no order and still count in product sales
    await tx.orderItem.deleteMany({ where: { onlineOrderId: id } });
    await tx.bundleOrderItem.deleteMany({ where: { onlineOrderId: id } });
    await tx.followUpTask.deleteMany({ where: { orderId: id } });
    await tx.orderHandleTime.deleteMany({ where: { orderId: id } });
    await tx.onlineOrder.delete({ where: { id } });
};

const ORDER_DELETE_INCLUDE = {
    orderItems: { include: { product: { select: { trackQuantity: true, productType: true, comboItems: { select: { productId: true, quantity: true } } } } } },
    shipment: true,
};

const deleteOrder = async (req, res) => {
    try {
        const { id } = req.params;
        const existingOrder = await prisma.onlineOrder.findUnique({
            where: { id: Number(id) },
            include: ORDER_DELETE_INCLUDE,
        });

        if (!existingOrder) return errorResponse(res, "Order not found", 404);

        await prisma.$transaction((tx) => removeOrder(tx, existingOrder, req), { maxWait: 15000, timeout: 60000 });

        return successResponse(res, null, "Order deleted successfully");
    } catch (error) {
        console.error("Error deleting order:", error);
        return errorResponse(res, error.message, 500);
    }
};

// POST /api/order/bulk-delete { ids: [1, 2, 3] } -- each order in its own transaction, so one
// failure does not undo the others; the answer says which were deleted and which failed.
const bulkDeleteOrders = async (req, res) => {
    try {
        const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
        if (!ids.length) return errorResponse(res, "Select at least one order", 400);
        if (ids.length > 200) return errorResponse(res, "Delete at most 200 orders at a time", 400);

        const orders = await prisma.onlineOrder.findMany({ where: { id: { in: ids } }, include: ORDER_DELETE_INCLUDE });
        const deleted = [];
        const failed = [];
        for (const order of orders) {
            try {
                await prisma.$transaction((tx) => removeOrder(tx, order, req), { maxWait: 15000, timeout: 60000 });
                deleted.push(order.orderNumber);
            } catch (e) {
                console.error(`Bulk delete: order ${order.id} failed:`, e);
                failed.push({ orderNumber: order.orderNumber, reason: e.message });
            }
        }
        const notFound = ids.length - orders.length;
        return res.status(200).json({
            success: failed.length === 0,
            message: `${deleted.length} order(s) deleted${failed.length ? `, ${failed.length} failed` : ""}${notFound ? `, ${notFound} not found` : ""}`,
            deleted,
            failed,
            notFound,
        });
    } catch (error) {
        console.error("Error bulk deleting orders:", error);
        return errorResponse(res, error.message, 500);
    }
};


const getOrdersWithoutInvoice = async (req, res) => {
    try {
        const { 
            page = 1, 
            limit = 20, 
            search 
        } = req.query;

        const skip = (parseInt(page) - 1) * parseInt(limit);
        const take = parseInt(limit);

        // Build where clause
        const where = {
            status: { not: 'Pending' },
            orderItems: {
                some: {} // Must have at least one order item
            },
            // Exclude orders that have invoice items
            orderItems: {
                some: {
                    invoiceItem: null // No invoice item associated
                }
            }
        };

        // Add search functionality
        if (search) {
            where.OR = [
                { orderNumber: { contains: search, } },
                { customer: { fullName: { contains: search, } } },
                { customer: { email: { contains: search, } } },
                { customer: { phone: { contains: search, } } }
            ];
        }

        // Get total count
        const total = await prisma.onlineOrder.count({ where });

        // Get paginated orders
        const orders = await prisma.onlineOrder.findMany({
            where,
            include: {
                customer: {
                    select: {
                        id: true,
                        fullName: true,
                        email: true,
                        phone: true
                    }
                },
                shipment: true,
                orderItems: {
                    include: {
                        product: {
                            select: {
                                id: true,
                                productName: true,
                                sku: true,
                                images: true
                            }
                        },
                        productVariant: true
                    }
                }
            },
            orderBy: {
                orderDate: 'desc'
            },
            skip,
            take,
        });

        return successResponse(res, {
            orders,
            pagination: {
                currentPage: parseInt(page),
                limit: parseInt(limit),
                totalItems: total,
                totalPages: Math.ceil(total / parseInt(limit)),
            }
        }, "Orders fetched successfully");

    } catch (error) {
        console.error("Error fetching orders without invoices:", error);
        return errorResponse(res, error.message || "Failed to fetch orders", 500);
    }
};

// what the customer sees for each store status (Fake / Trash never shown as such)
const PUBLIC_STAGE = {
    Pending: { status: "Pending", stage: 0 },
    Confirmed: { status: "Confirmed", stage: 1 },
    Hold: { status: "Confirmed", stage: 1 },
    ShipLater: { status: "Confirmed", stage: 1 },
    PreOrder: { status: "Confirmed", stage: 1 },
    Processing: { status: "Processing", stage: 2 },
    ReadyToShip: { status: "Processing", stage: 2 },
    InCourier: { status: "Shipped", stage: 3 },
    Shipped: { status: "Shipped", stage: 3 },
    Missing: { status: "Shipped", stage: 3 },
    Lost: { status: "Shipped", stage: 3 },
    Delivered: { status: "Delivered", stage: 4 },
    Returned: { status: "Returned", stage: -1 },
    Cancelled: { status: "Cancelled", stage: -1 },
    Fake: { status: "Cancelled", stage: -1 },
    Trash: { status: "Cancelled", stage: -1 },
};
const maskName = (n) => String(n || "").trim().split(/\s+/).filter(Boolean).map((w) => `${w[0]}${"*".repeat(Math.max(1, Math.min(4, w.length - 1)))}`).join(" ");
const maskPhone = (p) => {
    const d = String(p || "").replace(/\D/g, "");
    return d.length >= 6 ? `${d.slice(0, 3)}*****${d.slice(-3)}` : "";
};
const firstImg = (images) => {
    let v = images;
    if (typeof v === "string") { try { v = JSON.parse(v); } catch { return v || null; } }
    return Array.isArray(v) && v.length ? (typeof v[0] === "string" ? v[0] : v[0]?.url || null) : null;
};

// Public: order number → status, items and money. Personal details are masked (order numbers are easy to guess).
const trackOrderStatus = async (req, res) => {
    try {
        const { orderNumber } = req.params;

        const order = await prisma.onlineOrder.findUnique({
            where: { orderNumber: String(orderNumber || "").trim().toUpperCase() },
            select: {
                orderNumber: true, orderDate: true, status: true, createdAt: true, updatedAt: true,
                paymentMethod: true, totalAmount: true, discount: true, voucher_promo: true, shippingCost: true,
                grandTotal: true, paidAmount: true, dueAmount: true,
                shippingAddress: { select: { recipientName: true, phoneNumber: true, district: true, upazila: true } },
                shipment: { select: { courier: true, trackingCode: true, consignmentId: true } },
                orderItems: {
                    select: {
                        id: true, quantity: true, unitPrice: true, lineTotal: true,
                        product: { select: { productName: true, images: true, slug: true } },
                        productVariant: { select: { attributes: true, image: true } },
                    },
                },
            },
        });

        if (!order) {
            return errorResponse(res, "Order not found", 404);
        }

        const pub = PUBLIC_STAGE[order.status] || { status: "Confirmed", stage: 1 };
        const a = order.shippingAddress || {};
        const data = {
            orderNumber: order.orderNumber,
            orderDate: order.orderDate,
            createdAt: order.createdAt,
            updatedAt: order.updatedAt,
            status: pub.status,
            stage: pub.stage,
            paymentMethod: order.paymentMethod,
            subTotal: Number(order.totalAmount || 0),
            discount: Number(order.discount || 0) + Number(order.voucher_promo || 0),
            shippingCost: Number(order.shippingCost || 0),
            grandTotal: Number(order.grandTotal || 0),
            paidAmount: Number(order.paidAmount || 0),
            dueAmount: order.dueAmount === null ? null : Number(order.dueAmount),
            shippingInfo: {
                recipientName: maskName(a.recipientName),
                phone: maskPhone(a.phoneNumber),
                area: [a.upazila, a.district].filter(Boolean).join(", "),
            },
            courier: order.shipment ? { name: order.shipment.courier, trackingCode: order.shipment.trackingCode || order.shipment.consignmentId || null } : null,
            orderItems: order.orderItems.map((i) => ({
                id: i.id,
                productName: i.product?.productName || "Product",
                slug: i.product?.slug || null,
                image: i.productVariant?.image || firstImg(i.product?.images),
                attributes: i.productVariant?.attributes || null,
                quantity: i.quantity,
                unitPrice: Number(i.unitPrice || 0),
                lineTotal: Number(i.lineTotal || 0),
            })),
        };

        return successResponse(res, data, "Order status retrieved");
    } catch (error) {
        return errorResponse(res, error.message, 500);
    }
};



const recordAbandonedOrder = async (req, res) => {
    try {
        const body = req.body || {};
        // Record failed/incomplete checkout into FollowUpTask
        const rawPhone = body.phoneNumber || body.phone || body.shippingAddress?.phoneNumber || '';
        const digits = String(rawPhone).replace(/\D/g, '');
        const formattedPhone = digits.startsWith('880') ? digits.slice(2) : digits;

        if (!formattedPhone || formattedPhone.length < 10) {
            return res.status(200).json({ success: true, message: "Ignored (no valid mobile number)" });
        }

        // The checkout page can send this a moment after the order itself went through (its
        // 1.5s timer fired just before Place Order). An order from this mobile in the last
        // 10 minutes means the checkout was not abandoned: never put it back in Failed Order.
        const local = formattedPhone.startsWith('0') ? formattedPhone : `0${formattedPhone}`;
        const phoneVariants = [...new Set([formattedPhone, local, `88${local}`, `+88${local}`])];
        const justOrdered = await prisma.onlineOrder.findFirst({
            where: {
                createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) },
                OR: [
                    { customer: { phone: { in: phoneVariants } } },
                    { shippingAddress: { phoneNumber: { in: phoneVariants } } },
                ],
            },
            select: { id: true },
        });
        if (justOrdered) {
            return res.status(200).json({ success: true, message: "Ignored (this mobile just placed an order)" });
        }

        const existingTask = await prisma.followUpTask.findFirst({
            where: {
                customerPhone: formattedPhone,
                bucket: "FAILED_ORDER",
                status: { in: ["Pending", "No Answer", "Call Back Later"] }
            }
        });

        const rawItems = Array.isArray(body.items) ? body.items : [];
        const cartItems = rawItems.map((it) => ({
            productId: it.productId || it.id || null,
            productName: it.productName || it.name || it.title || "Item",
            quantity: Number(it.quantity || 1),
            price: Number(it.price || it.unitPrice || 0),
        }));
        const itemsSum = cartItems.reduce((s, it) => s + it.price * it.quantity, 0);
        const totalAmount = Number(body.totalAmount || body.grandTotal || 0) || (itemsSum + Number(body.shippingCost || 0));
        const customerName = body.name || body.customerName || body.fullName || body.shippingAddress?.fullName || "Guest Customer";
        const addrText = body.address || body.shippingAddress?.address || "Address not provided";

        if (existingTask) {
            await prisma.followUpTask.update({
                where: { id: existingTask.id },
                data: {
                    customerName,
                    cartItems: cartItems.length ? cartItems : existingTask.cartItems,
                    totalAmount: totalAmount > 0 ? totalAmount : existingTask.totalAmount,
                    notes: `Address: ${addrText}`,
                },
            });
        } else {
            await prisma.followUpTask.create({
                data: {
                    taskCode: `FU-FL-${Date.now().toString().slice(-6)}`,
                    bucket: "FAILED_ORDER",
                    followUpType: "Failed Order",
                    customerName,
                    customerPhone: formattedPhone,
                    customerEmail: body.email || body.shippingAddress?.email || null,
                    customerHistoryBadge: "New",
                    deliverySuccessRate: 100,
                    cartItems,
                    totalAmount,
                    orderDate: new Date(),
                    assignedAgentId: null,
                    assignedAgentName: null,
                    status: "Pending",
                    nextFollowUpAt: new Date(Date.now() + 15 * 60 * 1000),
                    notes: `Address: ${addrText}`,
                },
            });
        }

        return res.status(200).json({ success: true, message: "Failed order recorded in Follow-up queue" });
    } catch (error) {
        console.error("Error in recordAbandonedOrder:", error);
        return res.status(200).json({ success: true, message: "Handled" });
    }
};

// Order statuses where items can still be added (before the parcel goes to the courier)
const UPSELL_ALLOWED_STATUSES = ['Pending', 'Confirmed', 'Processing', 'ReadyToShip', 'Hold', 'ShipLater', 'PreOrder'];

/**
 * Upsell: add more products to an existing order (telesales / follow-up call).
 * POST /api/order/:id/add-items
 * body: { items: [{ productId, productVariantId?, quantity, unitPrice? }], shippingCost?, note? }
 * - only before the parcel is submitted to the courier
 * - stock is deducted the same way as a new order
 * - totals and due are recalculated; the follow-up task (if any) gets a log entry
 * Kept to as few database round trips as possible (the DB is remote).
 */
const addOrderItems = async (req, res) => {
    try {
        const orderId = Number(req.params.id);
        const { items = [], shippingCost, note } = req.body || {};
        const agentName = req.user?.name || req.user?.email || 'Sales Agent';
        const agentId = req.user?.id || null;

        if (!Array.isArray(items) || items.length === 0) {
            return errorResponse(res, 'Add at least one product', 400);
        }
        const wanted = items.map((raw) => ({
            productId: parseInt(raw.productId),
            productVariantId: raw.productVariantId ? parseInt(raw.productVariantId) : null,
            quantity: parseInt(raw.quantity),
            unitPrice: raw.unitPrice,
        }));
        if (wanted.some((w) => !w.productId || !Number.isFinite(w.quantity) || w.quantity < 1)) {
            return errorResponse(res, 'Each product needs a valid quantity (1 or more)', 400);
        }

        // order, products and variants in parallel (one round trip each)
        const productIds = [...new Set(wanted.map((w) => w.productId))];
        const variantIds = [...new Set(wanted.map((w) => w.productVariantId).filter(Boolean))];
        const [order, products, variants] = await Promise.all([
            prisma.onlineOrder.findUnique({
                where: { id: orderId },
                select: {
                    id: true, orderNumber: true, status: true, note: true, totalAmount: true, shippingCost: true, grandTotal: true, paidAmount: true,
                    orderItems: { select: { id: true, productId: true, productVariantId: true, unitPrice: true, discount: true } },
                    shipment: { select: { status: true } },
                },
            }),
            prisma.product.findMany({
                where: { id: { in: productIds } },
                select: { id: true, productName: true, sku: true, price: true, productType: true, comboItems: { select: { productId: true, quantity: true } } },
            }),
            variantIds.length
                ? prisma.productVariant.findMany({ where: { id: { in: variantIds } }, select: { id: true, productId: true, sku: true, price: true } })
                : Promise.resolve([]),
        ]);
        if (!order) return errorResponse(res, 'Order not found', 404);

        const currentStatus = normalizeOrderStatus(order.status);
        const shipmentActive = order.shipment && !['Cancelled', 'Returned'].includes(order.shipment.status);
        if (shipmentActive || !UPSELL_ALLOWED_STATUSES.includes(currentStatus)) {
            return errorResponse(res, 'Products can only be added before the parcel is submitted to the courier.', 409);
        }

        const productById = new Map(products.map((p) => [p.id, p]));
        const variantById = new Map(variants.map((v) => [v.id, v]));
        const lines = [];
        for (const w of wanted) {
            const product = productById.get(w.productId);
            if (!product) return errorResponse(res, `Product #${w.productId} not found`, 404);
            let variant = null;
            if (w.productVariantId) {
                variant = variantById.get(w.productVariantId);
                if (!variant || variant.productId !== product.id) return errorResponse(res, `Variant #${w.productVariantId} not found`, 404);
            } else if (product.productType === 'variant') {
                return errorResponse(res, `Choose a variant for "${product.productName}"`, 400);
            }
            const listPrice = parseFloat(variant?.price ?? product.price) || 0;
            const unitPrice = w.unitPrice !== undefined && w.unitPrice !== null && w.unitPrice !== '' ? parseFloat(w.unitPrice) : listPrice;
            if (!Number.isFinite(unitPrice) || unitPrice < 0) {
                return errorResponse(res, `Invalid price for "${product.productName}"`, 400);
            }
            lines.push({
                product,
                variant,
                productId: product.id,
                productVariantId: variant?.id || null,
                quantity: w.quantity,
                unitPrice: Math.round(unitPrice * 100) / 100,
                lineTotal: Math.round(unitPrice * w.quantity * 100) / 100,
                isCombo: product.productType === 'combo' && product.comboItems?.length > 0,
            });
        }

        const addedTotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);
        const oldShipping = parseFloat(order.shippingCost || 0);
        let newShipping = oldShipping;
        if (shippingCost !== undefined && shippingCost !== null && shippingCost !== '') {
            const n = parseFloat(shippingCost);
            if (!Number.isFinite(n) || n < 0) return errorResponse(res, 'Invalid delivery charge', 400);
            newShipping = Math.round(n * 100) / 100;
        }
        const newTotalAmount = parseFloat(order.totalAmount || 0) + addedTotal;
        const newGrandTotal = Math.max(0, parseFloat(order.grandTotal || 0) + addedTotal + (newShipping - oldShipping));
        const newDue = Math.max(0, newGrandTotal - parseFloat(order.paidAmount || 0));

        const summary = lines
            .map((l) => `${l.product.productName}${l.variant?.sku ? ` (${l.variant.sku})` : ''} × ${l.quantity} @ ৳${l.unitPrice}`)
            .join(', ');
        const noteLine = `[Upsell by ${agentName}] +৳${addedTotal}: ${summary}${newShipping !== oldShipping ? ` | Delivery ৳${oldShipping} → ৳${newShipping}` : ''}${note ? ` | ${String(note).trim()}` : ''}`;

        // all writes in one batched transaction (no interactive round trips)
        const ops = [stockContextOp({ type: 'SALE', refType: 'order', refId: orderId, refLabel: `Order #${order.orderNumber} (items added)`, by: agentName || actorOf(req) })];
        for (const l of lines) {
            // same product + variant + price already in the order -> increase that line
            const same = order.orderItems.find((it) =>
                it.productId === l.productId &&
                (it.productVariantId || null) === (l.productVariantId || null) &&
                parseFloat(it.unitPrice) === l.unitPrice &&
                !parseFloat(it.discount || 0)
            );
            ops.push(same
                ? prisma.orderItem.update({ where: { id: same.id }, data: { quantity: { increment: l.quantity }, lineTotal: { increment: l.lineTotal } } })
                : prisma.orderItem.create({
                    data: {
                        onlineOrderId: orderId,
                        productId: l.productId,
                        productVariantId: l.productVariantId,
                        sku: l.variant?.sku || l.product.sku || null,
                        quantity: l.quantity,
                        unitPrice: l.unitPrice,
                        discount: 0,
                        tax: 0,
                        lineTotal: l.lineTotal,
                    },
                }));
            // stock: same rules as a new order
            if (l.productVariantId) {
                ops.push(prisma.productVariant.update({ where: { id: l.productVariantId }, data: { quantity: { decrement: l.quantity } } }));
            } else if (l.isCombo) {
                for (const c of l.product.comboItems) {
                    if (c.productId) ops.push(prisma.product.update({ where: { id: c.productId }, data: { quantity: { decrement: parseInt(c.quantity || 1) * l.quantity } } }));
                }
            } else if (l.product.productType !== 'variant' && l.product.productType !== 'combo') {
                ops.push(prisma.product.update({ where: { id: l.productId }, data: { quantity: { decrement: l.quantity } } }));
            }
        }
        ops.push(prisma.onlineOrder.update({
            where: { id: orderId },
            data: {
                totalAmount: newTotalAmount,
                shippingCost: newShipping,
                grandTotal: newGrandTotal,
                dueAmount: newDue,
                note: order.note ? `${order.note}\n${noteLine}` : noteLine,
            },
            select: {
                id: true, orderNumber: true, status: true, totalAmount: true, shippingCost: true, grandTotal: true, paidAmount: true, dueAmount: true, note: true,
                orderItems: {
                    select: {
                        id: true, productId: true, productVariantId: true, quantity: true, unitPrice: true, lineTotal: true,
                        product: { select: { id: true, productName: true, sku: true } },
                        productVariant: true,
                    },
                },
                shipment: { select: { status: true } },
            },
        }));
        const results = await prisma.$transaction(ops);
        const updated = results[results.length - 1];

        res.status(200).json({ success: true, message: `Added ${lines.length} product${lines.length > 1 ? 's' : ''} to the order`, data: updated });

        // after the response: keep the follow-up task in step (amount, items, activity log)
        try {
            const tasks = await prisma.followUpTask.findMany({ where: { orderId }, select: { id: true, cartItems: true, status: true, bucket: true } });
            const addedIds = new Set(lines.map((l) => l.productId));
            await Promise.all(tasks.flatMap((task) => [
                prisma.followUpTask.update({
                    where: { id: task.id },
                    data: {
                        totalAmount: newGrandTotal,
                        // the order's own lines are the truth (an upsell of an item already in the order adds to its line)
                        cartItems: followUpItemsFromOrder(updated.orderItems, task.cartItems, addedIds),
                        ...(task.status === 'Converted' ? { recoveredRevenue: newGrandTotal } : {}),
                    },
                }),
                prisma.followUpLog.create({
                    data: { followUpTaskId: task.id, agentId, agentName, disposition: 'Upsell Added', sourceBucket: task.bucket, amount: Number(addedTotal) || 0, note: noteLine },
                }),
            ]));
        } catch (fuErr) {
            console.warn('Upsell follow-up sync warning:', fuErr.message);
        }
    } catch (error) {
        console.error('Error adding order items:', error);
        if (!res.headersSent) return errorResponse(res, error.message || 'Failed to add products', 500);
    }
};

// Follow-up task items from the order's lines; keeps image / sku the task already had
function followUpItemsFromOrder(orderItems, previous, upsellIds = new Set()) {
    const old = new Map((Array.isArray(previous) ? previous : []).map((i) => [`${i.productId}:${i.productVariantId || ''}`, i]));
    return (orderItems || []).map((it) => {
        const before = old.get(`${it.productId}:${it.productVariantId || ''}`) || {};
        return {
            ...before,
            productId: it.productId,
            productVariantId: it.productVariantId || null,
            productName: it.product?.productName || before.productName || 'Product',
            sku: it.product?.sku || before.sku,
            quantity: it.quantity,
            price: Number(it.unitPrice) || 0,
            ...(before.upsell || upsellIds.has(it.productId) ? { upsell: true } : {}),
        };
    });
}

module.exports = {
    createOrder,
    getAllOrder,
    getOrderById,
    updateOrder,
    deleteOrder,
    bulkDeleteOrders,
    removeOrder,
    getOrdersWithoutInvoice,
    trackOrderStatus,
    recordAbandonedOrder,
    addOrderItems
};

// PATCH /api/online-orders/:id/advance  { advanceAmount, advanceMethod, advanceReference, fullPaid }
// Money the customer paid before delivery. Locked once the parcel is with the courier,
// because the courier already has the COD amount.
// PATCH /api/order/:id/customer { name, phone, address, upazila, district }
// Fixes the name / mobile / address the customer gave for one order (from the Manage Order box).
// - The order's delivery address gets the new values; that is what the courier receives.
//   If other orders share that address row, this order gets its own copy so they stay as they were.
// - The customer's own name changes too. The customer's mobile changes only if no other customer
//   already uses the new number (else only this order's delivery mobile changes).
// Checks and cleans { name, phone, address, upazila, district } from a form; throws a 400 error on bad input
const readCustomerForm = (body = {}) => {
    const { normalizePhone } = require('../services/courier/fraudCheckService');
    const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
    const bad = (message) => Object.assign(new Error(message), { status: 400 });
    const v = {
        name: clean(body.name),
        phone: normalizePhone(body.phone),
        address: clean(body.address),
        upazila: body.upazila === undefined ? undefined : clean(body.upazila),
        district: body.district === undefined ? undefined : clean(body.district),
    };
    if (!v.name) throw bad('Customer name is required');
    if (v.name.length > 100) throw bad('Name is too long (100 characters max)');
    if (!v.phone) throw bad('Enter a valid 11-digit mobile number (01XXXXXXXXX)');
    if (v.address.length < 5) throw bad('Enter the full delivery address');
    return v;
};

// Fixes the name / mobile / address the customer gave for one order.
// - The order's delivery address gets the new values; that is what the courier receives.
//   If other orders share that address row, this order gets its own copy so they stay as they were.
// - The customer's own name changes too. The customer's mobile changes only if no other customer
//   already uses the new number (else only this order's delivery mobile changes).
// - Follow-up tasks of the order show the new name and mobile.
const applyOrderCustomer = async (id, v) => {
    const { normalizePhone } = require('../services/courier/fraudCheckService');
    const order = await prisma.onlineOrder.findUnique({
        where: { id },
        select: { id: true, customerId: true, shippingAddressId: true, shippingAddress: true, customer: { select: { phone: true } } },
    });
    if (!order) throw Object.assign(new Error('Order not found'), { status: 404 });

    const result = await prisma.$transaction(async (tx) => {
        const old = order.shippingAddress;
        const addrData = {
            recipientName: v.name,
            phoneNumber: v.phone,
            address: v.address,
            // a field the form did not send keeps its old value; one sent empty is cleared
            upazila: v.upazila === undefined ? (old?.upazila || '') : v.upazila,
            district: v.district === undefined ? (old?.district || '') : v.district,
        };
        let addressId = order.shippingAddressId;
        const shared = old ? await tx.onlineOrder.count({ where: { shippingAddressId: old.id, NOT: { id } } }) : 0;
        if (old && !shared) {
            await tx.customerAddress.update({ where: { id: old.id }, data: addrData });
        } else {
            const created = await tx.customerAddress.create({
                data: {
                    customerId: order.customerId,
                    division: old?.division || '',
                    city: old?.city || null,
                    postalCode: old?.postalCode || null,
                    country: old?.country || 'Bangladesh',
                    type: old?.type || 'Home',
                    isDefault: false,
                    ...addrData,
                },
            });
            addressId = created.id;
            await tx.onlineOrder.update({ where: { id }, data: { shippingAddressId: addressId } });
        }

        const customerData = { fullName: v.name };
        let phoneOnlyOnOrder = false;
        if (normalizePhone(order.customer?.phone) !== v.phone) {
            const taken = await tx.customer.findFirst({ where: { phone: v.phone, NOT: { id: order.customerId } }, select: { id: true } });
            if (taken) phoneOnlyOnOrder = true;
            else customerData.phone = v.phone;
        }
        await tx.customer.update({ where: { id: order.customerId }, data: customerData });
        await tx.followUpTask.updateMany({ where: { orderId: id }, data: { customerName: v.name, customerPhone: v.phone } });
        return { phoneOnlyOnOrder, newAddressRow: addressId !== order.shippingAddressId };
    });

    const updated = await prisma.onlineOrder.findUnique({ where: { id }, include: { customer: true, shippingAddress: true, shipment: true } });
    return { order: updated, ...result };
};

const customerSavedMessage = (r) => (r.phoneOnlyOnOrder
    ? 'Saved. Another customer already uses this mobile, so it was changed on this order only.'
    : 'Customer details updated');

// PATCH /api/order/:id/customer { name, phone, address, upazila, district }  (Manage Order box)
const updateOrderCustomer = async (req, res) => {
    try {
        const v = readCustomerForm(req.body);
        const r = await applyOrderCustomer(Number(req.params.id), v);
        return res.status(200).json({ success: true, message: customerSavedMessage(r), data: r.order, phoneOnlyOnOrder: r.phoneOnlyOnOrder, newAddressRow: r.newAddressRow });
    } catch (error) {
        if (!error.status) console.error('Error updating order customer:', error);
        return errorResponse(res, error.message || 'Could not update customer details', error.status || 500);
    }
};

const updateOrderAdvance = async (req, res) => {
    try {
        const id = Number(req.params.id);
        const input = readAdvanceInput(req.body);
        if (!input) return res.status(400).json({ success: false, message: "Advance amount is required" });

        const order = await prisma.onlineOrder.findUnique({
            where: { id },
            select: {
                id: true, orderNumber: true, status: true, grandTotal: true, paidAmount: true, paymentStatus: true,
                advanceAmount: true, advanceMethod: true, advanceAt: true, advanceBy: true,
                shipment: { select: { status: true, consignmentId: true } },
            },
        });
        if (!order) return res.status(404).json({ success: false, message: "Order not found" });
        if (["Delivered", "Returned", "Cancelled"].includes(order.status)) {
            return res.status(409).json({ success: false, message: `Order is ${order.status} — its payment can no longer change here.` });
        }
        if (order.shipment && order.shipment.status !== "Cancelled") {
            return res.status(409).json({ success: false, message: "This order is already with the courier, which has its COD amount. Cancel the parcel first to change the advance." });
        }

        const by = req.user?.name || req.user?.email || null;
        const updated = await prisma.$transaction((tx) => applyOrderAdvance(tx, order, input, by));
        return res.json({ success: true, message: "Advance payment saved", data: updated });
    } catch (error) {
        console.error("updateOrderAdvance error:", error);
        return res.status(error.status || 500).json({ success: false, message: error.message });
    }
};

module.exports.updateOrderAdvance = updateOrderAdvance;
module.exports.updateOrderCustomer = updateOrderCustomer;
module.exports.applyOrderCustomer = applyOrderCustomer;
module.exports.readCustomerForm = readCustomerForm;
module.exports.customerSavedMessage = customerSavedMessage;
