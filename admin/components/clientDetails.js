/* =========================================
   LORDBLESS ADMIN CLIENT DETAILS
========================================= */

(function () {
    window.LORDBLESS_EDUCATION_PATHWAYS = window.LORDBLESS_EDUCATION_PATHWAYS || [
        { value: "bachelors", label: "Bachelor's Degree" },
        { value: "masters", label: "Master's Degree" },
        { value: "phd", label: "PhD" },
        { value: "general_ausbildung", label: "General Ausbildung" },
        { value: "nursing_ausbildung", label: "Nursing Ausbildung" },
        { value: "specialist_healthcare", label: "Specialist Healthcare Education" },
        { value: "language_preparation", label: "Language and Academic Preparation" },
        { value: "conference_cpd", label: "International Conferences and CPD" }
    ];

    function escapeClientDetails(value) {
        return String(value ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    function textValue(value) {
        if (Array.isArray(value)) {
            return value.map(textValue).filter(Boolean).join(", ");
        }
        if (value === null || value === undefined || typeof value === "object") {
            return "";
        }
        return String(value).trim();
    }

    function labelFor(key) {
        return String(key)
            .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
            .replace(/[_-]+/g, " ")
            .replace(/\b\w/g, character => character.toUpperCase());
    }

    function serviceLabel(value) {
        const key = textValue(value).toLowerCase().replace(/[ _-]+/g, " ").trim();
        if (/education|study|university/.test(key)) return "Global Education";
        if (/career|employment|work|job/.test(key)) return "Global Careers";
        if (/travel|tourism/.test(key)) return "Travel & Tourism";
        if (/business|trade/.test(key)) return "Business Services & China Desk";
        if (/gold|settlement|mobility/.test(key)) return "Gold Services";
        return textValue(value);
    }

    function displayStatus(value) {
        return String(value || "Not recorded").replaceAll("_", " ").replace(/\b\w/g, character => character.toUpperCase());
    }

    function clientDisplayId(client) {
        const permanentId = client?.clientCode || client?.client_code;
        if (permanentId) return permanentId;

        const internalId = String(client?.id || "").trim();
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
            .test(internalId);

        return isUuid ? "ID pending" : internalId || "ID pending";
    }

    function detailRows(values) {
        return Object.entries(values || {})
            .map(([key, value]) => ({ key, value: textValue(value) }))
            .filter(item => item.value)
            .map(item => `
                <div class="detail-row">
                    <span>${escapeClientDetails(labelFor(item.key))}</span>
                    <strong>${escapeClientDetails(item.value)}</strong>
                </div>
            `)
            .join("");
    }

    function isAutosEnquiry(enquiry = {}) {
        const services = Array.isArray(enquiry.services)
            ? enquiry.services
            : [enquiry.services || enquiry.service].filter(Boolean);
        const identity = [
            ...services,
            enquiry.business?.businessType,
            enquiry.business?.productCategory,
            enquiry.businessType
        ].map(textValue).join(" ").toLowerCase();
        return identity.includes("autos") || identity.includes("vehicle sourcing");
    }

    function isEducationEnquiry(enquiry = {}) {
        if (isAutosEnquiry(enquiry)) return false;
        const services = Array.isArray(enquiry.services)
            ? enquiry.services
            : [enquiry.services || enquiry.service].filter(Boolean);
        const identity = services.map(textValue).join(" ").toLowerCase();
        // Pathway eligibility follows the selected service classification.
        // Enquiry detail fields can exist on non-Education enquiries too.
        return /education|study|university/.test(identity);
    }

    function serviceSections(enquiry) {
        const serviceValues = Array.isArray(enquiry.services)
            ? enquiry.services
            : enquiry.services ? [enquiry.services]
                : enquiry.service ? [enquiry.service] : [];
        const requested = serviceValues.map(value => textValue(value).toLowerCase());
        const sections = [
            { key: "education", title: "Education", matches: ["education", "study", "university"] },
            { key: "careers", title: "Careers and Work", matches: ["career", "work", "job"] },
            { key: "travel", title: "Travel", matches: ["travel", "tourism", "business travel"] },
            { key: "business", title: "Business", matches: ["business", "trade"] },
            { key: "mobility", title: "Global Mobility", matches: ["mobility", "settlement", "migration"] },
            { key: "general", title: "General Request", matches: ["general", "other"] }
        ];
        const relevant = sections.filter(section =>
            requested.some(service => section.matches.some(match => service.includes(match)))
        );
        const selectedSections = relevant.length
            ? relevant
            : sections.filter(section => detailRows(enquiry[section.key] || ""));

        return selectedSections.map(section => {
            const rows = detailRows(enquiry[section.key]);
            return rows ? `
                <section class="detail-card full-width">
                    <h3>${escapeClientDetails(section.title)} Details</h3>
                    ${rows}
                </section>
            ` : "";
        }).join("");
    }

    function accessStatus(portalState) {
        if (portalState.loading) return "Checking portal account…";
        if (portalState.error) return "Unable to verify";
        if (!portalState.account) return "Not Created";

        const status = String(portalState.account.access_status || "").trim();
        if (!status) return "Status unavailable";
        return status.replaceAll("_", " ").replace(/\b\w/g, character => character.toUpperCase());
    }

    function renderPortalAccess(portalState, clientId) {
        const status = accessStatus(portalState);
        const canCreate = Boolean(
            !portalState.loading &&
            !portalState.error &&
            !portalState.account &&
            portalState.canCreate &&
            clientId
        );
        const canResendInvitation = Boolean(
            !portalState.loading &&
            !portalState.error &&
            portalState.account?.access_status === "invited" &&
            portalState.canResend &&
            clientId
        );

        return `
            <section class="detail-card full-width" aria-labelledby="client-portal-access-title">
                <h3 id="client-portal-access-title">Portal Access</h3>
                <div class="detail-row">
                    <span>Portal Account</span>
                    <strong>${escapeClientDetails(status)}</strong>
                </div>
                ${portalState.error
                    ? `<p class="client-portal-access-message" role="alert">${escapeClientDetails(portalState.error)}</p>`
                    : ""}
                ${portalState.message
                    ? `<p class="client-portal-access-message" role="status">${escapeClientDetails(portalState.message)}</p>`
                    : ""}
                ${canCreate ? `
                    <button
                        type="button"
                        class="button button-primary"
                        data-client-portal-action="create"
                        data-client-id="${escapeClientDetails(clientId)}"
                    >
                        CREATE PORTAL ACCESS
                    </button>
                    <p data-client-portal-message class="client-portal-access-message" role="status" aria-live="polite"></p>
                ` : ""}
                ${canResendInvitation ? `
                    <button
                        type="button"
                        class="button button-primary"
                        data-client-portal-action="resend-invitation"
                        data-client-id="${escapeClientDetails(clientId)}"
                    >
                        RESEND INVITATION
                    </button>
                    <p data-client-portal-message class="client-portal-access-message" role="status" aria-live="polite"></p>
                ` : ""}
                ${!portalState.loading && !portalState.error && !portalState.account && !portalState.canCreate
                    ? `<p>Portal access can only be created by an administrator with the required permission.</p>`
                    : ""}
            </section>
        `;
    }

    function meetingTimeParts(meeting) {
        if (!meeting?.starts_at || !meeting?.timezone) return { date: "", time: "" };
        const date = new Date(meeting.starts_at);
        if (Number.isNaN(date.getTime())) return { date: "", time: "" };
        const parts = new Intl.DateTimeFormat("en-CA", {
            timeZone: meeting.timezone,
            year: "numeric", month: "2-digit", day: "2-digit",
            hour: "2-digit", minute: "2-digit", hourCycle: "h23"
        }).formatToParts(date).reduce((result, part) => {
            if (part.type !== "literal") result[part.type] = part.value;
            return result;
        }, {});
        return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
    }

    function meetingTimeLabel(meeting) {
        if (!meeting?.starts_at) return "—";
        const date = new Date(meeting.starts_at);
        if (Number.isNaN(date.getTime())) return "—";
        try {
            return `${new Intl.DateTimeFormat("en-GB", {
                dateStyle: "full", timeStyle: "short", timeZone: meeting.timezone || "UTC"
            }).format(date)} (${meeting.timezone || "UTC"})`;
        } catch {
            return `${date.toLocaleString()} (${meeting.timezone || "UTC"})`;
        }
    }

    function renderAssessment(model, clientId) {
        if (isAutosEnquiry(model.enquiry || {})) return "";
        const payment = model.assessmentPayment || null;
        const meeting = model.consultationMeeting || null;
        const defaultTimezone = window.LORDBLESS_DEFAULT_APPOINTMENT_TIMEZONE || "Europe/Berlin";
        const appointmentTimezone = meeting?.timezone || defaultTimezone;
        const appointmentTimezones = [...new Set([
            "Europe/Berlin", "Africa/Accra", "UTC", "America/Toronto", "Asia/Shanghai", appointmentTimezone
        ].filter(Boolean))];
        if (!model.canReadAssessment) {
            return `<section class="detail-card full-width"><h3>Initial Assessment &amp; Consultation</h3><p>Finance permission is required to view this assessment payment.</p></section>`;
        }
        const canManagePaymentRequest = Boolean(
            model.canCreateAssessment &&
            clientId &&
            (!payment || (
                payment.status === "requested" &&
                !payment.client_payment_submitted_at &&
                !["pending", "verified"].includes(payment.verification_status)
            ))
        );
        const canSetInstructions = Boolean(
            model.canCreateAssessment && payment?.status === "requested"
        );
        const canSchedule = Boolean(model.canScheduleConsultation && !meeting?.completed_at && payment?.status === "paid" && payment?.verification_status === "verified");
        const inputs = meetingTimeParts(meeting);
        const outstanding = payment?.status === "paid" && payment?.verification_status === "verified"
            ? 0
            : Math.max(0, Number(payment?.amount || 1000) - Number(payment?.amount_received || 0));
        const standardAmount = Number(payment?.standard_amount ?? 1000);
        const discountAmount = Number(payment?.discount_amount ?? 0);
        const payableAmount = Number(payment?.amount ?? standardAmount);
        const paymentStatus = !payment
            ? "Not requested"
            : payment.status === "paid" && payment.verification_status === "verified"
                ? "Paid and verified"
                : displayStatus(payment.status || "requested");
        const meetingStatus = meeting
            ? meeting.completed_at ? "Completed" : displayStatus(meeting.status || "scheduled")
            : "Not scheduled";
        const verifiedPayment = payment?.status === "paid" && payment?.verification_status === "verified";
        return `
            <section class="detail-card full-width client-onboarding-payment">
                ${verifiedPayment ? `
                    <h3 id="client-assessment-title">Initial Assessment &amp; Consultation</h3>
                    <p class="client-payment-complete-status"><strong>Payment verified and onboarding complete</strong></p>
                    <div class="detail-row"><span>Amount paid</span><strong>GHS ${Number(payment.amount_received || payment.amount || 0).toFixed(2)}</strong></div>
                    <div class="detail-row"><span>Payment status</span><strong>Paid and Verified</strong></div>
                    ${payment.receipt_number ? `<div class="detail-row"><span>Official receipt</span><strong>${escapeClientDetails(payment.receipt_number)}</strong></div>` : `<p>The payment is verified. Receipt information is not available in this profile.</p>`}
                    <p>Full payment history and receipts remain available in Finance.</p>
                ` : `
                    <h3 id="client-assessment-title">Initial Assessment &amp; Consultation</h3>
                    <div class="detail-row"><span>Assessment service</span><strong>Initial Assessment &amp; 30-Minute Consultation</strong></div>
                    <div class="detail-row"><span>Standard fee</span><strong>GHS ${standardAmount.toFixed(2)}</strong></div>
                    <div class="detail-row"><span>Authorized discount</span><strong>GHS ${discountAmount.toFixed(2)}</strong></div>
                    <div class="detail-row"><span>Amount payable</span><strong>GHS ${payableAmount.toFixed(2)}</strong></div>
                    <div class="detail-row"><span>Payment status</span><strong>${escapeClientDetails(paymentStatus)}</strong></div>
                    <div class="detail-row"><span>Outstanding amount</span><strong>GHS ${outstanding.toFixed(2)}</strong></div>
                <div class="detail-row"><span>Verification status</span><strong>${escapeClientDetails(displayStatus(payment?.verification_status || "Not verified"))}</strong></div>
                    ${payment ? `<div class="detail-row"><span>Request reference</span><strong>${escapeClientDetails(payment.reference || "—")}</strong></div>` : ""}
                    ${payment?.payment_instructions && payment?.verification_status !== "verified"
                        ? `<p>${escapeClientDetails(payment.payment_instructions)}</p>`
                        : payment && payment?.verification_status !== "verified" && payment.status !== "paid"
                            ? `<p>Payment instructions are pending Finance confirmation.</p>`
                            : ""}
                `}
                ${canSetInstructions ? `
                    <form data-assessment-instructions-form data-payment-id="${escapeClientDetails(payment.id)}">
                        <label>FINANCE-APPROVED PAYMENT INSTRUCTIONS
                            <textarea name="payment_instructions" maxlength="2000" required>${escapeClientDetails(payment.payment_instructions || "")}</textarea>
                        </label>
                        <button type="submit" class="button button-secondary">SAVE APPROVED PAYMENT INSTRUCTIONS</button>
                    </form>
                ` : ""}
                ${model.assessmentError ? `<p role="alert">${escapeClientDetails(model.assessmentError)}</p>` : ""}
                ${canManagePaymentRequest ? `
                    <form data-assessment-request-form data-client-id="${escapeClientDetails(clientId)}" data-payment-id="${escapeClientDetails(payment?.id || "")}" data-action="${payment ? "update" : "create"}">
                        <label>OPTIONAL DISCOUNT (GHS)
                            <input name="discount_amount" type="number" min="0" max="999.99" step="0.01" value="${discountAmount.toFixed(2)}" required>
                        </label>
                        <div class="detail-row"><span>Final amount payable</span><strong>GHS <span data-assessment-payable-amount>${payableAmount.toFixed(2)}</span></strong></div>
                        <button type="submit" class="button button-primary">${payment ? "UPDATE EXISTING PAYMENT REQUEST" : "CREATE ASSESSMENT PAYMENT REQUEST"}</button>
                    </form>
                ` : ""}
                <div class="detail-row"><span>Meeting status</span><strong>${escapeClientDetails(meetingStatus)}</strong></div>
                ${meeting ? `
                    <div class="detail-row"><span>Scheduled meeting</span><strong>${escapeClientDetails(meetingTimeLabel(meeting))}</strong></div>
                    <div class="detail-row"><span>Duration</span><strong>${escapeClientDetails(meeting.duration_minutes || 30)} minutes</strong></div>
                    <div class="detail-row"><span>Mode</span><strong>${escapeClientDetails(meeting.mode || "—")}</strong></div>
                    ${meeting.location ? `<div class="detail-row"><span>Location</span><strong>${escapeClientDetails(meeting.location)}</strong></div>` : ""}
                    ${meeting.meeting_link ? `<div class="detail-row"><span>Meeting link</span><strong>${escapeClientDetails(meeting.meeting_link)}</strong></div>` : ""}
                    ${meeting.instructions ? `<div class="detail-row"><span>Instructions</span><strong>${escapeClientDetails(meeting.instructions)}</strong></div>` : ""}
                    ${meeting.completed_at ? `<div class="detail-row"><span>Completed at</span><strong>${escapeClientDetails(meetingTimeLabel({ starts_at: meeting.completed_at, timezone: meeting.timezone }))}</strong></div>` : ""}
                    ${model.canCompleteConsultation && verifiedPayment && !meeting.completed_at && meeting.starts_at && Date.parse(meeting.starts_at) <= Date.now() ? `<button type="button" class="button button-primary" data-consultation-complete data-client-id="${escapeClientDetails(clientId)}">MARK INITIAL CONSULTATION COMPLETED</button>` : ""}
                    ${canSchedule && meeting.status === "scheduled" && !meeting.completed_at ? `<button type="button" class="button button-secondary" data-consultation-cancel data-client-id="${escapeClientDetails(clientId)}">CANCEL CONSULTATION</button>` : ""}
                ` : ""}
                ${canSchedule ? `
                    <form data-consultation-form data-client-id="${escapeClientDetails(clientId)}">
                        <label>MEETING DATE<input name="meeting_date" type="date" required value="${escapeClientDetails(inputs.date)}"></label>
                        <label>START TIME<input name="meeting_time" type="time" required value="${escapeClientDetails(inputs.time)}"></label>
                        <label>TIMEZONE<select name="timezone" required>
                            ${appointmentTimezones.map(zone => `<option value="${escapeClientDetails(zone)}" ${appointmentTimezone === zone ? "selected" : ""}>${escapeClientDetails(zone)}</option>`).join("")}
                        </select></label>
                        <label>DURATION (MINUTES)<input name="duration_minutes" type="number" min="15" max="120" step="15" value="${escapeClientDetails(meeting?.duration_minutes || 30)}" required></label>
                        <label>MODE<select name="mode"><option value="online" ${meeting?.mode === "online" ? "selected" : ""}>Online</option><option value="phone" ${meeting?.mode === "phone" ? "selected" : ""}>Phone</option><option value="in_person" ${meeting?.mode === "in_person" ? "selected" : ""}>In person</option></select></label>
                        <label>LOCATION<input name="location" type="text" value="${escapeClientDetails(meeting?.location || "")}"></label>
                        <label>MEETING LINK<input name="meeting_link" type="url" value="${escapeClientDetails(meeting?.meeting_link || "")}"></label>
                        <label>CLIENT INSTRUCTIONS<textarea name="instructions">${escapeClientDetails(meeting?.instructions || "")}</textarea></label>
                        <button type="submit" class="button button-primary">${meeting ? "RESCHEDULE CONSULTATION" : "SCHEDULE 30-MINUTE CONSULTATION"}</button>
                    </form>
                ` : ""}
                <p data-assessment-message role="status" aria-live="polite"></p>
            </section>
        `;
    }

    function renderAppointments(model, clientId) {
        if (isAutosEnquiry(model.enquiry || {})) return "";
        if (!model.canManageAppointments) return "";
        const appointments = Array.isArray(model.appointments) ? model.appointments : [];
        const rows = appointments.length ? appointments.map(appointment => `
            <article class="detail-card">
                <h4>${escapeClientDetails(appointment.title || "Appointment")}</h4>
                <div class="detail-row"><span>When</span><strong>${escapeClientDetails(meetingTimeLabel(appointment))}</strong></div>
                <div class="detail-row"><span>Duration</span><strong>${escapeClientDetails(appointment.duration_minutes || 30)} minutes</strong></div>
                <div class="detail-row"><span>Channel</span><strong>${escapeClientDetails(appointment.channel || "—")}</strong></div>
                <div class="detail-row"><span>Status</span><strong>${escapeClientDetails(displayStatus(appointment.status || "scheduled"))}</strong></div>
                ${appointment.location ? `<div class="detail-row"><span>Location</span><strong>${escapeClientDetails(appointment.location)}</strong></div>` : ""}
                ${appointment.meeting_link ? `<div class="detail-row"><span>Meeting link</span><strong>${escapeClientDetails(appointment.meeting_link)}</strong></div>` : ""}
                ${appointment.instructions ? `<p>${escapeClientDetails(appointment.instructions)}</p>` : ""}
                ${appointment.status === "scheduled" ? `
                    <button type="button" class="button button-secondary" data-appointment-edit="${escapeClientDetails(appointment.id)}">RESCHEDULE</button>
                    <button type="button" class="button button-secondary" data-appointment-status="completed" data-appointment-id="${escapeClientDetails(appointment.id)}">MARK COMPLETED</button>
                    <button type="button" class="button button-secondary" data-appointment-status="cancelled" data-appointment-id="${escapeClientDetails(appointment.id)}">CANCEL APPOINTMENT</button>
                ` : ""}
            </article>
        `).join("") : `<p>No appointments have been scheduled.</p>`;

        return `
            <section class="detail-card full-width client-appointments-panel">
                <h3 id="client-appointments-title">Appointments</h3>
                <p>Use this for ongoing client appointments. Initial Assessment &amp; Consultation remains in its payment-gated workflow.</p>
                ${model.appointmentError ? `<p role="alert">${escapeClientDetails(model.appointmentError)}</p>` : ""}
                <div class="detail-grid">${rows}</div>
                <form data-client-appointment-form data-client-id="${escapeClientDetails(clientId)}">
                    <label>APPOINTMENT TITLE<input name="title" type="text" maxlength="160" required></label>
                    <label>DATE<input name="meeting_date" type="date" required></label>
                    <label>START TIME<input name="meeting_time" type="time" required></label>
                    <label>TIMEZONE<select name="timezone" required>
                        ${["Europe/Berlin", "Africa/Accra", "UTC", "America/Toronto", "Asia/Shanghai"].map(zone => `<option value="${zone}" ${zone === "Europe/Berlin" ? "selected" : ""}>${zone}</option>`).join("")}
                    </select></label>
                    <label>DURATION (MINUTES)<input name="duration_minutes" type="number" min="15" max="480" step="15" value="30" required></label>
                    <label>CHANNEL<select name="channel"><option value="online">Online</option><option value="whatsapp">WhatsApp</option><option value="phone">Phone</option><option value="in_person">In person</option></select></label>
                    <label>LOCATION<input name="location" type="text" maxlength="500"></label>
                    <label>MEETING LINK<input name="meeting_link" type="url" maxlength="2000"></label>
                    <label>CLIENT INSTRUCTIONS<textarea name="instructions" maxlength="2000"></textarea></label>
                    <button type="submit" class="button button-primary" data-appointment-submit>SCHEDULE APPOINTMENT</button>
                </form>
                <p data-appointment-message role="status" aria-live="polite"></p>
            </section>
        `;
    }

    function renderClientDocuments(model) {
        if (!model.canReadDocuments) return "";
        const autos = isAutosEnquiry(model.enquiry || {});
        const allDocuments = Array.isArray(model.clientDocuments) ? model.clientDocuments : [];
        const allRequests = Array.isArray(model.documentRequests) ? model.documentRequests : [];
        const requests = autos && model.enquiry?.id
            ? allRequests.filter(item => item.enquiry_id === model.enquiry.id)
            : allRequests;
        const requestIds = new Set(requests.map(item => item.id));
        const documents = autos && model.enquiry?.id
            ? allDocuments.filter(item => requestIds.has(item.document_request_id) || item.enquiry_id === model.enquiry.id)
            : allDocuments;
        const statusOf = document => String(document.status || document.review_status || "uploaded").toLowerCase();
        const pendingReview = documents.filter(document => ["uploaded", "submitted", "reviewing", "pending", "pending_review"].includes(statusOf(document))).length;
        const approved = documents.filter(document => statusOf(document) === "approved").length;
        const attention = Number.isFinite(Number(model.documentAttentionCount))
            ? Number(model.documentAttentionCount)
            : documents.filter(document => ["rejected", "expired", "attention_required"].includes(statusOf(document))).length;
        const openRequests = requests.filter(item => !["approved", "waived", "cancelled", "completed"].includes(String(item.status || "requested").toLowerCase())).length;
        const documentRows = documents.map(document => `
            <article class="client-workspace-row">
                <strong>${escapeClientDetails(document.document_name || document.documentName || document.name || document.file_name || document.fileName || document.filename || "Client document")}</strong>
                <span>${escapeClientDetails(displayStatus(document.status || document.review_status || "uploaded"))}${document.version ? ` · Version ${escapeClientDetails(document.version)}` : ""}</span>
                <small>${escapeClientDetails(formatDate(document.uploaded_at || document.uploadedAt || document.created_at))}</small>
            </article>
        `).join("");

        return `
            <section class="detail-card full-width client-documents-panel">
                    <div class="section-header"><div><h3>${autos ? "AUTOS Transaction Documents" : "Documents"}</h3><p class="section-subtitle">${documents.length} uploaded · ${openRequests} outstanding requests</p></div><button type="button" class="button button-secondary" data-client-open-documents data-client-id="${escapeClientDetails(model.clientId)}">Open Document Centre</button></div>
                    ${autos ? "<p>Request only documents needed for this vehicle transaction. Requests and uploads remain linked to the existing client and enquiry records.</p>" : ""}
                    ${model.documentError ? `<p role="alert">${escapeClientDetails(model.documentError)}</p>` : ""}
                    <div class="client-document-summary-grid">
                        <div><span>Total uploaded</span><strong>${documents.length}</strong></div>
                        <div><span>Pending review</span><strong>${pendingReview}</strong></div>
                        <div><span>Approved</span><strong>${approved}</strong></div>
                        <div><span>Rejected / attention</span><strong>${attention}</strong></div>
                        <div><span>Outstanding requests</span><strong>${openRequests}</strong></div>
                    </div>
                    <h4>Uploaded documents</h4>
                    <div class="client-workspace-list">${documentRows || "<p>No uploaded documents are recorded.</p>"}</div>
                    ${requests.length ? `<h4>Document requests</h4><div class="client-workspace-list">${requests.map(request => `<article class="client-workspace-row"><strong>${escapeClientDetails(request.document_name || request.documentName || request.document_type || "Requested document")}</strong><span>${escapeClientDetails(displayStatus(request.status || "requested"))}</span><small>${escapeClientDetails(formatDate(request.created_at || request.createdAt))}</small></article>`).join("")}</div>` : ""}
            </section>
        `;
    }

    function renderServiceAgreementStatus(model) {
        const agreement = model.serviceAgreementStatus;
        const status = agreement?.status || "unavailable";
        const label = status === "signed" ? "Signed and Accepted"
            : status === "awaiting_signature" ? "Awaiting Signature"
                : status === "not_yet_required" ? "Not Yet Required" : "Status unavailable";
        const statusClass = status === "signed" ? "status-approved"
            : status === "awaiting_signature" ? "status-reviewing" : "";
        const details = status === "signed"
            ? `<div class="detail-row"><span>Accepted version</span><strong>${escapeClientDetails(agreement.accepted_version || agreement.version || "Not recorded")}</strong></div><div class="detail-row"><span>Acceptance date</span><strong>${escapeClientDetails(formatDate(agreement.accepted_at))}</strong></div><div class="detail-row"><span>Acceptance reference</span><strong>${escapeClientDetails(agreement.acceptance_reference || "Not recorded")}</strong></div><a class="button button-secondary" href="../service-agreement.html?acceptance=${encodeURIComponent(agreement.acceptance_id || "")}" target="_blank" rel="noopener">View Signed Agreement</a>`
            : status === "awaiting_signature"
                ? `<p>The published version ${escapeClientDetails(agreement.version || "")} is awaiting client acceptance.${agreement.requires_renewed_acceptance ? " Renewed acceptance was explicitly required for this version." : ""}</p>`
                : status === "not_yet_required" ? `<p>Initial consultation completion and an applicable published agreement are required before client acceptance is due.</p>`
                    : `<p>${escapeClientDetails(model.serviceAgreementError || "The agreement status could not be loaded.")}</p>`;
        return `<section class="detail-card full-width client-service-agreement-status"><div class="section-header"><div><h3>Service Agreement</h3><p class="section-subtitle">Universal agreement retained against the permanent Client ID.</p></div><span class="lbc-document-status ${statusClass}">${label}</span></div>${details}</section>`;
    }

    function renderJourneyManagement(model) {
        if (!model.canReadJourneys) return "";
        const clientId = escapeClientDetails(model.clientId || "");
        const enquiryId = escapeClientDetails(model.enquiry?.id || "");
        const canWrite = Boolean(model.canWriteJourneys);
        const journeys = Array.isArray(model.assignedJourneys) ? model.assignedJourneys : [];
        const autosJourney = isAutosEnquiry(model.enquiry || {}) || journeys.some(journey =>
            isAutosEnquiry({ service: journey.service, businessType: journey.journeyType, title: journey.title })
        );
        const educationJourney = isEducationEnquiry(model.enquiry || {});
        const initialStages = autosJourney
            ? window.LORDBLESS_JOURNEY_STATE.autosStages
            : window.LORDBLESS_JOURNEY_STATE.stages;

        if (!canWrite) {
            return `
                <section class="detail-card full-width client-journeys-card" data-client-journey-panel data-client-id="${clientId}" data-enquiry-id="${enquiryId}" data-is-autos="${autosJourney ? "true" : "false"}" data-is-education="${educationJourney ? "true" : "false"}">

                    <div class="client-journey-content"><h3>Journey management</h3><div data-client-journey-list>${journeys.length ? "" : "<p>No journeys have been assigned to this client.</p>"}</div></div>
                </section>
            `;
        }

        return `
            <section class="detail-card full-width client-journeys-card" data-client-journey-panel data-client-id="${clientId}" data-enquiry-id="${enquiryId}" data-is-autos="${autosJourney ? "true" : "false"}" data-is-education="${educationJourney ? "true" : "false"}">

                <div class="client-journey-content">
                    <h3>${autosJourney ? "Vehicle sourcing progress" : "Assigned journeys"}</h3>
                    <div data-client-journey-list role="status" aria-live="polite">Loading assigned journeys...</div>
                    ${canWrite ? `
                        <details class="client-journey-assignment" data-assign-another-journey ${journeys.length ? "" : "open"}>
                            <summary ${journeys.length ? "" : "hidden"}>${journeys.length ? "Assign Another Journey" : ""}</summary>
                        <form data-client-journey-form>
                            <h4>${journeys.length ? "Assign a new journey" : "Assign journey"}</h4>
                            <label>Journey type<input name="journey_type" type="text" required maxlength="120" value="${autosJourney ? "LORDBLESS AUTOS" : ""}"></label>
                            <label>Title<input name="title" type="text" required maxlength="180" value="${autosJourney ? "Vehicle sourcing" : ""}" placeholder="e.g. Germany Nursing Career"></label>
                            <label>Destination<input name="destination" type="text" required maxlength="120" value="${autosJourney ? "Ghana" : ""}"></label>
                            <label>Service<input name="service" type="text" required maxlength="180" value="${autosJourney ? "LORDBLESS AUTOS vehicle sourcing" : ""}"></label>
                            <label>Initial journey stage<select name="stage" required>${initialStages.map((stage, index) => `<option value="${stage.value}" ${index === 0 ? "selected" : ""}>${escapeClientDetails(stage.label)}</option>`).join("")}</select></label>
                            <label>Initial operational status<select name="operational_status" required>${window.LORDBLESS_JOURNEY_STATE.operationalStatuses.map(status => `<option value="${status.value}" ${status.value === "active" ? "selected" : ""}>${escapeClientDetails(status.label)}</option>`).join("")}</select></label>
                            <label>Internal assignee (optional)<select name="internal_assignee_id"><option value="">Unassigned</option></select></label>
                            <label>Internal team / desk ${autosJourney ? "(required)" : "(optional)"}<select name="desk_id" ${autosJourney ? "required" : ""}><option value="">Unassigned</option></select></label>
                            <button type="submit" class="button button-primary">ASSIGN NEW JOURNEY</button>
                            <p data-client-journey-message role="status" aria-live="polite"></p>
                        </form>
                        </details>
                    ` : ""}
                </div>
            </section>
        `;
    }
    function renderClientFollowups(model, clientId) {
        if (!model.canReadFollowups) return "";
        const followups = Array.isArray(model.clientFollowups) ? model.clientFollowups : [];
        const autos = isAutosEnquiry(model.enquiry || {});
        const autosActivityLabels = {
            "autos:customer_contact": "Customer contact",
            "autos:quotation_followup": "Quotation follow-up",
            "autos:customer_decision": "Await customer decision",
            "autos:supplier_availability": "Supplier availability",
            "autos:payment_followup": "Payment follow-up",
            "autos:document_request": "Outstanding documents",
            "autos:shipping_update": "Shipping update",
            "autos:arrival_confirmation": "Arrival confirmation",
            "autos:delivery_coordination": "Delivery coordination"
        };
        const rows = followups.length ? followups.map(item => `
            <article class="client-workspace-row">
                <strong>${escapeClientDetails(item.notes?.match(/^AUTOS ACTIVITY: ([^\n]+)/)?.[1] || item.task_type.replaceAll("_", " "))} · ${escapeClientDetails(item.status.replaceAll("_", " "))}</strong>
                <span>Due ${escapeClientDetails(item.due_date)} · ${escapeClientDetails(item.priority)}</span>
                ${item.notes ? `<p>${escapeClientDetails(item.notes)}</p>` : ""}
            </article>
        `).join("") : "<p>No follow-up actions are recorded.</p>";
        return `
            <section class="detail-card full-width client-followups-panel"><h3>${autos ? "AUTOS Internal Follow-ups" : "Follow-ups &amp; Activity"}</h3>
                    ${model.followupError ? `<p role="alert">${escapeClientDetails(model.followupError)}</p>` : ""}
                    ${rows}
                    ${model.canWriteFollowups ? `
                        <form data-client-followup-form data-client-id="${escapeClientDetails(clientId)}">
                            <label>Due date<input name="due_date" type="date" required></label>
                            <label>${autos ? "AUTOS activity" : "Task type"}<select name="task_type" required>${autos ? Object.entries(autosActivityLabels).map(([value, label]) => `<option value="${value}">${escapeClientDetails(label)}</option>`).join("") : '<option value="client_decision">Client decision</option><option value="enquiry_contact">Client contact</option><option value="missing_document">Missing document</option><option value="payment_reminder">Payment reminder</option><option value="consultation">Consultation</option><option value="other">Other</option>'}</select></label>
                            <label>Priority<select name="priority"><option value="normal">Normal</option><option value="low">Low</option><option value="high">High</option><option value="urgent">Urgent</option></select></label>
                            <label>Notes<textarea name="notes" rows="2" maxlength="3000"></textarea></label>
                            <button class="button button-secondary" type="submit">ADD FOLLOW-UP</button>
                            <p data-client-followup-message role="status" aria-live="polite"></p>
                        </form>
                    ` : ""}
            </section>
        `;
    }

    function renderMessageHistory(model) {
        const messages = Array.isArray(model.clientMessages) ? [...model.clientMessages] : [];
        if (model.canReadDocuments) {
            const requests = Array.isArray(model.documentRequests) ? model.documentRequests : [];
            const documents = Array.isArray(model.clientDocuments) ? model.clientDocuments : [];
            requests.forEach(request => {
                if (request.portal === false || request.portal === 0) return;
                const requestId = String(request.id || "");
                if (!requestId) return;
                const latest = documents.filter(document => String(document.document_request_id || document.documentRequestId || "") === requestId)
                    .sort((left, right) => (Date.parse(right.uploaded_at || right.uploadedAt || "") || 0) - (Date.parse(left.uploaded_at || left.uploadedAt || "") || 0))[0];
                const documentStatus = String(latest?.status || "").toLowerCase();
                const requestStatus = String(request.status || "requested").toLowerCase();
                const name = request.document_name || request.documentName || request.document_type || "requested document";
                const title = documentStatus === "approved" ? "Document Approved"
                    : documentStatus === "rejected" ? "Replacement Required"
                        : ["uploaded", "reviewing"].includes(documentStatus) || requestStatus === "uploaded" ? "Document Received" : "Document Required";
                const message = documentStatus === "approved" ? `The ${name} submission was approved.`
                    : documentStatus === "rejected" ? (latest.rejection_reason || latest.rejectionReason || `The ${name} submission was rejected; a replacement is required.`)
                        : title === "Document Received" ? `The ${name} submission was received and is under review.`
                            : request.message || `A ${name} submission was requested.`;
                const createdAt = latest?.approved_at || latest?.approvedAt || latest?.rejected_at || latest?.rejectedAt || latest?.uploaded_at || latest?.uploadedAt || request.created_at || request.createdAt;
                messages.push({
                    id: `document-request-${requestId}`, type: "document_request", title, message,
                    createdAt,
                    readAt: request.read_at || request.readAt || (documentStatus === "approved" || requestStatus !== "requested" ? createdAt : null),
                    isDocumentRequestNotice: true
                });
            });
        }
        messages.sort((left, right) => (Date.parse(right.createdAt || right.created_at || "") || 0) - (Date.parse(left.createdAt || left.created_at || "") || 0));
        const messageError = model.clientMessageError || "";
        return `
            <section class="detail-card full-width client-message-history">
                <h3>Client Portal Messages</h3>
                <p>Read-only client communications and document request notices. Internal notes are not shown.</p>
                ${messageError ? `<p role="alert">${escapeClientDetails(messageError)}</p>` : ""}
                ${messages.length ? `<div class="client-message-list">${messages.map(message => `
                    <article class="client-message-item">
                        <div><strong>${escapeClientDetails(message.title || "Client update")}</strong><span>${escapeClientDetails(message.isDocumentRequestNotice ? "Document request" : displayStatus(message.type))}</span></div>
                        <p>${escapeClientDetails(message.message || "")}</p>
                        <small><time datetime="${escapeClientDetails(message.createdAt || "")}">${escapeClientDetails(formatDate(message.createdAt))}</time> · ${message.readAt ? "Read by client" : "Unread"}</small>
                    </article>`).join("")}</div>` : `<p>${messageError ? "Message history is unavailable." : "No client portal messages have been recorded."}</p>`}
            </section>
        `;
    }

    function renderProfessionalAssessments(model) {
        const decisions = Array.isArray(model.professionalAssessments) ? model.professionalAssessments : [];
        const questionnaires = Array.isArray(model.clientQuestionnaires) ? model.clientQuestionnaires : [];
        const history = Array.isArray(model.professionalAssessmentHistory) ? model.professionalAssessmentHistory : [];
        return `
            <section class="detail-card full-width">
                <div class="section-header"><div><h3>Professional Assessments</h3><p class="section-subtitle">Current decisions and questionnaire status for this client.</p></div><button type="button" class="button button-secondary" data-client-profile-route="assessments" data-client-id="${escapeClientDetails(model.clientId || "")}">Open Assessments</button></div>
                ${model.professionalAssessmentError ? `<p role="alert">${escapeClientDetails(model.professionalAssessmentError)}</p>` : ""}
                <h4>Current service decisions</h4>
                ${decisions.length ? `<div class="client-workspace-list">${decisions.map(item => `<article class="client-workspace-row"><strong>${escapeClientDetails(serviceLabel(item.service_code || "Consultancy Service"))} · ${escapeClientDetails(displayStatus(item.decision))}</strong>${item.assessment_reason ? `<span>Reason: ${escapeClientDetails(item.assessment_reason)}</span>` : ""}${item.admin_comments ? `<span>${escapeClientDetails(item.admin_comments)}</span>` : ""}<small>${escapeClientDetails(item.reviewer_name || "Reviewer unavailable")} · ${escapeClientDetails(formatDate(item.reviewed_at || item.updated_at))}</small></article>`).join("")}</div>` : `<p>No professional decisions are recorded for this client.</p>`}
                <h4>Client questionnaire status</h4>
                ${questionnaires.length ? `<div class="client-workspace-list">${questionnaires.map(item => `<article class="client-workspace-row"><strong>${escapeClientDetails(displayStatus(item.status))}</strong><span>Step ${escapeClientDetails(item.current_step || "—")} ${item.submitted_at ? `· Submitted ${escapeClientDetails(formatDate(item.submitted_at))}` : "· Not submitted"}</span><small>Updated ${escapeClientDetails(formatDate(item.updated_at))}</small></article>`).join("")}</div>` : `<p>No client questionnaire is recorded.</p>`}
                ${history.length ? `<h4>Recent decision history</h4><div class="client-workspace-list">${history.slice(0, 8).map(item => `<article class="client-workspace-row"><strong>${escapeClientDetails(serviceLabel(item.service_code || "Consultancy Service"))} · ${escapeClientDetails(displayStatus(item.previous_decision ? `${item.previous_decision} → ${item.decision}` : item.decision))}</strong><span>${escapeClientDetails(item.assessment_reason || "No reason recorded")}</span><small>${escapeClientDetails(item.reviewer_name || "Reviewer unavailable")} · ${escapeClientDetails(formatDate(item.changed_at))}</small></article>`).join("")}</div>` : ""}
            </section>`;
    }

    function renderClientFinanceData(panel, model, clientId, data, refunds = [], refundError = "") {
        const requests = (data.requests || []).filter(item => String(item.clientId || item.client_id || "") === String(clientId));
        const payments = (data.payments || []).filter(item => String(item.clientId || item.client_id || "") === String(clientId));
        const receipts = (data.receipts || []).filter(item => String(item.clientId || item.client_id || "") === String(clientId));
        const assessment = model.assessmentPayment || null;
        const balances = new Map();
        function add(currency, key, amount) {
            if (!currency) return;
            const row = balances.get(currency) || { requested: 0, paid: 0, outstanding: 0 };
            row[key] += Number(amount) || 0;
            balances.set(currency, row);
        }
        const refundsFor = paymentIds => refunds.filter(refund => paymentIds.has(String(refund.related_source_id || "")))
            .reduce((sum, refund) => sum + Number(refund.amount || 0), 0);
        requests.forEach(item => {
            const currency = item.currency || "GHS";
            const amount = Number(item.amount || item.total || 0);
            const paymentIds = new Set(payments.filter(payment => String(payment.paymentRequestId || payment.payment_request_id || "") === String(item.id)).map(payment => String(payment.id)));
            const paid = Math.max(0, Number(item.amountPaid || item.amount_paid || 0) - refundsFor(paymentIds));
            add(currency, "requested", amount);
            add(currency, "paid", paid);
            add(currency, "outstanding", Math.max(0, amount - paid));
        });
        if (assessment) {
            const amount = Number(assessment.amount ?? assessment.standard_amount ?? 0);
            const paid = assessment.status === "paid" && assessment.verification_status === "verified" ? Number(assessment.amount_received || assessment.amount || 0) : 0;
            if (amount > 0) {
                const netPaid = Math.max(0, paid - refundsFor(new Set(assessment.id ? [String(assessment.id)] : [])));
                add("GHS", "requested", amount);
                add("GHS", "paid", netPaid);
                add("GHS", "outstanding", Math.max(0, amount - netPaid));
            }
        }
        const summary = [...balances.entries()].map(([currency, value]) => `<div class="client-profile-finance-currency"><h4>${escapeClientDetails(currency)}</h4><div class="detail-grid"><div><span>Total requested</span><strong>${currency} ${value.requested.toFixed(2)}</strong></div><div><span>Verified payments</span><strong>${currency} ${value.paid.toFixed(2)}</strong></div><div><span>Outstanding</span><strong>${currency} ${value.outstanding.toFixed(2)}</strong></div></div></div>`).join("");
        const requestRows = requests.map(item => {
            const currency = item.currency || "GHS";
            const paymentIds = new Set(payments.filter(payment => String(payment.paymentRequestId || payment.payment_request_id || "") === String(item.id)).map(payment => String(payment.id)));
            const paid = Math.max(0, Number(item.amountPaid || item.amount_paid || 0) - refundsFor(paymentIds));
            const requested = Number(item.amount || item.total || 0);
            return `<tr><td>${escapeClientDetails(item.reference || "—")}</td><td>${escapeClientDetails(item.title || item.description || item.service || "Service payment")}</td><td>${escapeClientDetails(item.status || "requested")}</td><td>${escapeClientDetails(currency)} ${requested.toFixed(2)}</td><td>${escapeClientDetails(currency)} ${paid.toFixed(2)}</td><td>${escapeClientDetails(currency)} ${Math.max(0, requested - paid).toFixed(2)}</td></tr>`;
        }).join("");
        const paymentRows = payments.map(item => {
            const receipt = receipts.find(receiptItem => String(receiptItem.paymentId || receiptItem.payment_id || "") === String(item.id)) || {};
            return `<tr><td>${escapeClientDetails(formatDate(item.paymentDate || item.payment_date || item.verifiedAt || item.verified_at))}</td><td>${escapeClientDetails(item.purpose || item.description || item.service || "Client payment")}</td><td>${escapeClientDetails(item.currency || "GHS")} ${Number(item.amountReceived || item.amount_received || item.amount || 0).toFixed(2)}</td><td>${escapeClientDetails(receipt.receiptNumber || receipt.receipt_number || item.receiptNumber || item.receipt_number || "—")}</td></tr>`;
        }).join("");
        const assessmentRow = assessment?.receipt_number && assessment.status === "paid" && assessment.verification_status === "verified"
            ? `<tr><td>${escapeClientDetails(formatDate(assessment.payment_date || assessment.verified_at))}</td><td>Initial assessment and consultation</td><td>GHS ${Number(assessment.amount_received || assessment.amount || 0).toFixed(2)}</td><td>${escapeClientDetails(assessment.receipt_number)}</td></tr>`
            : "";
        const refundRows = refunds.map(item => `<tr><td>${escapeClientDetails(formatDate(item.entry_date))}</td><td>${escapeClientDetails(item.payment_reference || "—")}</td><td>${escapeClientDetails(item.currency || "GHS")} ${Number(item.amount || 0).toFixed(2)}</td><td>${escapeClientDetails(item.description || item.remarks || "Refund")}</td></tr>`).join("");
        panel.innerHTML = `<section class="detail-card full-width"><div class="section-header"><div><h3>Client Financial Profile</h3><p class="section-subtitle">Amounts are separated by currency. Verified source payments, refunds and receipts remain linked to their original records.</p></div><button type="button" class="button button-secondary" data-client-profile-route="finance">Open Finance</button></div>${summary || `<p>No financial requests or payments are recorded for this client.</p>`}<h4>Payment requests</h4><div class="lbc-finance-client-table-wrap"><table class="lbc-finance-client-table"><thead><tr><th>Reference</th><th>Service</th><th>Status</th><th>Requested</th><th>Paid</th><th>Outstanding</th></tr></thead><tbody>${requestRows || `<tr><td colspan="6">No service payment requests.</td></tr>`}</tbody></table></div><h4>Verified payment and receipt history</h4><div class="lbc-finance-client-table-wrap"><table class="lbc-finance-client-table"><thead><tr><th>Date</th><th>Payment</th><th>Amount received</th><th>Receipt</th></tr></thead><tbody>${paymentRows}${assessmentRow || (!paymentRows ? `<tr><td colspan="4">No verified payment history.</td></tr>` : "")}</tbody></table></div><h4>Refund history</h4>${refundError ? `<p role="status">Refund history is currently unavailable: ${escapeClientDetails(refundError)}</p>` : `<div class="lbc-finance-client-table-wrap"><table class="lbc-finance-client-table"><thead><tr><th>Date</th><th>Reference</th><th>Refunded</th><th>Details</th></tr></thead><tbody>${refundRows || `<tr><td colspan="4">No refunds recorded.</td></tr>`}</tbody></table></div>`}</section>`;
        panel.querySelector("[data-client-profile-route='finance']")?.addEventListener("click", () => {
            document.getElementById("enquiry-modal")?.classList.add("hidden");
            document.querySelector('.nav-item[data-view="finance"]')?.click();
        });
    }

    function renderEnquiry(container, model) {
        const enquiry = model.enquiry || {};
        const client = { ...(enquiry.client || {}), ...(model.client || {}) };
        const journey = enquiry.journey && typeof enquiry.journey === "object" ? enquiry.journey : {};
        const travel = enquiry.travel && typeof enquiry.travel === "object" ? enquiry.travel : {};
        const clientName = client.fullName || client.full_name || enquiry.client_name || enquiry.full_name || "Client";
        const destination = journey.destination || enquiry.destination || travel.destination;
        const timeframe = journey.timeframe || journey.travelDates || journey.travel_dates || enquiry.timeframe || enquiry.travel_dates || enquiry.travelDates || travel.travelPeriod;
        const preferredContact = journey.preferredContact || journey.preferred_contact || enquiry.preferredContact || enquiry.preferred_contact;
        const additionalInformation = journey.additionalInformation || journey.additional_information || enquiry.additionalInformation || enquiry.additional_information || enquiry.general?.additionalInformation;
        const services = Array.isArray(enquiry.services) ? enquiry.services : enquiry.services ? [enquiry.services] : enquiry.service ? [enquiry.service] : [];
        const linkedEnquiries = Array.isArray(model.linkedEnquiries) ? model.linkedEnquiries : [];
        const associatedServices = [...new Set(linkedEnquiries.flatMap(item => Array.isArray(item.services) ? item.services : item.services ? [item.services] : item.service ? [item.service] : []).map(serviceLabel).filter(Boolean))];
        const submitted = enquiry.createdAt || enquiry.created_at || enquiry.submitted_at || enquiry.submittedAt || "";
        const assessmentPayment = model.assessmentPayment || null;
        const paymentVerified = assessmentPayment?.status === "paid" && assessmentPayment?.verification_status === "verified";
        const isRegistered = Boolean(model.isRegisteredClient || paymentVerified);
        const hasLinkedClientRecord = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(model.clientId || client.id || ""));
        const hasPortalAccount = Boolean(model.portalState?.account || model.portalState?.access_status);
        const registrationLabel = isRegistered
            ? "Registered client"
            : !hasLinkedClientRecord || model.canReadAssessment
                ? (assessmentPayment ? "Prospective client · initial payment not verified" : hasPortalAccount ? "Prospective client · onboarding" : "Prospect")
                : "Registration status unavailable";
        const assignedJourneys = Array.isArray(model.assignedJourneys) ? model.assignedJourneys : [];
        const journeySummaries = assignedJourneys.map(item => ({
            title: item.title || item.service || "Client journey",
            stage: window.LORDBLESS_JOURNEY_STATE?.stageLabelForJourney(item.stage, item) || displayStatus(item.stage),
            desk: item.deskName || (item.desk
                ? window.LORDBLESS_ADMIN_ACCESS?.getJourneyDeskLabel({ desk: item.desk, destination: "" }) || "Desk assigned"
                : item.deskId
                    ? (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(item.deskId))
                        ? "Desk assigned (name unavailable)"
                        : window.LORDBLESS_ADMIN_ACCESS?.getJourneyDeskLabel({ deskId: item.deskId, destination: "" }) || "Desk assigned")
                    : "Desk not assigned")
        }));
        const hasJourneyContext = isRegistered || assignedJourneys.length > 0;
        const hasExistingDocuments = (model.clientDocuments || []).length > 0 || (model.documentRequests || []).length > 0;
        const hasAppointments = (model.appointments || []).length > 0 || Boolean(model.consultationMeeting);
        const profileKind = model.entryPoint === "clients"
            ? (isRegistered ? "Registered Client Details" : "Client Record Details")
            : "Enquiry Details";
        const tabs = [
            ["overview", "Overview"],
            ["onboarding", "Onboarding & Initial Payment"],
            ...(model.canReadProfessionalAssessment ? [["assessment", "Assessments"]] : []),
            ...(model.canReadApplications && hasLinkedClientRecord ? [["applications", "Applications"]] : []),
            ...(model.canReadFinance ? [["finance", "Finance"]] : []),
            ...(hasJourneyContext ? [["journeys", "Journeys"]] : []),
            ...(isRegistered || (model.canReadDocuments && hasExistingDocuments) ? [["documents", "Documents"]] : []),
            ...(isRegistered || hasAppointments ? [["appointments", "Appointments"]] : []),
            ...(model.canReadMessages ? [["messages", "Messages"]] : []),
            ...(model.canReadFollowups ? [["activity", "Follow-ups & Activity"]] : [])
        ];
        const tabButton = ([key, label], index) => `<button type="button" class="client-profile-tab ${index === 0 ? "is-active" : ""}" id="client-profile-tab-${key}" role="tab" aria-selected="${index === 0}" aria-controls="client-profile-panel-${key}" tabindex="${index === 0 ? "0" : "-1"}" data-client-profile-tab="${key}">${escapeClientDetails(label)}</button>`;
        const details = serviceSections(enquiry);
        const journeyPanel = hasJourneyContext ? renderJourneyManagement(model) : `<section class="detail-card full-width"><h3>Journey Management</h3><p>Journey assignment is available after the initial assessment payment is verified. Existing journey activity will remain visible here.</p></section>`;
        const documentsPanel = model.canReadDocuments && (isRegistered || hasExistingDocuments)
            ? renderClientDocuments(model)
            : `<section class="detail-card full-width"><h3>Documents</h3><p>Document management will be available in the registered client workspace, after applicable access requirements are met.</p></section>`;
        const appointmentsPanel = (isRegistered || hasAppointments)
            ? renderAppointments(model, model.clientId)
            : `<section class="detail-card full-width"><h3>Appointments</h3><p>Appointments will appear here when an assessment consultation is scheduled.</p></section>`;
        const activityPanel = model.canReadFollowups
            ? renderClientFollowups(model, model.clientId)
            : `<section class="detail-card full-width"><h3>Follow-ups & Activity</h3><p>Follow-up access is restricted by your current permissions.</p></section>`;

        container.innerHTML = `
            <div class="enquiry-detail-page client-enquiry-view client-profile-workspace">
                <header class="client-profile-header">
                    <div class="client-profile-heading">
                        <p class="section-eyebrow">${escapeClientDetails(profileKind)}</p>
                        <h2>${escapeClientDetails(clientName)}</h2>
                        <div class="client-profile-header-meta">
                            ${clientDisplayId(client) !== "ID pending" ? `<span>${escapeClientDetails(clientDisplayId(client))}</span>` : ""}
                            <span>${escapeClientDetails(enquiry.reference || enquiry.enquiry_reference || enquiry.id || "Enquiry reference unavailable")}</span>
                            <span>${escapeClientDetails(formatDate(submitted))}</span>
                            <span class="status ${isRegistered ? "status-completed" : "status-reviewing"}">${escapeClientDetails(registrationLabel)}</span>
                            ${enquiry.status ? `<span class="status status-${escapeClientDetails(enquiry.status)}">${escapeClientDetails(String(enquiry.status).replaceAll("_", " "))}</span>` : ""}
                            ${services.length ? `<span>${escapeClientDetails(services.map(serviceLabel).join(", "))}</span>` : ""}
                            ${destination ? `<span>${escapeClientDetails(destination)}</span>` : ""}
                        </div>
                    </div>
                    <div class="client-profile-header-actions">
                        ${model.entryPoint !== "clients" && model.canOpenClientProfile && isRegistered && hasLinkedClientRecord ? `<button type="button" class="button button-secondary" data-open-linked-client-profile="${escapeClientDetails(model.clientId || client.id)}">Open Client Profile</button>` : ""}
                        <button type="button" class="button button-secondary" data-close-client-details>Back to ${model.entryPoint === "clients" ? "Clients" : "Enquiries"}</button>
                    </div>
                </header>
                <div class="client-profile-stat-strip" aria-label="Profile summary">
                    <div><span>Portal access</span><strong>${escapeClientDetails(accessStatus(model.portalState || model))}</strong></div>
                    <div><span>Initial assessment</span><strong>${escapeClientDetails(assessmentPayment ? `${assessmentPayment.status || "requested"} · ${assessmentPayment.verification_status || "not verified"}` : model.canReadFinance ? "No payment request" : "Not available")}</strong></div>
                    <div><span>Journeys</span><strong>${assignedJourneys.length ? `${assignedJourneys.length} assigned` : "None assigned"}</strong></div>
                </div>
                <div class="client-profile-tablist" role="tablist" aria-label="Client record sections">${tabs.map(tabButton).join("")}</div>
                <section class="client-profile-panel is-active" id="client-profile-panel-overview" role="tabpanel" aria-labelledby="client-profile-tab-overview" data-client-profile-panel="overview">
                    <div class="detail-grid client-profile-overview-grid">
                        <section class="detail-card"><h3>Personal & Contact Information</h3>${detailRows({"Full name": clientName, "Permanent Client ID": clientDisplayId(client), Email: client.email || enquiry.client_email || enquiry.email, Telephone: client.whatsapp || client.phone || enquiry.client_whatsapp || enquiry.whatsapp, Nationality: client.nationality || enquiry.nationality, "Country of residence": client.currentCountry || client.current_country || enquiry.current_country}) || "<p>Client information has not been provided.</p>"}</section>
                        <section class="detail-card"><h3>${model.entryPoint === "clients" ? "Selected Enquiry" : "Submitted Pathway"}</h3>${detailRows({"Enquiry reference": enquiry.reference || enquiry.enquiry_reference || enquiry.id, "Submitted on": submitted, "Services requested": services.map(serviceLabel), Destination: destination, Timeframe: timeframe, "Preferred contact": preferredContact, Purpose: enquiry.purpose || travel.purpose || enquiry.business?.purpose, "Enquiry status": displayStatus(enquiry.status)}) || "<p>Submitted pathway details are unavailable.</p>"}</section>
                        ${model.entryPoint === "clients" ? `<section class="detail-card full-width"><h3>Client Relationship</h3><p>${associatedServices.length ? `Associated services: ${escapeClientDetails(associatedServices.join(", "))}` : "No linked service enquiries are recorded."}</p>${linkedEnquiries.length ? `<div class="client-workspace-list">${linkedEnquiries.map(item => { const itemServices = Array.isArray(item.services) ? item.services : item.services ? [item.services] : item.service ? [item.service] : []; const itemJourney = item.journey || {}; return `<article class="client-workspace-row"><strong>${escapeClientDetails(itemServices.map(serviceLabel).join(", ") || "Service enquiry")}</strong><span>${escapeClientDetails(itemJourney.destination || item.destination || item.travel?.destination || "Destination not recorded")} · ${escapeClientDetails(displayStatus(item.status))}</span><small>${escapeClientDetails(item.reference || item.enquiry_reference || item.id || "Reference unavailable")} · ${escapeClientDetails(formatDate(item.createdAt || item.created_at || item.submitted_at))}</small></article>`; }).join("")}</div>` : ""}${journeySummaries.length ? `<h4>Journey and desk assignments</h4><div class="client-workspace-list">${journeySummaries.map(item => `<article class="client-workspace-row"><strong>${escapeClientDetails(item.title)}</strong><span>${escapeClientDetails(item.stage)} · ${escapeClientDetails(item.desk)}</span></article>`).join("")}</div>` : ""}</section>` : ""}
                        ${model.entryPoint === "clients" ? renderServiceAgreementStatus(model) : ""}
                        ${details}
                        <section class="detail-card full-width"><h3>Additional Information</h3><p>${escapeClientDetails(textValue(additionalInformation) || "Not provided")}</p></section>
                    </div>
                </section>
                <section class="client-profile-panel" id="client-profile-panel-onboarding" role="tabpanel" aria-labelledby="client-profile-tab-onboarding" data-client-profile-panel="onboarding" hidden>
                    <div class="detail-grid"><section class="detail-card full-width"><h3>Portal Onboarding</h3>${renderPortalAccess(model.portalState || model, model.clientId)}</section>${renderAssessment(model, model.clientId) || `<section class="detail-card full-width"><h3>Initial Assessment Payment</h3><p>Finance permission is required to view or manage the initial assessment payment.</p></section>`}</div>
                </section>
                ${model.canReadProfessionalAssessment ? `<section class="client-profile-panel" id="client-profile-panel-assessment" role="tabpanel" aria-labelledby="client-profile-tab-assessment" data-client-profile-panel="assessment" hidden>${renderProfessionalAssessments(model)}</section>` : ""}
                ${model.canReadApplications && hasLinkedClientRecord ? `<section class="client-profile-panel" id="client-profile-panel-applications" role="tabpanel" aria-labelledby="client-profile-tab-applications" data-client-profile-panel="applications" hidden><section class="detail-card full-width"><h3>External Applications</h3><div data-client-applications-panel data-client-id="${escapeClientDetails(model.clientId || client.id)}" data-can-write="${model.canWriteApplications ? "true" : "false"}"><p role="status">Loading applications…</p></div></section></section>` : ""}
                ${model.canReadFinance ? `<section class="client-profile-panel" id="client-profile-panel-finance" role="tabpanel" aria-labelledby="client-profile-tab-finance" data-client-profile-panel="finance" hidden><p role="status" data-client-finance-loading>Loading client financial profile…</p></section>` : ""}
                ${hasJourneyContext ? `<section class="client-profile-panel" id="client-profile-panel-journeys" role="tabpanel" aria-labelledby="client-profile-tab-journeys" data-client-profile-panel="journeys" hidden>${journeyPanel}</section>` : ""}
                ${(isRegistered || (model.canReadDocuments && hasExistingDocuments)) ? `<section class="client-profile-panel" id="client-profile-panel-documents" role="tabpanel" aria-labelledby="client-profile-tab-documents" data-client-profile-panel="documents" hidden>${documentsPanel}</section>` : ""}
                ${(isRegistered || hasAppointments) ? `<section class="client-profile-panel" id="client-profile-panel-appointments" role="tabpanel" aria-labelledby="client-profile-tab-appointments" data-client-profile-panel="appointments" hidden>${appointmentsPanel}</section>` : ""}
                ${model.canReadMessages ? `<section class="client-profile-panel" id="client-profile-panel-messages" role="tabpanel" aria-labelledby="client-profile-tab-messages" data-client-profile-panel="messages" hidden>${renderMessageHistory(model)}</section>` : ""}
                ${model.canReadFollowups ? `<section class="client-profile-panel" id="client-profile-panel-activity" role="tabpanel" aria-labelledby="client-profile-tab-activity" data-client-profile-panel="activity" hidden>${activityPanel}</section>` : ""}
                ${isAutosEnquiry(enquiry) ? `<section class="detail-card full-width autos-customer-portal-admin" data-autos-customer-portal data-client-id="${escapeClientDetails(model.clientId || client.id || client.client_id || "")}" data-enquiry-id="${escapeClientDetails(enquiry.id || "")}"><p>Loading AUTOS customer transaction tools…</p></section>` : ""}
            </div>
        `;

        container.querySelector("[data-close-client-details]")?.addEventListener("click", () => {
            document.getElementById("enquiry-modal")?.classList.add("hidden");
        });
        container.querySelector("[data-open-linked-client-profile]")?.addEventListener("click", event => {
            const targetClientId = event.currentTarget.dataset.openLinkedClientProfile;
            if (targetClientId && typeof window.openAdminClient === "function") window.openAdminClient(targetClientId);
        });
        const tabButtons = [...container.querySelectorAll("[data-client-profile-tab]")];
        const tabPanels = [...container.querySelectorAll("[data-client-profile-panel]")];
        tabPanels.forEach(panel => { panel.tabIndex = 0; });
        const activateTab = button => {
            const selected = button.dataset.clientProfileTab;
            tabButtons.forEach(tab => {
                const active = tab === button;
                tab.classList.toggle("is-active", active);
                tab.setAttribute("aria-selected", String(active));
                tab.tabIndex = active ? 0 : -1;
            });
            tabPanels.forEach(panel => {
                const active = panel.dataset.clientProfilePanel === selected;
                panel.hidden = !active;
                panel.classList.toggle("is-active", active);
            });
        };
        tabButtons.forEach((button, index) => {
            button.addEventListener("click", () => activateTab(button));
            button.addEventListener("keydown", event => {
                if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                event.preventDefault();
                const next = event.key === "Home" ? 0 : event.key === "End" ? tabButtons.length - 1
                    : (index + (event.key === "ArrowRight" ? 1 : -1) + tabButtons.length) % tabButtons.length;
                tabButtons[next].focus();
                activateTab(tabButtons[next]);
            });
        });
        container.querySelectorAll("[data-client-profile-route]").forEach(button => {
            button.addEventListener("click", () => {
                document.getElementById("enquiry-modal")?.classList.add("hidden");
                if (button.dataset.clientProfileRoute === "assessments" && typeof window.openAdminAssessmentClient === "function") {
                    window.openAdminAssessmentClient(button.dataset.clientId || "");
                    return;
                }
                document.querySelector(`.nav-item[data-view="${button.dataset.clientProfileRoute}"]`)?.click();
            });
        });
        if (model.canReadFinance && model.clientId) {
            const financePanel = container.querySelector('[data-client-profile-panel="finance"]');
            const paymentService = window.LORDBLESS_CENTRAL_SERVICE_PAYMENTS;
            Promise.resolve().then(() => {
                if (!paymentService?.loadAdmin) throw new Error("The Finance payment service is not available.");
                return paymentService.loadAdmin();
            }).then(async data => {
                let refunds = [];
                let refundError = "";
                const payments = data?.payments || [];
                const assessmentId = model.assessmentPayment?.id;
                const sourceIds = [...new Set([...payments.map(item => String(item.id || "")), ...(assessmentId ? [String(assessmentId)] : [])].filter(Boolean))];
                if (sourceIds.length && typeof lordblessSupabase !== "undefined") {
                    const refundResult = await lordblessSupabase.from("finance_adjustments")
                        .select("id,related_source_type,related_source_id,entry_date,amount,currency,payment_reference,description,remarks")
                        .eq("transaction_class", "refund")
                        .in("related_source_id", sourceIds)
                        .order("entry_date", { ascending: false });
                    if (refundResult.error) refundError = refundResult.error.message;
                    else refunds = refundResult.data || [];
                }
                if (financePanel?.isConnected) renderClientFinanceData(financePanel, model, model.clientId, data || {}, refunds, refundError);
            }).catch(error => {
                if (financePanel?.isConnected) financePanel.innerHTML = `<section class="detail-card full-width"><h3>Client Financial Profile</h3><p role="alert">Client financial records could not be loaded: ${escapeClientDetails(error?.message || "Finance connection error")}</p></section>`;
            });
        }
    }
    window.LORDBLESS_CLIENT_DETAILS = window.LORDBLESS_CLIENT_DETAILS || {};
    window.LORDBLESS_CLIENT_DETAILS.renderEnquiry = renderEnquiry;
})();
