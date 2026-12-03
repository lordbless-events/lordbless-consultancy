/* Shared Supabase adapter for ordinary service billing only.
 * Assessment-consultation and AUTOS payments keep their existing workflows.
 */
(function () {
    "use strict";

    const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

    function requireClient() {
        if (typeof lordblessSupabase === "undefined") throw new Error("The secure payment service is unavailable.");
        return lordblessSupabase;
    }

    function toRequest(row, clientName, clientCode, submissions) {
        const payments = (submissions || []).filter(item => item.request_id === row.id)
            .sort((a, b) => String(b.submitted_at).localeCompare(String(a.submitted_at)));
        const latest = payments[0] || null;
        const pending = payments.find(item => item.status === "submitted");
        const verifiedTotal = payments.filter(item => item.status === "verified")
            .reduce((sum, item) => sum + Number(item.amount_received || 0), 0);
        const receipt = (window.LORDBLESS_CENTRAL_SERVICE_PAYMENT_RAW?.receipts || [])
            .find(item => item.request_id === row.id);
        const statusMap = {
            requested: "Requested", partially_paid: "Partially Paid", payment_submitted: "Awaiting Verification",
            under_review: "Under Review", rejected: "Payment Rejected", paid: "Paid", cancelled: "Cancelled"
        };
        return {
            ...row,
            id: row.id,
            reference: row.reference,
            clientId: row.client_id || "",
            divisionCode: row.division_code || null,
            paymentPurpose: row.payment_purpose || null,
            clientName: clientName || "Client",
            clientCode: clientCode || "",
            journeyId: row.journey_id || "",
            transactionId: row.transaction_id || "",
            transactionTitle: row.transaction_title || "",
            destination: row.destination || "",
            service: row.service || "",
            catalogueServiceCodes: Array.isArray(row.catalogue_service_codes) ? row.catalogue_service_codes : [],
            requestType: row.request_type,
            purpose: row.purpose || null,
            description: row.description || row.title,
            amount: Number(row.amount),
            subtotal: Number(row.subtotal),
            discount: Number(row.discount),
            total: Number(row.amount),
            currency: row.currency,
            dueDate: row.due_date || "",
            paymentInstructions: row.payment_instructions || "",
            adminNote: row.admin_note || "",
            requestedDate: row.created_at,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            status: statusMap[row.status] || row.status,
            verificationStatus: pending ? "pending" : latest?.status === "rejected" || row.status === "rejected" ? "rejected" : row.status === "paid" ? "verified" : "not_verified",
            clientPaymentSubmittedAt: latest?.submitted_at || null,
            clientPaymentDate: latest?.payment_date || null,
            clientPaymentReference: latest?.transaction_reference || "",
            clientPaymentMethod: latest?.payment_method || "",
            clientPaymentAmount: latest ? Number(latest.amount_submitted) : null,
            amountPaid: verifiedTotal,
            receiptId: receipt?.receipt_number || null,
            receiptNumber: receipt?.receipt_number || null,
            rejectionReason: latest?.rejection_reason || "",
            latestSubmissionId: pending?.id || latest?.id || null,
            databaseServicePayment: true,
            databaseServicePaymentRequest: true
        };
    }

    function toSubmission(payment, requests) {
        const request = requests.find(item => item.id === payment.request_id);
        if (!request) return null;
        return {
            id: payment.id,
            paymentId: payment.id,
            paymentRequestId: request.id,
            reference: request.reference,
            invoiceNumber: request.reference,
            clientId: request.clientId,
            clientName: request.clientName,
            clientCode: request.clientCode,
            transactionId: request.transactionId,
            transactionTitle: request.transactionTitle || request.description,
            payment_purpose: request.payment_purpose || request.purpose || null,
            description: request.description,
            service: request.service,
            purpose: request.purpose,
            amount_received: payment.amount_received == null ? null : Number(payment.amount_received),
            payment_date: payment.payment_date,
            verified_at: payment.verified_at || null,
            transaction_reference: payment.transaction_reference,
            client_name: request.clientName,
            client_code: request.clientCode,
            amount: Number(payment.amount_submitted),
            total: Number(payment.amount_submitted),
            currency: payment.currency,
            paymentMethod: payment.payment_method,
            paymentDate: payment.payment_date,
            transactionReference: payment.transaction_reference,
            financial_account_id: payment.financial_account_id || null,
            division_code: payment.division_code || request.division_code || null,
            verifiedAt: payment.verified_at || null,
            verifiedBy: payment.verified_by || null,
            verifiedByName: payment.verified_by_name || "",
            rejectionReason: payment.rejection_reason || "",
            verificationNote: payment.verification_note || "",
            clientPaymentSubmittedAt: payment.submitted_at,
            status: payment.status === "submitted" ? "Awaiting Verification" : payment.status,
            verificationStatus: payment.status === "verified" ? "verified" : payment.status === "rejected" ? "rejected" : "pending",
            databaseServicePayment: true,
            databaseServicePaymentSubmission: true
        };
    }

    function toReceipt(row, requests) {
        const request = requests.find(item => item.id === row.request_id);
        return {
            id: row.id,
            receiptNumber: row.receipt_number,
            paymentId: row.payment_id,
            paymentRequestId: row.request_id,
            paymentRequestReference: request?.reference || "",
            clientId: row.client_id || request?.clientId || "",
            clientName: request?.clientName || "Client",
            clientCode: request?.clientCode || "",
            description: request?.description || "Service payment",
            transactionTitle: request?.transactionTitle || "",
            amount: Number(row.amount_paid),
            currency: row.currency,
            paymentMethod: row.payment_method,
            paymentReference: row.payment_reference,
            paymentDate: row.payment_date,
            issuedAt: row.issued_at,
            verifiedAt: row.issued_at,
            verifiedByName: row.issued_by_name,
            status: "issued",
            databaseServicePayment: true
        };
    }

    function normalize(data) {
        const raw = data && typeof data === "object" ? data : {};
        window.LORDBLESS_CENTRAL_SERVICE_PAYMENT_RAW = raw;
        const submissionRows = Array.isArray(raw.payments) ? raw.payments : [];
        const requests = (Array.isArray(raw.requests) ? raw.requests : []).map(item => {
            const row = item.record || item;
            return toRequest(row, item.client_name, item.client_code, submissionRows);
        });
        const submissions = submissionRows.map(item => toSubmission(item, requests)).filter(Boolean);
        const payments = submissions.filter(item => item.verificationStatus === "verified").map(item => ({
            ...item,
            amount: Number(submissionRows.find(row => row.id === item.id)?.amount_received || item.amount),
            status: "paid"
        }));
        const receipts = (Array.isArray(raw.receipts) ? raw.receipts : []).map(item => toReceipt(item, requests));
        return { requests, submissions, payments, receipts, history: Array.isArray(raw.history) ? raw.history : [] };
    }

    async function rpc(name, args) {
        const { data, error } = await requireClient().rpc(name, args);
        if (error) throw error;
        return data;
    }

    let adminSnapshot = null;
    let adminSnapshotAt = 0;
    let adminSnapshotPromise = null;
    async function loadAdmin(force = false) {
        if (adminSnapshotPromise) return adminSnapshotPromise;
        if (!force && adminSnapshot && Date.now() - adminSnapshotAt < 15000) return adminSnapshot;
        adminSnapshotPromise = rpc("list_admin_client_service_payments").then(normalize);
        try {
            adminSnapshot = await adminSnapshotPromise;
            adminSnapshotAt = Date.now();
            return adminSnapshot;
        } catch (error) {
            adminSnapshotAt = 0;
            throw error;
        } finally {
            adminSnapshotPromise = null;
        }
    }

    async function loadClient() {
        return normalize(await rpc("list_my_client_service_payments"));
    }

    async function createRequest(input) {
        const data = input || {};
        if (!UUID.test(String(data.clientId || ""))) throw new Error("Select a valid saved client record.");
        const amount = Number(data.total ?? data.amount);
        const subtotal = Number(data.subtotal ?? amount);
        const discount = Number(data.discount || 0);
        const tax = Number(data.tax || 0);
        const journeyId = UUID.test(String(data.journeyId || "")) ? data.journeyId : null;
        return rpc("create_client_service_payment_request_with_catalogue", {
            p_client_id: data.clientId,
            p_request_key: data.requestKey || crypto.randomUUID(),
            p_request_type: data.requestType || "Service Fee",
            p_purpose: data.purpose || null,
            p_title: data.title || data.description || data.requestType || "Service Payment",
            p_description: data.description || "",
            p_service: data.service || "",
            p_transaction_title: data.transactionTitle || "",
            p_destination: data.destination || "",
            p_transaction_id: data.transactionId || null,
            p_journey_id: journeyId,
            p_subtotal: subtotal,
            p_discount: discount,
            p_tax: tax,
            p_amount: amount,
            p_currency: String(data.currency || "EUR").toUpperCase(),
            p_due_date: data.dueDate || null,
            p_payment_instructions: data.paymentInstructions || "",
            p_admin_note: data.adminNote || "",
            p_catalogue_service_codes: Array.isArray(data.catalogueServiceCodes) ? [...new Set(data.catalogueServiceCodes)] : [],
            p_division_code: data.divisionCode || data.division_code || null,
            p_payment_purpose: data.paymentPurpose || data.payment_purpose || null
        });
    }

    async function verifyRequest(requestId, data) {
        const input = data || {};
        if (input.financialAccountId) {
            return rpc("verify_client_service_payment_request_to_account", {
                p_request_id: requestId,
                p_verification_key: input.verificationKey || crypto.randomUUID(),
                p_amount_received: Number(input.amountReceived),
                p_payment_method: input.paymentMethod,
                p_payment_reference: input.paymentReference || "",
                p_payment_date: input.paymentDate,
                p_finance_note: input.financeNote || "",
                p_financial_account_id: input.financialAccountId
            });
        }
        return rpc("verify_client_service_payment_request", {
            p_request_id: requestId,
            p_verification_key: input.verificationKey || crypto.randomUUID(),
            p_amount_received: Number(input.amountReceived),
            p_payment_method: input.paymentMethod,
            p_payment_reference: input.paymentReference || "",
            p_payment_date: input.paymentDate,
            p_finance_note: input.financeNote || ""
        });
    }

    async function verify(paymentId, action, amount, note) {
        return rpc("verify_client_service_payment", {
            p_payment_id: paymentId,
            p_action: action,
            p_amount_received: amount == null ? null : Number(amount),
            p_finance_note: note || ""
        });
    }

    async function cancel(requestId, reason) {
        return rpc("cancel_client_service_payment_request", {
            p_request_id: requestId,
            p_reason: reason || ""
        });
    }

    async function updateRequest(request, updates) {
        const value = updates || {};
        const amount = Number(value.total ?? value.amount ?? request.amount);
        const discount = Number(value.discount ?? request.discount ?? 0);
        const tax = Number(value.tax ?? request.tax ?? 0);
        const subtotal = Number(value.subtotal ?? (amount + discount - tax));
        if (value.service !== undefined && value.service !== request.service && request.catalogueServiceCodes?.length && !Array.isArray(value.catalogueServiceCodes)) {
            throw new Error("Select the catalogue services again when changing a catalogued service.");
        }
        return rpc("update_client_service_payment_request_with_catalogue", {
            p_request_id: request.id,
            p_expected_updated_at: request.updatedAt || request.updated_at,
            p_title: value.title || value.description || request.title || request.description,
            p_description: value.description ?? request.description ?? "",
            p_service: value.service ?? request.service ?? "",
            p_transaction_title: value.transactionTitle ?? request.transactionTitle ?? "",
            p_destination: value.destination ?? request.destination ?? "",
            p_subtotal: subtotal,
            p_discount: discount,
            p_tax: tax,
            p_amount: amount,
            p_currency: String(value.currency || request.currency || "EUR").toUpperCase(),
            p_due_date: (value.dueDate ?? request.dueDate) || null,
            p_payment_instructions: value.paymentInstructions ?? request.paymentInstructions ?? "",
            p_admin_note: value.adminNote ?? request.adminNote ?? "",
            p_catalogue_service_codes: Array.isArray(value.catalogueServiceCodes)
                ? [...new Set(value.catalogueServiceCodes)]
                : null,
            p_division_code: value.divisionCode || value.division_code || null,
            p_payment_purpose: value.paymentPurpose || value.payment_purpose || null
        });
    }

    window.LORDBLESS_CENTRAL_SERVICE_PAYMENTS = Object.freeze({
        normalize, loadAdmin, loadClient, createRequest, verifyRequest, verify, cancel, updateRequest
    });
})();
