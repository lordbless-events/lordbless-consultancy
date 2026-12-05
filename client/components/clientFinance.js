/* ============================================================
   LORDBLESS CLIENT FINANCE
   ============================================================

   CLIENT-SIDE FINANCE VIEW

   PURPOSE
   - Show outstanding payment requests
   - Show outstanding balance
   - Allow client to view payment history
   - Show confirmed payments
   - Show official receipts

   IMPORTANT
   - Client does NOT submit payment
   - Client does NOT upload proof
   - Client does NOT confirm payment
   - Finance verification is authoritative
   - Once Finance verifies a payment, the request leaves
     Outstanding and appears in Payment History
   - Currency totals are kept separate
   - No currency conversion is performed

   DATA SOURCE
   - Central Supabase service-payment records
   - Existing payment bridge for legacy local and assessment records

   PUBLIC API
   window.LORDBLESS_CLIENT_FINANCE
   ============================================================ */

(function () {

    "use strict";


    /* =========================================================
       CONSTANTS
    ========================================================= */

    const COMPONENT_NAME =
        "LORDBLESS CLIENT FINANCE";


    const TERMINAL_REQUEST_STATUSES = [
        "paid",
        "confirmed",
        "fully_paid",
        "cancelled",
        "canceled",
        "expired",
        "voided",
        "refunded"
    ];


    /* =========================================================
       STATE
    ========================================================= */

    const state = {

        client: null,

        transactions: [],

        paymentRequests: [],

        payments: [],

        receipts: [],

        servicePaymentError: "",

        container: null,

        historyOpen: false,
        receiptsOpen: false,
        informationOpen: false,
        selectedCurrency: "",
        expandedInstructionId: ""

    };


    /* =========================================================
       BASIC HELPERS
    ========================================================= */

    function escapeHTML(value) {

        return String(value ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");

    }


    function getClientId(client) {

        if (!client) {
            return null;
        }

        return (
            client.id ||
            client.clientId ||
            client.client_id ||
            client.accountId ||
            null
        );

    }


    function getClientName(client) {

        if (!client) {
            return "";
        }

        return (
            client.name ||
            client.fullName ||
            client.full_name ||
            client.displayName ||
            ""
        );

    }


    function normaliseCurrency(currency) {

        return String(currency || "")
            .trim()
            .toUpperCase();

    }


    function getPaymentCurrency(record) {

        const nestedRequest = record?.paymentRequest || record?.payment_request || {};
        const candidates = [
            record?.currency,
            record?.currency_code,
            record?.currencyCode,
            record?.primaryCurrency,
            record?.paymentCurrency,
            nestedRequest.currency,
            nestedRequest.currency_code,
            nestedRequest.currencyCode
        ];

        const currency = candidates
            .map(value => String(value || "").trim().toUpperCase())
            .find(value => ["EUR", "USD", "GHS"].includes(value));

        return currency || "";

    }


    function formatAmount(amount, currency) {

        const numericAmount =
            Number(amount) || 0;

        const code =
            normaliseCurrency(currency);

        if (!code) {
            return `Currency unavailable · ${numericAmount.toFixed(2)}`;
        }


        try {

            return `${code} ${new Intl.NumberFormat("en-GB", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2
            }).format(numericAmount)}`;

        } catch (error) {

            return (
                code +
                " " +
                numericAmount.toFixed(2)
            );

        }

    }


    function formatDate(value) {
        if (!value) return "Date unavailable";
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return "Date unavailable";
        return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(date);
    }

    function formatDateTime(value) {
        if (!value) return "Date unavailable";
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return "Date unavailable";
        return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(date);
    }

    function financeIcon(name) {
        const paths = {
            balance: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>',
            requested: '<path d="M7 3h7l5 5v13H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
            paid: '<path d="M20 6 9 17l-5-5"/><circle cx="12" cy="12" r="9"/>',
            requests: '<path d="M7 3h10l4 4v14H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M17 3v5h4M9 12h8M9 16h6"/>',
            latest: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
            history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l4 2"/>',
            receipt: '<path d="M5 3h14v18l-3-2-4 2-4-2-3 2V3Z"/><path d="M8 8h8M8 12h8M8 16h5"/>',
            information: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'
        };
        return `<svg class="lbc-client-finance-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.information}</svg>`;
    }


    /* =========================================================
       CLIENT MATCHING
    ========================================================= */

    function belongsToClient(record, clientId) {

        if (!record) {
            return false;
        }

        if (!clientId) {
            return false;
        }


        const recordClientId =
            record.clientId ||
            record.client_id ||
            record.accountId ||
            record.account_id ||
            null;


        return String(recordClientId) ===
            String(clientId);

    }


    function filterClientRecords(
        records,
        clientId
    ) {

        if (!Array.isArray(records)) {
            return [];
        }

        if (!clientId) {
            return [];
        }

        return records.filter(
            function (record) {

                return belongsToClient(
                    record,
                    clientId
                );

            }
        );

    }


    /* =========================================================
       REQUEST STATUS
    ========================================================= */

    function getRequestStatus(request) {

        return String(request && request.status || "requested")
            .trim()
            .toLowerCase()
            .replace(/[\s-]+/g, "_");

    }


    function isOutstandingRequest(request) {

        if (!request) {
            return false;
        }


        const status =
            getRequestStatus(request);


        return !TERMINAL_REQUEST_STATUSES
            .includes(status);

    }


    function isConfirmedRequest(request) {

        if (!request) {
            return false;
        }


        const status =
            getRequestStatus(request);


        return (
            status === "paid" ||
            status === "confirmed" ||
            !!request.verifiedAt ||
            !!request.paidAt
        );

    }


    /* =========================================================
       PAYMENT REQUEST NORMALISATION
    ========================================================= */

    function normalisePaymentRequest(
        request
    ) {

        if (!request) {
            return null;
        }


        return {

            ...request,

            id:
                request.id ||
                request.paymentRequestId ||
                request.requestId ||
                null,

            clientId:
                request.clientId ||
                request.client_id ||
                null,

            reference:
                request.reference ||
                request.invoiceNumber ||
                request.invoice_number ||
                request.requestReference ||
                request.id ||
                "Payment Request",

            description:
                request.description ||
                request.transactionTitle ||
                request.service ||
                "Payment request",

            amount:
                Number(
                    request.amount ||
                    request.total ||
                    0
                ),

            currency:
                getPaymentCurrency(request),

            requestedDate:
                request.requestedDate ||
                request.createdAt ||
                request.created_at ||
                null,

            dueDate:
                request.dueDate ||
                request.due_date ||
                null,

            status:
                request.status ||
                "requested"

        };

    }


    /* =========================================================
       PAYMENT NORMALISATION
    ========================================================= */

    function normalisePayment(
        payment
    ) {

        if (!payment) {
            return null;
        }


        const request =
            payment.paymentRequest ||
            payment.payment_request ||
            null;


        return {

            ...payment,

            id:
                payment.id ||
                payment.paymentId ||
                payment.payment_id ||
                null,

            clientId:
                payment.clientId ||
                payment.client_id ||
                (request &&
                    (
                        request.clientId ||
                        request.client_id
                    )
                ) ||
                null,

            paymentRequestId:
                payment.paymentRequestId ||
                payment.payment_request_id ||
                payment.requestId ||
                (request && request.id) ||
                null,

            reference:
                payment.reference ||
                payment.paymentReference ||
                payment.payment_reference ||
                payment.transactionReference ||
                "Payment",

            amount:
                Number(
                    payment.amount ||
                    payment.amountReceived ||
                    payment.receivedAmount ||
                    0
                ),

            currency:
                getPaymentCurrency({
                    ...payment,
                    currency: payment.currency || payment.receivedCurrency
                }),

            paymentDate:
                payment.paymentDate ||
                payment.paidAt ||
                payment.verifiedAt ||
                payment.createdAt ||
                null,

            status:
                String(
                    payment.status ||
                    ""
                )
                    .trim()
                    .toLowerCase()
                    .replace(/[\s-]+/g, "_"),

            verificationStatus:
                String(payment.verificationStatus || payment.verification_status || "")
                    .trim()
                    .toLowerCase()

        };

    }


    /* =========================================================
       RECEIPT NORMALISATION
    ========================================================= */

    function normaliseReceipt(
        receipt
    ) {

        if (!receipt) {
            return null;
        }


        return {

            ...receipt,

            id:
                receipt.id ||
                receipt.receiptId ||
                receipt.receipt_id ||
                null,

            clientId:
                receipt.clientId ||
                receipt.client_id ||
                null,

            paymentId:
                receipt.paymentId ||
                receipt.payment_id ||
                null,

            paymentRequestId:
                receipt.paymentRequestId ||
                receipt.payment_request_id ||
                receipt.requestId ||
                null,

            receiptNumber:
                receipt.receiptNumber ||
                receipt.receipt_number ||
                receipt.number ||
                receipt.reference ||
                "Official Receipt",

            description:
                receipt.description ||
                receipt.service ||
                receipt.transactionTitle ||
                "Payment",

            amount:
                Number(
                    receipt.amount ||
                    receipt.receivedAmount ||
                    0
                ),

            currency:
                getPaymentCurrency(receipt),

            issuedAt:
                receipt.issuedAt ||
                receipt.issued_at ||
                receipt.createdAt ||
                receipt.created_at ||
                null,

            status:
                String(
                    receipt.status ||
                    "issued"
                )
                    .trim()
                    .toLowerCase()

        };

    }


    /* =========================================================
       PAYMENT HISTORY DERIVATION
    ========================================================= */

    function derivePaymentsFromRequests(
        requests
    ) {

        if (!Array.isArray(requests)) {
            return [];
        }


        return requests
            .filter(request => {

                if (request.databaseServicePayment) return false;

                if (
                    request.purpose === "initial_assessment_consultation"
                ) {
                    return String(request.status || "")
                            .trim()
                            .toLowerCase() === "paid" &&
                        String(request.verificationStatus || "")
                            .trim()
                            .toLowerCase() === "verified";
                }

                return isConfirmedRequest(request);

            })
            .map(
                function (request) {

                    const verification =
                        request.verification ||
                        request.verificationData ||
                        null;


                    return normalisePayment({

                        id:
                            request.paymentId ||
                            (
                                request.id
                                    ? "PAY-" +
                                      request.id
                                    : null
                            ),

                        clientId:
                            request.clientId,

                        paymentRequestId:
                            request.id,

                        reference:
                            request.paymentReference ||
                            request.transactionReference ||
                            (
                                verification &&
                                (
                                    verification.paymentReference ||
                                    verification.transactionReference
                                )
                            ) ||
                            request.reference,

                        description:
                            request.description || request.transactionTitle || request.service || "Payment received",

                        amount:
                            (
                                request.receivedAmount ??
                                request.amount
                            ),

                        currency:
                            (
                                request.receivedCurrency ||
                                request.currency ||
                                (
                                    verification &&
                                    verification.currency
                                )
                            ),

                        paymentDate:
                            request.paymentDate ||
                            request.paidAt ||
                            request.verifiedAt ||
                            (
                                verification &&
                                (
                                    verification.paymentDate ||
                                    verification.verifiedAt
                                )
                            ),

                        status:
                            "paid",

                        verificationStatus:
                            "verified",

                        derivedFromRequest:
                            true

                    });

                }
            )
            .filter(Boolean);

    }


    function mergePayments(
        explicitPayments,
        derivedPayments
    ) {

        const merged = [];


        function addPayment(payment) {

            if (!payment) {
                return;
            }


            const normalised =
                normalisePayment(payment);


            if (!normalised) {
                return;
            }


            const duplicate =
                merged.some(
                    function (existing) {

                        // A request-level legacy settlement is only a fallback
                        // when no independently recorded payment exists for it.
                        if (normalised.derivedFromRequest && normalised.paymentRequestId &&
                            String(existing.paymentRequestId || "") === String(normalised.paymentRequestId)) {
                            return true;
                        }

                        if (existing.derivedFromRequest && existing.paymentRequestId &&
                            String(existing.paymentRequestId) === String(normalised.paymentRequestId)) {
                            return true;
                        }

                        if (
                            normalised.id &&
                            existing.id
                        ) {

                            return String(
                                normalised.id
                            ) === String(
                                existing.id
                            );

                        }


                        return Boolean(normalised.paymentRequestId && existing.paymentRequestId && normalised.reference && existing.reference) && String(normalised.paymentRequestId) === String(existing.paymentRequestId) && String(normalised.reference) === String(existing.reference) && String(normalised.paymentDate || "") === String(existing.paymentDate || "");

                    }
                );


            if (!duplicate) {
                merged.push(normalised);
            }

        }


        (
            Array.isArray(explicitPayments)
                ? explicitPayments
                : []
        )
            .forEach(addPayment);


        (
            Array.isArray(derivedPayments)
                ? derivedPayments
                : []
        )
            .forEach(addPayment);


        return merged;

    }


    /* =========================================================
       DATA SOURCE
    ========================================================= */

   function getGlobalPaymentRequests() {

        const mirroredRequests = Array.isArray(window.LORDBLESS_PAYMENT_REQUESTS)
            ? window.LORDBLESS_PAYMENT_REQUESTS
            : [];
        const bridgeData = window.LORDBLESS_PAYMENT_BRIDGE &&
            typeof window.LORDBLESS_PAYMENT_BRIDGE.load === "function"
            ? window.LORDBLESS_PAYMENT_BRIDGE.load()
            : null;
        const savedRequests = Array.isArray(bridgeData?.paymentRequests)
            ? bridgeData.paymentRequests
            : [];

        return mergePaymentRequestSources(mirroredRequests, savedRequests);

    }


    function mergePaymentRequestSources(mirroredRequests, savedRequests) {
        const records = new Map();
        const withoutId = [];

        [...(Array.isArray(mirroredRequests) ? mirroredRequests : []),
            ...(Array.isArray(savedRequests) ? savedRequests : [])]
            .forEach(request => {
                if (!request) return;
                const id = request.id || request.paymentRequestId || request.requestId;
                if (!id) {
                    withoutId.push(request);
                    return;
                }
                // The payment bridge is appended last and contains the saved request.
                records.set(String(id), request);
            });

        return [...records.values(), ...withoutId];
    }


    function getGlobalReceipts() {

    /*
     * Shared Admin ↔ Client receipt store.
     * This is the authoritative receipt source.
     */
    if (
        window.LORDBLESS_PAYMENT_BRIDGE &&
        typeof window.LORDBLESS_PAYMENT_BRIDGE.getReceipts ===
            "function"
    ) {

        const receipts =
            window.LORDBLESS_PAYMENT_BRIDGE.getReceipts();

        if (Array.isArray(receipts)) {

            return receipts;

        }

    }


    /*
     * Compatibility fallback for the legacy
     * in-memory receipt collection.
     */
    if (
        Array.isArray(
            window.LORDBLESS_RECEIPTS
        )
    ) {

        return window.LORDBLESS_RECEIPTS;

    }


    return [];

}
    function prepareData(data) {

        data =
            data || {};


        const client =
            data.client ||
            state.client ||
            null;


        const clientId =
            getClientId(client);


        const paymentRequests = mergePaymentRequestSources(
            Array.isArray(data.paymentRequests) ? data.paymentRequests : [],
            getGlobalPaymentRequests()
        );

        const assessmentPayment = data.assessmentPayment || null;
        const filteredPaymentRequests = Array.isArray(paymentRequests)
            ? paymentRequests.filter(request => !(
                assessmentPayment &&
                request &&
                request.purpose === "initial_assessment_consultation" &&
                String(request.clientId || request.client_id || "") === String(clientId)
                || data.assessmentPaymentLoaded && request?.purpose === "initial_assessment_consultation"
            ))
            : [];
        if (
            assessmentPayment &&
            String(assessmentPayment.clientId || assessmentPayment.client_id || "") === String(clientId)
        ) filteredPaymentRequests.push(assessmentPayment);


        const payments =
            Array.isArray(
                data.payments
            )
                ? data.payments
                : getGlobalPayments();


        const receipts =
    Array.isArray(data.receipts) &&
    data.receipts.length
        ? data.receipts
        : getGlobalReceipts();


        const transactions =
            Array.isArray(
                data.transactions
            )
                ? data.transactions
                : [];


        const clientRequests =
            filterClientRecords(
                filteredPaymentRequests,
                clientId
            )
                .map(
                    normalisePaymentRequest
                )
                .filter(Boolean);


        const clientExplicitPayments =
            filterClientRecords(
                payments,
                clientId
            );


        const derivedPayments =
            derivePaymentsFromRequests(
                clientRequests
            );


        const clientPayments =
            mergePayments(
                clientExplicitPayments,
                derivedPayments
            ).filter(isVerifiedPayment);


        const clientReceipts =
            filterClientRecords(
                receipts,
                clientId
            )
                .map(
                    normaliseReceipt
                )
                .filter(Boolean).filter((receipt, index, list) => {
                    const key = receipt.id ? `id:${receipt.id}` : receipt.receiptNumber && receipt.receiptNumber !== "Official Receipt" ? `number:${receipt.receiptNumber}` : "";
                    if (!key) return true;
                    return list.findIndex(item => {
                        const itemKey = item.id ? `id:${item.id}` : item.receiptNumber && item.receiptNumber !== "Official Receipt" ? `number:${item.receiptNumber}` : "";
                        return itemKey === key;
                    }) === index;
                });


        return {

            client,

            transactions,

            paymentRequests:
                clientRequests,

            payments:
                clientPayments,

            receipts:
                clientReceipts

        };

    }


    function isVerifiedPayment(payment) {
        if (!payment) return false;
        const status = String(payment.status || "").toLowerCase().replace(/[\s-]+/g, "_");
        const verification = String(payment.verificationStatus || payment.verification_status || "").toLowerCase();
        return status === "paid" || status === "verified" || status === "confirmed" || verification === "verified";
    }


    function getRequestDue(request, payments = state.payments) {
        const amount = Math.max(0, Number(request.amount || 0));
        const recordedPaid = request.amountPaid ?? request.amount_paid ?? request.verifiedAmount ?? request.amount_received;
        if (recordedPaid !== undefined && recordedPaid !== null) {
            return Math.max(0, amount - Math.max(0, Number(recordedPaid) || 0));
        }
        const linkedPaid = (payments || []).filter(payment =>
            String(payment.paymentRequestId || "") === String(request.id || "")
        ).reduce((sum, payment) => sum + Math.max(0, Number(payment.amount) || 0), 0);
        return Math.max(0, amount - linkedPaid);
    }


    function calculateFinancialSummary(requests, payments) {
        const eligibleRequests = (requests || []).filter(request => {
            const status = getRequestStatus(request);
            return !["cancelled", "canceled", "expired", "voided", "refunded", "draft"].includes(status);
        });
        const currencies = new Set();
        eligibleRequests.concat(payments || []).forEach(record => {
            const code = getPaymentCurrency(record);
            if (code) currencies.add(code);
        });
        const totals = {};
        currencies.forEach(currency => {
            const scopedRequests = eligibleRequests.filter(request => getPaymentCurrency(request) === currency);
            const scopedPayments = (payments || []).filter(payment => getPaymentCurrency(payment) === currency && isVerifiedPayment(payment));
            totals[currency] = {
                requested: scopedRequests.reduce((sum, request) => sum + Math.max(0, Number(request.amount) || 0), 0),
                outstanding: scopedRequests.filter(isOutstandingRequest).reduce((sum, request) => sum + getRequestDue(request, payments), 0),
                paid: scopedPayments.reduce((sum, payment) => sum + Math.max(0, Number(payment.amount) || 0), 0)
            };
        });
        const unassignedCount = eligibleRequests.concat(payments || []).filter(record => !getPaymentCurrency(record)).length;
        return { totals, currencies: [...currencies].sort(), unassignedCount };
    }


    /* =========================================================
       CURRENCY TOTALS
    ========================================================= */

    function calculateTotalsByCurrency(
        records,
        amountGetter
    ) {

        const totals = {};


        (
            Array.isArray(records)
                ? records
                : []
        )
            .forEach(
                function (record) {

                    const currency =
                        normaliseCurrency(
                            record.currency
                        );


                    const amount =
                        Number(
                            amountGetter(record)
                        ) || 0;


                    if (!totals[currency]) {
                        totals[currency] = 0;
                    }


                    totals[currency] +=
                        amount;

                }
            );


        return totals;

    }


    function renderCurrencyTotals(
        totals
    ) {

        const currencies =
            Object.keys(totals);


        if (!currencies.length) {

            return `
                <div class="lbc-client-finance-empty-balance"><strong>No payment activity yet</strong><span>A currency will appear when a payment request is recorded.</span></div>
            `;

        }


        return currencies
            .map(
                function (currency) {

                    return `
                        <div
                            class="lbc-client-finance-balance-line"
                        >
                            <span>${escapeHTML(currency)}</span>
                            <strong>${escapeHTML(formatAmount(totals[currency], currency))}</strong>
                        </div>
                    `;

                }
            )
            .join("");

    }


    /* =========================================================
       OUTSTANDING REQUESTS
    ========================================================= */

    function getOutstandingRequests() {

        return state.paymentRequests
            .filter(
                request => isOutstandingRequest(request) && getRequestDue(request) > 0
            )
            .sort(
                function (a, b) {

                    const first =
                        new Date(
                            a.dueDate ||
                            a.requestedDate ||
                            0
                        ).getTime();


                    const second =
                        new Date(
                            b.dueDate ||
                            b.requestedDate ||
                            0
                        ).getTime();


                    return first - second;

                }
            );

    }


    function getDashboardSummary(data) {
        data = data || {};
        if (data.assessmentPaymentLoaded === false || data.onboardingDataError || data.servicePaymentError) {
            return { available: false, loading: data.assessmentPaymentLoaded === false && !data.onboardingDataError };
        }

        const prepared = prepareData(data);
        const calculated = calculateFinancialSummary(prepared.paymentRequests, prepared.payments);
        if (calculated.unassignedCount) return { available: false, loading: false };
        const requests = prepared.paymentRequests.filter(isOutstandingRequest);
        const totals = Object.fromEntries(Object.entries(calculated.totals)
            .filter(([, values]) => values.outstanding > 0)
            .map(([currency, values]) => [currency, values.outstanding]));
        const now = Date.now();
        const recentCutoff = now - (30 * 24 * 60 * 60 * 1000);
        const recentlyVerified = prepared.payments.filter(payment => {
            const date = new Date(payment.verifiedAt || payment.paymentDate || payment.createdAt || 0).getTime();
            return isVerifiedPayment(payment) && Number.isFinite(date) && date >= recentCutoff;
        }).length;
        const overdue = requests.filter(request => {
            if (getRequestStatus(request) === "overdue") return true;
            if (!request.dueDate || getRequestStatus(request) === "awaiting_verification") return false;
            const due = new Date(request.dueDate);
            return !Number.isNaN(due.getTime()) && due < new Date(new Date().toDateString());
        }).length;

        return { available: true, requests: requests.filter(request => getRequestDue(request, prepared.payments) > 0).length, overdue, recentlyVerified, totals };
    }


    function renderOutstandingRequests(requests) {
        if (!requests.length) return '<div class="lbc-client-finance-empty-state"><strong>No payment required</strong><p>New payment requests will appear here when applicable.</p></div>';
        return requests.map(request => {
            const status = getRequestStatus(request);
            const awaiting = status === "awaiting_verification" || String(request.verificationStatus || "").toLowerCase() === "pending";
            const partial = status === "partially_paid";
            const due = getRequestDue(request);
            const paid = Math.max(0, Number(request.amount || 0) - due);
            const hasBreakdown = partial || paid > 0;
            const association = [request.service, request.destination]
                .map(value => String(value || '').trim())
                .filter((value, index, list) => value && list.indexOf(value) === index)
                .join(' · ');
            const expanded = state.expandedInstructionId === String(request.id || "");
            const instructions = String(request.paymentInstructions || "").trim();
            const dueTime = request.dueDate ? new Date(request.dueDate).getTime() : NaN;
            const overdue = status === "overdue" || (!awaiting && Number.isFinite(dueTime) && dueTime < new Date(new Date().toDateString()).getTime());
            const label = overdue ? "Overdue" : awaiting ? "Awaiting verification" : partial ? "Partially paid" : "Payment required";
            const statusClass = overdue ? "is-overdue" : awaiting || partial ? "is-pending" : "is-required";
            return `
                <article class="lbc-client-finance-request" data-payment-request-id="${escapeHTML(request.id || "")}">
                    <div class="lbc-client-finance-request-main">
                        <div class="lbc-client-finance-request-heading"><span class="lbc-client-finance-request-status ${statusClass}">${label}</span><h4>${escapeHTML(request.description || "Payment request")}</h4></div>
                        ${association ? `<div class="lbc-client-finance-request-association">${escapeHTML(association)}</div>` : ''}
                        <div class="lbc-client-finance-request-reference">Request reference: ${escapeHTML(request.reference || "Unavailable")}</div>
                        ${request.dueDate ? `<div class="lbc-client-finance-request-due">Due ${escapeHTML(formatDate(request.dueDate))}</div>` : ""}
                    </div>
                    <div class="lbc-client-finance-request-amount"><span>${hasBreakdown ? "REMAINING BALANCE" : "AMOUNT DUE"}</span><strong>${escapeHTML(formatAmount(due, request.currency))}</strong>
                        ${hasBreakdown ? `<div class="lbc-client-finance-request-breakdown"><span>Total payable <b>${escapeHTML(formatAmount(request.amount, request.currency))}</b></span><span>Paid <b>${escapeHTML(formatAmount(paid, request.currency))}</b></span></div>` : ""}
                        <button type="button" class="lbc-client-finance-how-to-pay" data-finance-action="toggle-instructions" data-request-id="${escapeHTML(request.id || "")}" aria-expanded="${expanded}">${expanded ? "Hide payment instructions" : "How to pay"}</button>
                    </div>
                    ${expanded ? `<div class="lbc-client-finance-request-instructions" role="region"><strong>Payment instructions</strong><p>${instructions ? escapeHTML(instructions) : "Payment instructions are not available for this request. Please contact Support."}</p><p class="lbc-client-finance-verification-note">Your payment will be verified by our Finance team once received.</p><div class="lbc-client-finance-request-copy"><span>Payment reference: <b>${escapeHTML(request.reference || "Unavailable")}</b></span>${request.reference ? `<button type="button" data-finance-action="copy" data-copy-value="${escapeHTML(request.reference)}">Copy reference</button>` : ""}</div></div>` : ""}
                </article>`;
        }).join("");
    }

    /* =========================================================
       PAYMENT HISTORY
    ========================================================= */

    function renderPaymentHistory(currency) {
        const payments = state.payments.filter(payment => getPaymentCurrency(payment) === currency && isVerifiedPayment(payment));
        if (!payments.length) return '<div class="lbc-client-finance-history-empty"><strong>No verified payments yet.</strong></div>';
        const rows = payments.slice().sort((a, b) => new Date(b.verifiedAt || b.paymentDate || b.createdAt || 0) - new Date(a.verifiedAt || a.paymentDate || a.createdAt || 0)).map(payment => {
            const title = payment.transactionTitle || payment.description || payment.service || "Payment received";
            const date = formatDate(payment.paymentDate || payment.verifiedAt || payment.createdAt);
            const ref = payment.paymentReference || payment.transactionReference || payment.reference || "";
            const requestRef = payment.paymentRequestReference || payment.payment_request_reference || "";
            const method = payment.paymentMethod || payment.payment_method || "";
            return `<article class="lbc-client-finance-payment"><div><strong>${escapeHTML(title)}</strong><span>${escapeHTML(date)} · Verified</span>${ref || method || requestRef ? `<details class="lbc-client-finance-payment-details"><summary>View details</summary>${ref ? `<span>Payment reference: ${escapeHTML(ref)}</span>` : ""}${requestRef ? `<span>Request reference: ${escapeHTML(requestRef)}</span>` : ""}${method ? `<span>Method: ${escapeHTML(method)}</span>` : ""}</details>` : ""}</div><strong>${escapeHTML(formatAmount(payment.amount, currency))}</strong></article>`;
        }).join("");
        return `<div class="lbc-client-finance-payment-list">${rows}</div>`;
    }

    /* =========================================================
       RECEIPTS
    ========================================================= */

    function findReceiptForPayment(
        payment
    ) {

        if (!payment) {
            return null;
        }


        return state.receipts.find(
            function (receipt) {

                if (
                    payment.id &&
                    receipt.paymentId
                ) {

                    if (
                        String(
                            payment.id
                        ) ===
                        String(
                            receipt.paymentId
                        )
                    ) {

                        return true;

                    }

                }


                if (
                    payment.paymentRequestId &&
                    receipt.paymentRequestId
                ) {

                    if (
                        String(
                            payment.paymentRequestId
                        ) ===
                        String(
                            receipt.paymentRequestId
                        )
                    ) {

                        return true;

                    }

                }


                return false;

            }
        ) || null;

    }


    /* =========================================================
       RECEIPT ACTION / VIEWER STYLES
    ========================================================= */

    function ensureReceiptUIStyles() {

        const styleId =
            "lbc-client-finance-receipt-ui-styles";


        if (
            document.getElementById(styleId)
        ) {
            return;
        }


        const style =
            document.createElement("style");


        style.id =
            styleId;


        style.textContent = `

.lbc-client-finance-receipt-actions {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 14px;
    padding-top: 12px;
    border-top: 1px solid rgba(128,128,128,.12);
}

.lbc-client-finance-receipt-action {
    appearance: none;
    border: 1px solid #17233b;
    border-radius: 7px;
    padding: 9px 13px;
    background: #17233b;
    color: #fff;
    font: inherit;
    font-size: 9px;
    font-weight: 800;
    line-height: 1;
    letter-spacing: .05em;
    cursor: pointer;
    visibility: visible;
    opacity: 1;
}

.lbc-client-finance-receipt-action:hover {
    background: #243554;
}

.lbc-client-finance-receipt-action.secondary {
    border-color: rgba(128,128,128,.22);
    background: rgba(128,128,128,.08);
    color: inherit;
}

.lbc-client-finance-receipt-action.secondary:hover {
    background: rgba(128,128,128,.14);
}

.lbc-client-receipt-viewer {
    position: fixed;
    inset: 0;
    z-index: 99999;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    box-sizing: border-box;
}

.lbc-client-receipt-viewer-backdrop {
    position: absolute;
    inset: 0;
    background: rgba(15,23,42,.62);
    backdrop-filter: blur(4px);
}

.lbc-client-receipt-viewer-card {
    position: relative;
    z-index: 1;
    width: min(920px, 100%);
    max-height: calc(100vh - 48px);
    overflow: auto;
    border-radius: 18px;
    background: #f7f8fa;
    box-shadow: 0 24px 70px rgba(15,23,42,.25);
}

.lbc-client-receipt-viewer-close {
    position: sticky;
    top: 12px;
    float: right;
    z-index: 3;
    width: 38px;
    height: 38px;
    margin: 12px 12px 0 0;
    border: 0;
    border-radius: 10px;
    background: rgba(23,35,59,.10);
    color: #17233b;
    font-size: 24px;
    cursor: pointer;
}

.lbc-client-receipt-document {
    margin: 22px;
    overflow: hidden;
    border: 1px solid #e4e7ec;
    border-radius: 16px;
    background: #fff;
    box-shadow: 0 10px 28px rgba(15,23,42,.08);
}

.lbc-client-receipt-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 26px;
    padding: 30px 34px;
    border-bottom: 1px solid #e8ebf0;
    background: linear-gradient(180deg,#fff 0%,#fbfcfe 100%);
}

.lbc-client-receipt-brand {
    display: flex;
    align-items: center;
    gap: 14px;
}

.lbc-client-receipt-logo {
    display: block;
    width: 76px;
    height: auto;
    object-fit: contain;
}

.lbc-client-receipt-brand strong {
    color: #17233b;
    font-size: 19px;
    letter-spacing: .01em;
}

.lbc-client-receipt-title {
    text-align: right;
}

.lbc-client-receipt-title > strong {
    display: block;
    margin-bottom: 10px;
    color: #9a7421;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: .15em;
}

.lbc-client-receipt-title span {
    display: block;
    color: #7b8493;
    font-size: 11px;
}

.lbc-client-receipt-title b {
    display: block;
    margin-top: 4px;
    color: #17233b;
    font-size: 15px;
}

.lbc-client-receipt-title small {
    display: block;
    margin-top: 6px;
    color: #7b8493;
    font-size: 11px;
}

.lbc-client-receipt-section {
    padding: 24px 34px;
    border-bottom: 1px solid #e8ebf0;
}

.lbc-client-receipt-section h4 {
    margin: 0 0 16px;
    color: #717b8c;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: .13em;
}

.lbc-client-receipt-grid {
    display: grid;
    grid-template-columns: repeat(2,minmax(0,1fr));
    gap: 0 34px;
}

.lbc-client-receipt-grid > div {
    min-width: 0;
    padding: 12px 0;
    border-top: 1px solid #eef0f3;
}

.lbc-client-receipt-grid > div:nth-child(-n+2) {
    border-top: 0;
    padding-top: 0;
}

.lbc-client-receipt-grid span {
    display: block;
    margin-bottom: 4px;
    color: #8a93a3;
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: .07em;
}

.lbc-client-receipt-grid strong {
    display: block;
    color: #26344d;
    font-size: 13px;
    line-height: 1.45;
    overflow-wrap: anywhere;
}

.lbc-client-receipt-amount {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 20px;
    margin: 24px 34px;
    padding: 20px 22px;
    border: 1px solid #e8dfcf;
    border-radius: 13px;
    background: #fbf8f1;
}

.lbc-client-receipt-amount span:first-child {
    display: block;
    margin-bottom: 4px;
    color: #7d6a43;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: .13em;
}

.lbc-client-receipt-amount strong {
    display: block;
    color: #17233b;
    font-size: 28px;
    line-height: 1.15;
}

.lbc-client-receipt-paid {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 8px 12px;
    border: 1px solid #cfe0d2;
    border-radius: 999px;
    background: #f2f8f3;
    color: #285c35;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: .10em;
}

.lbc-client-receipt-description {
    margin: 0;
    color: #344054;
    font-size: 13px;
    line-height: 1.6;
}

.lbc-client-receipt-authentication {
    display: flex;
    align-items: center;
    gap: 18px;
    padding: 20px 34px;
    border-bottom: 1px solid #e8ebf0;
}

.lbc-client-receipt-authentication > span {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 70px;
    height: 36px;
    border: 2px solid #285c35;
    border-radius: 7px;
    color: #285c35;
    font-size: 12px;
    font-weight: 900;
    letter-spacing: .10em;
    transform: rotate(-3deg);
}

.lbc-client-receipt-authentication strong {
    display: block;
    margin-bottom: 4px;
    color: #26344d;
    font-size: 13px;
}

.lbc-client-receipt-authentication small {
    display: block;
    color: #667085;
    font-size: 11px;
    line-height: 1.55;
}

.lbc-client-receipt-electronic-note {
    padding: 17px 34px 22px;
    color: #8a93a3;
    font-size: 10px;
    line-height: 1.5;
    text-align: center;
}

.lbc-client-receipt-viewer-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding: 0 22px 22px;
}

.lbc-client-receipt-viewer-button {
    appearance: none;
    border: 1px solid #17233b;
    border-radius: 8px;
    padding: 10px 14px;
    background: #17233b;
    color: #fff;
    font: inherit;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: .05em;
    cursor: pointer;
}

.lbc-client-receipt-viewer-button.secondary {
    border-color: rgba(128,128,128,.22);
    background: #fff;
    color: #344054;
}

@media (max-width: 680px) {

    .lbc-client-finance-receipt-actions {
        justify-content: stretch;
    }

    .lbc-client-finance-receipt-action {
        flex: 1 1 auto;
    }

    .lbc-client-receipt-viewer {
        padding: 0;
    }

    .lbc-client-receipt-viewer-card {
        width: 100%;
        height: 100vh;
        max-height: 100vh;
        border-radius: 0;
    }

    .lbc-client-receipt-document {
        margin: 12px;
    }

    .lbc-client-receipt-header {
        flex-direction: column;
        padding: 24px;
    }

    .lbc-client-receipt-title {
        width: 100%;
        text-align: left;
    }

    .lbc-client-receipt-section {
        padding: 22px 24px;
    }

    .lbc-client-receipt-grid {
        grid-template-columns: 1fr;
    }

    .lbc-client-receipt-grid > div:nth-child(2) {
        border-top: 1px solid #eef0f3;
        padding-top: 12px;
    }

    .lbc-client-receipt-amount {
        margin: 20px 24px;
        align-items: flex-start;
        flex-direction: column;
    }

    .lbc-client-receipt-authentication,
    .lbc-client-receipt-electronic-note {
        padding-left: 24px;
        padding-right: 24px;
    }

    .lbc-client-receipt-viewer-actions {
        padding-left: 12px;
        padding-right: 12px;
    }

    .lbc-client-receipt-viewer-button {
        flex: 1 1 auto;
    }

}
`;

        document.head.appendChild(style);
    }


    function renderReceipts(currency) {
        const receipts = state.receipts.filter(receipt => getPaymentCurrency(receipt) === currency);
        if (!receipts.length) return '<div class="lbc-client-finance-history-empty"><strong>No official receipts are available yet.</strong></div>';
        ensureReceiptUIStyles();
        return `<div class="lbc-client-finance-receipts">${receipts.slice().sort((a, b) => new Date(b.issuedAt || 0) - new Date(a.issuedAt || 0)).map(receipt => {
            const id = receipt.id || receipt.receiptNumber || "";
            return `<article class="lbc-client-finance-receipt"><div><span>OFFICIAL RECEIPT</span><strong>${escapeHTML(receipt.description || "Payment received")}</strong><small>${escapeHTML(receipt.receiptNumber || "Receipt reference unavailable")} · ${escapeHTML(formatDate(receipt.issuedAt))}</small></div><div class="lbc-client-finance-receipt-meta"><strong>${escapeHTML(formatAmount(receipt.amount, receipt.currency))}</strong><span>${escapeHTML(receipt.status === "issued" ? "Issued" : receipt.status)}</span></div><div class="lbc-client-finance-receipt-actions"><button type="button" class="lbc-client-finance-receipt-action" data-finance-action="view-receipt" data-receipt-id="${escapeHTML(id)}">View receipt</button><button type="button" class="lbc-client-finance-receipt-action secondary" data-finance-action="download-receipt" data-receipt-id="${escapeHTML(id)}">Print / Save as PDF</button></div></article>`;
        }).join("")}</div>`;
    }

    /* =========================================================
       MAIN RENDER
    ========================================================= */

    function render(container, data) {
        if (!container) return null;
        data = data || {};
        state.container = container;
        const prepared = prepareData(data);
        state.client = prepared.client;
        state.transactions = prepared.transactions;
        state.paymentRequests = prepared.paymentRequests;
        state.payments = prepared.payments;
        state.receipts = prepared.receipts;
        state.servicePaymentError = data.servicePaymentError || data.onboardingDataError || '';

        const financial = calculateFinancialSummary(state.paymentRequests, state.payments);
        const currencies = [...new Set(financial.currencies.concat(state.receipts.map(getPaymentCurrency).filter(Boolean)))].sort();
        if (!currencies.includes(state.selectedCurrency)) state.selectedCurrency = currencies.length === 1 ? currencies[0] : (currencies[0] || '');
        const currency = state.selectedCurrency;
        const totals = currency ? financial.totals[currency] || { requested: 0, outstanding: 0, paid: 0 } : null;
        const requests = getOutstandingRequests().filter(request => getPaymentCurrency(request) === currency);
        const payments = state.payments.filter(payment => getPaymentCurrency(payment) === currency && isVerifiedPayment(payment));
        const latestPayment = payments.slice().sort((a, b) => new Date(b.verifiedAt || b.paymentDate || b.createdAt || 0) - new Date(a.verifiedAt || a.paymentDate || a.createdAt || 0))[0] || null;
        const receiptCount = state.receipts.filter(receipt => getPaymentCurrency(receipt) === currency).length;
        const paymentCount = payments.length;
        const otherBalances = financial.currencies.filter(code => code !== currency && financial.totals[code]?.outstanding > 0);
        const loading = data.assessmentPaymentLoaded === false;
        const integrityIssue = financial.unassignedCount > 0;
        const unavailable = Boolean(state.servicePaymentError) || integrityIssue;
        const clientName = getClientName(state.client);

        let stateMessage = '';
        if (loading) stateMessage = '<div class="lbc-client-finance-state" role="status">Loading your payment information…</div>';
        else if (unavailable) stateMessage = `<div class="lbc-client-finance-state is-error" role="alert"><strong>Unable to load payment information.</strong><p>${integrityIssue ? 'Some records are missing currency details, so complete totals cannot be calculated.' : 'Your payment information could not be retrieved.'}</p><button type="button" class="lbc-client-finance-retry" data-finance-action="retry">Retry</button></div>`;

        const summaryMarkup = loading || unavailable ? '' : !currency ? '<div class="lbc-client-finance-empty-balance"><strong>No payment activity recorded</strong><span>Your currency-specific summary will appear when a payment request is recorded.</span></div>' : `
                <div class="lbc-client-finance-summary-primary"><span>${financeIcon('balance')} OUTSTANDING BALANCE</span><strong>${escapeHTML(formatAmount(totals.outstanding, currency))}</strong><small>${totals.outstanding === 0 ? 'All payments are up to date.' : 'Amount currently due'}</small></div>
            <div class="lbc-client-finance-summary-secondary"><div><span>${financeIcon('requested')} Total requested</span><strong>${escapeHTML(formatAmount(totals.requested, currency))}</strong></div><div><span>${financeIcon('paid')} Total paid</span><strong>${escapeHTML(formatAmount(totals.paid, currency))}</strong></div></div>`;

        container.innerHTML = `
            <div class="lbc-client-finance">
                <header class="lbc-client-finance-header"><div><p class="lbc-client-finance-eyebrow">FINANCE</p><h2>My Payments</h2><p>${clientName ? `Payment information for ${escapeHTML(clientName)}.` : 'Your payment information, verified payments and official receipts.'}</p></div>${currencies.length > 1 && !loading && !unavailable ? `<label class="lbc-client-finance-currency"><span>Currency</span><select data-finance-currency aria-label="Choose payment currency">${currencies.map(code => `<option value="${escapeHTML(code)}" ${code === currency ? 'selected' : ''}>${escapeHTML(code)}</option>`).join('')}</select></label>` : ''}</header>
                ${stateMessage}
                ${!loading && !unavailable ? `<section class="lbc-client-finance-balance-card" aria-label="Payment summary"><div class="lbc-client-finance-balance-values">${summaryMarkup}</div></section>` : ''}
                ${otherBalances.length && !loading && !unavailable ? `<p class="lbc-client-finance-other-currency">You also have an outstanding balance in ${otherBalances.map(code => `${escapeHTML(code)} ${escapeHTML(formatAmount(financial.totals[code].outstanding, code))}`).join(' · ')}. Select that currency to view its payment requests.</p>` : ''}
                ${!loading && !unavailable ? `<div class="lbc-client-finance-primary-grid">
                    <section class="lbc-client-finance-panel"><div class="lbc-client-finance-section-heading"><div><p>${financeIcon('requests')} PAYMENT REQUESTS</p><h3>Requests requiring attention</h3></div><span>${requests.length}</span></div><div class="lbc-client-finance-request-list">${currency ? renderOutstandingRequests(requests) : '<div class="lbc-client-finance-empty-state"><strong>No payment required</strong><p>New payment requests will appear here when applicable.</p></div>'}</div></section>
                    <section class="lbc-client-finance-panel lbc-client-finance-latest"><div class="lbc-client-finance-section-heading"><div><p>${financeIcon('latest')} RECENT ACTIVITY</p><h3>Latest payment</h3></div></div>${latestPayment ? `<div class="lbc-client-finance-latest-content"><strong>${escapeHTML(latestPayment.transactionTitle || latestPayment.description || latestPayment.service || 'Payment received')}</strong><span>${escapeHTML(formatDate(latestPayment.paymentDate || latestPayment.verifiedAt || latestPayment.createdAt))}</span><b>${escapeHTML(formatAmount(latestPayment.amount, currency))}</b><small class="is-verified">Verified</small></div>` : '<div class="lbc-client-finance-history-empty"><strong>No verified payments yet.</strong></div>'}</section>
                </div>
                <section class="lbc-client-finance-disclosure"><button type="button" class="lbc-client-finance-history-toggle" data-finance-action="toggle-history" aria-expanded="${state.historyOpen}"><span class="lbc-client-finance-disclosure-label"><strong>${financeIcon('history')} Payment History</strong><small>${paymentCount} ${paymentCount === 1 ? 'verified payment' : 'verified payments'}${currency ? ` · ${escapeHTML(currency)}` : ''}</small></span><span class="lbc-client-finance-history-toggle-icon">${state.historyOpen ? '−' : '+'}</span></button><div class="lbc-client-finance-history-panel" data-finance-history-panel ${state.historyOpen ? '' : 'hidden'}>${currency ? renderPaymentHistory(currency) : '<div class="lbc-client-finance-history-empty"><strong>No verified payments yet.</strong></div>'}</div></section>
                <section class="lbc-client-finance-disclosure"><button type="button" class="lbc-client-finance-history-toggle" data-finance-action="toggle-receipts" aria-expanded="${state.receiptsOpen}"><span class="lbc-client-finance-disclosure-label"><strong>${financeIcon('receipt')} Official Receipts</strong><small>${receiptCount} ${receiptCount === 1 ? 'available receipt' : 'available receipts'}${currency ? ` · ${escapeHTML(currency)}` : ''}</small></span><span class="lbc-client-finance-history-toggle-icon">${state.receiptsOpen ? '−' : '+'}</span></button><div class="lbc-client-finance-history-panel" data-finance-receipts-panel ${state.receiptsOpen ? '' : 'hidden'}>${currency ? renderReceipts(currency) : '<div class="lbc-client-finance-history-empty"><strong>No official receipts are available yet.</strong></div>'}</div></section>
                <section class="lbc-client-finance-disclosure"><button type="button" class="lbc-client-finance-history-toggle" data-finance-action="toggle-information" aria-expanded="${state.informationOpen}"><span class="lbc-client-finance-disclosure-label"><strong>${financeIcon('information')} Payment Information</strong><small>How payments are handled</small></span><span class="lbc-client-finance-history-toggle-icon">${state.informationOpen ? '−' : '+'}</span></button><div class="lbc-client-finance-history-panel lbc-client-finance-information" data-finance-information-panel ${state.informationOpen ? '' : 'hidden'}><p>Use the payment instructions attached to each active request. Payment is made externally and recorded only after verification by our Finance team.</p><p>If instructions are unavailable, contact Support for assistance.</p></div></section>
                <aside class="lbc-client-finance-assistance"><div><strong>Payment assistance</strong><p>Contact our team for help with your payments.</p></div><a href="https://wa.me/4915754780010" target="_blank" rel="noopener noreferrer" class="lbc-client-finance-support">Contact Support</a></aside>
                ` : ''}
            </div>`;
        bindEvents(container);
        return getState();
    }


    /* =========================================================
       EVENT BINDING
    ========================================================= */

function bindEvents(container) {
    const bindToggle = (action, key) => {
        const button = container.querySelector(`[data-finance-action="${action}"]`);
        if (!button) return;
        button.addEventListener('click', () => {
            state[key] = !state[key];
            render(state.container, state);
        });
    };
    bindToggle('toggle-history', 'historyOpen');
    bindToggle('toggle-receipts', 'receiptsOpen');
    bindToggle('toggle-information', 'informationOpen');

    const currencySelect = container.querySelector('[data-finance-currency]');
    if (currencySelect) currencySelect.addEventListener('change', () => {
        state.selectedCurrency = currencySelect.value;
        render(state.container, state);
    });

    container.querySelectorAll('[data-finance-action="toggle-instructions"]').forEach(button => {
        button.addEventListener('click', () => {
            const id = button.getAttribute('data-request-id') || '';
            state.expandedInstructionId = state.expandedInstructionId === id ? '' : id;
            render(state.container, state);
        });
    });

    container.querySelectorAll('[data-finance-action="copy"]').forEach(button => {
        button.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(button.getAttribute('data-copy-value') || '');
                showMessage('Payment reference copied.');
            } catch (error) {
                showMessage('Could not copy the payment reference. Please select and copy it manually.', true);
            }
        });
    });

    const retry = container.querySelector('[data-finance-action="retry"]');
    if (retry) retry.addEventListener('click', () => window.dispatchEvent(new CustomEvent('lordbless:client-finance-retry')));

    container.querySelectorAll('[data-finance-action="view-receipt"]').forEach(button => {
        button.addEventListener('click', () => viewReceipt(button.getAttribute('data-receipt-id')));
    });
    container.querySelectorAll('[data-finance-action="download-receipt"]').forEach(button => {
        button.addEventListener('click', () => downloadReceipt(button.getAttribute('data-receipt-id')));
    });
}


