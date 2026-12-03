/* Centrally managed, reusable Finance payment instructions. */
(function () {
    "use strict";
    const METHODS = [["bank_transfer", "Bank transfer"], ["mobile_money", "Mobile Money"], ["card", "Card"], ["cash", "Cash"], ["other", "Other"]];
    const client = () => typeof lordblessSupabase !== "undefined" ? lordblessSupabase : (window.lordblessSupabase || window.supabaseClient);
    const canManage = () => typeof hasPermission === "function" && (hasPermission(typeof getCurrentUser === "function" ? getCurrentUser() : null, "finance.requests") || hasPermission(typeof getCurrentUser === "function" ? getCurrentUser() : null, "admin.all"));
    const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[char]);
    function ensureStyles() {
        if (document.getElementById("fm-instruction-template-styles")) return;
        const style = document.createElement("style"); style.id = "fm-instruction-template-styles";
        style.textContent = `.fm-instruction-tools{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:9px;margin:0 0 10px;padding:12px;border:1px solid #e7e1d7;border-radius:9px;background:#faf8f3}.fm-instruction-tools label{display:grid;gap:5px;font-size:13px}.fm-instruction-tools select{width:100%;min-width:0;min-height:38px;padding:7px 9px;border:1px solid #d4dbe5;border-radius:7px;background:#fff}.fm-template-dialog{width:min(760px,calc(100vw - 28px));max-width:100%;max-height:90vh;padding:0;border:0;border-radius:12px;box-shadow:0 18px 70px #0005}.fm-template-dialog::backdrop{background:#10191599}.fm-template-shell{display:grid;gap:14px;max-height:90vh;overflow:auto;padding:18px;background:#FCF7EF}.fm-template-shell .fm-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.fm-template-shell .fm-form label{display:grid;gap:5px;font-size:13px}.fm-template-shell .fm-form input,.fm-template-shell .fm-form select,.fm-template-shell .fm-form textarea{width:100%;min-width:0;box-sizing:border-box;padding:8px 10px;border:1px solid #d4dbe5;border-radius:7px;background:#fff}.fm-template-shell .fm-form .wide{grid-column:1/-1}.fm-template-list{max-height:250px;overflow:auto}@media(max-width:650px){.fm-template-shell{padding:12px}.fm-template-shell .fm-form{grid-template-columns:1fr}.fm-template-shell .fm-form .wide{grid-column:auto}}`;
        document.head.append(style);
    }

    async function rowsFor(currency, method, includeArchived = false) {
        const db = client();
        if (!db) throw new Error("Finance data connection is unavailable.");
        let query = db.from("finance_payment_instruction_templates").select("id,name,currency,payment_method,instructions,is_active,created_at,updated_at")
            .eq("currency", currency).eq("payment_method", method).order("name");
        if (!includeArchived) query = query.eq("is_active", true);
        const { data, error } = await query;
        if (error) throw error;
        return data || [];
    }

    function attach(form) {
        if (!form || form.dataset.financeInstructionTemplatesAttached === "true") return;
        ensureStyles();
        const body = form.querySelector('[name="paymentInstructions"]');
        const currency = form.querySelector('[name="currency"]');
        if (!body || !currency) return;
        const field = body.closest(".lordbless-payment-field") || body.parentElement;
        const panel = document.createElement("div");
        panel.className = "fm-instruction-tools";
        panel.innerHTML = `<label>Payment method<select name="paymentMethod" data-instruction-method>${METHODS.map(([key, label]) => `<option value="${key}">${label}</option>`).join("")}</select></label><label>Reusable instruction template<select data-instruction-template><option value="">Select a saved template</option></select></label><div class="fm-actions"><button type="button" class="button button-secondary" data-apply-instruction>Use template</button>${canManage() ? `<button type="button" class="button button-secondary" data-manage-instructions>Manage templates</button>` : ""}</div><p data-instruction-status role="status" aria-live="polite"></p>`;
        field.insertBefore(panel, body);
        const method = panel.querySelector("[data-instruction-method]");
        const template = panel.querySelector("[data-instruction-template]");
        const status = panel.querySelector("[data-instruction-status]");
        let available = [];
        async function refresh() {
            template.innerHTML = `<option value="">Loading templates…</option>`;
            try {
                available = await rowsFor(currency.value, method.value);
                template.innerHTML = `<option value="">Select a saved template</option>${available.map(row => `<option value="${escape(row.id)}">${escape(row.name)}</option>`).join("")}`;
                status.textContent = available.length ? `${available.length} active template${available.length === 1 ? "" : "s"} for ${currency.value} · ${method.options[method.selectedIndex].text}.` : `No saved template for ${currency.value} · ${method.options[method.selectedIndex].text}; enter instructions below.`;
            } catch (error) {
                available = [];
                template.innerHTML = `<option value="">Templates unavailable</option>`;
                status.textContent = error?.code === "42P01" || error?.code === "PGRST205" ? "Template storage is not installed yet. Apply the approved Finance template migration; existing manual instructions remain available." : `Could not load templates: ${error?.message || "connection error"}`;
            }
        }
        method.addEventListener("change", () => void refresh());
        currency.addEventListener("change", () => void refresh());
        panel.querySelector("[data-apply-instruction]").addEventListener("click", () => {
            const selected = available.find(row => row.id === template.value);
            if (!selected) { status.textContent = "Select an available template first."; return; }
            const prefix = `Payment method: ${method.options[method.selectedIndex].text}`;
            body.value = `${prefix}\n\n${selected.instructions}`;
            body.dispatchEvent(new Event("input", { bubbles: true }));
            status.textContent = `${selected.name} inserted. Review or customise the instructions before sending.`;
        });
        panel.querySelector("[data-manage-instructions]")?.addEventListener("click", () => openManager(currency.value, method.value, refresh));
        form.dataset.financeInstructionTemplatesAttached = "true";
        void refresh();
    }

    async function openManager(currency, method, onSaved) {
        if (!canManage()) return;
        ensureStyles();
        const existing = document.getElementById("fm-instruction-template-manager");
        existing?.remove();
        const modal = document.createElement("dialog");
        modal.id = "fm-instruction-template-manager";
        modal.className = "fm-template-dialog";
        modal.innerHTML = `<div class="fm-template-shell"><div class="fm-toolbar"><div><h2>Payment instruction templates</h2><p>Templates are reusable drafts; each payment request stores its own copied text.</p></div><button type="button" class="button button-secondary" data-template-close>Close</button></div><div class="fm-template-list" data-template-list>Loading…</div><form class="fm-form" data-template-form><input type="hidden" name="id"><label>Template name<input required maxlength="100" name="name"></label><label>Currency<select name="currency">${["EUR", "USD", "GHS", "CNY"].map(code => `<option ${code === currency ? "selected" : ""}>${code}</option>`).join("")}</select></label><label>Payment method<select name="payment_method">${METHODS.map(([key, label]) => `<option value="${key}" ${key === method ? "selected" : ""}>${label}</option>`).join("")}</select></label><label class="wide">Instructions<textarea required rows="5" maxlength="4000" name="instructions"></textarea></label><div class="wide fm-actions"><button class="button button-primary" type="submit">Save template</button><button class="button button-secondary" type="button" data-template-reset>New template</button></div><p class="wide" data-template-message role="status" aria-live="polite"></p></form></div>`;
        document.body.append(modal);
        const list = modal.querySelector("[data-template-list]"), form = modal.querySelector("[data-template-form]"), message = modal.querySelector("[data-template-message]");
        async function refreshList() {
            try {
                const data = await rowsFor(form.elements.currency.value, form.elements.payment_method.value, true);
                list.innerHTML = data.length ? `<div class="fm-scroll"><table class="fm-table"><thead><tr><th>Template</th><th>Status</th><th>Actions</th></tr></thead><tbody>${data.map(row => `<tr><td>${escape(row.name)}<br><small>${escape(row.currency)} · ${escape(METHODS.find(item => item[0] === row.payment_method)?.[1] || row.payment_method)}</small></td><td>${row.is_active ? "Active" : "Archived"}</td><td><button class="button button-secondary" type="button" data-template-edit="${escape(row.id)}">Edit</button> <button class="button button-secondary" type="button" data-template-toggle="${escape(row.id)}" data-active="${row.is_active}">${row.is_active ? "Archive" : "Reactivate"}</button></td></tr>`).join("")}</tbody></table></div>` : `<p>No templates for this currency and method.</p>`;
                list.querySelectorAll("[data-template-edit]").forEach(button => button.addEventListener("click", () => {
                    const row = data.find(item => item.id === button.dataset.templateEdit); if (!row) return;
                    form.elements.id.value = row.id; form.elements.name.value = row.name; form.elements.currency.value = row.currency; form.elements.payment_method.value = row.payment_method; form.elements.instructions.value = row.instructions;
                }));
                list.querySelectorAll("[data-template-toggle]").forEach(button => button.addEventListener("click", async () => {
                    try {
                        const userResult = await client().auth.getUser(); if (userResult.error) throw userResult.error;
                        const { error } = await client().from("finance_payment_instruction_templates").update({ is_active: button.dataset.active !== "true", updated_by: userResult.data.user.id }).eq("id", button.dataset.templateToggle);
                        if (error) throw error;
                        await refreshList(); await onSaved();
                    } catch (error) { message.textContent = `Template status was not changed: ${error?.message || "connection error"}`; }
                }));
            } catch (error) { list.textContent = `Templates could not be loaded: ${error?.message || "connection error"}`; }
        }
        form.elements.currency.addEventListener("change", () => void refreshList());
        form.elements.payment_method.addEventListener("change", () => void refreshList());
        modal.querySelector("[data-template-reset]").addEventListener("click", () => form.reset());
        modal.querySelector("[data-template-close]").addEventListener("click", () => modal.close());
        form.addEventListener("submit", async event => {
            event.preventDefault(); if (!canManage()) { message.textContent = "Finance request permission is required."; return; }
            const db = client();
            try {
                const userResult = await db.auth.getUser(); if (userResult.error) throw userResult.error;
                const userId = userResult.data.user?.id; if (!userId) throw new Error("Sign in again before saving templates.");
                const id = form.elements.id.value;
                const payload = { name: form.elements.name.value.trim(), currency: form.elements.currency.value, payment_method: form.elements.payment_method.value, instructions: form.elements.instructions.value.trim(), is_active: true, updated_by: userId };
                const result = id ? await db.from("finance_payment_instruction_templates").update(payload).eq("id", id) : await db.from("finance_payment_instruction_templates").insert({ ...payload, created_by: userId });
                if (result.error) throw result.error;
                message.textContent = "Template saved."; form.reset(); await refreshList(); await onSaved();
            } catch (error) { message.textContent = `Template was not saved: ${error?.message || "connection error"}`; }
        });
        form.elements.currency.value = currency; form.elements.payment_method.value = method;
        await refreshList();
        modal.showModal();
        modal.addEventListener("close", () => modal.remove(), { once: true });
    }

    window.LORDBLESS_FINANCE_PAYMENT_INSTRUCTIONS = { attach };
})();
