/* Central Finance Payment Catalogue. Writes remain protected by Finance RLS. */
(function () {
    "use strict";

    const DIVISIONS = [
        ["EDU", "Global Education"], ["CAR", "Global Careers"],
        ["BUS", "Business Services & China Desk"], ["TRV", "Travel & Tourism"],
        ["GLD", "Gold Services"], ["AUT", "LORDBLESS AUTOS"],
        ["DIG", "Digital Products & Resources"], ["ADM", "General Administration"]
    ];
    const CURRENCIES = ["GHS", "EUR", "USD", "CNY"];
    let host = null;
    let services = [];
    let divisions = [];
    let prices = [];
    let message = "";
    let failure = "";
    let searchQuery = "";
    let divisionFilter = "all";

    function ensureStyles() {
        if (document.getElementById("lbc-payment-catalogue-styles")) return;
        const style = document.createElement("style");
        style.id = "lbc-payment-catalogue-styles";
        style.textContent = `.lbc-payment-catalogue{display:grid;gap:14px;min-width:0;color:#262A28}.lbc-payment-catalogue h2,.lbc-payment-catalogue h3{color:#004D3C}.lbc-payment-catalogue .fm-toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.lbc-payment-catalogue .fm-toolbar>div:first-child{min-width:0;flex:1}.lbc-payment-catalogue .fm-actions{display:flex;gap:8px;flex-wrap:wrap}.fm-catalogue-divisions{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px}.fm-catalogue-divisions label{display:flex!important;align-items:center;gap:7px}.fm-catalogue-divisions input{width:auto!important;min-height:auto!important}.fm-catalogue-form fieldset{border:1px solid #e7e1d7;border-radius:8px;padding:12px}.fm-catalogue-prices summary{cursor:pointer;font-weight:700;color:#006B54;padding:10px 0}@media(max-width:600px){.lbc-payment-catalogue .fm-toolbar{align-items:stretch}.lbc-payment-catalogue .fm-actions button{flex:1 1 100%}}`;
        document.head.appendChild(style);
    }

    function esc(value) {
        return String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[char]);
    }
    function canRead() { return typeof hasPermission === "function" && hasPermission(getCurrentUser(), "finance.read"); }
    function canManage() { return typeof hasPermission === "function" && (hasPermission(getCurrentUser(), "finance.requests") || hasPermission(getCurrentUser(), "admin.all")); }
    async function load() {
        const [serviceResult, divisionResult, priceResult] = await Promise.all([
            lordblessSupabase.from("finance_payment_catalogue").select("service_code,label,category,status,updated_at").order("label"),
            lordblessSupabase.from("finance_payment_catalogue_divisions").select("service_code,division_code,is_active"),
            lordblessSupabase.from("finance_payment_catalogue_prices").select("id,service_code,currency,amount,effective_from,effective_to").order("effective_from", { ascending: false })
        ]);
        if (serviceResult.error) throw serviceResult.error;
        if (divisionResult.error) throw divisionResult.error;
        if (priceResult.error) throw priceResult.error;
        services = serviceResult.data || [];
        divisions = divisionResult.data || [];
        prices = priceResult.data || [];
    }
    function render() {
        if (!host) return;
        ensureStyles();
        if (!canRead()) { host.innerHTML = `<p role="alert">Finance permission is required to view the payment catalogue.</p>`; return; }
        const rows = services.filter(service => {
            const assignedCodes = divisions.filter(item => item.service_code === service.service_code && item.is_active).map(item => item.division_code);
            const haystack = `${service.label} ${service.service_code} ${service.category || ""}`.toLowerCase();
            return (!searchQuery || haystack.includes(searchQuery)) && (divisionFilter === "all" || assignedCodes.includes(divisionFilter));
        }).map(service => {
            const assigned = divisions.filter(item => item.service_code === service.service_code && item.is_active).map(item => DIVISIONS.find(row => row[0] === item.division_code)?.[1] || item.division_code).join(", ") || "No divisions";
            const currentPrices = prices.filter(item => item.service_code === service.service_code && !item.effective_to);
            return `<tr><td><strong>${esc(service.label)}</strong><br><small>${esc(service.service_code)} · ${esc(service.category || "Uncategorised")}</small></td><td>${esc(assigned)}</td><td>${currentPrices.map(item => `${esc(item.currency)} ${Number(item.amount).toFixed(2)} from ${esc(item.effective_from)}`).join("<br>") || "No price configured"}</td><td><span class="fm-catalogue-status">${esc(service.status)}</span></td><td>${canManage() ? `<button type="button" class="button button-secondary" data-catalogue-edit="${esc(service.service_code)}">Edit</button> <button type="button" class="button button-secondary" data-catalogue-archive="${esc(service.service_code)}" data-status="${esc(service.status)}">${service.status === "active" ? "Archive" : "Restore"}</button>` : "View"}</td></tr>`;
        }).join("") || `<tr><td colspan="5">No catalogue services are configured.</td></tr>`;
        const versions = prices.map(price => `<tr><td>${esc(services.find(item => item.service_code === price.service_code)?.label || price.service_code)}</td><td>${esc(price.currency)} ${Number(price.amount).toFixed(2)}</td><td>${esc(price.effective_from)}</td><td>${esc(price.effective_to || "Current")}</td></tr>`).join("") || `<tr><td colspan="4">No prices have been authorised.</td></tr>`;
        host.innerHTML = `<section class="fm-panel lbc-payment-catalogue"><header class="fm-toolbar"><div><h2>Payment Catalogue</h2><p>Stable service codes, division availability and versioned authorised prices. No prices are prefilled.</p></div><div class="fm-actions"><button type="button" class="button button-secondary" data-catalogue-back>Back to Payments</button>${canManage() ? `<button type="button" class="button button-primary" data-catalogue-new>Add service</button>` : ""}</div></header>${failure ? `<p role="alert" class="fm-status">${esc(failure)}</p>` : message ? `<p role="status" class="fm-status is-success">${esc(message)}</p>` : ""}<div class="fm-filters"><label>Search services<input type="search" data-catalogue-search value="${esc(searchQuery)}" placeholder="Name, code or category"></label><label>Division<select data-catalogue-division><option value="all">All divisions</option>${DIVISIONS.map(([code,label]) => `<option value="${code}" ${divisionFilter === code ? "selected" : ""}>${esc(label)}</option>`).join("")}</select></label></div><div class="fm-scroll"><table class="fm-table"><thead><tr><th>Service</th><th>Divisions</th><th>Current prices</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div><details class="fm-catalogue-prices"><summary>Price history</summary><div class="fm-scroll"><table class="fm-table"><thead><tr><th>Service</th><th>Price</th><th>Effective from</th><th>Effective to</th></tr></thead><tbody>${versions}</tbody></table></div></details><div data-catalogue-form></div></section>`;
        host.querySelector("[data-catalogue-back]")?.addEventListener("click", () => { if (typeof window.renderFinanceView === "function") window.renderFinanceView("payments"); });
        host.querySelector("[data-catalogue-search]")?.addEventListener("input", event => {
            const input = event.currentTarget;
            const cursor = input.selectionStart;
            searchQuery = input.value.trim().toLowerCase();
            render();
            const replacement = host.querySelector("[data-catalogue-search]");
            replacement?.focus();
            if (replacement && cursor !== null) replacement.setSelectionRange(cursor, cursor);
        });
        host.querySelector("[data-catalogue-division]")?.addEventListener("change", event => { divisionFilter = event.target.value; render(); });
        host.querySelector("[data-catalogue-new]")?.addEventListener("click", () => openForm());
        host.querySelectorAll("[data-catalogue-edit]").forEach(button => button.addEventListener("click", () => openForm(services.find(item => item.service_code === button.dataset.catalogueEdit))));
        host.querySelectorAll("[data-catalogue-archive]").forEach(button => button.addEventListener("click", () => void toggleService(button)));
    }
    function openForm(service = null) {
        if (!canManage()) return;
        const activeDivisionCodes = divisions.filter(item => item.service_code === service?.service_code && item.is_active).map(item => item.division_code);
        const formHost = host.querySelector("[data-catalogue-form]");
        formHost.innerHTML = `<form class="fm-form fm-catalogue-form"><h3 class="wide">${service ? "Edit catalogue service" : "Add catalogue service"}</h3><label>Permanent service code<input name="service_code" required maxlength="100" pattern="[A-Za-z0-9._-]+" value="${esc(service?.service_code || "")}" ${service ? "readonly" : ""}></label><label>Service name<input name="label" required maxlength="160" value="${esc(service?.label || "")}"></label><label>Category<input name="category" maxlength="100" value="${esc(service?.category || "")}"></label><fieldset class="wide"><legend>Available divisions</legend><div class="fm-catalogue-divisions">${DIVISIONS.map(([code, label]) => `<label><input type="checkbox" name="division_code" value="${code}" ${activeDivisionCodes.includes(code) ? "checked" : ""}> ${esc(label)}</label>`).join("")}</div></fieldset>${service ? `<label>Configure a new price version<input name="price_amount" type="number" min="0.01" step="0.01" placeholder="Leave blank if no change"></label><label>Currency<select name="price_currency">${CURRENCIES.map(code => `<option>${code}</option>`).join("")}</select></label><label>Effective from<input name="price_effective_from" type="date" min="${new Date().toISOString().slice(0, 10)}" value="${new Date().toISOString().slice(0, 10)}"></label>` : ""}<div class="wide fm-actions"><button class="button button-primary" type="submit">Save service</button><button type="button" class="button button-secondary" data-catalogue-cancel>Cancel</button></div></form>`;
        const form = formHost.querySelector("form");
        form.addEventListener("submit", event => void saveService(event, service));
        form.querySelector("[data-catalogue-cancel]").addEventListener("click", () => { formHost.innerHTML = ""; });
    }
    async function saveService(event, existing) {
        event.preventDefault();
        if (!canManage()) return;
        const form = event.currentTarget;
        const data = new FormData(form);
        const code = String(data.get("service_code") || "").trim();
        let serviceAndDivisionSaved = false;
        let priceVersionAttempted = false;
        try {
            failure = "";
            if (existing) {
                const result = await lordblessSupabase.from("finance_payment_catalogue").update({ label: String(data.get("label")).trim(), category: String(data.get("category") || "").trim() }).eq("service_code", code);
                if (result.error) throw result.error;
            } else {
                const result = await lordblessSupabase.from("finance_payment_catalogue").insert({ service_code: code, label: String(data.get("label")).trim(), category: String(data.get("category") || "").trim() });
                if (result.error) throw result.error;
            }
            const selected = new Set(data.getAll("division_code"));
            for (const [division_code] of DIVISIONS) {
                const prior = divisions.find(item => item.service_code === code && item.division_code === division_code);
                if (selected.has(division_code) && !prior) {
                    const result = await lordblessSupabase.from("finance_payment_catalogue_divisions").insert({ service_code: code, division_code, is_active: true });
                    if (result.error) throw result.error;
                } else if (prior && prior.is_active !== selected.has(division_code)) {
                    const result = await lordblessSupabase.from("finance_payment_catalogue_divisions").update({ is_active: selected.has(division_code) }).eq("service_code", code).eq("division_code", division_code);
                    if (result.error) throw result.error;
                }
            }
            serviceAndDivisionSaved = true;
            const amount = Number(data.get("price_amount"));
            if (existing && amount > 0) {
                priceVersionAttempted = true;
                const result = await lordblessSupabase.rpc("save_finance_catalogue_price_version", { p_service_code: code, p_currency: data.get("price_currency"), p_amount: amount, p_effective_from: data.get("price_effective_from") });
                if (result.error) throw result.error;
            }
            message = "Catalogue service saved. Historical request descriptions remain unchanged.";
            await load();
        } catch (error) {
            if (priceVersionAttempted && serviceAndDivisionSaved) {
                const missingWriter = error?.code === "PGRST202" || error?.code === "42883" || /save_finance_catalogue_price_version.*(not found|schema cache|does not exist)/i.test(error?.message || "");
                failure = missingWriter
                    ? "Service and division settings were saved, but the price was not saved. Catalogue price versioning requires migration 202612020004 to be approved and applied."
                    : `Service and division settings were saved, but the price version was not saved: ${error?.message || "Connection error"}. Check the price history before retrying.`;
            } else {
                failure = `Catalogue changes were not fully saved: ${error?.message || "Connection error"}. Check the saved rows before retrying.`;
            }
        }
        render();
    }
    async function toggleService(button) {
        if (!canManage()) return;
        const service = services.find(item => item.service_code === button.dataset.catalogueArchive);
        if (!service) return;
        try {
            failure = "";
            const result = await lordblessSupabase.from("finance_payment_catalogue").update({ status: service.status === "active" ? "archived" : "active" }).eq("service_code", service.service_code);
            if (result.error) throw result.error;
            message = service.status === "active" ? "Service archived. Existing requests and price history were retained." : "Service restored to the active catalogue.";
            await load();
        } catch (error) { failure = `Service status could not be changed: ${error?.message || "Connection error"}`; }
        render();
    }
    async function open(container) {
        host = container;
        message = "";
        failure = "";
        searchQuery = "";
        divisionFilter = "all";
        host.innerHTML = `<p role="status">Loading payment catalogue…</p>`;
        try { await load(); } catch (error) { failure = `The payment catalogue is unavailable: ${error?.message || "Connection error"}. Confirm the Assignment 003A migrations are applied.`; }
        render();
    }
    window.LORDBLESS_PAYMENT_CATALOGUE = { render: open };
})();
