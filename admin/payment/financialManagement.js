/* ============================================================
   LORDBLESS FINANCIAL MANAGEMENT
   Saved income adjustments, expenses, remuneration and reports.
   ============================================================ */
(function () {
    "use strict";

    const CURRENCIES = ["EUR", "USD", "GHS", "CNY"];
    const EXPENSE_CATEGORIES = [
        ["internet_wifi", "Internet and Wi-Fi"],
        ["ai_subscriptions", "ChatGPT and AI subscriptions"],
        ["software_subscriptions", "Software and digital subscriptions"],
        ["electricity", "Electricity"],
        ["office_expenses", "Office expenses"],
        ["staff_remuneration", "Staff remuneration"],
        ["staff_allowances", "Staff allowances"],
        ["marketing_advertising", "Marketing and advertising"],
        ["transport_logistics", "Transport and logistics"],
        ["professional_services", "Professional services"],
        ["digital_product_costs", "Digital product production costs"],
        ["platform_charges", "Commercial platform charges"],
        ["payment_processing_fee", "Payment processing fees"],
        ["equipment_maintenance", "Equipment and maintenance"],
        ["other_expenses", "Other expenses"]
    ];
    const INCOME_CATEGORIES = [
        ["assessment_consultation_fees", "Assessment and consultation fees"],
        ["professional_service_fees", "Professional service fees"],
        ["product_sales", "Product sales"],
        ["commission_income", "Commission income"],
        ["referral_income", "Referral income"],
        ["subscription_income", "Subscription income"],
        ["other_organisational_income", "Other organisational income"],
        ["investment_income", "Investment income"],
        ["refund_recovery", "Refund or recovery"],
        ["other_income", "Other income"]
    ];
    const LEGACY_INCOME_CATEGORIES = ["other_organisational_income", "investment_income", "refund_recovery", "other_income"];
    const LEGACY_EXPENSE_CATEGORIES = ["internet_wifi", "ai_subscriptions", "software_subscriptions", "electricity", "office_expenses", "staff_remuneration", "staff_allowances", "marketing_advertising", "transport_logistics", "professional_services", "equipment_maintenance", "other_expenses"];
    const state = { container: null, view: "reports", reportType: "performance", entries: [], payments: [], centralPayments: [], centralRequests: [], centralSubmissions: [], accounts: [], accountTransactions: [], reconciliations: [], accountSupport: false, correctionSupport: false, corrections: [], selectedAccountId: "", statementFrom: "", statementTo: "", transactionSearch: "", transactionType: "all", selectedTransaction: "", refundKeys: new Map(), correctionKeys: new Map(), operationKeys: new Map(), period: "month", from: "", to: "", currency: "GHS", division: "all", error: "", success: "", loading: false, busy: false };

    function escape(value) {
        return String(value == null ? "" : value).replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[character]);
    }
    function canRead() {
        return typeof hasPermission === "function" && hasPermission(getCurrentUser(), "finance.read");
    }
    function canManage() {
        return typeof hasPermission === "function" && (hasPermission(getCurrentUser(), "finance.requests") || hasPermission(getCurrentUser(), "admin.all"));
    }
    function canVerify() {
        return typeof hasPermission === "function" && (hasPermission(getCurrentUser(), "finance.verify") || hasPermission(getCurrentUser(), "admin.all"));
    }
    function financeOperationKey(kind, payload) {
        const serialized = JSON.stringify(payload);
        let hash = 2166136261;
        let secondHash = 0x9e3779b9;
        for (let index = 0; index < serialized.length; index += 1) {
            hash ^= serialized.charCodeAt(index);
            hash = Math.imul(hash, 16777619);
            secondHash ^= serialized.charCodeAt(index) + ((secondHash << 6) >>> 0) + (secondHash >>> 2);
            secondHash = Math.imul(secondHash, 2246822519);
        }
        const storageKey = `lbc:finance:${kind}:${(hash >>> 0).toString(16)}${(secondHash >>> 0).toString(16)}`;
        let key = state.operationKeys.get(storageKey);
        try { key = sessionStorage.getItem(storageKey) || key; } catch (error) { /* Session storage may be blocked. */ }
        if (!key) key = crypto.randomUUID();
        state.operationKeys.set(storageKey, key);
        try { sessionStorage.setItem(storageKey, key); } catch (error) { /* Keep the retry key in memory. */ }
        return { key, storageKey };
    }
    function ensureStyles() {
        if (document.getElementById("lbc-financial-management-styles")) return;
        const style = document.createElement("style");
        style.id = "lbc-financial-management-styles";
        style.textContent = `
            .lbc-finance-management {
                display: grid;
                width: 100%;
                max-width: 100%;
                min-width: 0;
                box-sizing: border-box;
                gap: 18px;
                color: #262A28;
            }
            .lbc-finance-management h2, .lbc-finance-management h3, .lbc-finance-management h4 { color: #004D3C; }
            .lbc-finance-management .fm-card { background: #FFFDFA; border-color: #e7e1d7; }
            .lbc-finance-management .fm-panel { background: #fff; border-color: #e7e1d7; }
            .lbc-finance-management .fm-status.is-success { background: #eaf5f0; color: #004D3C; }
            .lbc-finance-management .fm-table th { background: #f5f2eb; color: #004D3C; }
            .lbc-finance-management .fm-actions .button-primary { background: #006B54; border-color: #006B54; }
            .lbc-finance-management .fm-actions .button-primary:hover { background: #004D3C; }
            .lbc-finance-management > * {
                min-width: 0;
                max-width: 100%;
                box-sizing: border-box;
            }
            .lbc-finance-management .fm-toolbar,
            .lbc-finance-management .fm-filters,
            .lbc-finance-management .fm-actions {
                display: flex;
                min-width: 0;
                max-width: 100%;
                box-sizing: border-box;
                gap: 10px;
                align-items: end;
                flex-wrap: wrap;
            }
            .lbc-finance-management .fm-toolbar { justify-content: space-between; }
            .fm-toolbar > div:first-child { flex: 1 1 260px; min-width: 0; overflow-wrap: anywhere; }
            .fm-actions { flex: 1 1 100%; justify-content: flex-end; }
            .fm-actions button { max-width: 100%; overflow-wrap: anywhere; }
            .fm-filters label {
                display: grid;
                flex: 1 1 145px;
                min-width: 0;
                max-width: 100%;
                gap: 5px;
                font-size: 13px;
                color: #455266;
            }
            .fm-form label { display: grid; min-width: 0; gap: 5px; font-size: 13px; color: #455266; }
            .fm-filters input, .fm-filters select, .fm-form input, .fm-form select, .fm-form textarea {
                width: 100%;
                min-width: 0;
                max-width: 100%;
                min-height: 38px;
                box-sizing: border-box;
                padding: 8px 10px;
                border: 1px solid #d4dbe5;
                border-radius: 7px;
                background: white;
            }
            .fm-summary {
                display: grid;
                grid-template-columns: repeat(auto-fit, minmax(min(175px, 100%), 1fr));
                min-width: 0;
                max-width: 100%;
                gap: 12px;
            }
            .fm-overview-attention { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(190px, 100%), 1fr)); gap: 12px; }
            .fm-overview-attention .fm-card { padding: 14px; }
            .fm-overview-attention .fm-card strong { color: #006B54; font-size: 24px; }
            .fm-card, .fm-panel {
                min-width: 0;
                max-width: 100%;
                box-sizing: border-box;
                overflow-wrap: anywhere;
                background: #fff;
                border: 1px solid #e1e6ed;
                border-radius: 10px;
                padding: 16px;
            }
            .fm-card span, .fm-card small { display: block; color: #59677a; overflow-wrap: anywhere; }
            .fm-card strong { display: block; min-width: 0; font-size: 21px; margin: 7px 0; overflow-wrap: anywhere; }
            .fm-panel h3 { margin: 0 0 13px; overflow-wrap: anywhere; }
            .fm-scroll { width: 100%; min-width: 0; max-width: 100%; overflow-x: auto; overscroll-behavior-inline: contain; }
            .fm-table { width: 100%; min-width: 760px; border-collapse: collapse; }
            .fm-table th, .fm-table td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #edf0f4; vertical-align: top; overflow-wrap: normal; }
            .lbc-finance-management .fm-table td:first-child { white-space: nowrap; }
            .lbc-finance-management .fm-table td:nth-last-child(2) { white-space: nowrap; text-align: right; }
            .lbc-finance-management .fm-table td:last-child, .lbc-finance-management .fm-table th:last-child { white-space: nowrap; }
            .fm-table th { font-size: 12px; color: #64748b; }
            .fm-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); min-width: 0; }
            .fm-form .wide { grid-column: 1 / -1; }
            .fm-status { padding: 10px; border-radius: 7px; background: #fff8e8; color: #795400; overflow-wrap: anywhere; }
            .fm-status.is-success { background: #edf8f0; color: #245a32; }
            .fm-report-title { display: none; }
            .fm-flow-chart { display: flex; align-items: end; gap: 8px; min-height: 165px; padding: 14px 4px 4px; overflow-x: auto; }
            .fm-flow-month { display: grid; flex: 1 0 42px; min-width: 42px; gap: 6px; justify-items: center; color: #59635F; font-size: 11px; }
            .fm-flow-bars { display: flex; align-items: end; justify-content: center; gap: 4px; width: 100%; height: 128px; border-bottom: 1px solid #E7E2D9; }
            .fm-flow-bars i { display: block; width: min(34%, 18px); min-height: 0; border-radius: 4px 4px 0 0; background: #006B54; }
            .fm-flow-bars i.expense { background: #F46A25; }
            .fm-flow-legend { display: flex; gap: 18px; color: #59635F; font-size: 12px; }
            .fm-flow-legend span::before { content: ""; display: inline-block; width: 9px; height: 9px; margin-right: 6px; border-radius: 50%; background: #006B54; }
            .fm-flow-legend span + span::before { background: #F46A25; }
            .fm-division-performance { display: grid; gap: 12px; }
            .fm-division-row { display: grid; grid-template-columns: minmax(140px, .7fr) minmax(0, 1.3fr); gap: 12px; padding: 9px 0; border-bottom: 1px solid #E7E2D9; }
            .fm-division-row > div { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 4px 10px; font-size: 11px; color: #59635F; }
            .fm-division-row i { display: block; height: 6px; max-width: 100%; border-radius: 5px; background: #006B54; }
            .fm-division-row i.expense { background: #F46A25; }
            .fm-statement { margin: 18px 0; }
            .fm-statement .fm-summary { margin: 14px 0; }
            .fm-transaction-detail dl { display: grid; grid-template-columns: minmax(130px, .4fr) minmax(0, 1fr); gap: 7px 14px; }
            .fm-transaction-detail dt { color: #59635F; font-weight: 600; }
            .fm-transaction-detail dd { margin: 0; overflow-wrap: anywhere; }
            .fm-modal-backdrop { position: fixed; inset: 0; z-index: 10050; display: grid; place-items: center; padding: 16px; background: #10191599; }
            .fm-modal { width: min(760px, 100%); max-height: min(90vh, 900px); overflow: auto; padding: 18px; border: 1px solid #e7e1d7; border-radius: 12px; background: #FCF7EF; box-shadow: 0 18px 70px #0005; }
            .fm-modal-head { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:12px; }
            .fm-modal-head h3 { margin:0; }
            .fm-report-select { display:flex; align-items:center; gap:10px; }
            .fm-report-select select { min-height:38px; max-width:100%; padding:7px 10px; border:1px solid #d4dbe5; border-radius:7px; background:#fff; }
            .fm-account-actions { margin-top: 16px; padding: 12px; border: 1px solid #e7e1d7; border-radius: 9px; background: #faf8f3; }
            .fm-account-actions > summary { color: #004D3C; font-weight: 700; cursor: pointer; }
            .fm-account-actions[open] > summary { margin-bottom: 12px; }
            .fm-instruction-tools { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(200px, 100%), 1fr)); gap: 9px; margin: 0 0 10px; padding: 12px; border: 1px solid #e7e1d7; border-radius: 9px; background: #faf8f3; }
            .fm-instruction-tools label { display: grid; gap: 5px; font-size: 13px; }
            .fm-instruction-tools select { width: 100%; min-width: 0; min-height: 38px; padding: 7px 9px; border: 1px solid #d4dbe5; border-radius: 7px; background: #fff; }
            .fm-template-dialog { width: min(760px, calc(100vw - 28px)); max-width: 100%; max-height: 90vh; padding: 0; border: 0; border-radius: 12px; box-shadow: 0 18px 70px #0005; }
            .fm-template-dialog::backdrop { background: #10191599; }
            .fm-template-shell { display: grid; gap: 14px; max-height: 90vh; overflow: auto; padding: 18px; background: #FCF7EF; }
            .fm-template-list { max-height: 250px; overflow: auto; }
            @media (max-width: 600px) { .fm-division-row { grid-template-columns: 1fr; gap: 6px; } }
            @media (max-width: 650px) { .fm-transaction-detail dl { grid-template-columns: 1fr; gap: 3px; } .fm-transaction-detail dd { margin-bottom: 8px; } .fm-template-shell { padding: 12px; } .fm-modal-backdrop { padding:8px; align-items:end; } .fm-modal { max-height:92vh; padding:12px; border-radius:12px 12px 0 0; } }
            .lbc-finance-management [hidden] { display: none !important; }
            @media print {
                .fm-toolbar, .fm-filters, .fm-actions, .fm-edit, .fm-status { display: none !important; }
                .fm-report-title { display: block; }
                .fm-panel, .fm-card { break-inside: avoid; }
                .finance-sidebar { display: none !important; }
                .fm-scroll { overflow: visible; }
                .fm-table { min-width: 0; }
            }
            @media (max-width: 650px) {
                .fm-actions { justify-content: flex-start; }
                .fm-summary { grid-template-columns: repeat(auto-fit, minmax(min(155px, 100%), 1fr)); }
                .fm-form { grid-template-columns: minmax(0, 1fr); }
                .fm-form .wide { grid-column: auto; }
            }
        `;
        document.head.appendChild(style);
    }
    function dateString(date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; }
    function applyPeriod(period) {
        const now = new Date();
        let start = new Date(now.getFullYear(), now.getMonth(), 1);
        let end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
        if (period === "today") {
            start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
            end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        } else if (period === "week") {
            const day = (now.getDay() + 6) % 7;
            start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - day);
            end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
        } else if (period === "previous_month") {
            start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
            end = new Date(now.getFullYear(), now.getMonth(), 0);
        } else if (period === "quarter") {
            const quarterMonth = Math.floor(now.getMonth() / 3) * 3;
            start = new Date(now.getFullYear(), quarterMonth, 1);
            end = new Date(now.getFullYear(), quarterMonth + 3, 0);
        } else if (period === "year") {
            start = new Date(now.getFullYear(), 0, 1);
            end = new Date(now.getFullYear(), 11, 31);
        } else if (period === "all") {
            state.period = period;
            state.from = "";
            state.to = "";
            return;
        }
        state.period = period;
        state.from = dateString(start);
        state.to = dateString(end);
    }
    function money(value, currency) {
        return new Intl.NumberFormat("en-GB", { style: "currency", currency, currencyDisplay: "code" }).format(Number(value) || 0);
    }
    function labelFor(category, categories) {
        return categories.find(item => item[0] === category)?.[1] || String(category || "Other").replaceAll("_", " ");
    }
    function entryTotal(entry) { return Number(entry.amount || 0) + Number(entry.additional_amount || 0); }
    function dateAllowed(value) {
        const day = String(value || "").slice(0, 10);
        return (!state.from || day >= state.from) && (!state.to || day <= state.to);
    }
    function divisionOf(row) {
        const code = String(row?.division_code || "").toUpperCase();
        if (["EDU", "CAR", "BUS", "TRV", "GLD", "AUT", "DIG", "ADM"].includes(code)) return code;
        const service = String(row?.service || row?.purpose || "").toLowerCase();
        if (/education|study|university/.test(service)) return "EDU";
        if (/career|employment|work|nurs/.test(service)) return "CAR";
        if (/business|china|trade|sourc/.test(service)) return "BUS";
        if (/travel|tour|flight|hotel/.test(service)) return "TRV";
        if (/gold|settlement|mobility/.test(service)) return "GLD";
        if (/autos|vehicle|car sourcing/.test(service)) return "AUT";
        return "Unclassified";
    }
    function getVisibleEntries() {
        const standaloneFees = state.accountSupport ? (state.accountTransactions || []).filter(item => !item.is_voided && ((item.source_type === "internal_transfer" && item.movement_role === "fee" && item.transaction_class === "operating_expense") || (item.transaction_class === "processing_fee" && !["finance_adjustment", "assessment_payment", "service_payment"].includes(item.source_type)))).map(item => ({ ...item, entry_date: item.transaction_date, entry_type: "expense", transaction_class: "operating", additional_amount: 0, payment_reference: item.reference, ledgerOnly: true })) : [];
        return [...state.entries, ...standaloneFees].filter(entry => dateAllowed(entry.entry_date) && (state.currency === "all" || entry.currency === state.currency) && (state.division === "all" || divisionOf(entry) === state.division)); }
    function getVisiblePayments() { return [...state.payments, ...state.centralPayments].filter(payment => dateAllowed(payment.payment_date || payment.verified_at || payment.created_at) && (state.currency === "all" || payment.currency === state.currency) && (state.division === "all" || divisionOf(payment) === state.division)); }
    function getDirectoryMovements() {
        const independentlyRecorded = new Set(["internal_transfer", "owner_movement", "gateway_payment", "gateway_settlement", "gateway_fee"]);
        return (state.accountTransactions || []).filter(item => independentlyRecorded.has(item.source_type)
            && item.transaction_class !== "processing_fee"
            && !(item.source_type === "internal_transfer" && item.movement_role === "fee")
            && dateAllowed(item.transaction_date)
            && (state.currency === "all" || item.currency === state.currency)
            && (state.division === "all" || item.division_code === state.division));
    }
    async function loadRecords() {
        state.error = "";
        state.loading = true;
        draw();
        try {
            const [entryResult, paymentResult] = await Promise.all([
                lordblessSupabase.from("finance_adjustments").select("id, entry_type, entry_date, category, description, amount, additional_amount, currency, payment_method, payment_reference, remarks, staff_name, payment_period, division_code, transaction_class, financial_account_id, third_party_funds, source_type, counterparty, related_finance_transaction_id, created_at, updated_at").order("entry_date", { ascending: false }),
                lordblessSupabase.from("client_assessment_payments").select("id, client_id, client_name, client_code, reference, purpose, verification_status, amount_received, amount, currency, payment_date, transaction_reference, verified_at, division_code, financial_account_id").eq("verification_status", "verified").order("payment_date", { ascending: false })
            ]);
            let entryRows = entryResult.data || [];
            if (entryResult.error) {
                const legacyEntries = await lordblessSupabase.from("finance_adjustments")
                    .select("id, entry_type, entry_date, category, description, amount, additional_amount, currency, payment_method, payment_reference, remarks, staff_name, payment_period, created_at, updated_at")
                    .order("entry_date", { ascending: false });
                if (legacyEntries.error) state.error = `Saved financial entries could not be loaded: ${legacyEntries.error.message}`;
                else entryRows = legacyEntries.data || [];
            }
            let paymentRows = paymentResult.data || [];
            if (paymentResult.error) {
                const legacyPayments = await lordblessSupabase.from("client_assessment_payments")
                    .select("id, client_id, client_name, client_code, reference, purpose, verification_status, amount_received, amount, currency, payment_date, transaction_reference, verified_at")
                    .eq("verification_status", "verified").order("payment_date", { ascending: false });
                if (legacyPayments.error) state.error = `${state.error ? `${state.error} ` : ""}Verified client income could not be loaded: ${legacyPayments.error.message}`;
                else paymentRows = legacyPayments.data || [];
            }
            state.entries = entryRows;
            state.payments = paymentRows.map(payment => ({ ...payment, finance_source: "assessment_payment" }));
            state.centralPayments = [];
            if (window.LORDBLESS_CENTRAL_SERVICE_PAYMENTS?.loadAdmin) {
                try {
                    const central = await window.LORDBLESS_CENTRAL_SERVICE_PAYMENTS.loadAdmin();
                    state.centralRequests = central.requests || [];
                    state.centralSubmissions = central.submissions || [];
                    state.centralPayments = (central.payments || []).map(payment => ({
                        ...payment,
                        service: payment.service || payment.transactionTitle || payment.description,
                        purpose: payment.purpose || payment.description,
                        finance_source: "service_payment"
                    }));
                } catch (error) {
                    state.error = `${state.error ? `${state.error} ` : ""}Ordinary verified service payments could not be loaded: ${error?.message || "connection error"}`;
                    console.info("LORDBLESS FINANCIAL REPORT: ordinary service payments unavailable:", error?.message || error);
                }
            }
            try {
                const accountResult = await lordblessSupabase.from("finance_accounts")
                    .select("id,name,account_type,currency,provider,alias,opening_balance,opening_balance_date,status,notes")
                    .order("name");
                if (!accountResult.error) {
                    state.accounts = accountResult.data || [];
                    state.accountSupport = true;
                    const movementResult = await lordblessSupabase.from("finance_account_transactions")
                        .select("id,account_id,flow,amount,currency,transaction_date,transaction_class,description,reference,source_type,source_id,is_voided,void_reason,movement_role,division_code,category,created_at")
                        .order("transaction_date", { ascending: false });
                    state.accountTransactions = movementResult.error ? [] : movementResult.data || [];
                    const reconciliationResult = await lordblessSupabase.from("finance_reconciliations")
                        .select("id,account_id,reconciliation_date,recorded_balance,confirmed_business_balance,difference,status,notes,created_at")
                        .order("reconciliation_date", { ascending: false });
                    state.reconciliations = reconciliationResult.error ? [] : reconciliationResult.data || [];
                    const correctionResult = await lordblessSupabase.from("finance_verified_payment_corrections")
                        .select("id,source_type,source_payment_id,before_record,after_record,reason,changed_at")
                        .order("changed_at", { ascending: false }).limit(100);
                    state.correctionSupport = !correctionResult.error;
                    state.corrections = correctionResult.data || [];
                    if (movementResult.error || reconciliationResult.error) {
                        state.accountSupport = false;
                        state.error = `${state.error ? `${state.error} ` : ""}Financial account activity is temporarily unavailable: ${(movementResult.error || reconciliationResult.error).message}`;
                    }
                } else {
                    state.accounts = [];
                    state.accountSupport = false;
                    state.correctionSupport = false;
                    state.corrections = [];
                    state.accountTransactions = [];
                    state.reconciliations = [];
                }
            } catch (_) {
                state.accounts = [];
                state.accountSupport = false;
                state.accountTransactions = [];
                state.reconciliations = [];
            }
        } catch (error) {
            state.error = `Financial records could not be loaded: ${error?.message || "Connection error"}`;
        } finally {
            state.loading = false;
            draw();
        }
    }
    function totals(currency) {
        const entries = getVisibleEntries().filter(entry => entry.currency === currency);
        const payments = getVisiblePayments().filter(payment => payment.currency === currency);
        const clientIncome = payments.reduce((sum, payment) => sum + Number(payment.amount_received ?? payment.amount ?? 0), 0);
        const manualIncome = entries.filter(entry => entry.entry_type === "income" && !["third_party", "refund", "owner_contribution", "owner_withdrawal", "correction"].includes(entry.transaction_class)).reduce((sum, entry) => sum + entryTotal(entry), 0);
        const refunds = entries.filter(entry => entry.transaction_class === "refund").reduce((sum, entry) => sum + entryTotal(entry), 0);
        const expenses = entries.filter(entry => entry.entry_type === "expense" && !["third_party", "refund", "owner_contribution", "owner_withdrawal", "correction"].includes(entry.transaction_class));
        const expenditure = expenses.reduce((sum, entry) => sum + entryTotal(entry), 0) + refunds;
        const remuneration = expenses.filter(entry => entry.category === "staff_remuneration" || entry.category === "staff_allowances").reduce((sum, entry) => sum + entryTotal(entry), 0);
        const income = clientIncome + manualIncome;
        return { income, expenditure, remuneration, operating: expenditure - remuneration, balance: income - expenditure };
    }
    function draw() {
        if (!state.container) return;
        ensureStyles();
        if (!canRead()) {
            state.container.innerHTML = `<div class="empty-state"><h3>Access restricted</h3><p>Finance permission is required to view internal financial records.</p></div>`;
            return;
        }
        const currencies = state.currency === "all" ? CURRENCIES : [state.currency];
        const summary = currencies.map(currency => {
            const value = totals(currency);
            return `<section class="fm-panel"><h3>${currency}</h3><div class="fm-summary"><div class="fm-card"><span>Total income</span><strong>${money(value.income, currency)}</strong><small>Verified client payments and operating income; refunds are recorded as outflows.</small></div><div class="fm-card"><span>Total expenditure</span><strong>${money(value.expenditure, currency)}</strong></div><div class="fm-card"><span>Staff remuneration</span><strong>${money(value.remuneration, currency)}</strong></div><div class="fm-card"><span>Operating expenses</span><strong>${money(value.operating, currency)}</strong></div><div class="fm-card"><span>Net operating cash flow</span><strong>${money(value.balance, currency)}</strong></div></div></section>`;
        }).join("");
        const breakdown = currencies.map(currency => {
            const groups = new Map();
            getVisiblePayments().filter(payment => payment.currency === currency).forEach(payment => {
                const key = `Income · ${payment.purpose || "Verified client payment"}`;
                groups.set(key, (groups.get(key) || 0) + Number(payment.amount_received ?? payment.amount ?? 0));
            });
            getVisibleEntries().filter(entry => entry.currency === currency).forEach(entry => {
                const category = labelFor(entry.category, entry.entry_type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES);
                const kind = entry.transaction_class === "third_party" ? "Third-party funds" : entry.transaction_class === "refund" ? "Refund" : entry.transaction_class === "owner_contribution" ? "Owner contribution" : entry.transaction_class === "owner_withdrawal" ? "Owner withdrawal" : entry.transaction_class === "correction" ? "Correction" : entry.entry_type === "income" ? "Income" : "Expense";
                const key = `${kind} / ${category}`;
                groups.set(key, (groups.get(key) || 0) + entryTotal(entry));
            });
            const rows = Array.from(groups, ([category, amount]) => `<tr><td>${escape(category)}</td><td>${money(amount, currency)}</td></tr>`).join("") || `<tr><td colspan="2">No activity</td></tr>`;
            return `<section class="fm-panel"><h3>${currency} breakdown by category</h3><div class="fm-scroll"><table class="fm-table"><thead><tr><th>Income / expenditure category</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
        }).join("");
        const flowByMonth = new Map();
        const divisionPerformance = new Map();
        const divisionLabels = { EDU: "Global Education", CAR: "Global Careers", BUS: "Business Services & China Desk", TRV: "Travel & Tourism", GLD: "Gold Services", AUT: "LORDBLESS AUTOS", DIG: "Digital Products & Resources", ADM: "General Administration", Unclassified: "Unclassified" };
        function addFlow(date, division, currency, direction, amount) {
            if (state.currency === "all" || currency !== state.currency) return;
            if (!dateAllowed(date) || (state.division !== "all" && division !== state.division)) return;
            const month = String(date || "").slice(0, 7);
            if (!/^\d{4}-\d{2}$/.test(month)) return;
            const flow = flowByMonth.get(month) || { income: 0, expenditure: 0 };
            flow[direction] += Number(amount) || 0;
            flowByMonth.set(month, flow);
            const group = divisionPerformance.get(division) || { income: 0, expenditure: 0 };
            group[direction] += Number(amount) || 0;
            divisionPerformance.set(division, group);
        }
        getVisiblePayments().forEach(payment => addFlow(payment.payment_date || payment.verified_at || payment.created_at, divisionOf(payment), payment.currency, "income", payment.amount_received ?? payment.amount ?? 0));
        getVisibleEntries().forEach(entry => {
            const value = entryTotal(entry);
            if (entry.transaction_class === "refund") addFlow(entry.entry_date, divisionOf(entry), entry.currency, "expenditure", value);
            else if (["third_party", "owner_contribution", "owner_withdrawal", "correction"].includes(entry.transaction_class)) return;
            else addFlow(entry.entry_date, divisionOf(entry), entry.currency, entry.entry_type === "income" ? "income" : "expenditure", value);
        });
        const flowRows = [...flowByMonth.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-12);
        const flowPeak = Math.max(1, ...flowRows.flatMap(([, value]) => [value.income, value.expenditure]));
        const cashFlowPanel = `<section class="fm-panel"><h3>Income and expenditure trend</h3><p class="section-description">Monthly operating totals; currencies are never combined.</p>${state.currency === "all" ? `<p>Select one currency to view its trend.</p>` : `<div class="fm-flow-chart" role="img" aria-label="Monthly ${escape(state.currency)} income and expenditure bar comparison">${flowRows.map(([month, value]) => `<div class="fm-flow-month"><span>${escape(new Date(`${month}-01T12:00:00`).toLocaleDateString("en-GB", { month: "short", year: "2-digit" }))}</span><div class="fm-flow-bars"><i class="income" style="height:${Math.max(value.income ? 3 : 0, value.income / flowPeak * 100)}%" title="Income ${money(value.income, state.currency)}"></i><i class="expense" style="height:${Math.max(value.expenditure ? 3 : 0, value.expenditure / flowPeak * 100)}%" title="Expenditure ${money(value.expenditure, state.currency)}"></i></div></div>`).join("") || `<p>No activity in this period.</p>`}</div><p class="fm-flow-legend"><span>Income</span><span>Expenditure</span></p>`}</section>`;
        const divisionPeak = Math.max(1, ...[...divisionPerformance.values()].flatMap(item => [item.income, item.expenditure]));
        const divisionRows = [...divisionPerformance.entries()].sort(([, a], [, b]) => (b.income + b.expenditure) - (a.income + a.expenditure)).map(([code, value]) => {
            const scale = divisionPeak;
            return `<div class="fm-division-row"><strong>${escape(divisionLabels[code] || code)}</strong><div><span>Income ${state.currency === "all" ? "(separate totals above)" : money(value.income, state.currency)}</span><i class="income" style="width:${Math.max(value.income ? 2 : 0, value.income / scale * 100)}%"></i><span>Expenditure ${state.currency === "all" ? "(separate totals above)" : money(value.expenditure, state.currency)}</span><i class="expense" style="width:${Math.max(value.expenditure ? 2 : 0, value.expenditure / scale * 100)}%"></i></div></div>`;
        }).join("");
        const divisionPanel = `<section class="fm-panel"><h3>Commercial division performance</h3>${state.currency === "all" ? `<p>Select one currency to compare division performance without combining amounts.</p>` : `<div class="fm-division-performance">${divisionRows || `<p>No classified activity in this period.</p>`}</div>`}</section>`;
        const incomeRows = getVisiblePayments().map(payment => `<tr><td>${escape(String(payment.payment_date || payment.verified_at || "").slice(0, 10))}</td><td>Client payment</td><td>${escape(payment.client_name || "Client")}<br><small>${escape(payment.client_code || "")}</small></td><td>${escape(payment.reference || "")}</td><td>${escape(payment.purpose || "Client service")}</td><td>${escape(payment.currency)}</td><td>${money(payment.amount_received ?? payment.amount, payment.currency)}</td><td>Verified</td></tr>`).join("");
        const entries = getVisibleEntries().slice().sort((a, b) => String(b.entry_date).localeCompare(String(a.entry_date)));
        const rows = entries.map(entry => `<tr><td>${escape(String(entry.entry_date || "").slice(0, 10))}</td><td>${entry.transaction_class === "refund" ? "Refund" : entry.transaction_class === "third_party" ? "Third-party funds" : entry.transaction_class === "owner_contribution" ? "Owner contribution" : entry.transaction_class === "owner_withdrawal" ? "Owner withdrawal" : entry.transaction_class === "correction" ? "Correction" : entry.entry_type === "income" ? "Manual income" : "Expense"}</td><td>${escape(labelFor(entry.category, entry.entry_type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES))}${entry.counterparty ? `<br><small>${escape(entry.counterparty)}</small>` : ""}${entry.staff_name ? `<br>${escape(entry.staff_name)} - ${escape(entry.payment_period || "")}` : ""}</td><td>${escape(entry.description)}</td><td>${escape(entry.payment_reference || "-")}</td><td>${escape(entry.currency)}</td><td>${money(entryTotal(entry), entry.currency)}</td><td>${canManage() && !entry.ledgerOnly && entry.transaction_class !== "refund" ? `<button type="button" class="button button-secondary fm-edit" data-edit-entry="${escape(entry.id)}">Edit</button>` : "Saved"}</td></tr>`).join("");
        const movementRows = getDirectoryMovements().map(item => {
            const account = state.accounts.find(candidate => candidate.id === item.account_id);
            const movementLabel = item.source_type === "internal_transfer" ? `Internal transfer (${item.movement_role})` : String(item.transaction_class || item.source_type || "Financial movement").replaceAll("_", " ");
            return `<tr><td>${escape(item.transaction_date)}</td><td>${escape(movementLabel)}</td><td>${escape(account?.name || "Unallocated")}</td><td>${escape(item.description)}${item.is_voided ? `<br><small>${escape(item.void_reason || "Voided")}</small>` : ""}</td><td>${escape(item.reference || "-")}</td><td>${escape(item.currency)}</td><td>${money(item.amount, item.currency)}</td><td>Ledger movement</td></tr>`;
        }).join("");
        const reportRows = `${incomeRows}${rows}${movementRows}` || `<tr><td colspan="8">No financial activity in this period.</td></tr>`;
        const accountPanel = state.accountSupport ? renderAccountPanel() : "";
        const status = state.error
            ? `<p class="fm-status" role="alert">${escape(state.error)}${state.error.includes("finance_adjustments") ? " Apply the reviewed finance records proposal to enable saved entries." : ""}</p>`
            : state.success
                ? `<p class="fm-status is-success" role="status">${escape(state.success)}</p>`
                : state.loading
                    ? `<p class="fm-status" role="status">Loading saved financial records…</p>`
                    : "";
        const periods = [["today", "Today"], ["week", "This week"], ["month", "This month"], ["previous_month", "Previous month"], ["quarter", "This quarter"], ["year", "This year"], ["custom", "Custom range"], ["all", "All time"]];
        const divisions = [["all", "All divisions"], ["EDU", "Global Education"], ["CAR", "Global Careers"], ["BUS", "Business Services & China Desk"], ["TRV", "Travel & Tourism"], ["GLD", "Gold Services"], ["AUT", "LORDBLESS AUTOS"], ["DIG", "Digital Products & Resources"], ["ADM", "General Administration"], ["Unclassified", "Unclassified"]];
        const pageTitle = state.view === "accounts" ? "Financial Accounts" : state.view === "transactions" ? "Transactions" : state.view === "overview" ? "Finance Overview" : "Financial Reports";
        const filters = `<div class="fm-panel fm-filters"><label>Report period<select id="fm-period">${periods.map(([value, name]) => `<option value="${value}">${name}</option>`).join("")}</select></label><label>From<input type="date" id="fm-from" value="${escape(state.from)}"></label><label>To<input type="date" id="fm-to" value="${escape(state.to)}"></label><label>Currency<select id="fm-currency"><option value="all">All currencies separately</option>${CURRENCIES.map(currency => `<option value="${currency}">${currency}</option>`).join("")}</select></label><label>Division<select id="fm-division">${divisions.map(([value, name]) => `<option value="${value}">${escape(name)}</option>`).join("")}</select></label><button type="button" class="button button-secondary" data-refresh>Refresh saved data</button></div>`;
        const transactionTable = `<div class="fm-scroll"><table class="fm-table"><thead><tr><th>Date</th><th>Type</th><th>Category / Client</th><th>Description / Service</th><th>Reference</th><th>Currency</th><th>Amount</th><th>Record</th></tr></thead><tbody>${reportRows}</tbody></table></div>`;
        const transactionPanel = renderTransactionDirectory();
        const pendingVerificationCount = state.centralSubmissions.filter(item => item.status === "submitted").length + (window.LORDBLESS_ASSESSMENT_FINANCE_REQUESTS || []).filter(item => item.status !== "paid" && item.verificationStatus === "pending").length;
        const openRequestRows = [...state.centralRequests, ...(window.LORDBLESS_ASSESSMENT_FINANCE_REQUESTS || []).map(item => ({ ...item, amountPaid: item.amount_received ?? item.amountPaid ?? 0, dueDate: item.due_date || item.dueDate }))].filter(item => !["paid", "cancelled", "completed", "verified"].includes(String(item.status || item.verificationStatus || "").toLowerCase()));
        const overdueCount = openRequestRows.filter(item => item.dueDate && item.dueDate < dateString(new Date())).length;
        const recentRows = transactionRecords().slice(0, 5).map(item => `<tr><td>${escape(String(item.date || "").slice(0, 10))}</td><td>${escape(item.type)}</td><td>${escape(item.client || "—")}</td><td>${escape(item.description || "—")}</td><td>${escape(item.currency)}</td><td>${money(item.amount, item.currency)}</td><td>${escape(item.status)}</td></tr>`).join("") || `<tr><td colspan="7">No recorded activity in this period.</td></tr>`;
        const overviewContent = `<section class="fm-overview-attention"><article class="fm-card"><span>Awaiting verification</span><strong>${pendingVerificationCount}</strong><button type="button" class="button button-secondary" data-finance-payment-subview="verification">Review payments</button></article><article class="fm-card"><span>Overdue service requests</span><strong>${overdueCount}</strong><small>Current open requests; based on saved due dates.</small></article><article class="fm-card"><span>Financial accounts</span><strong>${state.accountSupport ? state.accounts.filter(item => item.status === "active").length : "—"}</strong><small>${state.accountSupport ? "Active accounts" : "Account data unavailable"}</small></article></section>${summary}${cashFlowPanel}${divisionPanel}<section class="fm-panel"><div class="fm-toolbar"><h3>Recent verified and saved activity</h3><button type="button" class="button button-secondary" data-finance-view="transactions">View all transactions</button></div><div class="fm-scroll"><table class="fm-table"><thead><tr><th>Date</th><th>Type</th><th>Client / account</th><th>Description</th><th>Currency</th><th>Amount</th><th>Status</th></tr></thead><tbody>${recentRows}</tbody></table></div></section>`;
        const reportOptions = [["performance", "Financial performance"], ["division", "Division contribution"], ["cash_flow", "Cash flow"], ["account_statement", "Account statements"], ["outstanding", "Outstanding payments"], ["expenditure", "Expenditure"], ["adjustments", "Financial adjustments"], ["reconciliation", "Reconciliation"]];
        const reportPicker = state.view === "reports" ? `<section class="fm-panel fm-report-select"><label for="fm-report-type">Report</label><select id="fm-report-type">${reportOptions.map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select><span>Choose a report to view its filtered details.</span></section>` : "";
        const selectedReport = state.reportType === "performance" ? `${summary}${breakdown}` : state.reportType === "division" ? divisionPanel : state.reportType === "cash_flow" ? cashFlowPanel : renderReportingCoverage(state.reportType);
        const reportContent = state.view === "accounts" ? (accountPanel || `<p class="fm-status" role="status">Financial account tables are not available yet. Apply the reviewed finance migrations after production preflight.</p>`) : state.view === "transactions" ? transactionPanel : state.view === "overview" ? overviewContent : `${reportPicker}${selectedReport}`;
        state.container.innerHTML = `<div class="lbc-finance-management" data-finance-workspace-view="${escape(state.view)}"><div class="fm-toolbar"><div><p class="section-eyebrow">FINANCE</p><h2>${pageTitle}</h2><p class="section-description">${state.view === "accounts" ? "Recorded business balances and account operations. These are not bank-confirmed balances." : "Verified source payments and saved financial entries. Currency totals remain separate."}</p></div><div class="fm-actions">${state.view !== "accounts" ? `<button type="button" class="button button-secondary" data-export="csv">Export CSV</button><button type="button" class="button button-secondary" data-export="print">Print / Save PDF</button>` : ""}${canManage() && state.view !== "accounts" ? `<button type="button" class="button button-primary" data-add-entry="income">+ Record Income</button><button type="button" class="button button-primary" data-add-entry="expense">+ Add Expense</button>` : ""}</div></div>${status}${state.view === "accounts" ? "" : filters}<div class="fm-report-title"><h1>LORDBLESS CONSULTANCY Financial Report</h1><p>${escape(state.from || "All dates")} to ${escape(state.to || "Present")} · ${escape(state.currency === "all" ? "EUR / USD / GHS / CNY shown separately" : state.currency)} · ${escape(state.division === "all" ? "All divisions" : state.division)}</p></div>${reportContent}<div id="fm-entry-form"></div></div>`;
        const period = state.container.querySelector("#fm-period"); if (period) period.value = state.period;
        state.container.querySelectorAll("#fm-from, #fm-to").forEach(input => { const label = input.closest("label"); if (label) label.hidden = state.period !== "custom"; });
        const currency = state.container.querySelector("#fm-currency"); if (currency) currency.value = state.currency;
        const division = state.container.querySelector("#fm-division"); if (division) division.value = state.division;
        const reportType = state.container.querySelector("#fm-report-type"); if (reportType) reportType.value = state.reportType;
        const transactionType = state.container.querySelector("#fm-transaction-type"); if (transactionType) transactionType.value = state.transactionType;
        bindEvents();
    }
    function renderAccountStatement(account) {
        if (!account) return `<section class="fm-panel"><h3>Account statement</h3><p>Create or select an account to see a statement.</p></section>`;
        const from = state.statementFrom || account.opening_balance_date || state.from;
        const to = state.statementTo || dateString(new Date());
        const openingDate = String(account.opening_balance_date || "0001-01-01").slice(0, 10);
        let periodOpening = Number(account.opening_balance || 0);
        if (from >= openingDate) (state.accountTransactions || []).filter(item => item.account_id === account.id && !item.is_voided && item.transaction_date >= openingDate && item.transaction_date < from)
            .forEach(item => { periodOpening += (item.flow === "inflow" ? 1 : -1) * Number(item.amount || 0); });
        const movements = (state.accountTransactions || []).filter(item => item.account_id === account.id && item.transaction_date >= from && item.transaction_date <= to)
            .sort((a, b) => String(a.transaction_date).localeCompare(String(b.transaction_date)) || String(a.created_at || "").localeCompare(String(b.created_at || "")) || String(a.id).localeCompare(String(b.id)));
        let balance = periodOpening, inflows = 0, outflows = 0;
        const rows = movements.map(item => {
            const amount = Number(item.amount || 0);
            const beforeOpening = Boolean(account.opening_balance_date && item.transaction_date < openingDate);
            if (!item.is_voided && !beforeOpening) { if (item.flow === "inflow") { inflows += amount; balance += amount; } else { outflows += amount; balance -= amount; } }
            const noImpact = item.is_voided || beforeOpening;
            return `<tr><td>${escape(item.transaction_date)}</td><td>${escape(item.description || "Financial movement")}${item.is_voided ? `<br><small>Voided: ${escape(item.void_reason || "No reason recorded")}</small>` : beforeOpening ? `<br><small>Before configured opening date · excluded from balances</small>` : ""}</td><td>${escape(item.reference || "—")}</td><td>${item.flow === "inflow" ? money(amount, account.currency) : "—"}</td><td>${item.flow === "outflow" ? money(amount, account.currency) : "—"}</td><td>${noImpact ? "No balance impact" : money(balance, account.currency)}</td><td>${escape(item.source_type || "—")}<br><small>${escape(item.source_id || item.id)}</small></td></tr>`;
        }).join("") || `<tr><td colspan="7">No account movements in this period.</td></tr>`;
        return `<section class="fm-panel fm-statement"><div class="fm-toolbar"><div><h3>Account statement · ${escape(account.name)}</h3><p>${escape(account.currency)} · recorded business balance; not a bank-confirmed statement</p></div><button type="button" class="button button-secondary" data-export-statement>Export statement CSV</button></div><div class="fm-filters"><label>Account<select id="fm-statement-account">${state.accounts.map(item => `<option value="${escape(item.id)}" ${item.id === account.id ? "selected" : ""}>${escape(item.name)} · ${escape(item.currency)}</option>`).join("")}</select></label><label>From<input id="fm-statement-from" type="date" value="${escape(from)}"></label><label>To<input id="fm-statement-to" type="date" value="${escape(to)}"></label></div><div class="fm-summary"><article class="fm-card"><span>Configured opening balance</span><strong>${money(account.opening_balance, account.currency)}</strong><small>As at ${escape(account.opening_balance_date || "date not set")}</small></article><article class="fm-card"><span>Opening balance · period</span><strong>${money(periodOpening, account.currency)}</strong></article><article class="fm-card"><span>Inflows</span><strong>${money(inflows, account.currency)}</strong></article><article class="fm-card"><span>Outflows</span><strong>${money(outflows, account.currency)}</strong></article><article class="fm-card"><span>Closing balance · period</span><strong>${money(balance, account.currency)}</strong></article></div><div class="fm-scroll"><table class="fm-table"><thead><tr><th>Date</th><th>Description</th><th>Reference</th><th>Inflow</th><th>Outflow</th><th>Running balance</th><th>Trace</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
    }
    function renderAccountPanel() {
        const balances = new Map(state.accounts.map(account => [account.id, Number(account.opening_balance || 0)]));
        (state.accountTransactions || []).forEach(item => {
            const account = state.accounts.find(candidate => candidate.id === item.account_id);
            if (item.is_voided || (account && item.transaction_date < account.opening_balance_date)) return;
            if (item.transaction_date > dateString(new Date())) return;
            if (balances.has(item.account_id)) balances.set(item.account_id, balances.get(item.account_id) + (item.flow === "inflow" ? 1 : -1) * Number(item.amount || 0));
        });
        const activeAccounts = state.accounts.filter(account => account.status === "active");

        const options = activeAccounts.map(account => `<option value="${escape(account.id)}">${escape(account.name)} · ${escape(account.currency)}</option>`).join("");
        const selectedAccount = state.accounts.find(item => item.id === state.selectedAccountId) || state.accounts.find(item => item.status === "active") || state.accounts[0]; if (selectedAccount) state.selectedAccountId = selectedAccount.id; const rows = state.accounts.map(account => `<tr><td>${escape(account.name)}${account.alias ? `<br><small>${escape(account.alias)}</small>` : ""}</td><td>${escape(account.account_type.replaceAll("_", " "))}${account.provider ? ` · ${escape(account.provider)}` : ""}</td><td>${escape(account.currency)}</td><td>${money(balances.get(account.id) || 0, account.currency)}</td><td>${escape(account.status)}</td><td>${canManage() ? `<button type="button" class="button button-secondary" data-edit-account="${escape(account.id)}">Edit</button> <button type="button" class="button button-secondary" data-toggle-account="${escape(account.id)}" data-status="${escape(account.status)}">${account.status === "active" ? "Archive" : "Reactivate"}</button>` : ""}</td></tr>`).join("") || `<tr><td colspan="6">No business accounts are configured. Add real business accounts only; do not enter credentials.</td></tr>`;
        return `<section class="fm-panel"><h3>Financial accounts</h3><p>Recorded business balances combine opening balances and recorded account movements. They are not bank-confirmed balances.</p><div class="fm-scroll"><table class="fm-table"><thead><tr><th>Account</th><th>Type / Provider</th><th>Currency</th><th>Recorded business balance</th><th>Status</th><th>Action</th></tr></thead><tbody>${rows}</tbody></table></div>${renderAccountStatement(selectedAccount)}<h4>Reconciliations</h4><div class="fm-scroll"><table class="fm-table"><thead><tr><th>Date</th><th>Account</th><th>Recorded business balance</th><th>Confirmed business balance</th><th>Difference</th><th>Status</th></tr></thead><tbody>${(state.reconciliations || []).map(item => { const account = state.accounts.find(candidate => candidate.id === item.account_id); return `<tr><td>${escape(item.reconciliation_date)}</td><td>${escape(account?.name || "Account")}</td><td>${money(item.recorded_balance, account?.currency || "GHS")}</td><td>${money(item.confirmed_business_balance, account?.currency || "GHS")}</td><td>${money(item.difference, account?.currency || "GHS")}</td><td>${escape(item.status)}</td></tr>`; }).join("") || `<tr><td colspan="6">No reconciliations recorded.</td></tr>`}</tbody></table></div>${renderCorrectionHistory()}${canManage() ? `<details class="fm-account-actions"><summary>Manage accounts and record movements</summary><form class="fm-form" id="fm-account-form"><input type="hidden" name="id"><h4 class="wide" data-account-form-title>Add financial account</h4><label>Account name<input required maxlength="120" name="name"></label><label>Account type<select name="account_type"><option value="bank">Bank account</option><option value="mobile_money">Mobile Money</option><option value="cash">Cash</option><option value="gateway_clearing">Payment gateway / clearing</option><option value="other">Other</option></select></label><label>Currency<select name="currency"><option>GHS</option><option>EUR</option><option>USD</option><option>CNY</option></select></label><label>Provider / institution<input maxlength="120" name="provider"></label><label>Optional alias / masked identifier<input maxlength="120" name="alias"></label><label>Opening balance<input type="number" step="0.01" name="opening_balance" value="0"></label><label>Opening balance date<input required type="date" name="opening_balance_date" value="${dateString(new Date())}"></label><label class="wide">Internal notes<textarea maxlength="2000" name="notes"></textarea></label><div class="wide fm-actions"><button class="button button-primary" type="submit">Save account</button></div></form><hr><h4>Internal transfer</h4><form class="fm-form" id="fm-transfer-form"><label>From account<select required name="source_account_id"><option value="">Select</option>${options}</select></label><label>To account<select required name="destination_account_id"><option value="">Select</option>${options}</select></label><label>Amount sent<input required min="0.01" step="0.01" type="number" name="amount_sent"></label><label>Amount received<input required min="0.01" step="0.01" type="number" name="amount_received"></label><label>Date<input required type="date" name="transfer_date" value="${dateString(new Date())}"></label><label>Reference<input maxlength="200" name="reference"></label><label>Actual exchange rate if currencies differ<input min="0.000001" step="0.000001" type="number" name="exchange_rate"></label><label>Source transfer fee<input min="0" step="0.01" type="number" name="fee_amount" value="0"></label><label class="wide">Notes<textarea maxlength="4000" name="notes"></textarea></label><div class="wide fm-actions"><button class="button button-primary" type="submit">Record transfer</button></div></form><hr><h4>Owner contribution or withdrawal</h4><form class="fm-form" id="fm-owner-form"><label>Account<select required name="account_id"><option value="">Select</option>${options}</select></label><label>Movement<select name="movement"><option value="owner_contribution">Owner contribution</option><option value="owner_withdrawal">Owner withdrawal</option></select></label><label>Amount<input required min="0.01" step="0.01" type="number" name="amount"></label><label>Date<input required type="date" name="transaction_date" value="${dateString(new Date())}"></label><label>Reference<input maxlength="200" name="reference"></label><label class="wide">Notes<textarea maxlength="4000" name="notes"></textarea></label><div class="wide fm-actions"><button class="button button-primary" type="submit">Record movement</button></div></form><hr><h4>Manual reconciliation</h4><form class="fm-form" id="fm-reconciliation-form"><label>Account<select required name="account_id"><option value="">Select</option>${activeAccounts.map(account => `<option value="${escape(account.id)}">${escape(account.name)} · ${escape(account.currency)}</option>`).join("")}</select></label><label>Date<input required type="date" name="reconciliation_date" value="${dateString(new Date())}"></label><label>Confirmed business balance<input required step="0.01" type="number" name="confirmed_business_balance"></label><label class="wide">Notes<textarea maxlength="4000" name="notes" placeholder="For shared personal accounts, enter only the business-related balance."></textarea></label><div class="wide fm-actions"><button class="button button-primary" type="submit">Save reconciliation</button></div></form></details>` : ""}</section>`;
    }
    function transactionRecords() {
        const records = [];
        getVisiblePayments().forEach(item => records.push({ key: `payment:${item.finance_source || "assessment_payment"}:${item.id}`, source: item.finance_source || "assessment_payment", id: item.id, date: item.payment_date || item.verified_at || item.created_at, type: "Verified payment", client: `${item.client_name || "Client"} ${item.client_code || ""}`, description: item.purpose || item.service || "Client payment", reference: item.reference || item.transaction_reference, currency: item.currency, amount: Number(item.amount_received ?? item.amount ?? 0), status: item.verification_status || "verified", record: item }));
        getVisibleEntries().forEach(item => records.push({ key: `adjustment:${item.id}`, source: item.ledgerOnly ? item.source_type : "finance_adjustment", id: item.id, date: item.entry_date, type: item.transaction_class === "refund" ? "Refund" : item.entry_type === "income" ? "Manual income" : "Expense", client: item.counterparty || item.staff_name || labelFor(item.category, item.entry_type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES), description: item.description, reference: item.payment_reference, currency: item.currency, amount: entryTotal(item), status: item.is_voided ? "voided" : (item.transaction_class || "saved"), record: item }));
        getDirectoryMovements().forEach(item => records.push({ key: `ledger:${item.id}`, source: item.source_type, id: item.id, date: item.transaction_date, type: item.source_type === "internal_transfer" ? `Internal transfer · ${item.movement_role}` : String(item.transaction_class || item.source_type).replaceAll("_", " "), client: state.accounts.find(account => account.id === item.account_id)?.name || "Unallocated", description: item.description, reference: item.reference, currency: item.currency, amount: Number(item.amount || 0), status: item.is_voided ? "voided" : "recorded", record: item }));
        return records.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    }
    function filteredTransactionRecords() {
        const query = state.transactionSearch.trim().toLowerCase();
        return transactionRecords().filter(item => (state.transactionType === "all" || (state.transactionType === "payments" ? item.source === "assessment_payment" || item.source === "service_payment" : state.transactionType === "expenses" ? item.type === "Expense" || item.type === "Refund" : state.transactionType === "movements" ? item.source === "internal_transfer" || item.source === "owner_movement" || item.source === "gateway_payment" || item.source === "gateway_settlement" : true))
            && (!query || `${item.date} ${item.type} ${item.client} ${item.description} ${item.reference} ${item.source} ${item.id}`.toLowerCase().includes(query)));
    }
    function renderTransactionDirectory() {
        const records = filteredTransactionRecords();
        const rows = records.map(item => `<tr><td>${escape(String(item.date || "").slice(0, 10))}</td><td>${escape(item.type)}</td><td>${escape(item.client || "—")}</td><td>${escape(item.description || "—")}</td><td>${escape(item.reference || "—")}</td><td>${escape(item.currency)}</td><td>${money(item.amount, item.currency)}</td><td>${escape(item.status)} <button type="button" class="button button-secondary" data-transaction-detail="${escape(item.key)}">Details</button></td></tr>`).join("") || `<tr><td colspan="8">No transactions match these filters.</td></tr>`;
        const selected = records.find(item => item.key === state.selectedTransaction);
        const detail = selected ? `<div class="fm-modal-backdrop" data-transaction-backdrop><section class="fm-modal fm-transaction-detail" role="dialog" aria-modal="true" aria-labelledby="fm-transaction-detail-title"><div class="fm-modal-head"><h3 id="fm-transaction-detail-title">Transaction details</h3><button type="button" class="button button-secondary" data-close-transaction-detail aria-label="Close transaction details">Close</button></div><dl><dt>Date</dt><dd>${escape(selected.date || "?")}</dd><dt>Status</dt><dd>${escape(selected.status)}</dd><dt>Reference</dt><dd>${escape(selected.reference || "?")}</dd><dt>Description</dt><dd>${escape(selected.description || "?")}</dd><dt>Related client / account</dt><dd>${escape(selected.client || "?")}</dd><dt>Amount</dt><dd>${money(selected.amount, selected.currency)}</dd><dt>Currency</dt><dd>${escape(selected.currency)}</dd></dl><details><summary>Technical source details</summary><p>${escape(selected.source)} record ${escape(selected.id)}. The source record remains authoritative.</p></details>${selected.type === "Verified payment" && canVerify() && state.correctionSupport ? `<div class="fm-actions"><button type="button" class="button button-secondary" data-correct-source="${escape(selected.record.finance_source || "assessment_payment")}" data-correct-id="${escape(selected.id)}">Correct allocation / reference</button><button type="button" class="button button-secondary" data-refund-source="${escape(selected.record.finance_source || "assessment_payment")}" data-refund-id="${escape(selected.id)}">Record refund</button></div>` : ""}</section></div>` : "";
        return `<section class="fm-panel"><h3>Transaction directory</h3><p>Search saved payment, adjustment and account-movement records. Details identify the authoritative source record.</p><div class="fm-filters"><label>Search<input type="search" id="fm-transaction-search" value="${escape(state.transactionSearch)}" placeholder="Reference, client, description or source ID"></label><button type="button" class="button button-secondary" data-apply-transaction-search>Search</button><label>Transaction type<select id="fm-transaction-type"><option value="all">All types</option><option value="payments">Verified payments</option><option value="expenses">Expenses and refunds</option><option value="movements">Transfers and account movements</option></select></label></div><div class="fm-scroll"><table class="fm-table"><thead><tr><th>Date</th><th>Type</th><th>Client / account</th><th>Description</th><th>Reference</th><th>Currency</th><th>Amount</th><th>Source / details</th></tr></thead><tbody>${rows}</tbody></table></div>${detail}</section>`;
    }
    function renderReportingCoverage(reportType = state.reportType) {
        const statementAccount = state.accounts.find(item => item.id === state.selectedAccountId) || state.accounts.find(item => item.status === "active") || state.accounts[0];
        if (statementAccount) state.selectedAccountId = statementAccount.id;
        const assessmentRequests = (window.LORDBLESS_ASSESSMENT_FINANCE_REQUESTS || []).filter(item => item.verificationStatus !== "verified" && String(item.status || "").toLowerCase() !== "paid").map(item => ({ ...item, reference: item.reference || item.id, clientName: item.clientName || item.client_name, description: item.description || "Initial Assessment & 30-Minute Consultation", amount: item.amount, amountPaid: item.amount_received ?? item.amountPaid ?? 0, dueDate: item.due_date || item.dueDate || null, createdAt: item.createdAt || item.created_at, status: item.status || item.verificationStatus || "pending" }));
        const outstanding = [...state.centralRequests, ...assessmentRequests].filter(item => !["paid", "cancelled", "completed", "verified"].includes(String(item.status || item.verificationStatus || "").toLowerCase()))
            .filter(item => state.currency === "all" || item.currency === state.currency)
            .filter(item => state.division === "all" || divisionOf(item) === state.division);
        const partialCount = outstanding.filter(item => Number(item.amountPaid ?? item.amount_paid ?? 0) > 0).length;
        const overdueCount = outstanding.filter(item => item.dueDate && item.dueDate < dateString(new Date())).length;
        const noDueDateCount = outstanding.filter(item => !item.dueDate).length;
        const outstandingRows = outstanding.map(item => {
            const requested = Number(item.total ?? item.amount ?? item.total_amount ?? 0);
            const outstandingAmount = Math.max(0, requested - Number(item.amountPaid ?? item.amount_paid ?? 0));
            const dueDate = item.dueDate || item.due_date;
            const rawStatus = String(item.status || item.verificationStatus || "Requested");
            const status = Number(item.amountPaid ?? item.amount_paid ?? 0) > 0 ? "Partially paid" : ["not_verified", "pending", "awaiting_verification"].includes(rawStatus.toLowerCase()) ? "Awaiting verification" : rawStatus.replaceAll("_", " ");
            return `<tr><td>${escape(item.reference || item.id || "—")}</td><td>${escape(item.clientName || item.client_name || "Client")}</td><td>${escape(item.description || item.purpose || "Service request")}</td><td>${escape(status)}</td><td>${dueDate ? escape(dueDate) : "No due date"}</td><td>${escape(item.currency || "—")}</td><td>${money(outstandingAmount, item.currency || "GHS")}</td></tr>`;
        }).join("") || `<tr><td colspan="7">No outstanding service payment requests.</td></tr>`;
        const adjustmentRows = getVisibleEntries().map(item => `<tr><td>${escape(item.entry_date)}</td><td>${escape(item.transaction_class || item.entry_type)}</td><td>${escape(item.description)}</td><td>${escape(item.payment_reference || "—")}</td><td>${escape(item.currency)}</td><td>${money(entryTotal(item), item.currency)}</td></tr>`).join("") || `<tr><td colspan="6">No adjustments or expenditure recorded in this period.</td></tr>`;
        const expenseRows = getVisibleEntries().filter(item => item.entry_type === "expense" || item.transaction_class === "refund").map(item => `<tr><td>${escape(item.entry_date)}</td><td>${escape(item.transaction_class || item.entry_type)}</td><td>${escape(item.description)}</td><td>${escape(item.payment_reference || "—")}</td><td>${escape(item.currency)}</td><td>${money(entryTotal(item), item.currency)}</td></tr>`).join("") || `<tr><td colspan="6">No expenditure recorded in this period.</td></tr>`;
        const reconciliationRows = (state.reconciliations || []).filter(item => dateAllowed(item.reconciliation_date) && (state.currency === "all" || state.accounts.find(row => row.id === item.account_id)?.currency === state.currency)).map(item => { const account = state.accounts.find(row => row.id === item.account_id); return `<tr><td>${escape(item.reconciliation_date)}</td><td>${escape(account?.name || "Account")}</td><td>${money(item.recorded_balance, account?.currency || "GHS")}</td><td>${money(item.confirmed_business_balance, account?.currency || "GHS")}</td><td>${money(item.difference, account?.currency || "GHS")}</td><td>${escape(item.status)}</td></tr>`; }).join("") || `<tr><td colspan="6">No reconciliation records in this period.</td></tr>`;
        const accountStatement = state.accountSupport ? renderAccountStatement(statementAccount) : `<section class="fm-panel"><h3>Account statement</h3><p>Financial account statement data is unavailable.</p></section>`;
        const outstandingPanel = `<section class="fm-panel"><h3>Outstanding payments</h3><p>Current open receivables are not recognised income and are not restricted by the historical report period.</p><div class="fm-overview-attention"><article class="fm-card"><span>Open requests</span><strong>${outstanding.length}</strong></article><article class="fm-card"><span>Partially paid</span><strong>${partialCount}</strong></article><article class="fm-card"><span>Overdue</span><strong>${overdueCount}</strong></article><article class="fm-card"><span>No due date</span><strong>${noDueDateCount}</strong></article></div><div class="fm-scroll"><table class="fm-table"><thead><tr><th>Request</th><th>Client</th><th>Service</th><th>Status</th><th>Due</th><th>Currency</th><th>Outstanding balance</th></tr></thead><tbody>${outstandingRows}</tbody></table></div></section>`;
        const expenditurePanel = `<section class="fm-panel"><h3>Expenditure</h3><p>Saved expenses and refunds in their original currencies.</p><div class="fm-scroll"><table class="fm-table"><thead><tr><th>Date</th><th>Class</th><th>Description</th><th>Reference</th><th>Currency</th><th>Amount</th></tr></thead><tbody>${expenseRows}</tbody></table></div></section>`;
        const adjustmentPanel = `<section class="fm-panel"><h3>Financial adjustments</h3><p>Saved manual income, expenses, refunds and recorded classifications; source records and audit history are retained.</p><div class="fm-scroll"><table class="fm-table"><thead><tr><th>Date</th><th>Class</th><th>Description</th><th>Reference</th><th>Currency</th><th>Amount</th></tr></thead><tbody>${adjustmentRows}</tbody></table></div>${renderCorrectionHistory()}</section>`;
        const reconciliationPanel = `<section class="fm-panel"><h3>Reconciliation</h3><p>Recorded business balances compared with separately entered confirmed business balances.</p><div class="fm-scroll"><table class="fm-table"><thead><tr><th>Date</th><th>Account</th><th>Recorded</th><th>Confirmed</th><th>Difference</th><th>Status</th></tr></thead><tbody>${reconciliationRows}</tbody></table></div>${renderCorrectionHistory()}</section>`;
        if (reportType === "account_statement") return accountStatement;
        if (reportType === "outstanding") return outstandingPanel;
        if (reportType === "expenditure") return expenditurePanel;
        if (reportType === "adjustments") return adjustmentPanel;
        if (reportType === "reconciliation") return reconciliationPanel;
        return `${accountStatement}${outstandingPanel}${expenditurePanel}${reconciliationPanel}`;
    }
    function renderCorrectionHistory() {
        if (!state.correctionSupport) return "";
        const rows = state.corrections.map(item => `<tr><td>${escape(String(item.changed_at || "").slice(0, 10))}</td><td>${escape(item.source_type)} · ${escape(item.source_payment_id)}</td><td>${escape(item.before_record?.transaction_reference || "-")} → ${escape(item.after_record?.transaction_reference || "-")}</td><td>${escape(item.before_record?.financial_account_id || "Unallocated")} → ${escape(item.after_record?.financial_account_id || "Unallocated")}</td><td>${escape(item.reason)}</td></tr>`).join("") || `<tr><td colspan="5">No verified payment corrections recorded.</td></tr>`;
        return `<h4>Verified payment correction history</h4><div class="fm-scroll"><table class="fm-table"><thead><tr><th>Date</th><th>Source</th><th>Reference change</th><th>Account change</th><th>Reason</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    }
    function formHTML(type, entry = null) {
        const income = type === "income";
        const categories = (income ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).filter(([value]) => state.accountSupport || (income ? LEGACY_INCOME_CATEGORIES : LEGACY_EXPENSE_CATEGORIES).includes(value));
        const thirdPartyReceipts = (state.accountTransactions || []).filter(item => !item.is_voided && item.transaction_class === "third_party_receipt");
        const staff = !income && ["staff_remuneration", "staff_allowances"].includes(entry?.category);
        const divisions = [["", "Unclassified"], ["EDU", "Global Education"], ["CAR", "Global Careers"], ["BUS", "Business Services & China Desk"], ["TRV", "Travel & Tourism"], ["GLD", "Gold Services"], ["AUT", "LORDBLESS AUTOS"], ["DIG", "Digital Products & Resources"], ["ADM", "General Administration"]];
        const accountOptions = state.accounts.filter(account => account.status === "active").map(account => `<option value="${escape(account.id)}" ${entry?.financial_account_id === account.id ? "selected" : ""}>${escape(account.name)} · ${escape(account.currency)}</option>`).join("");
        return `<section class="fm-panel"><h3>${entry ? "Edit saved record" : income ? "Record additional income" : "Add expense"}</h3><form class="fm-form" id="fm-entry-form-element"><input type="hidden" name="id" value="${escape(entry?.id || "")}"><input type="hidden" name="entry_type" value="${income ? "income" : "expense"}"><label>Date<input required type="date" name="entry_date" value="${escape(entry?.entry_date || dateString(new Date()))}"></label><label>Category<select required name="category">${categories.map(([value, text]) => `<option value="${value}" ${entry?.category === value ? "selected" : ""}>${escape(text)}</option>`).join("")}</select></label><label class="wide">Description<input required maxlength="240" name="description" value="${escape(entry?.description || "")}" placeholder="${income ? "Source of income" : "What was this expense for?"}"></label>${state.accountSupport ? `<label>Received from / supplier<input maxlength="160" name="counterparty" value="${escape(entry?.counterparty || "")}"></label>` : ""}<label>Amount<input required min="0.01" step="0.01" type="number" name="amount" value="${escape(entry?.amount ?? "")}"></label><label>Currency<select required name="currency">${CURRENCIES.map(code => `<option ${entry?.currency === code ? "selected" : ""}>${code}</option>`).join("")}</select></label>${state.accountSupport ? `<label>Commercial division<select name="division_code">${divisions.map(([code, label]) => `<option value="${code}" ${String(entry?.division_code || "") === code ? "selected" : ""}>${escape(label)}</option>`).join("")}</select></label><label>${income ? "Receiving account" : "Paying account"}<select name="financial_account_id"><option value="">Unallocated</option>${accountOptions}</select></label><label>Funds classification<select name="transaction_class"><option value="operating" ${!entry?.transaction_class || entry?.transaction_class === "operating" ? "selected" : ""}>Business income / expense</option><option value="third_party" ${entry?.transaction_class === "third_party" ? "selected" : ""}>Funds held for a third party</option></select></label><label class="wide">Related third-party receipt<select name="related_finance_transaction_id"><option value="">Not linked</option>${thirdPartyReceipts.map(item => `<option value="${escape(item.id)}" ${entry?.related_finance_transaction_id === item.id ? "selected" : ""}>${escape(item.transaction_date)} - ${escape(item.description)} - ${money(item.amount, item.currency)}</option>`).join("")}</select></label><input type="hidden" name="source_type" value="${escape(entry?.source_type || "manual_adjustment")}">` : ""}${!income ? `<label>Payment method<select name="payment_method"><option value="">Select method</option>${["Bank Transfer","Mobile Money","Card","Cash","Other"].map(method => `<option value="${method}" ${entry?.payment_method === method ? "selected" : ""}>${method}</option>`).join("")}${entry?.payment_method && !["Bank Transfer","Mobile Money","Card","Cash","Other"].includes(entry.payment_method) ? `<option selected>${escape(entry.payment_method)}</option>` : ""}</select></label><label>Payment reference<input maxlength="120" name="payment_reference" value="${escape(entry?.payment_reference || "")}"></label>` : `<label>Income reference<input maxlength="120" name="payment_reference" value="${escape(entry?.payment_reference || "")}"></label>`}${income ? `<input type="hidden" name="additional_amount" value="0">` : `<div class="wide fm-form" data-staff-fields ${staff ? "" : "hidden"}><label>Staff name<input ${staff ? "required" : ""} maxlength="160" name="staff_name" value="${escape(entry?.staff_name || "")}"></label><label>Payment period<input ${staff ? "required" : ""} maxlength="80" name="payment_period" value="${escape(entry?.payment_period || "")}" placeholder="e.g. October 2026"></label><label>Allowances / additional payment<input min="0" step="0.01" type="number" name="additional_amount" value="${escape(entry?.additional_amount || 0)}"></label></div>`}<label class="wide">Remarks<textarea rows="3" maxlength="2000" name="remarks">${escape(entry?.remarks || "")}</textarea></label><div class="wide fm-actions"><button class="button button-primary" type="submit" ${state.busy ? "disabled" : ""}>Save record</button><button class="button button-secondary" type="button" data-cancel-form>Cancel</button></div></form></section>`;
    }
    function openForm(type, entry) {
        if (!canManage() || entry?.ledgerOnly || entry?.transaction_class === "refund") return;
        const host = state.container.querySelector("#fm-entry-form");
        const title = entry ? "Edit financial record" : type === "income" ? "Record income" : "Add expense";
        host.innerHTML = `<div class="fm-modal-backdrop" data-entry-backdrop><section class="fm-modal" role="dialog" aria-modal="true" aria-labelledby="fm-entry-title"><div class="fm-modal-head"><h3 id="fm-entry-title">${title}</h3><button type="button" class="button button-secondary" data-modal-close aria-label="Close form">Close</button></div>${formHTML(type, entry)}</section></div>`;
        const form = host.querySelector("form");
        form.addEventListener("submit", saveEntry);
        form.querySelector("[name=category]")?.addEventListener("change", event => {
            const staff = ["staff_remuneration", "staff_allowances"].includes(event.target.value);
            const fields = form.querySelector("[data-staff-fields]");
            if (!fields) return;
            fields.hidden = !staff;
            fields.querySelectorAll("input[name=staff_name], input[name=payment_period]").forEach(input => { input.required = staff; });
        });
        const syncThirdPartyFields = () => {
            const thirdParty = form.elements.transaction_class?.value === "third_party";
            const receiptLabel = form.elements.related_finance_transaction_id?.closest("label");
            if (receiptLabel) receiptLabel.hidden = !thirdParty;
        };
        form.elements.transaction_class?.addEventListener("change", syncThirdPartyFields);
        syncThirdPartyFields();
        form.querySelector("[data-cancel-form]")?.addEventListener("click", () => { host.innerHTML = ""; });
        host.querySelector("[data-modal-close]")?.addEventListener("click", () => { host.innerHTML = ""; });
        host.querySelector("[data-entry-backdrop]")?.addEventListener("click", event => { if (event.target === event.currentTarget) host.innerHTML = ""; });
    }
    async function saveEntry(event) {
        event.preventDefault();
        if (!canManage() || state.busy) return;
        const form = event.currentTarget;
        const payload = Object.fromEntries(new FormData(form).entries());
        const id = payload.id; delete payload.id;
        payload.amount = Number(payload.amount);
        payload.additional_amount = Number(payload.additional_amount || 0);
        if (state.accountSupport) {
            payload.financial_account_id = payload.financial_account_id || null;
            payload.related_finance_transaction_id = payload.related_finance_transaction_id || null;
            payload.division_code = payload.division_code || null;
            payload.counterparty = payload.counterparty || "";
            payload.third_party_funds = payload.transaction_class === "third_party";
        }
        if (!state.accountSupport) {
            delete payload.division_code;
            delete payload.financial_account_id;
            delete payload.transaction_class;
        }
        if (!payload.entry_type || !payload.category || !payload.description || !Number.isFinite(payload.amount) || payload.amount <= 0) return;
        state.busy = true;
        state.error = "";
        state.success = "";
        const button = form.querySelector("[type=submit]");
        if (button) { button.disabled = true; button.textContent = "Saving…"; }
        try {
            const query = lordblessSupabase.from("finance_adjustments");
            const result = id
                ? await query.update(payload).eq("id", id)
                : await query.insert(payload);
            if (result.error) throw result.error;
            state.busy = false;
            state.success = id ? "Financial record updated." : "Financial record saved.";
            await loadRecords();
        } catch (error) {
            state.busy = false;
            state.error = `The financial record was not saved: ${error?.message || "Connection error"}`;
            draw();
            openForm(payload.entry_type, { ...payload, id });
        } finally {
            state.busy = false;
        }
    }
    function exportCSV() {
        const lines = [["Date", "Type", "Client or category", "Description", "Reference", "Currency", "Amount", "Verification"]];
        if (state.view === "transactions") {
            filteredTransactionRecords().forEach(item => lines.push([item.date, item.type, item.client, item.description, item.reference || "", item.currency, item.amount, `${item.source}:${item.id} · ${item.status}`]));
        } else if (state.view === "reports" && state.reportType === "account_statement") {
            exportAccountStatement();
            return;
        } else if (state.view === "reports" && state.reportType === "performance") {
            lines[0] = ["Currency", "Income", "Expenditure", "Staff remuneration", "Operating expenses", "Net operating cash flow"];
            (state.currency === "all" ? CURRENCIES : [state.currency]).forEach(currency => {
                const value = totals(currency);
                lines.push([currency, value.income, value.expenditure, value.remuneration, value.operating, value.balance]);
            });
        } else if (state.view === "reports" && state.reportType === "outstanding") {
            lines[0] = ["Request", "Client", "Service", "Status", "Due date", "Currency", "Amount requested", "Amount paid", "Outstanding"];
            const requests = [...state.centralRequests, ...(window.LORDBLESS_ASSESSMENT_FINANCE_REQUESTS || []).map(item => ({ ...item, amountPaid: item.amount_received ?? item.amountPaid ?? 0, dueDate: item.due_date || item.dueDate }))].filter(item => !["paid", "cancelled", "completed", "verified"].includes(String(item.status || item.verificationStatus || "").toLowerCase()))
                .filter(item => state.currency === "all" || item.currency === state.currency)
                .filter(item => state.division === "all" || divisionOf(item) === state.division);
            requests.forEach(item => {
                const requested = Number(item.total ?? item.amount ?? item.total_amount ?? 0);
                const paid = Number(item.amountPaid ?? item.amount_paid ?? 0);
                lines.push([item.reference || item.id || "", item.clientName || item.client_name || "Client", item.description || item.purpose || "Service request", item.status || item.verificationStatus || "requested", item.dueDate || "No due date", item.currency || "", requested, paid, Math.max(0, requested - paid)]);
            });
        } else if (state.view === "reports" && state.reportType === "reconciliation") {
            lines[0] = ["Date", "Account", "Recorded balance", "Confirmed balance", "Difference", "Currency", "Status", "Notes"];
            (state.reconciliations || []).filter(item => dateAllowed(item.reconciliation_date) && (state.currency === "all" || state.accounts.find(account => account.id === item.account_id)?.currency === state.currency)).forEach(item => {
                const account = state.accounts.find(row => row.id === item.account_id);
                lines.push([item.reconciliation_date, account?.name || "Account", item.recorded_balance, item.confirmed_business_balance, item.difference, account?.currency || "", item.status, item.notes || ""]);
            });
        } else if (state.view === "reports" && state.reportType === "expenditure") {
            lines[0] = ["Date", "Class", "Category", "Description", "Reference", "Currency", "Amount", "Status"];
            getVisibleEntries().filter(item => item.entry_type === "expense" || item.transaction_class === "refund").forEach(item => lines.push([item.entry_date, item.transaction_class || item.entry_type, labelFor(item.category, item.entry_type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES), item.description, item.payment_reference || "", item.currency, entryTotal(item), item.is_voided ? "Voided" : "Saved"]));
        } else if (state.view === "reports" && state.reportType === "adjustments") {
            lines[0] = ["Date", "Class", "Category", "Description", "Reference", "Currency", "Amount", "Status"];
            getVisibleEntries().forEach(item => lines.push([item.entry_date, item.transaction_class || item.entry_type, labelFor(item.category, item.entry_type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES), item.description, item.payment_reference || "", item.currency, entryTotal(item), item.is_voided ? "Voided" : "Saved"]));
        } else if (state.view === "reports" && state.reportType === "cash_flow") {
            lines[0] = ["Month", "Currency", "Income", "Expenditure", "Net cash flow"];
            const months = new Map();
            const add = (date, currency, direction, amount) => {
                const month = String(date || "").slice(0, 7);
                if (!/^\d{4}-\d{2}$/.test(month) || (state.currency !== "all" && currency !== state.currency)) return;
                const key = `${month}|${currency}`; const row = months.get(key) || { month, currency, income: 0, expenditure: 0 };
                row[direction] += Number(amount) || 0; months.set(key, row);
            };
            getVisiblePayments().forEach(item => add(item.payment_date || item.verified_at || item.created_at, item.currency, "income", item.amount_received ?? item.amount ?? 0));
            getVisibleEntries().forEach(item => {
                if (["third_party", "owner_contribution", "owner_withdrawal", "correction"].includes(item.transaction_class)) return;
                add(item.entry_date, item.currency, item.transaction_class === "refund" || item.entry_type === "expense" ? "expenditure" : "income", entryTotal(item));
            });
            [...months.values()].sort((a, b) => a.month.localeCompare(b.month) || a.currency.localeCompare(b.currency)).forEach(item => lines.push([item.month, item.currency, item.income, item.expenditure, item.income - item.expenditure]));
        } else if (state.view === "reports" && state.reportType === "division") {
            lines[0] = ["Division", "Currency", "Income", "Expenditure", "Net cash flow"];
            const groups = new Map();
            const add = (division, currency, direction, amount) => {
                if (state.currency !== "all" && currency !== state.currency) return;
                const key = `${division}|${currency}`; const row = groups.get(key) || { division, currency, income: 0, expenditure: 0 };
                row[direction] += Number(amount) || 0; groups.set(key, row);
            };
            getVisiblePayments().forEach(item => add(divisionOf(item), item.currency, "income", item.amount_received ?? item.amount ?? 0));
            getVisibleEntries().forEach(item => {
                if (["third_party", "owner_contribution", "owner_withdrawal", "correction"].includes(item.transaction_class)) return;
                add(divisionOf(item), item.currency, item.transaction_class === "refund" || item.entry_type === "expense" ? "expenditure" : "income", entryTotal(item));
            });
            [...groups.values()].sort((a, b) => a.division.localeCompare(b.division) || a.currency.localeCompare(b.currency)).forEach(item => lines.push([item.division, item.currency, item.income, item.expenditure, item.income - item.expenditure]));
        } else {
            getVisiblePayments().forEach(payment => lines.push([payment.payment_date || payment.verified_at || "", "Verified client payment", `${payment.client_name || "Client"} ${payment.client_code || ""}`, payment.purpose || "Client service", payment.reference || "", payment.currency, Number(payment.amount_received ?? payment.amount), "Verified"]));
            getVisibleEntries().forEach(entry => lines.push([entry.entry_date, entry.transaction_class === "refund" ? "Refund" : entry.transaction_class === "third_party" ? "Third-party funds" : entry.transaction_class === "owner_contribution" ? "Owner contribution" : entry.transaction_class === "owner_withdrawal" ? "Owner withdrawal" : entry.transaction_class === "correction" ? "Correction" : entry.entry_type === "income" ? "Manual income" : "Expense", labelFor(entry.category, entry.entry_type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES), entry.description, entry.payment_reference || "", entry.currency, entryTotal(entry), "Saved"]));
            getDirectoryMovements().forEach(item => lines.push([item.transaction_date, item.source_type === "internal_transfer" ? `Internal transfer / ${item.movement_role}` : item.transaction_class, state.accounts.find(account => account.id === item.account_id)?.name || "Unallocated", item.description, item.reference || "", item.currency, Number(item.amount), item.is_voided ? "Voided" : "Ledger movement"]));
        }
        const csv = lines.map(row => row.map(value => `"${String(value ?? "").replaceAll('"', '""')}"`).join(",")).join("\r\n");
        const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
        const link = document.createElement("a"); link.href = url; link.download = `lordbless-${state.view === "reports" ? state.reportType : state.view}-${state.from || "all"}-${state.to || "current"}.csv`; link.click(); URL.revokeObjectURL(url);
    }
    function exportAccountStatement() {
        const account = state.accounts.find(item => item.id === state.selectedAccountId);
        if (!account) return;
        const from = state.statementFrom || account.opening_balance_date || state.from;
        const to = state.statementTo || dateString(new Date());
        let balance = Number(account.opening_balance || 0);
        const openingDate = String(account.opening_balance_date || "0001-01-01").slice(0, 10);
        if (from >= openingDate) (state.accountTransactions || []).filter(item => item.account_id === account.id && !item.is_voided && item.transaction_date >= openingDate && item.transaction_date < from).forEach(item => { balance += (item.flow === "inflow" ? 1 : -1) * Number(item.amount || 0); });
        const lines = [["Date", "Description", "Reference", "Inflow", "Outflow", "Running balance", "Status", "Source type", "Source ID"]];
        (state.accountTransactions || []).filter(item => item.account_id === account.id && item.transaction_date >= from && item.transaction_date <= to).sort((a, b) => String(a.transaction_date).localeCompare(String(b.transaction_date)) || String(a.created_at || "").localeCompare(String(b.created_at || ""))).forEach(item => {
            const amount = Number(item.amount || 0);
            const beforeOpening = Boolean(account.opening_balance_date && item.transaction_date < openingDate);
            if (!item.is_voided && !beforeOpening) balance += (item.flow === "inflow" ? 1 : -1) * amount;
            lines.push([item.transaction_date, item.description, item.reference, item.flow === "inflow" && !item.is_voided && !beforeOpening ? amount : "", item.flow === "outflow" && !item.is_voided && !beforeOpening ? amount : "", item.is_voided || beforeOpening ? "" : balance, item.is_voided ? `Voided: ${item.void_reason || "no balance impact"}` : beforeOpening ? "Before configured opening date; excluded from balance" : "Recorded", item.source_type, item.source_id]);
        });
        const csv = lines.map(row => row.map(value => `"${String(value ?? "").replaceAll('"', '""')}"`).join(",")).join("\r\n");
        const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
        const link = document.createElement("a"); link.href = url; link.download = `lordbless-account-statement-${account.currency}-${from}-${to}.csv`; link.click(); URL.revokeObjectURL(url);
    }
    function bindEvents() {
        state.container.querySelector("[data-refresh]")?.addEventListener("click", () => void loadRecords());
        state.container.querySelector("[data-add-entry='income']")?.addEventListener("click", () => openForm("income"));
        state.container.querySelector("[data-add-entry='expense']")?.addEventListener("click", () => openForm("expense"));
        state.container.querySelectorAll("[data-edit-entry]").forEach(button => button.addEventListener("click", () => {
            const entry = state.entries.find(item => String(item.id) === button.dataset.editEntry);
            if (entry) openForm(entry.entry_type, entry);
        }));
        state.container.querySelector("[data-export='csv']")?.addEventListener("click", exportCSV);
        state.container.querySelector("[data-export='print']")?.addEventListener("click", () => window.print());
        state.container.querySelectorAll("[data-finance-payment-subview='verification']").forEach(button => button.addEventListener("click", () => {
            if (typeof window.renderFinanceView === "function") window.renderFinanceView("verification");
        }));
        state.container.querySelectorAll("[data-refund-source]").forEach(button => button.addEventListener("click", () => openRefundForm(button)));
        state.container.querySelectorAll("[data-correct-source]").forEach(button => button.addEventListener("click", () => openPaymentCorrectionForm(button)));
        state.container.querySelector("#fm-refund-form")?.addEventListener("submit", saveRefund);
        state.container.querySelector("[data-cancel-refund]")?.addEventListener("click", () => { const host = state.container.querySelector("#fm-entry-form"); if (host) host.innerHTML = ""; });
        state.container.querySelector("#fm-period")?.addEventListener("change", event => {
            if (event.target.value !== "custom") applyPeriod(event.target.value);
            else state.period = "custom";
            draw();
        });
        state.container.querySelector("#fm-from")?.addEventListener("change", event => { state.period = "custom"; state.from = event.target.value; draw(); });
        state.container.querySelector("#fm-to")?.addEventListener("change", event => { state.period = "custom"; state.to = event.target.value; draw(); });
        state.container.querySelector("#fm-currency")?.addEventListener("change", event => { state.currency = event.target.value; draw(); });
        state.container.querySelector("#fm-division")?.addEventListener("change", event => { state.division = event.target.value; draw(); });
        state.container.querySelector("#fm-report-type")?.addEventListener("change", event => { state.reportType = event.target.value; draw(); });
        state.container.querySelector("[data-finance-view='transactions']")?.addEventListener("click", () => { if (typeof window.renderFinanceView === "function") window.renderFinanceView("transactions"); });
        state.container.querySelector("[data-apply-transaction-search]")?.addEventListener("click", () => { state.transactionSearch = state.container.querySelector("#fm-transaction-search")?.value || ""; draw(); });
        state.container.querySelector("#fm-transaction-search")?.addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); state.transactionSearch = event.currentTarget.value; draw(); } });
        state.container.querySelector("#fm-transaction-type")?.addEventListener("change", event => { state.transactionType = event.target.value; draw(); });
        state.container.querySelectorAll("[data-transaction-detail]").forEach(button => button.addEventListener("click", () => { state.selectedTransaction = button.dataset.transactionDetail; draw(); }));
        state.container.querySelector("[data-close-transaction-detail]")?.addEventListener("click", () => { state.selectedTransaction = ""; draw(); });
        state.container.querySelector("[data-transaction-backdrop]")?.addEventListener("click", event => { if (event.target === event.currentTarget) { state.selectedTransaction = ""; draw(); } });
        state.container.querySelector("#fm-statement-account")?.addEventListener("change", event => { state.selectedAccountId = event.target.value; draw(); });
        state.container.querySelector("#fm-statement-from")?.addEventListener("change", event => { state.statementFrom = event.target.value; draw(); });
        state.container.querySelector("#fm-statement-to")?.addEventListener("change", event => { state.statementTo = event.target.value; draw(); });
        state.container.querySelector("[data-export-statement]")?.addEventListener("click", exportAccountStatement);
        state.container.querySelector("#fm-account-form")?.addEventListener("submit", saveAccount);
        state.container.querySelectorAll("[data-edit-account]").forEach(button => button.addEventListener("click", () => editAccount(button)));
        state.container.querySelectorAll("[data-toggle-account]").forEach(button => button.addEventListener("click", () => toggleAccount(button)));
        state.container.querySelector("#fm-transfer-form")?.addEventListener("submit", saveTransfer);
        const transferForm = state.container.querySelector("#fm-transfer-form");
        if (transferForm) {
            ["source_account_id", "destination_account_id", "amount_sent"].forEach(name => transferForm.elements[name]?.addEventListener("input", () => syncTransferFields(transferForm)));
            ["source_account_id", "destination_account_id"].forEach(name => transferForm.elements[name]?.addEventListener("change", () => syncTransferFields(transferForm)));
            syncTransferFields(transferForm);
        }
        state.container.querySelector("#fm-owner-form")?.addEventListener("submit", saveOwnerMovement);
        state.container.querySelector("#fm-reconciliation-form")?.addEventListener("submit", saveReconciliation);
    }
    function formValues(form) { return Object.fromEntries(new FormData(form).entries()); }
    function syncTransferFields(form) {
        const source = state.accounts.find(account => account.id === form.elements.source_account_id?.value);
        const destination = state.accounts.find(account => account.id === form.elements.destination_account_id?.value);
        const sameCurrency = Boolean(source && destination && source.currency === destination.currency);
        const received = form.elements.amount_received;
        const rate = form.elements.exchange_rate;
        if (received) {
            received.readOnly = sameCurrency;
            if (sameCurrency && form.elements.amount_sent) received.value = form.elements.amount_sent.value;
            received.closest("label")?.setAttribute("data-auto-value", sameCurrency ? "true" : "false");
        }
        if (rate) {
            rate.closest("label")?.toggleAttribute("hidden", sameCurrency);
            if (sameCurrency) rate.value = "";
            else rate.required = Boolean(source && destination);
        }
    }
    function openPaymentCorrectionForm(button) {
        if (!canVerify() || !state.correctionSupport) return;
        const sourceType = button.dataset.correctSource;
        const sourceId = button.dataset.correctId;
        const payment = [...state.payments, ...state.centralPayments].find(item => String(item.id) === sourceId && (item.finance_source || "assessment_payment") === sourceType);
        if (!payment) return;
        const key = `${sourceType}:${sourceId}`;
        if (!state.correctionKeys.has(key)) state.correctionKeys.set(key, crypto.randomUUID());
        const accounts = state.accounts.filter(account => account.status === "active" && account.currency === payment.currency);
        if (!accounts.length) { state.error = `No active ${payment.currency} account is available for this correction.`; draw(); return; }
        const host = state.container.querySelector("#fm-entry-form");
        host.innerHTML = `<section class="fm-panel"><h3>Correct verified payment allocation or reference</h3><p>This records the correction with its previous values. The amount and issued receipt are not changed.</p><form class="fm-form" id="fm-payment-correction-form"><input type="hidden" name="source_type" value="${escape(sourceType)}"><input type="hidden" name="source_payment_id" value="${escape(sourceId)}"><input type="hidden" name="idempotency_key" value="${escape(state.correctionKeys.get(key))}"><label>Correct receiving account<select required name="financial_account_id"><option value="">Select account</option>${accounts.map(account => `<option value="${escape(account.id)}" ${payment.financial_account_id === account.id ? "selected" : ""}>${escape(account.name)} · ${escape(account.currency)}</option>`).join("")}</select></label><label>Correct transaction reference<input required maxlength="200" name="transaction_reference" value="${escape(payment.transaction_reference || payment.transactionReference || "")}"></label><label class="wide">Reason for correction<textarea required maxlength="1000" name="reason"></textarea></label><div class="wide fm-actions"><button class="button button-primary" type="submit">Save correction</button><button class="button button-secondary" type="button" data-cancel-correction>Cancel</button></div></form></section>`;
        host.scrollIntoView({ behavior: "smooth", block: "start" });
        host.querySelector("form").addEventListener("submit", savePaymentCorrection);
        host.querySelector("[data-cancel-correction]").addEventListener("click", () => { host.innerHTML = ""; });
    }
    async function savePaymentCorrection(event) {
        event.preventDefault();
        if (!canVerify() || !state.correctionSupport || state.busy) return;
        const form = event.currentTarget;
        const values = formValues(form);
        state.busy = true;
        const submit = form.querySelector('[type="submit"]');
        if (submit) submit.disabled = true;
        try {
            const { error } = await lordblessSupabase.rpc("correct_verified_payment_allocation", {
                p_source_type: values.source_type,
                p_source_payment_id: values.source_payment_id,
                p_financial_account_id: values.financial_account_id,
                p_transaction_reference: values.transaction_reference,
                p_idempotency_key: values.idempotency_key,
                p_reason: values.reason
            });
            if (error) throw error;
            state.correctionKeys.delete(`${values.source_type}:${values.source_payment_id}`);
            state.success = "Verified payment allocation/reference correction saved. The original receipt and payment amount remain unchanged.";
            await loadRecords();
        } catch (error) {
            state.error = `Payment correction was not saved: ${error?.message || "Connection error"}`;
            draw();
        } finally { state.busy = false; }
    }
    function openRefundForm(button) {
        if (!canVerify() || !state.accountSupport) return;
        const sourceType = button.dataset.refundSource;
        const sourceId = button.dataset.refundId;
        const payment = [...state.payments, ...state.centralPayments].find(item => String(item.id) === sourceId && (item.finance_source || "assessment_payment") === sourceType);
        if (!payment) return;
        const currency = payment.currency;
        const accounts = state.accounts.filter(account => account.status === "active" && account.currency === currency);
        if (!accounts.length) { state.error = `No active ${currency} financial account is available for recording this refund.`; draw(); return; }
        const key = `${sourceType}:${sourceId}`;
        if (!state.refundKeys.has(key)) state.refundKeys.set(key, crypto.randomUUID());
        const date = dateString(new Date());
        const host = state.container.querySelector("#fm-entry-form");
        host.innerHTML = `<section class="fm-panel"><h3>Record verified payment refund</h3><p>This records an actual refund outflow against the original payment. It does not change the original payment, request status, client access or receipt.</p><form class="fm-form" id="fm-refund-form"><input type="hidden" name="source_type" value="${escape(sourceType)}"><input type="hidden" name="source_id" value="${escape(sourceId)}"><input type="hidden" name="idempotency_key" value="${escape(state.refundKeys.get(key))}"><label>Refund account<select required name="financial_account_id"><option value="">Select account</option>${accounts.map(account => `<option value="${escape(account.id)}">${escape(account.name)} · ${escape(account.currency)}</option>`).join("")}</select></label><label>Amount to refund (${escape(currency)})<input required type="number" min="0.01" max="${Number(payment.amount_received ?? payment.amount)}" step="0.01" name="amount"></label><label>Refund date<input required type="date" max="${date}" value="${date}" name="refund_date"></label><label>Payment method<select required name="payment_method"><option>Bank Transfer</option><option>Mobile Money</option><option>Card</option><option>Cash</option><option>Other</option></select></label><label>External refund reference<input required maxlength="200" name="external_reference"></label><label class="wide">Refund reason<textarea required maxlength="1000" name="reason"></textarea></label><label class="wide">Internal notes<textarea maxlength="1000" name="notes"></textarea></label><div class="wide fm-actions"><button class="button button-primary" type="submit">Save refund</button><button class="button button-secondary" type="button" data-cancel-refund>Cancel</button></div></form></section>`;
        host.scrollIntoView({ behavior: "smooth", block: "start" });
        host.querySelector("form").addEventListener("submit", saveRefund);
        host.querySelector("[data-cancel-refund]").addEventListener("click", () => { host.innerHTML = ""; });
    }
    async function saveRefund(event) {
        event.preventDefault();
        if (!canVerify() || state.busy) return;
        const form = event.currentTarget;
        const values = formValues(form);
        state.busy = true;
        state.error = "";
        try {
            const { error } = await lordblessSupabase.rpc("record_finance_refund", {
                p_source_type: values.source_type,
                p_source_id: values.source_id,
                p_financial_account_id: values.financial_account_id,
                p_amount: Number(values.amount),
                p_refund_date: values.refund_date,
                p_payment_method: values.payment_method,
                p_external_reference: values.external_reference,
                p_reason: values.reason,
                p_notes: values.notes || "",
                p_idempotency_key: values.idempotency_key
            });
            if (error) throw error;
            state.refundKeys.delete(`${values.source_type}:${values.source_id}`);
            state.success = "Refund recorded and linked to the verified payment. The original receipt remains preserved.";
            await loadRecords();
        } catch (error) {
            state.error = `Refund was not recorded: ${error?.message || "Connection error"}`;
            draw();
            const retry = [...state.container.querySelectorAll("[data-refund-source]")].find(button => button.dataset.refundSource === values.source_type && button.dataset.refundId === values.source_id);
            if (retry) {
                openRefundForm(retry);
                const retryForm = state.container.querySelector("#fm-refund-form");
                ["financial_account_id", "amount", "refund_date", "payment_method", "external_reference", "reason", "notes"].forEach(name => { if (retryForm.elements[name]) retryForm.elements[name].value = values[name] || ""; });
            }
        } finally { state.busy = false; }
    }
    function editAccount(button) {
        const account = state.accounts.find(item => item.id === button.dataset.editAccount);
        const form = state.container.querySelector("#fm-account-form");
        if (!account || !form || !canManage()) return;
        const actions = state.container.querySelector(".fm-account-actions");
        if (actions) actions.open = true;
        form.elements.id.value = account.id;
        ["name", "account_type", "currency", "provider", "alias", "opening_balance", "opening_balance_date", "notes"].forEach(key => { if (form.elements[key]) form.elements[key].value = account[key] ?? ""; });
        form.querySelector("[data-account-form-title]").textContent = "Edit financial account";
        form.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    async function saveAccount(event) {
        event.preventDefault();
        if (!canManage() || state.busy) return;
        state.busy = true;
        try {
            const values = formValues(event.currentTarget);
            values.opening_balance = Number(values.opening_balance || 0);
            const accountId = values.id; delete values.id;
            const result = accountId
                ? await lordblessSupabase.from("finance_accounts").update(values).eq("id", accountId)
                : await lordblessSupabase.from("finance_accounts").insert(values);
            if (result.error) throw result.error;
            state.success = accountId ? "Financial account updated." : "Financial account saved.";
            await loadRecords();
        } catch (error) {
            state.error = `Financial account was not saved: ${error?.message || "Connection error"}`;
            state.busy = false;
            draw();
        } finally { state.busy = false; }
    }
    async function toggleAccount(button) {
        if (!canManage() || state.busy) return;
        state.busy = true;
        try {
            const nextStatus = button.dataset.status === "active" ? "archived" : "active";
            const { error } = await lordblessSupabase.from("finance_accounts")
                .update({ status: nextStatus }).eq("id", button.dataset.toggleAccount);
            if (error) throw error;
            state.success = nextStatus === "archived" ? "Financial account archived." : "Financial account reactivated.";
            await loadRecords();
        } catch (error) {
            state.error = `Financial account status was not updated: ${error?.message || "Connection error"}`;
            draw();
        } finally { state.busy = false; }
    }
    async function runFinanceRpc(name, args, success, operationStorageKey = "") {
        if (!canManage() || state.busy) return;
        state.busy = true;
        state.error = "";
        try {
            const { error } = await lordblessSupabase.rpc(name, args);
            if (error) throw error;
            if (operationStorageKey) {
                state.operationKeys.delete(operationStorageKey);
                try { sessionStorage.removeItem(operationStorageKey); } catch (error) { /* Ignore unavailable session storage. */ }
            }
            state.success = success;
            await loadRecords();
        } catch (error) {
            state.error = `${success} failed: ${error?.message || "Connection error"}`;
            draw();
        } finally { state.busy = false; }
    }
    function saveTransfer(event) {
        event.preventDefault();
        const values = formValues(event.currentTarget);
        const source = state.accounts.find(account => account.id === values.source_account_id);
        const destination = state.accounts.find(account => account.id === values.destination_account_id);
        if (!source || !destination) { state.error = "Choose two active financial accounts."; draw(); return; }
        if (source.id === destination.id) { state.error = "Choose different source and destination accounts."; draw(); return; }
        const amountSent = Number(values.amount_sent);
        const amountReceived = Number(values.amount_received);
        const exchangeRate = values.exchange_rate ? Number(values.exchange_rate) : null;
        if (source.currency === destination.currency && (amountSent !== amountReceived || exchangeRate !== null)) {
            state.error = "Same-currency transfers must use equal sent and received amounts and no exchange rate.";
            draw(); return;
        }
        if (source.currency !== destination.currency && (!exchangeRate || exchangeRate <= 0 || !amountReceived || amountReceived <= 0)) { state.error = "For a cross-currency transfer, enter the received amount and actual exchange rate."; draw(); return; }
        const payload = {
            p_source_account_id: source.id, p_destination_account_id: destination.id,
            p_amount_sent: amountSent, p_amount_received: amountReceived,
            p_transfer_date: values.transfer_date, p_reference: values.reference || "",
            p_exchange_rate: exchangeRate, p_fee_amount: Number(values.fee_amount || 0),
            p_fee_currency: source.currency, p_notes: values.notes || ""
        };
        const operation = financeOperationKey("transfer", payload);
        payload.p_idempotency_key = operation.key;
        void runFinanceRpc("record_finance_internal_transfer", payload, "Internal transfer recorded", operation.storageKey);
    }
    function saveOwnerMovement(event) {
        event.preventDefault();
        const values = formValues(event.currentTarget);
        const payload = {
            p_account_id: values.account_id, p_movement: values.movement,
            p_amount: Number(values.amount), p_transaction_date: values.transaction_date,
            p_reference: values.reference || "", p_notes: values.notes || ""
        };
        const operation = financeOperationKey("owner-movement", payload);
        payload.p_idempotency_key = operation.key;
        void runFinanceRpc("record_finance_owner_movement", payload, "Owner movement recorded", operation.storageKey);
    }
    function saveReconciliation(event) {
        event.preventDefault();
        const values = formValues(event.currentTarget);
        void runFinanceRpc("record_finance_reconciliation", {
            p_account_id: values.account_id, p_reconciliation_date: values.reconciliation_date,
            p_confirmed_business_balance: Number(values.confirmed_business_balance), p_notes: values.notes || ""
        }, "Reconciliation recorded");
    }
    async function render(container, view = "reports") {
        state.container = container;
        state.view = ["overview", "accounts", "transactions", "reports"].includes(view) ? view : "reports";
        state.success = "";
        if (!state.from) applyPeriod("month");
        if (!canRead()) { draw(); return; }
        container.innerHTML = `<div class="empty-state">Loading saved financial records…</div>`;
        await loadRecords();
    }
    window.LORDBLESS_FINANCIAL_MANAGEMENT = { render, refresh: loadRecords };
})();
