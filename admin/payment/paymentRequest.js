/* ============================================================
   LORDBLESS PAYMENT REQUEST COMPONENT
   ============================================================

   PURPOSE:

   Premium Admin Payment Request Composer.

   FLOW:

   ADMIN
      ↓
   Select Client
      ↓
   Select Service / Support
      ↓
   Enter Amount
      ↓
   Set Due Date
      ↓
   Add Payment Instructions
      ↓
   Review
      ↓
   SEND PAYMENT REQUEST
      ↓
   LORDBLESS PAYMENT DATA BRIDGE
      ↓
   CLIENT PORTAL


   IMPORTANT:

   - Manual pricing is supported now.
   - Standardised pricing can be added later.
   - Existing payment bridge is preserved.
   - Existing payment request API is preserved.
   - Verification, invoices, receipts and history remain separate.
   ============================================================ */

(function () {

    "use strict";


    /* ============================================================
       CONFIGURATION
       ============================================================ */

    const COMPONENT_NAME =
        "LORDBLESS_PAYMENT_REQUEST";


    const DEFAULT_CURRENCY = "EUR";
    const DIVISIONS = [["EDU", "Global Education"], ["CAR", "Global Careers"], ["BUS", "Business Services & China Desk"], ["TRV", "Travel & Tourism"], ["GLD", "Gold Services"], ["AUT", "LORDBLESS AUTOS"], ["DIG", "Digital Products & Resources"], ["ADM", "General Administration"]];
    const PAYMENT_PURPOSES = [["full_payment", "Full payment"], ["initial_payment", "Initial payment"], ["deposit", "Deposit"], ["instalment", "Instalment"], ["balance_payment", "Balance payment"], ["additional_service", "Additional service"]];


    /* ============================================================
       SERVICE / SUPPORT CATALOGUE
       ============================================================ */

    /*
     * These are currently service labels only.
     *
     * Prices are intentionally NOT hard-coded yet.
     *
     * Later we can add:
     *
     * price
     * currency
     * serviceId
     * category
     * destination
     * journeyType
     *
     * without rebuilding the payment system.
     */

    let PAYMENT_SERVICES = [

        {
            id: "consultation",
            label: "Consultation",
            category: "Professional Support"
        },

        {
            id: "application-admission",
            label: "Application / Admission Support",
            category: "Application Support"
        },

        {
            id: "visa-documentation",
            label: "Visa Documentation Support",
            category: "Visa Support"
        },

        {
            id: "visa-application",
            label: "Visa Application Support",
            category: "Visa Support"
        },

        {
            id: "accommodation",
            label: "Accommodation Assistance",
            category: "Travel Support"
        },

        {
            id: "airport-pickup",
            label: "Airport Pickup",
            category: "Travel Support"
        },

        {
            id: "translation-documentation",
            label: "Translation / Documentation",
            category: "Documentation"
        },

        {
            id: "travel-relocation",
            label: "Travel & Relocation Support",
            category: "Relocation"
        },

        {
            id: "business-travel",
            label: "Business Travel Support",
            category: "Business Travel"
        },

        {
            id: "additional-support",
            label: "Additional Service / Support",
            category: "Other"
        }

    ];


    /* ============================================================
       INTERNAL HELPERS
       ============================================================ */

    function bridgeAvailable() {

        return (
            typeof window.LORDBLESS_PAYMENT_BRIDGE !==
            "undefined"
        );

    }


    function paymentModelAvailable() {

        return (
            typeof window.LORDBLESS_PAYMENT_MODEL !==
            "undefined"
        );

    }


    function now() {

        return new Date().toISOString();

    }


    function createId() {

        return (
            "LBC-PAYREQ-" +
            Date.now() +
            "-" +
            Math.random()
                .toString(36)
                .substring(2, 8)
                .toUpperCase()
        );

    }


    function escapeHtml(value) {

        return String(
            value === null ||
            typeof value === "undefined"
                ? ""
                : value
        )
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");

    }


    function getClientId(client) {

        if (!client) {
            return "";
        }

        return (
            client.id ||
            client.clientId ||
            client.reference ||
            ""
        );

    }


    function getClientName(client) {

        if (!client) {
            return "";
        }

        return (
            client.fullName ||
            client.name ||
            client.full_name ||
            [
                client.firstName,
                client.lastName
            ]
                .filter(Boolean)
                .join(" ") ||
            ""
        );

    }


    function getClientEmail(client) {

        if (!client) {
            return "";
        }

        return (
            client.email ||
            client.emailAddress ||
            ""
        );

    }


    function getClientCode(client) {

        if (!client) {
            return "";
        }

        return client.clientCode || client.client_code || client.code || "";

    }


    function getJourneyId(journey) {

        if (!journey) {
            return "";
        }

        return (
            journey.id ||
            journey.journeyId ||
            journey.reference ||
            journey.enquiry_reference ||
            ""
        );

    }


    function getTransactionId(journey) {

        if (!journey) {
            return "";
        }

        return (
            journey.transactionId ||
            journey.transaction_id ||
            journey.id ||
            journey.reference ||
            journey.enquiry_reference ||
            ""
        );

    }


    function getJourneyTitle(journey) {

        if (!journey) {
            return "";
        }

        return (
            journey.title ||
            journey.name ||
            journey.service ||
            "Client Journey"
        );

    }


    function getJourneyDestination(journey) {

        if (!journey) {
            return "";
        }

        return (
            journey.destination ||
            journey.country ||
            ""
        );

    }


    function getCurrencySymbol(currency) {

        const symbols = {

            EUR: "€",
            USD: "$",
            GHS: "₵",
            CNY: "¥"

        };

        return (
            symbols[currency] ||
            currency ||
            ""
        );

    }


    function formatAmount(
        amount,
        currency = DEFAULT_CURRENCY
    ) {

        const numeric =
            Number(amount) || 0;

        return (
            getCurrencySymbol(currency) +
            numeric.toLocaleString(
                undefined,
                {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2
                }
            )
        );

    }


    /* ============================================================
       CREATE PAYMENT REQUEST
       ============================================================ */

    function createPaymentRequest(data) {

        data = data || {};
        const isInitialAssessment =
            data.purpose === "initial_assessment_consultation";


        if (!bridgeAvailable()) {

            console.error(
                COMPONENT_NAME +
                ": Payment Data Bridge is not available."
            );

            return null;

        }


        if (!data.clientId) {

            console.error(
                COMPONENT_NAME +
                ": Client ID is required."
            );

            return null;

        }


        if (!data.transactionId && !isInitialAssessment) {

            console.error(
                COMPONENT_NAME +
                ": Transaction ID is required."
            );

            return null;

        }


        if (
            Number(data.amount) <= 0
        ) {

            console.error(
                COMPONENT_NAME +
                ": Payment amount must be greater than zero."
            );

            return null;

        }


        let request;


        /*
         * Prefer the central payment data model.
         */

        if (
            paymentModelAvailable() &&
            typeof window
                .LORDBLESS_PAYMENT_MODEL
                .createPaymentRequest ===
            "function"
        ) {

            request =
                window
                    .LORDBLESS_PAYMENT_MODEL
                    .createPaymentRequest({

                        ...data,

                        id:
                            data.id ||
                            createId(),

                        createdAt:
                            data.createdAt ||
                            now(),

                        updatedAt:
                            now()

                    });

        } else {

            /*
             * Temporary fallback.
             */

            request = {

                id:
                    data.id ||
                    createId(),

                reference:
                    data.reference ||
                    createId(),

                clientId:
                    data.clientId,

                clientCode:
                    data.clientCode ||
                    data.client_code ||
                    "",

                clientName:
                    data.clientName ||
                    "",

                clientEmail:
                    data.clientEmail ||
                    "",

                journeyId:
                    data.journeyId ||
                    "",

                transactionId:
                    data.transactionId,

                transactionTitle:
                    data.transactionTitle ||
                    "",

                destination:
                    data.destination ||
                    "",

                service:
                    data.service ||
                    "",

                requestType:
                    data.requestType ||
                    "Service Fee",

                purpose:
                    data.purpose ||
                    null,

                title:
                    data.title ||
                    "",

                description:
                    data.description ||
                    "",

                serviceItems:
                    Array.isArray(data.serviceItems)
                        ? data.serviceItems
                        : [],

                items:
                    Array.isArray(data.items)
                        ? data.items
                        : [],

                amount:
                    Number(data.amount) || 0,

                subtotal:
                    Number(data.subtotal ?? data.amount) || 0,

                discount:
                    Number(data.discount) || 0,

                total:
                    Number(data.total ?? data.amount) || 0,

                currency:
                    data.currency ||
                    DEFAULT_CURRENCY,

                dueDate:
                    data.dueDate ||
                    "",

                paymentInstructions:
                    data.paymentInstructions ||
                    "",

                adminNote:
                    data.adminNote ||
                    "",

                status:
                    data.status ||
                    "Requested",

                invoiceId:
                    data.invoiceId ||
                    null,

                paymentId:
                    data.paymentId ||
                    null,

                receiptId:
                    data.receiptId ||
                    null,

                createdAt:
                    data.createdAt ||
                    now(),

                updatedAt:
                    now()

            };

        }


        /*
         * Save through shared bridge.
         */

        const savedRequest =
            window
                .LORDBLESS_PAYMENT_BRIDGE
                .savePaymentRequest(
                    request
                );


        return savedRequest;

    }


    /* ============================================================
       UPDATE PAYMENT REQUEST
       ============================================================ */

    function updatePaymentRequest(
        requestId,
        updates
    ) {

        if (!bridgeAvailable()) {

            console.error(
                COMPONENT_NAME +
                ": Payment Data Bridge is not available."
            );

            return null;

        }


        return window
            .LORDBLESS_PAYMENT_BRIDGE
            .updatePaymentRequest(
                requestId,
                updates || {}
            );

    }


    /* ============================================================
       GET PAYMENT REQUEST
       ============================================================ */

    function getPaymentRequest(
        requestId
    ) {

        if (!bridgeAvailable()) {
            return null;
        }


        return window
            .LORDBLESS_PAYMENT_BRIDGE
            .getPaymentRequestById(
                requestId
            );

    }


    /* ============================================================
       GET CLIENT PAYMENT REQUESTS
       ============================================================ */

    function getClientPaymentRequests(
        clientId
    ) {

        if (!bridgeAvailable()) {
            return [];
        }


        return window
            .LORDBLESS_PAYMENT_BRIDGE
            .getPaymentRequests(
                clientId
            );

    }


    /* ============================================================
       GET JOURNEY PAYMENT REQUESTS
       ============================================================ */

    function getJourneyPaymentRequests(
        clientId,
        journeyId
    ) {

        if (!bridgeAvailable()) {
            return [];
        }


        return window
            .LORDBLESS_PAYMENT_BRIDGE
            .getPaymentRequests(
                clientId,
                journeyId
            );

    }


    /* ============================================================
       GET TRANSACTION PAYMENT REQUESTS
       ============================================================ */

    function getTransactionPaymentRequests(
        clientId,
        journeyId,
        transactionId
    ) {

        if (!bridgeAvailable()) {
            return [];
        }


        return window
            .LORDBLESS_PAYMENT_BRIDGE
            .getPaymentRequests(
                clientId,
                journeyId,
                transactionId
            );

    }


    /* ============================================================
       CANCEL PAYMENT REQUEST
       ============================================================ */

    function cancelPaymentRequest(
        requestId
    ) {

        return updatePaymentRequest(

            requestId,

            {
                status: "Cancelled",
                cancelledAt: now()
            }

        );

    }


    /* ============================================================
       MARK PAYMENT REQUEST AS VIEWED
       ============================================================ */

    function markAsViewed(
        requestId
    ) {

        return updatePaymentRequest(

            requestId,

            {
                status: "Client Viewed",
                viewedAt: now()
            }

        );

    }


    /* ============================================================
       MARK PAYMENT REQUEST AS PAYMENT PENDING
       ============================================================ */

    function markPaymentPending(
        requestId
    ) {

        return updatePaymentRequest(

            requestId,

            {
                status: "Payment Pending",
                paymentPendingAt: now()
            }

        );

    }


    /* ============================================================
       CREATE REQUEST FROM FORM DATA
       ============================================================ */

    function createFromForm(
        formData
    ) {

        if (!formData) {
            return null;
        }

        const isInitialAssessment =
            formData.purpose === "initial_assessment_consultation";

        if (!isInitialAssessment && form.querySelector('[name="paymentMethod"]')) {
            const methodField = form.querySelector('[name="paymentMethod"]');
            const methodLabel = methodField.selectedOptions?.[0]?.text || "Other";
            const instructions = String(formData.paymentInstructions || "").replace(/^Payment method: .*?(\r?\n\r?\n)/i, "").trim();
            formData.paymentInstructions = `Payment method: ${methodLabel}${instructions ? `\n\n${instructions}` : ""}`;
        }


        let selectedServices = [];


        if (
            Array.isArray(
                formData.serviceItems
            )
        ) {

            selectedServices =
                formData.serviceItems;

        } else if (
            formData.serviceItems
        ) {

            selectedServices = [
                formData.serviceItems
            ];

        }


        /*
         * Backward compatibility with a single service field.
         */

        if (
            !selectedServices.length &&
            formData.service
        ) {

            selectedServices = [
                formData.service
            ];

        }


        const serviceLabels =
            selectedServices
                .map(
                    function (serviceId) {

                        const service =
                            PAYMENT_SERVICES.find(
                                item =>
                                    item.id ===
                                    serviceId
                            );

                        return service
                            ? service.label
                            : serviceId;

                    }
                );


        const title =
            formData.title ||
            (
                serviceLabels.length
                    ? serviceLabels.join(
                        " + "
                    )
                    : "Payment Request"
            );


        const description =
            formData.description ||
            (
                serviceLabels.length
                    ? serviceLabels.join(
                        ", "
                    )
                    : ""
            );


        return createPaymentRequest({

            id:
                formData.id,

            clientId:
                formData.clientId,

            clientName:
                formData.clientName ||
                "",

            clientEmail:
                formData.clientEmail ||
                "",

            clientCode:
                formData.clientCode ||
                "",

            journeyId:
                formData.journeyId ||
                "",

            transactionId:
                formData.transactionId,

            transactionTitle:
                formData.transactionTitle ||
                "",

            destination:
                formData.destination ||
                "",

            service:
                serviceLabels.join(
                    " + "
                ),

            requestType:
                formData.requestType ||
                "Service Fee",

            purpose:
                formData.purpose ||
                null,

            title,

            description,

            serviceItems:
                selectedServices,

            items:
                selectedServices.map(
                    function (serviceId) {

                        const service =
                            PAYMENT_SERVICES.find(
                                item =>
                                    item.id ===
                                    serviceId
                            );

                        return {

                            id:
                                serviceId,

                            serviceId:
                                serviceId,

                            label:
                                service
                                    ? service.label
                                    : serviceId,

                            category:
                                service
                                    ? service.category
                                    : "",

                            amount:
                                null

                        };

                    }
                ),

            amount:
                Number(
                    formData.amount
                ) || 0,

            subtotal:
                Number(
                    formData.subtotal ||
                    formData.amount
                ) || 0,

            discount:
                Number(formData.discount) || 0,

            total:
                Number(
                    formData.total ||
                    formData.amount
                ) || 0,

            currency:
                formData.currency ||
                DEFAULT_CURRENCY,

            dueDate:
                formData.dueDate ||
                "",

            paymentInstructions:
                formData.paymentInstructions ||
                "",

            adminNote:
                formData.adminNote ||
                ""

        });

    }


    /* ============================================================
       FORM SERIALIZATION
       ============================================================ */

    function serializeForm(
        form
    ) {

        if (!form) {
            return {};
        }


        const formData =
            new FormData(form);

        const data = {};


        formData.forEach(
            function (value, key) {

                /*
                 * Support multiple checkbox values.
                 */

                if (
                    Object.prototype.hasOwnProperty
                        .call(data, key)
                ) {

                    if (
                        !Array.isArray(
                            data[key]
                        )
                    ) {

                        data[key] = [
                            data[key]
                        ];

                    }


                    data[key].push(value);

                } else {

                    data[key] = value;

                }

            }
        );


        return data;

    }


    /* ============================================================
       FORM SUBMISSION HANDLER
       ============================================================ */

    async function handleFormSubmit(
        event
    ) {

        if (event) {
            event.preventDefault();
        }


        const form =
            event &&
            event.currentTarget
                ? event.currentTarget
                : null;


        if (!form) {
            return null;
        }


        const formData =
            serializeForm(form);


        /*
         * Validate service selection.
         */

        const selectedServices =
            Array.isArray(
                formData.serviceItems
            )
                ? formData.serviceItems
                : formData.serviceItems
                    ? [
                        formData.serviceItems
                    ]
                    : [];

        const isInitialAssessment =
            formData.purpose === "initial_assessment_consultation";


        if (!selectedServices.length && !isInitialAssessment) {

            showFormMessage(
                form,
                "Please select at least one service or support item.",
                "error"
            );

            return null;

        }

        if (isInitialAssessment) {
            const discount = Number(formData.discount) || 0;

            if (discount < 0 || discount >= 1000) {
                showFormMessage(
                    form,
                    "The discount must be less than GHS 1,000. A zero-value payment request was not created.",
                    "error"
                );
                return null;
            }

            const finalAmount = 1000 - discount;
            formData.subtotal = "1000";
            formData.total = String(finalAmount);
            formData.amount = String(finalAmount);
            formData.currency = "GHS";
            formData.title = "Initial Assessment & 30-Minute Consultation";
            formData.description = "Initial Assessment & 30-Minute Consultation";
            formData.requestType = "Initial Assessment & 30-Minute Consultation";
        }


        if (
            !Number(formData.amount) ||
            Number(formData.amount) <= 0
        ) {

            showFormMessage(
                form,
                "Please enter a valid payment amount.",
                "error"
            );

            return null;

        }

        if (isInitialAssessment && formData.databaseAssessment === "true") {
            const submitButton = form.querySelector('[type="submit"]');
            if (typeof lordblessSupabase === "undefined") {
                showFormMessage(form, "The secure assessment payment service is unavailable.", "error");
                return null;
            }

            if (submitButton) submitButton.disabled = true;
            try {
                const { data, error } = await lordblessSupabase.rpc(
                    "request_initial_assessment_payment",
                    {
                        p_client_id: formData.clientId,
                        p_discount_amount: Number(formData.discount) || 0
                    }
                );
                if (error) throw error;

                const payment = data?.payment || data;
                if (!payment?.id) {
                    throw new Error("The saved assessment request response was incomplete.");
                }

                window.dispatchEvent(new CustomEvent("lordbless:assessment-payment-request-created", {
                    detail: { payment, created: Boolean(data?.created) }
                }));

                showFormMessage(
                    form,
                    data?.created
                        ? "Assessment payment request created. The client can now see the saved amount and payment instructions in Finance."
                        : "The existing assessment request was reused. Its saved amount and discount were not changed.",
                    "success"
                );
                setTimeout(() => closeComposer(form.closest(".lordbless-payment-modal")), 1500);
                return payment;
            } catch (error) {
                showFormMessage(form, error?.message || "The assessment payment request could not be saved.", "error");
                if (submitButton) submitButton.disabled = false;
                return null;
            }
        }


        const isPersistentClient =
            /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(formData.clientId || ""));

        if (!isInitialAssessment && isPersistentClient) {
            const submitButton = form.querySelector('[type="submit"]');
            const serviceLabels = selectedServices.map(id => PAYMENT_SERVICES.find(item => item.id === id)?.label || id);
            if (!DIVISIONS.some(([code]) => code === formData.divisionCode) || !PAYMENT_PURPOSES.some(([code]) => code === formData.paymentPurpose)) {
                showFormMessage(form, "Select the commercial division and payment purpose.", "error");
                return null;
            }
            if (!window.LORDBLESS_CENTRAL_SERVICE_PAYMENTS) {
                showFormMessage(form, "The secure service-payment module could not be loaded.", "error");
                return null;
            }
            if (submitButton) submitButton.disabled = true;
            try {
                const saved = await window.LORDBLESS_CENTRAL_SERVICE_PAYMENTS.createRequest({
                    requestKey: form.dataset.centralRequestKey || (form.dataset.centralRequestKey = crypto.randomUUID()),
                    clientId: formData.clientId,
                    clientName: formData.clientName,
                    clientEmail: formData.clientEmail,
                    clientCode: formData.clientCode,
                    journeyId: formData.journeyId,
                    transactionId: formData.transactionId,
                    transactionTitle: formData.transactionTitle,
                    destination: formData.destination,
                    service: serviceLabels.join(" + "),
                    requestType: formData.requestType || "Service Fee",
                    title: formData.title || serviceLabels.join(" + "),
                    description: formData.description || serviceLabels.join(", "),
                    subtotal: Number(formData.subtotal || formData.amount),
                    discount: Number(formData.discount || 0),
                    tax: Number(formData.tax || 0),
                    amount: Number(formData.amount),
                    currency: formData.currency || DEFAULT_CURRENCY,
                    catalogueServiceCodes: selectedServices,
                    divisionCode: formData.divisionCode,
                    paymentPurpose: formData.paymentPurpose,
                    dueDate: formData.dueDate || null,
                    paymentInstructions: formData.paymentInstructions,
                    adminNote: formData.adminNote
                });
                if (!saved?.id) throw new Error("The payment request response was incomplete.");
                showFormMessage(form, "Payment request saved securely and is available in the Client Portal.", "success");
                window.dispatchEvent(new CustomEvent("lordbless:central-service-payment-updated"));
                setTimeout(() => closeComposer(form.closest(".lordbless-payment-modal")), 800);
                return saved;
            } catch (error) {
                showFormMessage(form, error?.message || "Payment request could not be saved.", "error");
                if (submitButton) submitButton.disabled = false;
                return null;
            }
        }

        const request =
            createFromForm(
                formData
            );


        if (!request) {

            showFormMessage(
                form,
                "Payment request could not be created.",
                "error"
            );

            return null;

        }


        /*
         * Correct event structure:
         *
         * detail = request
         *
         * This matches the payment bridge listener.
         */

        try {

            form.dispatchEvent(

                new CustomEvent(
                    "lordbless:payment-request-created",
                    {
                        bubbles: true,
                        detail: request
                    }
                )

            );

        } catch (error) {

            console.warn(
                COMPONENT_NAME +
                ": Could not dispatch creation event.",
                error
            );

        }


        showFormMessage(
            form,
            "Payment request created successfully.",
            "success"
        );


        /*
         * Give the Admin UI time to display
         * the confirmation before closing.
         */

        setTimeout(
            function () {

                closeComposer(
                    form.closest(
                        ".lordbless-payment-modal"
                    )
                );

                document.dispatchEvent(

                    new CustomEvent(
                        "lordbless:payment-request-ready",
                        {
                            detail: request
                        }
                    )

                );

            },
            700
        );


        return request;

    }


    /* ============================================================
       FORM MESSAGE
       ============================================================ */

    function showFormMessage(
        form,
        message,
        type
    ) {

        if (!form) {
            return;
        }


        let messageBox =
            form.querySelector(
                ".lordbless-payment-form-message"
            );


        if (!messageBox) {

            messageBox =
                document.createElement(
                    "div"
                );

            messageBox.className =
                "lordbless-payment-form-message";


            form.prepend(
                messageBox
            );

        }


        messageBox.textContent =
            message;


        messageBox.dataset.type =
            type || "info";

    }


    /* ============================================================
       ATTACH FORM
       ============================================================ */

    function attachForm(
        form
    ) {

        if (!form) {
            return false;
        }


        if (
            form.dataset
                .lordblessPaymentRequestAttached ===
            "true"
        ) {

            return true;

        }


        form.addEventListener(
            "submit",
            handleFormSubmit
        );

        const submitButton = form.querySelector('[type="submit"]');
        if (submitButton && submitButton.dataset.lordblessPaymentSubmitAttached !== "true") {
            submitButton.addEventListener("click", event => {
                // Native constraint validation can suppress the submit event
                // entirely. Validate explicitly, then send valid button clicks
                // through the same handler used by keyboard form submission.
                event.preventDefault();
                if (typeof form.reportValidity === "function" && !form.reportValidity()) {
                    return;
                }
                void handleFormSubmit({
                    preventDefault() {},
                    currentTarget: form
                });
            });
            submitButton.dataset.lordblessPaymentSubmitAttached = "true";
        }


        form.dataset
            .lordblessPaymentRequestAttached =
            "true";


        return true;

    }


    /* ============================================================
       AUTO-DETECT PAYMENT REQUEST FORMS
       ============================================================ */

    function attachForms(
        root
    ) {

        root =
            root ||
            document;


        const forms =
            root.querySelectorAll(
                "[data-payment-request-form]"
            );


        forms.forEach(
            function (form) {
                attachForm(form);
            }
        );


        return forms.length;

    }


    /* ============================================================
       PREMIUM COMPOSER CSS
       ============================================================ */

    function injectStyles() {

        if (
            document.getElementById(
                "lordbless-payment-request-styles"
            )
        ) {

            return;

        }


        const style =
            document.createElement(
                "style"
            );


        style.id =
            "lordbless-payment-request-styles";


        style.textContent = `

        .lordbless-payment-modal {
            position: fixed;
            inset: 0;
            z-index: 9999;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 24px;
            background: rgba(7, 20, 38, 0.58);
            backdrop-filter: blur(5px);
        }

        .lordbless-payment-modal.hidden {
            display: none;
        }

        .lordbless-payment-dialog {
            width: min(720px, 100%);
            max-height: 92vh;
            overflow-y: auto;
            background: #ffffff;
            border-radius: 18px;
            box-shadow: 0 24px 80px rgba(0,0,0,0.24);
            border: 1px solid rgba(190, 150, 60, 0.22);
        }

        .lordbless-payment-header {
            padding: 26px 30px 22px;
            background: linear-gradient(
                135deg,
                #004D3C,
                #102d50
            );
            color: #ffffff;
        }

        .lordbless-payment-eyebrow {
            margin-bottom: 7px;
            font-size: 11px;
            font-weight: 700;
            letter-spacing: 2px;
            text-transform: uppercase;
            color: #d4af5a;
        }

        .lordbless-payment-title {
            margin: 0;
            font-size: 25px;
            font-weight: 700;
        }

        .lordbless-payment-subtitle {
            margin: 8px 0 0;
            font-size: 13px;
            opacity: .78;
        }

        .lordbless-payment-body {
            padding: 28px 30px;
        }

        .lordbless-payment-client {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 14px;
            margin-bottom: 25px;
        }

        .lordbless-payment-context {
            padding: 14px 16px;
            border: 1px solid #e5e9ef;
            border-radius: 11px;
            background: #f8fafc;
        }

        .lordbless-payment-context-label {
            display: block;
            margin-bottom: 5px;
            font-size: 10px;
            font-weight: 700;
            letter-spacing: 1px;
            text-transform: uppercase;
            color: #7a8492;
        }

        .lordbless-payment-context-value {
            font-size: 14px;
            font-weight: 600;
            color: #004D3C;
        }

        .lordbless-payment-section {
            margin-top: 24px;
        }

        .lordbless-payment-section-title {
            margin: 0 0 12px;
            font-size: 13px;
            font-weight: 700;
            color: #004D3C;
            text-transform: uppercase;
            letter-spacing: .8px;
        }

        .lordbless-payment-service-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 10px;
        }

        .lordbless-payment-service {
            position: relative;
        }

        .lordbless-payment-service input {
            position: absolute;
            opacity: 0;
            pointer-events: none;
        }

        .lordbless-payment-service label {
            display: block;
            min-height: 68px;
            padding: 13px 14px;
            border: 1px solid #dfe4eb;
            border-radius: 11px;
            cursor: pointer;
            background: #ffffff;
            transition:
                border-color .18s ease,
                background .18s ease,
                transform .18s ease,
                box-shadow .18s ease;
        }

        .lordbless-payment-service label:hover {
            border-color: #F46A25;
            transform: translateY(-1px);
        }

        .lordbless-payment-service input:checked + label {
            border-color: #006B54;
            background: #eef7f2;
            box-shadow: 0 4px 14px rgba(0,77,60,.10);
        }

        .lordbless-payment-service-name {
            display: block;
            font-size: 13px;
            font-weight: 600;
            color: #262A28;
        }

        .lordbless-payment-service-category {
            display: block;
            margin-top: 5px;
            font-size: 10px;
            color: #7c8795;
        }

        .lordbless-payment-field {
            margin-top: 18px;
        }

        .lordbless-payment-field label {
            display: block;
            margin-bottom: 7px;
            font-size: 11px;
            font-weight: 700;
            letter-spacing: .6px;
            text-transform: uppercase;
            color: #536071;
        }

        .lordbless-payment-field input,
        .lordbless-payment-field select,
        .lordbless-payment-field textarea {
            width: 100%;
            box-sizing: border-box;
            padding: 12px 13px;
            border: 1px solid #d9dfe7;
            border-radius: 9px;
            outline: none;
            background: #ffffff;
            color: #262A28;
            font: inherit;
        }

        .lordbless-payment-field input:focus,
        .lordbless-payment-field select:focus,
        .lordbless-payment-field textarea:focus {
            border-color: #006B54;
            box-shadow: 0 0 0 3px rgba(0,107,84,.12);
        }

        .lordbless-payment-amount-row {
            display: grid;
            grid-template-columns: 1fr 150px;
            gap: 12px;
        }

        .lordbless-payment-summary {
            margin-top: 20px;
            padding: 17px 18px;
            border-radius: 11px;
            background: #FCF7EF;
            border: 1px solid #e5e8ed;
        }

        .lordbless-payment-summary-label {
            font-size: 10px;
            text-transform: uppercase;
            letter-spacing: 1px;
            color: #7b8490;
        }

        .lordbless-payment-summary-value {
            margin-top: 5px;
            font-size: 23px;
            font-weight: 700;
            color: #004D3C;
        }

        .lordbless-payment-footer {
            display: flex;
            justify-content: flex-end;
            gap: 10px;
            padding: 20px 30px;
            border-top: 1px solid #edf0f3;
            background: #fbfcfd;
        }

        .lordbless-payment-btn {
            border: 0;
            border-radius: 9px;
            padding: 11px 18px;
            font: inherit;
            font-size: 13px;
            font-weight: 700;
            cursor: pointer;
        }

        .lordbless-payment-btn-secondary {
            background: #eef1f5;
            color: #394658;
        }

        .lordbless-payment-btn-primary {
            background: #006B54;
            color: #ffffff;
        }

        .lordbless-payment-btn-primary:hover {
            background: #004D3C;
        }

        .lordbless-payment-form-message {
            display: none;
            margin-bottom: 18px;
            padding: 11px 13px;
            border-radius: 8px;
            font-size: 12px;
        }

        .lordbless-payment-form-message[data-type="error"] {
            display: block;
            background: #fff1f1;
            color: #a12929;
            border: 1px solid #f0c8c8;
        }

        .lordbless-payment-form-message[data-type="success"] {
            display: block;
            background: #eefaf3;
            color: #237044;
            border: 1px solid #c8e8d5;
        }

        .payment-catalogue-help { margin: 0 0 10px; color: #52635d; font-size: 12px; }
        .payment-catalogue-picker { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
        .payment-catalogue-picker > label { display: grid; gap: 5px; font-size: 11px; font-weight: 700; color: #004D3C; }
        .payment-catalogue-picker input, .payment-catalogue-picker select { width: 100%; min-width: 0; box-sizing: border-box; border: 1px solid #d5e0da; border-radius: 8px; padding: 9px 10px; background: #FFFDFA; color: #262A28; font: inherit; }
        .payment-catalogue-picker .payment-catalogue-options, .payment-catalogue-selected { grid-column: 1 / -1; }
        .payment-catalogue-picker [data-service-options]:not([hidden]) { display: grid; max-height: 220px; overflow-y: auto; margin-top: 5px; border: 1px solid #d5e0da; border-radius: 8px; background: #fff; }
        .payment-catalogue-option { display: flex; justify-content: space-between; align-items: center; gap: 10px; width: 100%; padding: 9px 10px; border: 0; border-bottom: 1px solid #edf1ed; background: #fff; color: #262A28; text-align: left; cursor: pointer; }
        .payment-catalogue-option:hover, .payment-catalogue-option[aria-selected="true"] { background: #eaf5f0; }
        .payment-catalogue-option small { color: #52635d; }
        .payment-catalogue-empty { margin: 0; padding: 10px; color: #52635d; font-size: 12px; }
        .payment-catalogue-selected { min-height: 24px; color: #52635d; font-size: 12px; }
        .payment-catalogue-chip { display: inline-flex; align-items: center; gap: 7px; margin: 0 6px 6px 0; padding: 5px 8px; border-radius: 20px; background: #eaf5f0; color: #004D3C; }
        .payment-catalogue-chip button { border: 0; padding: 0; background: transparent; color: #F46A25; font-weight: 800; cursor: pointer; }

        @media (max-width: 650px) {

            .lordbless-payment-client,
            .lordbless-payment-amount-row {
                grid-template-columns: 1fr;
            }

            .payment-catalogue-picker { grid-template-columns: 1fr; }
            .payment-catalogue-picker .payment-catalogue-options, .payment-catalogue-selected { grid-column: auto; }

            .lordbless-payment-body {
                padding: 22px;
            }

            .lordbless-payment-footer {
                padding: 16px 22px;
            }

        }

        `;


        document.head.appendChild(
            style
        );

    }


    /* ============================================================
       CLOSE COMPOSER
       ============================================================ */

    function closeComposer(
        modal
    ) {

        if (!modal) {
            return;
        }


        modal.remove();

    }


    /* ============================================================
       RENDER PREMIUM PAYMENT REQUEST COMPOSER
       ============================================================ */

    function attachCataloguePicker(modal, initialDivision) {
        const search = modal.querySelector("[data-service-search]");
        const category = modal.querySelector("[data-service-category]");
        const options = modal.querySelector("[data-service-options]");
        const selectedHost = modal.querySelector("[data-selected-services]");
        const division = modal.querySelector('[name="divisionCode"]');
        if (!search || !options || !selectedHost) return;
        let services = PAYMENT_SERVICES.slice();
        let assignedDivision = new Map();
        const selected = new Set();
        const selectedIds = () => [...selected];
        function drawOptions() {
            const query = search.value.trim().toLowerCase();
            const categoryValue = category?.value || "";
            const divisionValue = division?.value || initialDivision || "";
            const available = services.filter(service => {
                const divisionList = assignedDivision.get(service.id) || [];
                return (!query || `${service.label} ${service.category}`.toLowerCase().includes(query))
                    && (!categoryValue || service.category === categoryValue)
                    && (!divisionValue || !divisionList.length || divisionList.includes(divisionValue));
            });
            options.innerHTML = available.map(service => `<button type="button" class="payment-catalogue-option" role="option" aria-selected="${selected.has(service.id)}" data-select-service="${escapeHtml(service.id)}"><span>${escapeHtml(service.label)}</span><small>${escapeHtml(service.category)}</small>${selected.has(service.id) ? "<span aria-hidden=\"true\">✓</span>" : ""}</button>`).join("")
                || `<p class="payment-catalogue-empty">No matching active services.</p>`;
            options.hidden = !search.matches(":focus");
            const choices = selectedIds().map(id => services.find(service => service.id === id) || { id, label: id });
            selectedHost.innerHTML = choices.length
                ? choices.map(item => `<span class="payment-catalogue-chip"><input type="hidden" name="serviceItems" value="${escapeHtml(item.id)}">${escapeHtml(item.label)}<button type="button" data-remove-service="${escapeHtml(item.id)}" aria-label="Remove ${escapeHtml(item.label)}">×</button></span>`).join("")
                : "No services selected.";
            selectedHost.querySelectorAll("[data-remove-service]").forEach(button => button.addEventListener("click", () => { selected.delete(button.dataset.removeService); drawOptions(); }));
        }
        options.addEventListener("click", event => {
            const option = event.target.closest("[data-select-service]");
            if (!option) return;
            const id = option.dataset.selectService;
            if (selected.has(id)) selected.delete(id); else selected.add(id);
            search.focus();
            drawOptions();
        });
        search.addEventListener("focus", drawOptions);
        search.addEventListener("input", drawOptions);
        search.addEventListener("keydown", event => {
            if (event.key === "Escape") { options.hidden = true; search.blur(); }
        });
        category?.addEventListener("change", drawOptions);
        division?.addEventListener("change", drawOptions);
        drawOptions();
        if (!window.lordblessSupabase && !window.supabaseClient && typeof lordblessSupabase === "undefined") return;
        Promise.all([
            lordblessSupabase.from("finance_payment_catalogue").select("service_code,label,category,status").eq("status", "active").order("label"),
            lordblessSupabase.from("finance_payment_catalogue_divisions").select("service_code,division_code,is_active").eq("is_active", true)
        ]).then(([serviceResult, divisionResult]) => {
            if (serviceResult.error) throw serviceResult.error;
            if (divisionResult.error) throw divisionResult.error;
            services = (serviceResult.data || []).map(row => ({ id: row.service_code, label: row.label, category: row.category || "Other" }));
            assignedDivision = new Map();
            (divisionResult.data || []).forEach(row => {
                const values = assignedDivision.get(row.service_code) || [];
                values.push(row.division_code);
                assignedDivision.set(row.service_code, values);
            });
            PAYMENT_SERVICES = services;
            const categories = [...new Set(services.map(service => service.category))].sort((a, b) => a.localeCompare(b));
            if (category) category.innerHTML = `<option value="">All categories</option>${categories.map(value => `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`).join("")}`;
            drawOptions();
        }).catch(error => {
            selectedHost.insertAdjacentHTML("beforebegin", `<p class="lordbless-payment-form-message" data-type="error" style="display:block">The active service catalogue could not be refreshed: ${escapeHtml(error?.message || "connection error")}. Existing catalogue entries are shown for this request.</p>`);
        });
    }

    function render(
        container,
        client,
        journey,
        settings
    ) {

        if (!container) {
            return null;
        }


        settings =
            settings || {};

        const isInitialAssessment =
            settings.purpose === "initial_assessment_consultation";


        injectStyles();


        const clientId =
            getClientId(client);


        const clientName =
            getClientName(client);


        const clientEmail =
            getClientEmail(client);


        const clientCode =
            getClientCode(client);


        const journeyId =
            getJourneyId(journey);


        const transactionId =
            getTransactionId(journey);


        const journeyTitle =
            getJourneyTitle(journey);


        const destination =
            getJourneyDestination(journey);


        if (!clientId) {

            console.error(
                COMPONENT_NAME +
                ": Client ID is required."
            );

            return null;

        }


        if (!transactionId && !isInitialAssessment) {

            console.error(
                COMPONENT_NAME +
                ": Transaction ID is required."
            );

            return null;

        }


        const selectedDivision = String(settings.divisionCode || settings.division_code || journey?.division_code || journey?.divisionCode || "").toUpperCase();
        const selectedPurpose = String(settings.paymentPurpose || settings.payment_purpose || "full_payment");
        const currency =
            isInitialAssessment
                ? "GHS"
                : settings.currency || DEFAULT_CURRENCY;

        const initialAssessmentDescription =
            "Initial Assessment & 30-Minute Consultation";


        /*
         * Remove any previous composer.
         */

        const existing =
            document.querySelector(
                ".lordbless-payment-modal"
            );


        if (existing) {
            existing.remove();
        }


        const modal =
            document.createElement(
                "div"
            );


        modal.className =
            "lordbless-payment-modal";


        modal.innerHTML = `

            <div
                class="lordbless-payment-dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby="lordbless-payment-title"
            >

                <div class="lordbless-payment-header">

                    <div class="lordbless-payment-eyebrow">
                        LORDBLESS CONSULTANCY
                    </div>

                    <h2
                        id="lordbless-payment-title"
                        class="lordbless-payment-title"
                    >
                        ${isInitialAssessment ? "Initial Assessment & 30-Minute Consultation" : "Request Payment"}
                    </h2>

                    <p class="lordbless-payment-subtitle">
                        ${isInitialAssessment
                            ? "Create the initial assessment and consultation payment request. No journey is required."
                            : "Create a professional payment request for this client's journey or service."}
                    </p>

                </div>


                <form
                    class="lordbless-payment-form"
                    data-payment-request-form
                >

                    <div class="lordbless-payment-body">

                        <input
                            type="hidden"
                            name="clientId"
                            value="${escapeHtml(clientId)}"
                        >

                        <input
                            type="hidden"
                            name="clientName"
                            value="${escapeHtml(clientName)}"
                        >

                        <input
                            type="hidden"
                            name="clientEmail"
                            value="${escapeHtml(clientEmail)}"
                        >

                        <input
                            type="hidden"
                            name="clientCode"
                            value="${escapeHtml(clientCode)}"
                        >

                        <input
                            type="hidden"
                            name="journeyId"
                            value="${escapeHtml(journeyId)}"
                        >

                        <input
                            type="hidden"
                            name="transactionId"
                            value="${escapeHtml(transactionId)}"
                        >

                        <input
                            type="hidden"
                            name="purpose"
                            value="${isInitialAssessment ? "initial_assessment_consultation" : ""}"
                        >

                        <input
                            type="hidden"
                            name="databaseAssessment"
                            value="${isInitialAssessment && settings.databaseAssessment ? "true" : "false"}"
                        >

                        <input
                            type="hidden"
                            name="title"
                            value="${isInitialAssessment ? escapeHtml(initialAssessmentDescription) : ""}"
                        >

                        <input
                            type="hidden"
                            name="transactionTitle"
                            value="${escapeHtml(journeyTitle)}"
                        >

                        <input
                            type="hidden"
                            name="destination"
                            value="${escapeHtml(destination)}"
                        >

                        <input
                            type="hidden"
                            name="requestType"
                            value="${isInitialAssessment ? escapeHtml(initialAssessmentDescription) : "Service Fee"}"
                        >


                        <div class="lordbless-payment-client">

                            <div class="lordbless-payment-context">

                                <span class="lordbless-payment-context-label">
                                    Client
                                </span>

                                <span class="lordbless-payment-context-value">
                                    ${escapeHtml(
                                        clientName ||
                                        "Client"
                                    )}
                                </span>

                            </div>


                            <div class="lordbless-payment-context">

                                <span class="lordbless-payment-context-label">
                                    ${isInitialAssessment ? "Payment Purpose" : "Journey"}
                                </span>

                                <span class="lordbless-payment-context-value">
                                    ${escapeHtml(
                                        isInitialAssessment
                                            ? initialAssessmentDescription
                                            : journeyTitle || "Client Journey"
                                    )}
                                </span>

                            </div>

                        </div>


                        ${isInitialAssessment ? "" : `<div class="lordbless-payment-section">

                            <h3 class="lordbless-payment-section-title">
                                Service / Support
                            </h3>
                            <div style="display:flex;flex-wrap:wrap;gap:12px;margin-bottom:12px">
                                <label style="flex:1 1 180px">Commercial division
                                    <select name="divisionCode" required style="width:100%">
                                        <option value="">Select division</option>
                                        ${DIVISIONS.map(([code,label]) => `<option value="${code}" ${selectedDivision === code ? "selected" : ""}>${escapeHtml(label)}</option>`).join("")}
                                    </select>
                                </label>
                                <label style="flex:1 1 180px">Payment purpose
                                    <select name="paymentPurpose" required style="width:100%">
                                        ${PAYMENT_PURPOSES.map(([code,label]) => `<option value="${code}" ${selectedPurpose === code ? "selected" : ""}>${escapeHtml(label)}</option>`).join("")}
                                    </select>
                                </label>
                            </div>

                            <p class="payment-catalogue-help">Search and select services from the active catalogue. Selected services appear below.</p>
                            <div class="payment-catalogue-picker">
                                <div class="payment-catalogue-options">
                                    <label>Search services<input type="search" data-service-search placeholder="Search active services" autocomplete="off" aria-controls="payment-service-options"></label>
                                    <div id="payment-service-options" data-service-options role="listbox" aria-label="Active payment services" hidden></div>
                                </div>
                                <div class="payment-catalogue-selected" data-selected-services aria-live="polite">No services selected.</div>
                            </div>

                        </div>`}


                        <div class="lordbless-payment-field">

                            <label>
                                Payment Description
                            </label>

                            <textarea
                                name="description"
                                rows="3"
                                placeholder="Describe exactly what this payment covers..."
                                ${isInitialAssessment ? "readonly" : ""}
                            >${isInitialAssessment ? escapeHtml(initialAssessmentDescription) : ""}</textarea>

                        </div>


                        <div class="lordbless-payment-field">

                            ${isInitialAssessment ? `
                                <p class="lordbless-payment-standard-fee">
                                    Standard fee: GHS 1,000.00
                                </p>
                            ` : ""}

                            <label>
                                ${isInitialAssessment ? "Final Amount Due" : "Amount"}
                            </label>


                            <div
                                class="lordbless-payment-amount-row"
                            >

                                ${isInitialAssessment ? `
                                    <input type="hidden" name="subtotal" value="1000">
                                    <input
                                        type="number"
                                        name="discount"
                                        min="0"
                                        max="999.99"
                                        step="0.01"
                                        value="0"
                                        aria-label="Discount amount in Ghana cedis"
                                        placeholder="Discount (GHS)"
                                    >
                                    <input
                                        type="number"
                                        name="amount"
                                        min="0.01"
                                        step="0.01"
                                        value="1000"
                                        readonly
                                        required
                                    >
                                    <input type="hidden" name="currency" value="GHS">
                                ` : `
                                    <input
                                        type="number"
                                        name="amount"
                                        min="0.01"
                                        step="0.01"
                                        placeholder="0.00"
                                        required
                                    >
                                `}


                                ${isInitialAssessment ? "" : `<select
                                    name="currency"
                                >

                                    <option
                                        value="EUR"
                                        ${
                                            currency ===
                                            "EUR"
                                                ? "selected"
                                                : ""
                                        }
                                    >
                                        EUR
                                    </option>

                                    <option
                                        value="USD"
                                        ${
                                            currency ===
                                            "USD"
                                                ? "selected"
                                                : ""
                                        }
                                    >
                                        USD
                                    </option>

                                    <option
                                        value="GHS"
                                        ${
                                            currency ===
                                            "GHS"
                                                ? "selected"
                                                : ""
                                        }
                                    >
                                        GHS
                                    </option>

                                    <option
                                        value="CNY"
                                        ${
                                            currency === "CNY"
                                                ? "selected"
                                                : ""
                                        }
                                    >
                                        CNY
                                    </option>

                                </select>`}

                            </div>

                        </div>


                        <div class="lordbless-payment-field">

                            <label>
                                Due Date
                            </label>

                            <input
                                type="date"
                                name="dueDate"
                            >

                        </div>


                        <div class="lordbless-payment-field">

                            <label>
                                Payment Instructions
                            </label>

                            <textarea
                                name="paymentInstructions"
                                rows="3"
                                placeholder="Add payment instructions for the client..."
                            ></textarea>

                        </div>


                        <div class="lordbless-payment-field">

                            <label>
                                Internal Note
                            </label>

                            <textarea
                                name="adminNote"
                                rows="2"
                                placeholder="Optional internal finance note..."
                            ></textarea>

                        </div>


                        <div
                            class="lordbless-payment-summary"
                        >

                            <div
                                class="lordbless-payment-summary-label"
                            >
                                Request Amount
                            </div>

                            <div
                                class="lordbless-payment-summary-value"
                                data-payment-summary
                            >
                                ${formatAmount(
                                    0,
                                    currency
                                )}
                            </div>

                        </div>

                    </div>


                    <div class="lordbless-payment-footer">

                        <button
                            type="button"
                            class="lordbless-payment-btn lordbless-payment-btn-secondary"
                            data-payment-cancel
                        >
                            Cancel
                        </button>


                        <button
                            type="submit"
                            class="lordbless-payment-btn lordbless-payment-btn-primary"
                        >
                            Send Payment Request
                        </button>

                    </div>

                </form>

            </div>

        `;


        document.body.appendChild(
            modal
        );

        attachCataloguePicker(modal, selectedDivision);


        const form =
            modal.querySelector(
                "[data-payment-request-form]"
            );


        attachForm(
            form
        );

        if (!isInitialAssessment) window.LORDBLESS_FINANCE_PAYMENT_INSTRUCTIONS?.attach(form);


        /*
         * Amount preview.
         */

        const amountInput =
            form.querySelector(
                '[name="amount"]'
            );

        const discountInput =
            form.querySelector(
                '[name="discount"]'
            );


        const currencySelect =
            form.querySelector(
                '[name="currency"]'
            );


        const summary =
            form.querySelector(
                "[data-payment-summary]"
            );


        function updateSummary() {

            if (!summary) {
                return;
            }


            if (isInitialAssessment && discountInput) {
                const discount = Number(discountInput.value) || 0;
                amountInput.value = String(Math.max(0, 1000 - discount));
            }

            summary.textContent =
                formatAmount(
                    amountInput.value,
                    currencySelect?.value || currency
                );

        }


        amountInput.addEventListener(
            "input",
            updateSummary
        );

        discountInput?.addEventListener(
            "input",
            updateSummary
        );


        currencySelect?.addEventListener(
            "change",
            updateSummary
        );

        updateSummary();


        /*
         * Cancel.
         */

        const cancelButton =
            modal.querySelector(
                "[data-payment-cancel]"
            );


        cancelButton.addEventListener(
            "click",
            function () {

                closeComposer(
                    modal
                );

            }
        );


        /*
         * Close when clicking outside
         * the dialog.
         */

        modal.addEventListener(
            "click",
            function (event) {

                if (
                    event.target ===
                    modal
                ) {

                    closeComposer(
                        modal
                    );

                }

            }
        );


        /*
         * Escape key.
         */

        function handleEscape(
            event
        ) {

            if (
                event.key ===
                "Escape"
            ) {

                closeComposer(
                    modal
                );

                document.removeEventListener(
                    "keydown",
                    handleEscape
                );

            }

        }


        document.addEventListener(
            "keydown",
            handleEscape
        );


        /*
         * Focus amount field.
         */

        setTimeout(
            function () {

                if (amountInput) {
                    amountInput.focus();
                }

            },
            50
        );


        return modal;

    }


    /* ============================================================
       OPEN COMPOSER HELPER
       ============================================================ */

    function open(
        container,
        client,
        journey,
        settings
    ) {

        return render(
            container,
            client,
            journey,
            settings
        );

    }


    /* ============================================================
       LISTEN FOR BRIDGE EVENTS
       ============================================================ */

    let paymentChannel = null;


    function initialiseChannel() {

        if (
            !("BroadcastChannel" in window)
        ) {

            return;

        }


        try {

            paymentChannel =
                new BroadcastChannel(
                    "LORDBLESS_PAYMENT_CHANNEL_V1"
                );


            paymentChannel.addEventListener(
                "message",
                function (event) {

                    if (!event.data) {
                        return;
                    }


                    if (
                        event.data.source ===
                        "LORDBLESS_PAYMENT_REQUEST"
                    ) {

                        return;

                    }


                    const eventType =
                        event.data.type;


                    if (
                        eventType ===
                            "payment-request-updated" ||
                        eventType ===
                            "payment-request-deleted" ||
                        eventType ===
                            "payment-requests-cleared"
                    ) {

                        try {

                            window.dispatchEvent(

                                new CustomEvent(
                                    "lordbless:" +
                                    eventType,
                                    {
                                        detail:
                                            event.data.payload ||
                                            null
                                    }
                                )

                            );

                        } catch (error) {

                            console.warn(
                                COMPONENT_NAME +
                                ": Event dispatch failed.",
                                error
                            );

                        }

                    }

                }
            );


        } catch (error) {

            console.warn(
                COMPONENT_NAME +
                ": Payment channel unavailable.",
                error
            );

        }

    }


    /* ============================================================
       INITIALISE
       ============================================================ */

    function init() {

        attachForms();

        injectStyles();

        initialiseChannel();

    }


    /* ============================================================
       PUBLIC API
       ============================================================ */

    window.LORDBLESS_PAYMENT_REQUEST = {

        createPaymentRequest,

        createFromForm,

        updatePaymentRequest,

        getPaymentRequest,

        getClientPaymentRequests,

        getJourneyPaymentRequests,

        getTransactionPaymentRequests,

        cancelPaymentRequest,

        markAsViewed,

        markPaymentPending,

        serializeForm,

        handleFormSubmit,

        attachForm,

        attachForms,

        render,

        open,

        close: closeComposer,

        services:
            PAYMENT_SERVICES,

        init

    };


    /* ============================================================
       AUTO INITIALISE
       ============================================================ */

    if (
        document.readyState ===
        "loading"
    ) {

        document.addEventListener(
            "DOMContentLoaded",
            init
        );

    } else {

        init();

    }


    console.log(
        "LORDBLESS PAYMENT REQUEST COMPONENT: Ready."
    );


})();