/* =========================================================
   VIEW RECEIPT
========================================================= */

function viewReceipt(
    receiptId
) {

    const receipt =
        state.receipts.find(
            function (item) {

                return String(
                    item.id ||
                    item.receiptNumber ||
                    item.receipt_number ||
                    ""
                ) === String(
                    receiptId
                );

            }
        );


    if (!receipt) {

        showMessage(
            "Receipt could not be found.",
            true
        );

        return;

    }


    openReceiptViewer(
        receipt
    );

}


/* =========================================================
   RECEIPT VIEWER
========================================================= */

function openReceiptViewer(receipt) {
    if (!receipt) return;
    document.querySelector('.lbc-client-receipt-viewer')?.remove();
    const value = (...items) => items.find(item => item !== undefined && item !== null && String(item).trim() !== '');
    const receiptNumber = value(receipt.receiptNumber, receipt.receipt_number, 'Official receipt');
    const issuedAt = value(receipt.issuedAt, receipt.issued_at, receipt.createdAt, receipt.created_at);
    const paymentDate = value(receipt.paymentDate, receipt.payment_date, receipt.paidAt, receipt.paid_at);
    const fields = [
        ['Client', value(receipt.clientName, receipt.client_name, state.client?.fullName, state.client?.name)],
        ['Client ID', value(receipt.clientCode, receipt.client_code, state.client?.clientCode, state.client?.client_code)],
        ['Service', value(receipt.description, receipt.serviceDescription, receipt.service_description, receipt.transactionTitle, receipt.transaction_title, receipt.service)],
        ['Payment date', paymentDate ? formatDate(paymentDate) : 'Date unavailable'],
        ['Payment method', value(receipt.paymentMethod, receipt.payment_method)],
        ['Payment reference', value(receipt.paymentReference, receipt.payment_reference, receipt.transactionReference, receipt.transaction_reference)],
        ['Payment request', value(receipt.paymentRequestReference, receipt.payment_request_reference)]
    ].filter(([, field]) => field).map(([label, field]) => `<div><span>${escapeHTML(label)}</span><strong>${escapeHTML(field)}</strong></div>`).join('');
    const amount = Number(receipt.amount ?? receipt.receivedAmount ?? 0);
    const currency = getPaymentCurrency(receipt);
    const overlay = document.createElement('div');
    overlay.className = 'lbc-client-receipt-viewer';
    overlay.innerHTML = `
        <div class="lbc-client-receipt-viewer-backdrop" data-receipt-close></div>
        <section class="lbc-client-receipt-viewer-card" role="dialog" aria-modal="true" aria-label="Official payment receipt">
            <button type="button" class="lbc-client-receipt-viewer-close" data-receipt-close aria-label="Close receipt">×</button>
            <article class="lbc-client-receipt-document" id="lbc-client-receipt-document">
                <header class="lbc-client-receipt-header"><img src="../LORDBLESS_Brand_Assets/PNG/02_Horizontal_No_Tagline.png" alt="LORDBLESS CONSULTANCY" class="lbc-client-receipt-logo"><div class="lbc-client-receipt-title"><strong>Official Payment Receipt</strong><span>Receipt No.</span><b>${escapeHTML(receiptNumber)}</b><small>Issued ${escapeHTML(issuedAt ? formatDate(issuedAt) : 'Date unavailable')}</small></div></header>
                <section class="lbc-client-receipt-amount"><div><span>Amount received</span><strong>${escapeHTML(formatAmount(amount, currency))}</strong></div><span class="lbc-client-receipt-paid">Verified</span></section>
                <section class="lbc-client-receipt-section"><h4>Payment details</h4><div class="lbc-client-receipt-grid">${fields}</div></section>
                <footer class="lbc-client-receipt-footer"><strong>Connecting People. Moving Possibilities.</strong><span>Thank you for your payment.</span></footer>
            </article>
            <div class="lbc-client-receipt-viewer-actions"><button type="button" class="lbc-client-receipt-viewer-button secondary" data-receipt-close>Close</button><button type="button" class="lbc-client-receipt-viewer-button" data-receipt-print>Print / Save as PDF</button></div>
        </section>`;
    document.body.appendChild(overlay);
    const close = () => { overlay.remove(); document.removeEventListener('keydown', onKeydown); };
    const onKeydown = event => { if (event.key === 'Escape') close(); };
    overlay.querySelectorAll('[data-receipt-close]').forEach(button => button.addEventListener('click', close));
    overlay.querySelector('[data-receipt-print]')?.addEventListener('click', () => printReceipt(receipt));
    document.addEventListener('keydown', onKeydown);
}


