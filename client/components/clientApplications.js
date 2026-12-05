/* Client-safe view of individual external applications. Sensitive fields are
   excluded by list_my_client_applications() at the database boundary. */
(function () {
    const TYPES = {
        university_admission: "University or college admission",
        vocational_training: "Vocational training or Ausbildung",
        scholarship: "Scholarship",
        employment: "Employment",
        professional_recognition: "Professional recognition or licensing",
        visa: "Visa application",
        immigration_residence: "Immigration or residence application",
        conference_programme: "Conference or international programme",
        business: "Business-related application",
        other: "Other application"
    };
    const STATUSES = {
        preparing: "Preparing",
        submitted: "Submitted",
        under_review: "Under review",
        additional_information_required: "Additional information required",
        interview_scheduled: "Interview scheduled",
        successful: "Successful",
        unsuccessful: "Unsuccessful",
        withdrawn: "Withdrawn",
        closed: "Closed"
    };
    const HISTORICAL = new Set(["successful", "unsuccessful", "withdrawn", "closed"]);
    const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
    })[char]);
    const formatDate = value => {
        if (!value) return "Not recorded";
        const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
        return Number.isNaN(date.getTime()) ? "Not recorded" : date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
    };

    async function render(container) {
        if (!container) return;
        container.innerHTML = '<p class="client-applications-status" role="status">Loading your applications…</p>';
        if (typeof lordblessSupabase === "undefined") {
            container.innerHTML = '<p class="client-applications-status is-error" role="alert">Application information is temporarily unavailable. Please try again later.</p>';
            return;
        }
        try {
            const { data, error } = await lordblessSupabase.rpc("list_my_client_applications");
            if (error) throw error;
            const applications = Array.isArray(data) ? data : [];
            if (!applications.length) {
                container.innerHTML = '<div class="client-application-empty empty-state-card"><h3>No applications recorded yet</h3><p>Your consultant will update this section when an external application process begins.</p></div>';
                return;
            }
            const active = applications.filter(item => !HISTORICAL.has(item.status));
            const historical = applications.filter(item => HISTORICAL.has(item.status));
            const card = item => `<article class="client-application-card">
                <header class="client-application-card-heading"><h3>${escape(item.title || "Application")}</h3><span class="client-application-status status-${escape(item.status)}">${escape(STATUSES[item.status] || "Status unavailable")}</span></header>
                <p class="client-application-organisation">${escape(item.institution_name || "Organisation not recorded")}</p>
                <dl class="client-application-facts"><div><dt>Destination</dt><dd>${escape(item.destination_country || "Not recorded")}</dd></div><div><dt>Application type</dt><dd>${escape(TYPES[item.application_type] || "Other application")}</dd></div></dl>
                <div class="client-application-update"><span>Submitted</span><strong>${escape(formatDate(item.submitted_at))}</strong>${item.client_update ? `<p>${escape(item.client_update)}</p>` : ""}</div>
                ${item.action_required ? `<div class="client-application-action"><strong>Action required</strong><p>${escape(item.action_required)}</p><a href="#view-documents" data-client-application-documents>View My Documents</a></div>` : ""}
                <details class="client-application-details"><summary>Application details</summary><dl><div><dt>Consultancy journey</dt><dd>${escape(item.journey_title || "Journey not recorded")}</dd></div><div><dt>Application reference</dt><dd>${escape(item.application_reference || "Not recorded")}</dd></div><div><dt>Expected decision</dt><dd>${escape(formatDate(item.expected_decision_at))}</dd></div><div><dt>Last updated</dt><dd>${escape(formatDate(item.updated_at))}</dd></div></dl></details>
            </article>`;
            container.innerHTML = `${active.length ? `<section class="client-applications-group"><h3>Current applications</h3><div class="client-applications-grid">${active.map(card).join("")}</div></section>` : ""}${historical.length ? `<details class="client-applications-history"><summary>Application history <span>${historical.length}</span></summary><div class="client-applications-grid">${historical.map(card).join("")}</div></details>` : ""}`;
            container.querySelectorAll("[data-client-application-documents]").forEach(link => link.addEventListener("click", event => {
                event.preventDefault();
                document.querySelector('.client-nav-item[data-view="documents"]')?.click();
            }));
        } catch (error) {
            console.error("Client applications could not be loaded:", error);
            container.innerHTML = '<p class="client-applications-status is-error" role="alert">Application information is temporarily unavailable. Please try again later.</p>';
        }
    }

    window.LORDBLESS_CLIENT_APPLICATIONS = { render };
})();