/* =========================================================
   DOWNLOAD / SAVE PDF
========================================================= */

function downloadReceipt(
    receiptId
) {

    const receipt =
        state.receipts.find(
            function (item) {

                return String(
                    item.id ||
                    item.receiptNumber ||
                    item.receipt_number ||
                    ""
                ) === String(
                    receiptId
                );

            }
        );


    if (!receipt) {

        showMessage(
            "Receipt could not be found.",
            true
        );

        return;

    }


    printReceipt(
        receipt
    );

}


/* =========================================================
   PRINT RECEIPT
   Browser allows client to choose:
   Save as PDF / Printer
========================================================= */

function printReceipt(receipt) {
    const value = (...items) => items.find(item => item !== undefined && item !== null && String(item).trim() !== '');
    const receiptNumber = value(receipt.receiptNumber, receipt.receipt_number, 'Official receipt');
    const issuedAt = value(receipt.issuedAt, receipt.issued_at, receipt.createdAt, receipt.created_at);
    const paymentDate = value(receipt.paymentDate, receipt.payment_date, receipt.paidAt, receipt.paid_at);
    const fields = [
        ['Client', value(receipt.clientName, receipt.client_name, state.client?.fullName, state.client?.name)],
        ['Client ID', value(receipt.clientCode, receipt.client_code, state.client?.clientCode, state.client?.client_code)],
        ['Service', value(receipt.description, receipt.serviceDescription, receipt.service_description, receipt.transactionTitle, receipt.transaction_title, receipt.service)],
        ['Payment date', paymentDate ? formatDate(paymentDate) : 'Date unavailable'],
        ['Payment method', value(receipt.paymentMethod, receipt.payment_method)],
        ['Payment reference', value(receipt.paymentReference, receipt.payment_reference, receipt.transactionReference, receipt.transaction_reference)],
        ['Payment request', value(receipt.paymentRequestReference, receipt.payment_request_reference)]
    ].filter(([, field]) => field).map(([label, field]) => `<div class="field"><span>${escapeHTML(label)}</span><strong>${escapeHTML(field)}</strong></div>`).join('');
    const amount = Number(receipt.amount ?? receipt.receivedAmount ?? 0);
    const currency = getPaymentCurrency(receipt);
    const printWindow = window.open('', '_blank', 'width=760,height=900');
    if (!printWindow) { showMessage('Please allow pop-ups to print or save this receipt as PDF.', true); return; }
    printWindow.document.open();
    printWindow.document.write(`<!doctype html><html lang="en"><head><meta charset="UTF-8"><title>${escapeHTML(receiptNumber)}</title><style>
        @page{size:A4;margin:18mm}*{box-sizing:border-box}body{margin:0;background:#fff;color:#262a28;font:14px/1.5 "Open Sans",Arial,sans-serif}.receipt{width:100%;max-width:620px;margin:12mm auto;padding:24px;border:1px solid #e7e2d9;border-radius:12px}.header{display:flex;justify-content:space-between;align-items:flex-start;gap:18px;padding-bottom:16px;border-bottom:1px solid #e7e2d9}.logo{width:190px;max-width:45%;height:auto;object-fit:contain}.meta{text-align:right}.meta strong,.meta span,.meta small{display:block}.meta strong{text-transform:uppercase;color:#004d3c}.meta span{font-weight:700}.meta small{color:#59635f}.amount{display:flex;justify-content:space-between;align-items:center;gap:12px;margin:18px 0;padding:16px;border-radius:10px;background:#eaf4f0}.amount span,.amount strong{display:block}.amount span{font-size:12px;color:#59635f}.amount strong{font:700 29px/1.2 Montserrat,Arial,sans-serif;color:#004d3c;overflow-wrap:anywhere}.verified{padding:6px 10px;border-radius:99px;background:#d9f3e5;color:#006b54;font-weight:700}.section-title{margin:18px 0 8px;color:#004d3c;font-size:13px;text-transform:uppercase;letter-spacing:.06em}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 18px}.field{min-width:0;padding:8px 0;border-bottom:1px solid #eee}.field span,.field strong{display:block;overflow-wrap:anywhere}.field span{font-size:11px;color:#59635f}.field strong{font-weight:600}.footer{margin-top:20px;padding-top:12px;border-top:1px solid #e7e2d9;text-align:center}.footer strong,.footer span{display:block}.footer strong{color:#004d3c}.footer span{font-size:12px;color:#59635f}@media print{body{background:white}.receipt{margin:0 auto;break-inside:avoid;-webkit-print-color-adjust:exact;print-color-adjust:exact}}@media(max-width:600px){.receipt{padding:16px}.header{flex-direction:column}.meta{text-align:left}.grid{grid-template-columns:1fr}.amount strong{font-size:24px}}
        </style></head><body><main class="receipt"><header class="header"><img class="logo" src="${escapeHTML(new URL('../LORDBLESS_Brand_Assets/PNG/02_Horizontal_No_Tagline.png', window.location.href).href)}" alt="LORDBLESS CONSULTANCY"><div class="meta"><strong>Official Payment Receipt</strong><span>${escapeHTML(receiptNumber)}</span><small>Issued ${escapeHTML(issuedAt ? formatDate(issuedAt) : 'Date unavailable')}</small></div></header><section class="amount"><div><span>Amount received</span><strong>${escapeHTML(formatAmount(amount, currency))}</strong></div><span class="verified">Verified</span></section><h2 class="section-title">Payment details</h2><section class="grid">${fields}</section><footer class="footer"><strong>Connecting People. Moving Possibilities.</strong><span>Thank you for your payment.</span></footer></main><script>window.addEventListener('load',()=>setTimeout(()=>window.print(),250));</script></body></html>`);
    printWindow.document.close();
}


    /* =========================================================
       MESSAGE
    ========================================================= */

    function showMessage(
        message,
        isError = false
    ) {

        const existing =
            document.querySelector(
                ".lbc-client-finance-toast"
            );

        if (existing) {
            existing.remove();
        }


        const toast =
            document.createElement(
                "div"
            );

        toast.className =
            `lbc-client-finance-toast ${
                isError ? "error" : "success"
            }`;

        toast.textContent =
            message;

        document.body.appendChild(
            toast
        );


        setTimeout(
            function () {
                toast.remove();
            },
            4000
        );

    }




    /* =========================================================
       REFRESH
    ========================================================= */

    function refresh(
        data
    ) {

        if (!state.container) {
            return null;
        }


        return render(
            state.container,
            data || state
        );

    }


    /* =========================================================
       SET DATA
    ========================================================= */

    function setData(
        data
    ) {

        data =
            data || {};


        if (
            Object.prototype.hasOwnProperty.call(
                data,
                "client"
            )
        ) {

            state.client =
                data.client;

        }


        if (
            Object.prototype.hasOwnProperty.call(
                data,
                "transactions"
            )
        ) {

            state.transactions =
                Array.isArray(
                    data.transactions
                )
                    ? data.transactions
                    : [];

        }


        if (
            Object.prototype.hasOwnProperty.call(
                data,
                "paymentRequests"
            )
        ) {

            state.paymentRequests =
                Array.isArray(
                    data.paymentRequests
                )
                    ? data.paymentRequests
                    : [];

        }


        if (
            Object.prototype.hasOwnProperty.call(
                data,
                "payments"
            )
        ) {

            state.payments =
                Array.isArray(
                    data.payments
                )
                    ? data.payments
                    : [];

        }


        if (
            Object.prototype.hasOwnProperty.call(
                data,
                "receipts"
            )
        ) {

            state.receipts =
                Array.isArray(
                    data.receipts
                )
                    ? data.receipts
                    : [];

        }


        if (state.container) {

            return render(
                state.container,
                state
            );

        }


        return getState();

    }


    /* =========================================================
       EVENT DATA EXTRACTION
    ========================================================= */

    function extractRequestFromEvent(
        event
    ) {

        const detail =
            event &&
            event.detail;


        if (!detail) {
            return null;
        }


        return (
            detail.paymentRequest ||
            detail.payment_request ||
            detail.request ||
            detail
        );

    }


    function extractVerificationFromEvent(
        event
    ) {

        const detail =
            event &&
            event.detail;


        if (!detail) {
            return null;
        }


        return (
            detail.verification ||
            detail.verificationData ||
            null
        );

    }


    /* =========================================================
       LIVE PAYMENT REQUEST EVENT
    ========================================================= */

    function handlePaymentRequestCreated(
        event
    ) {

        const request =
            extractRequestFromEvent(
                event
            );


        if (!request) {
            return;
        }


        const clientId =
            getClientId(
                state.client
            );


        if (
            !belongsToClient(
                request,
                clientId
            )
        ) {

            return;

        }


        const normalised =
            normalisePaymentRequest(
                request
            );


        if (!normalised) {
            return;
        }


        const existingIndex =
            state.paymentRequests.findIndex(
                function (item) {

                    return (
                        item.id &&
                        normalised.id &&
                        String(item.id) ===
                        String(normalised.id)
                    );

                }
            );


        if (existingIndex >= 0) {

            state.paymentRequests[
                existingIndex
            ] = normalised;

        } else {

            state.paymentRequests.push(
                normalised
            );

        }


        refresh();

    }


    /* =========================================================
       LIVE PAYMENT VERIFICATION EVENT
    ========================================================= */

    function handlePaymentVerified(
        event
    ) {

        const request =
            extractRequestFromEvent(
                event
            );


        if (!request) {
            return;
        }


        const clientId =
            getClientId(
                state.client
            );


        if (
            !belongsToClient(
                request,
                clientId
            )
        ) {

            return;

        }


        const verification =
            extractVerificationFromEvent(
                event
            );


        const normalisedRequest =
            normalisePaymentRequest({

                ...request,

                status:
                    "paid",

                paidAt:
                    request.paidAt ||
                    (
                        verification &&
                        verification.paymentDate
                    ) ||
                    new Date().toISOString(),

                verifiedAt:
                    request.verifiedAt ||
                    (
                        verification &&
                        verification.verifiedAt
                    ) ||
                    new Date().toISOString(),

                verifiedBy:
                    request.verifiedBy ||
                    (
                        verification &&
                        verification.verifiedBy
                    ) ||
                    "Finance",

                receivedAmount:
                    request.receivedAmount ??
                    (
                        verification &&
                        (
                            verification.amountReceived ??
                            verification.receivedAmount
                        )
                    ),

                receivedCurrency:
                    request.receivedCurrency ||
                    (
                        verification &&
                        verification.currency
                    ),

                paymentReference:
                    request.paymentReference ||
                    (
                        verification &&
                        (
                            verification.paymentReference ||
                            verification.transactionReference
                        )
                    )

            });


        const existingIndex =
            state.paymentRequests.findIndex(
                function (item) {

                    return (
                        item.id &&
                        normalisedRequest.id &&
                        String(item.id) ===
                        String(
                            normalisedRequest.id
                        )
                    );

                }
            );


        if (existingIndex >= 0) {

            state.paymentRequests[
                existingIndex
            ] = normalisedRequest;

        } else {

            state.paymentRequests.push(
                normalisedRequest
            );

        }


        const derived =
            derivePaymentsFromRequests([
                normalisedRequest
            ]);


        state.payments =
            mergePayments(
                state.payments,
                derived
            );


        refresh();

    }


    /* =========================================================
       LIVE RECEIPT EVENT
    ========================================================= */

    function handleReceiptIssued(
        event
    ) {

        const detail =
            event &&
            event.detail;


        if (!detail) {
            return;
        }


        const receipt =
            normaliseReceipt(
                detail.receipt ||
                detail
            );


        if (!receipt) {
            return;
        }


        const clientId =
            getClientId(
                state.client
            );


        if (
            !belongsToClient(
                receipt,
                clientId
            )
        ) {

            return;

        }


        const existingIndex =
            state.receipts.findIndex(
                function (item) {

                    return (
                        item.id &&
                        receipt.id &&
                        String(item.id) ===
                        String(receipt.id)
                    );

                }
            );


        if (existingIndex >= 0) {

            state.receipts[
                existingIndex
            ] = receipt;

        } else {

            state.receipts.push(
                receipt
            );

        }


        refresh();

    }


    /* =========================================================
       EVENT LISTENERS
    ========================================================= */

    document.addEventListener(
        "lordbless:payment-request-created",
        handlePaymentRequestCreated
    );


    document.addEventListener(
        "lordbless:payment-verified",
        handlePaymentVerified
    );


    /*
     * Compatibility with the earlier verification event.
     * The current Finance flow uses payment-verified.
     */
    document.addEventListener(
        "lordbless:payment-confirmed",
        handlePaymentVerified
    );


    document.addEventListener(
        "lordbless:receipt-issued",
        handleReceiptIssued
    );


    /*
     * Compatibility with receipt engines that may use
     * receipt-generated.
     */
    document.addEventListener(
        "lordbless:receipt-generated",
        handleReceiptIssued
    );

    document.addEventListener(
    "lordbless:payment-data-updated",
    function (event) {

        const detail =
            event &&
            event.detail;

        if (!detail) {
            return;
        }

        if (
            detail.type !==
            "receipt-updated"
        ) {
            return;
        }

        const receipt =
            detail.payload;

        if (!receipt) {
            return;
        }

        handleReceiptIssued({
            detail: {
                receipt: receipt
            }
        });

    }
);

    /* =========================================================
       STATE ACCESS
    ========================================================= */

    function getState() {

        return {

            client:
                state.client,

            transactions:
                state.transactions.slice(),

            paymentRequests:
                state.paymentRequests.slice(),

            payments:
                state.payments.slice(),

            receipts:
                state.receipts.slice(),

            historyOpen:
                state.historyOpen,

            receiptsOpen:
                state.receiptsOpen,

            informationOpen:
                state.informationOpen,

            selectedCurrency:
                state.selectedCurrency

        };

    }


    /* =========================================================
       PUBLIC API
    ========================================================= */

    window.LORDBLESS_CLIENT_FINANCE = {

        render,

        refresh,

        setData,

        getState,

        formatAmount,

        formatDate,

        getOutstandingRequests,

        getDashboardSummary,

        isOutstandingRequest

    };


    console.log(
        COMPONENT_NAME +
        ": Loaded."
    );


})();
