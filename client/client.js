/**
 * ============================================================
 * LORDBLESS CONSULTANCY
 * CLIENT PORTAL CONTROLLER
 * ============================================================
 *
 * BATCH 2
 * Premium Client Dashboard
 *
 * IMPORTANT:
 * - Supabase Auth and the linked public.clients profile establish identity.
 * - Journeys, finance, messages, and document content remain prototype data.
 * - Do not use prototype records to determine authenticated ownership.
 * ============================================================
 */


/* ============================================================
   CLIENT ACCOUNT
   ============================================================ */

   const LORDBLESS_DEVELOPMENT_CLIENT_ID =
    "LBC-CLIENT-0001";

const LORDBLESS_SHARED_CLIENT =
    window.LORDBLESS_PORTAL_MOCK_DATA.getClient(
        LORDBLESS_DEVELOPMENT_CLIENT_ID
    );

const LORDBLESS_CLIENT_DEVELOPMENT_FIXTURE = {

    id:
        LORDBLESS_SHARED_CLIENT.id,

    fullName:
        LORDBLESS_SHARED_CLIENT.fullName,

    email:
        LORDBLESS_SHARED_CLIENT.email,

    whatsapp:
        "+233201234567",

    currentCountry:
        "Ghana",

    nationality:
        "Ghanaian",

    dateOfBirth:
        "1992-06-14",

    passportNumber:
        "G12345678",

    passportIssueDate:
        "2021-12-16",

    passportExpiryDate:
        "2026-12-15",

    currentTransactionId:
        "LBC-2026-00021",


    /* ========================================================
       PERMANENT DOCUMENT LIBRARY
       ======================================================== */

    documents: [

        {
            id:
                "DOC-0001",

            type:
                "passport",

            name:
                "International Passport",

            filename:
                "passport.pdf",

            status:
                "approved",

            issueDate:
                "2021-12-16",

            expiryDate:
                "2026-12-15",

            isCurrent:
                true
        },


        {
            id:
                "DOC-0002",

            type:
                "cv",

            name:
                "Curriculum Vitae",

            filename:
                "kwame-mensah-cv.pdf",

            status:
                "approved",

            issueDate:
                null,

            expiryDate:
                null,

            isCurrent:
                true
        },


        {
            id:
                "DOC-0003",

            type:
                "professional_certificate",

            name:
                "Professional Certificate",

            filename:
                "professional-certificate.pdf",

            status:
                "reviewing",

            issueDate:
                null,

            expiryDate:
                null,

            isCurrent:
                true
        }

    ],


    /* ========================================================
       CLIENT JOURNEYS
       ======================================================== */

    transactions: [

        {

            id:
                "LBC-2026-00021",

            services:
                ["careers"],

            service:
                "LORDBLESS GLOBAL CAREERS",

            title:
                "Germany Career Journey",

            desk:
                "germany_europe",

            destination:
                "Germany",

            stage:
                "preparation",

            operationalStatus:
                "active",

            created:
                "2026-09-15",

            updated:
                "2026-09-16",

            description:
                "Career pathway and relocation support for Germany.",

        },


        {

            id:
                "LBC-2026-00008",

            services:
                ["travel"],

            service:
                "LORDBLESS TRAVEL",

            title:
                "China Business Trip",

            desk:
                "china",

            destination:
                "China",

            stage:
                "completed",

            operationalStatus:
                "completed",

            created:
                "2026-07-10",

            updated:
                "2026-08-02",

            description:
                "Business travel planning and support for China.",

        }

    ]

};

const LORDBLESS_CLIENT_ACCOUNT = {
    id: null,
    clientCode: null,
    fullName: "",
    email: "",
    whatsapp: "",
    currentCountry: "",
    nationality: "",
    dateOfBirth: "",
    passportNumber: "",
    passportIssueDate: "",
    passportExpiryDate: "",
    currentTransactionId: null,
    documents: [],
    documentRequests: [],
    documentRequirements: [],
    transactions: []
};

const INITIAL_ASSESSMENT_PURPOSE =
    "initial_assessment_consultation";

const CLIENT_FULL_ACCESS_LOCK_MESSAGE =
    "Available after your Initial Assessment & 30-Minute Consultation payment has been verified.";

let clientAccountAccessStatus = null;
let clientOnboardingNotice = "";
let clientAssessmentPayment = null;
let clientAssessmentPaymentLoaded = false;
let clientPendingPaymentRequestFocus = false;
let clientConsultationMeeting = null;
let clientConsultationNotifications = [];
let clientOnboardingDataError = "";
let clientDocumentRequestRefreshTimer = null;

/* ============================================================
   SHARED PORTAL MOCK DATA
   ============================================================

   Development-only helper for the shared mock client and
   journey reference data. Authenticated startup does not call it.

   This is temporary development infrastructure.

   Remaining journey data will be migrated separately.
   ============================================================ */

function applySharedPortalMockClient() {

    if (
        !window.LORDBLESS_PORTAL_MOCK_DATA ||
        typeof
            window.LORDBLESS_PORTAL_MOCK_DATA.getClient !==
            "function" ||
        typeof
            window.LORDBLESS_PORTAL_MOCK_DATA.getClientJourneys !==
            "function"
    ) {

        console.warn(
            "LORDBLESS: Shared portal mock data is not available."
        );

        return;
    }


    const sharedClient =
        window.LORDBLESS_PORTAL_MOCK_DATA.getClient(
            LORDBLESS_DEVELOPMENT_CLIENT_ID
        );


    const sharedJourneys =
        window.LORDBLESS_PORTAL_MOCK_DATA.getClientJourneys(
            LORDBLESS_DEVELOPMENT_CLIENT_ID
        );


    if (!sharedClient) {

        console.warn(
            "LORDBLESS: Active mock client was not found."
        );

        return;
    }


    /* ========================================================
       CLIENT IDENTITY
       ======================================================== */

    LORDBLESS_CLIENT_ACCOUNT.id =
        sharedClient.id;

    LORDBLESS_CLIENT_ACCOUNT.fullName =
        sharedClient.fullName ||
        sharedClient.name ||
        "";

    LORDBLESS_CLIENT_ACCOUNT.email =
        sharedClient.email ||
        "";


    /* ========================================================
       CURRENT JOURNEYS
       ======================================================== */

    LORDBLESS_CLIENT_ACCOUNT.transactions =
        sharedJourneys.map(
            journey => {
                const journeyState = window.LORDBLESS_JOURNEY_STATE;

                const serviceKey =
                    String(
                        journey.service || ""
                    ).toLowerCase();


                let serviceType =
                    "other";


                if (
                    serviceKey.includes(
                        "career"
                    )
                ) {

                    serviceType =
                        "careers";

                }
                else if (
                    serviceKey.includes(
                        "travel"
                    )
                ) {

                    serviceType =
                        "travel";

                }
                else if (
                    serviceKey.includes(
                        "business"
                    )
                ) {

                    serviceType =
                        "business";

                }


                return {

                    ...journey,

                    services: [
                        serviceType
                    ],

                    stage: journeyState.normalizeStage(journey.stage),
                    operationalStatus: journeyState.normalizeOperationalStatus(journey.operational_status || journey.operationalStatus),

                    created: journey.created_at || journey.created || null,

                    updated: journey.updated_at || journey.updated || null,

                    description:
                        journey.service
                            ? `${journey.service} support for ${journey.destination || "your selected destination"}.`
                            : "LORDBLESS journey support."

                };

            }
        );


    /* ========================================================
       CURRENT JOURNEY
       ======================================================== */

    LORDBLESS_CLIENT_ACCOUNT.currentTransactionId =
        sharedJourneys.length
            ? sharedJourneys[0].id
            : null;


    /* ========================================================
       TEMPORARY DOCUMENT RESET
       ========================================================

       The previous documents belonged to Kwame Mensah.

       Do not carry them into Akosua's account.
       Document data will be connected separately.
       ======================================================== */

    LORDBLESS_CLIENT_ACCOUNT.documents =
        [];

}


/* ============================================================
   APPLY SHARED MOCK CLIENT
   ============================================================ */

/* ============================================================
   VIEW DEFINITIONS
   ============================================================ */

const CLIENT_VIEW_CONFIG = {

    overview: {
        title:
            "Overview"
    },

    journeys: {
        title:
            "My Journey"
    },

    documents: {
        title:
            "My Documents"
    },

    applications: {
        title:
            "Applications"
    },

    messages: {
        title:
            "Messages & Requests"
    },

    payments: {
    title:
        "My Payments"
},

    assessment: {
        title:
            "My Assessment"
    },

    profile: {
        title:
            "My Profile"
    },

    support: {
        title:
            "Help & Support"
    }

};


/* ============================================================
   INITIALISE CLIENT PORTAL
   ============================================================ */

function initialiseClientPortal() {

    populateClientIdentity();

    renderDashboard();

    renderClientOnboardingPanel();

    initialiseClientOnboarding();

    if (isClientFullPortalActivated()) {
        renderTransactionHistory();
        renderDocuments();
    }

    initialiseNavigation();

    initialiseActions();

    initialiseModal();

    initialiseMobileSidebar();

    initialiseClientMessages();

    showView(
        "overview"
    );

    const journeyCard = document.getElementById("dashboard-journey-card");
    if (journeyCard && journeyCard.dataset.selectionBound !== "true") {
        journeyCard.dataset.selectionBound = "true";
        journeyCard.addEventListener("click", event => {
            const link = event.target.closest("[data-view-link]");
            if (!link || !journeyCard.contains(link)) return;
            event.preventDefault();
            showView(link.dataset.viewLink);
        });
        journeyCard.addEventListener("change", event => {
            if (event.target.matches("#dashboard-journey-select")) {
                selectedDashboardJourneyId = event.target.value || null;
                renderDashboard();
            }
        });
    }

    if (window.LORDBLESS_CLIENT_ASSESSMENT?.refreshSummary) {
        void window.LORDBLESS_CLIENT_ASSESSMENT.refreshSummary().then(renderDashboard);
    }

}


let clientPortalInitialised = false;
let selectedDashboardJourneyId = null;
let clientAuthLookupUserId = null;
let clientAuthResolvedUserId = null;
let clientJourneyLoadError = "";
let clientDocumentLoadError = "";
let clientDocumentRequirementLoadError = "";
let clientDocumentViewRequestKey = "";
let clientDocumentViewRequestPromise = null;


function applyAuthenticatedClientRecord(client, registeredEmail = "") {

    Object.assign(
        LORDBLESS_CLIENT_ACCOUNT,
        {
            id: client.id,
            clientCode: client.client_code || client.clientCode || null,
            fullName: client.full_name || "",
            email: registeredEmail || client.email || "",
            whatsapp: client.whatsapp || "",
            currentCountry: client.current_country || "",
            nationality: client.nationality || "",
            dateOfBirth: "",
            passportNumber: "",
            passportIssueDate: "",
            passportExpiryDate: "",
            currentTransactionId: null,
            transactions: [],
            documents: [],
            documentRequests: [],
            documentRequirements: []
        }
    );

}


function mapAuthenticatedClientJourney(journey) {

    const journeyState = window.LORDBLESS_JOURNEY_STATE;
    const stage = journeyState.normalizeStage(journey.stage);
    const operationalStatus = journeyState.normalizeOperationalStatus(journey.operational_status);
    const isCompleted = stage === "completed";
    const statusMismatch = (stage === "completed") !== (operationalStatus === "completed");
    const statusLabel = statusMismatch ? "Status needs review" : journeyState.operationalStatusLabel(operationalStatus);
    const serviceLabel = journey.service || journey.journey_type || "Consultancy Service";
    const category = `${journey.journey_type || ""} ${serviceLabel}`.toLowerCase();
    const serviceType = category.includes("career")
        ? "careers"
        : category.includes("business")
            ? "business"
            : category.includes("travel") || category.includes("tourism")
                ? "travel"
                : "education";

    return {
        id: journey.id,
        clientId: journey.client_id,
        enquiryId: journey.enquiry_id || null,
        journeyType: journey.journey_type || "",
        title: journey.title || serviceLabel,
        destination: journey.destination || "",
        service: serviceLabel,
        services: [serviceType],
        status: isCompleted ? "completed" : "in_progress",
        stage,
        operationalStatus,
        statusMismatch,
        statusLabel,
        created: journey.created_at || null,
        updated: journey.updated_at || null,
        description: "Your LORDBLESS CONSULTANCY service journey.",
        nextStep: "Your LORDBLESS CONSULTANCY Team will update your journey here."
    };

}

function isInternalAutosJourney(journey) {
    const identity = [journey?.journey_type, journey?.service, journey?.title]
        .filter(Boolean).join(" ").toLowerCase();
    return identity.includes("autos") || identity.includes("vehicle sourcing");
}


async function loadAuthenticatedClientJourneys(clientId) {

    LORDBLESS_CLIENT_ACCOUNT.transactions = [];
    LORDBLESS_CLIENT_ACCOUNT.currentTransactionId = null;
    clientJourneyLoadError = "";
    const requestUserId = clientAuthLookupUserId;

    const { data, error } = await lordblessSupabase
        .from("client_journeys")
        .select("id, client_id, enquiry_id, journey_type, title, destination, service, stage, operational_status, created_at, updated_at")
        .eq("client_id", clientId)
        .order("created_at", { ascending: true });

    if (error) {
        clientJourneyLoadError = error.message || String(error);
        console.error("LORDBLESS CLIENT JOURNEYS SUPABASE ERROR:", error);
        return;
    }

    const journeys = (data || [])
        .filter(journey => journey.client_id === clientId)
        // AUTOS sourcing progress remains staff-only in Phase 1. The same
        // canonical journey record can support a separately secured Phase 2.
        .filter(journey => !isInternalAutosJourney(journey))
        .map(mapAuthenticatedClientJourney);
    if (clientId !== LORDBLESS_CLIENT_ACCOUNT.id || requestUserId !== clientAuthLookupUserId) return;

    LORDBLESS_CLIENT_ACCOUNT.transactions = journeys;
    LORDBLESS_CLIENT_ACCOUNT.currentTransactionId =
        journeys.find(journey => journey.operationalStatus === "active" && journey.stage !== "completed")?.id ||
        journeys.find(journey => journey.statusMismatch && journey.stage !== "completed")?.id ||
        journeys[0]?.id ||
        null;

}


function mapAuthenticatedClientDocumentRequest(item) {
    return {
        ...item,
        clientId: item.client_id,
        enquiryId: item.enquiry_id,
        requirementId: item.requirement_id || null,
        documentType: item.document_type,
        documentName: item.document_name,
        name: item.document_name,
        title: item.document_name,
        type: item.request_type,
        createdAt: item.created_at,
        sentAt: item.sent_at,
        viewedAt: item.viewed_at,
        completedAt: item.completed_at,
        databaseRequest: true
    };
}

function mapAuthenticatedClientDocument(item) {
    return {
        ...item,
        id: item.id,
        name: item.name || item.document_name || item.title || item.file_name || "Client document",
        filename: item.filename || item.file_name || "",
        type: item.type || item.document_type || "other",
        status: item.status || item.review_status || "reviewing",
        uploadedAt: item.uploadedAt || item.uploaded_at || "",
        expiryDate: item.expiryDate || item.valid_until || item.expiry_date || item.expires_at || "",
        issueDate: item.issueDate || item.valid_from || item.issue_date || null,
        approvedAt: item.approved_at || null,
        rejectedAt: item.rejected_at || null,
        rejectionReason: item.rejection_reason || "",
        version: item.version || 1,
        isCurrent: item.is_current !== false,
        isReusable: item.is_reusable === true,
        storagePath: item.storage_path || "",
        documentRequestId: item.document_request_id || null
    };
}

async function refreshAuthenticatedClientDocumentRequests() {
    const clientId = LORDBLESS_CLIENT_ACCOUNT.id;
    const requestUserId = clientAuthLookupUserId;
    if (!clientId || !requestUserId || requestUserId !== clientAuthResolvedUserId || document.hidden) return;

    try {
        const { data, error } = await lordblessSupabase
            .from("document_requests")
            .select("*")
            .eq("client_id", clientId)
            .eq("portal", true)
            .order("created_at", { ascending: false });
        if (error) throw error;
        if (clientId !== LORDBLESS_CLIENT_ACCOUNT.id || requestUserId !== clientAuthLookupUserId) return;

        const nextRequests = (data || [])
            .filter(item => item.client_id === clientId)
            .map(mapAuthenticatedClientDocumentRequest);
        const getRequestState = requests => JSON.stringify(requests.map(item => [item.id, item.status, item.message, item.updated_at]));
        const requestStateChanged = getRequestState(LORDBLESS_CLIENT_ACCOUNT.documentRequests || []) !== getRequestState(nextRequests);
        LORDBLESS_CLIENT_ACCOUNT.documentRequests = nextRequests;
        if (requestStateChanged) {
            const rows = await window.LORDBLESS_DATA.getClientDocuments(clientId);
            if (clientId !== LORDBLESS_CLIENT_ACCOUNT.id || requestUserId !== clientAuthLookupUserId) return;
            LORDBLESS_CLIENT_ACCOUNT.documents = (Array.isArray(rows) ? rows : [])
                .filter(item => item?.client_id === clientId)
                .map(mapAuthenticatedClientDocument);
        }
        updateClientMessageBadge();
        if (requestStateChanged && document.getElementById("view-messages")?.classList.contains("active")) renderClientMessages();
        if (requestStateChanged && document.getElementById("view-documents")?.classList.contains("active")) renderDocuments();
        if (requestStateChanged && document.getElementById("view-overview")?.classList.contains("active")) renderDashboard();
    } catch (error) {
        console.warn("LORDBLESS CLIENT DOCUMENT REQUEST REFRESH ERROR:", error?.message || error);
    }
}

async function refreshAuthenticatedClientNotifications() {
    const clientId = LORDBLESS_CLIENT_ACCOUNT.id;
    const requestUserId = clientAuthLookupUserId;
    if (!clientId || !requestUserId || requestUserId !== clientAuthResolvedUserId || document.hidden) return;

    try {
        const [consultationResult, appointmentResult] = await Promise.all([
            lordblessSupabase
                .from("client_consultation_notifications")
                .select("id, client_id, meeting_id, revision, event_type, title, message, created_at, read_at")
                .eq("client_id", clientId)
                .order("created_at", { ascending: false }),
            lordblessSupabase
                .from("client_appointment_notifications")
                .select("id, client_id, appointment_id, event_type, title, message, created_at, read_at")
                .eq("client_id", clientId)
                .order("created_at", { ascending: false })
        ]);
        if (consultationResult.error) throw consultationResult.error;
        if (appointmentResult.error) throw appointmentResult.error;

        const appointmentNotifications = (appointmentResult.data || [])
            .filter(item => item.client_id === clientId);
        const appointmentIds = [...new Set(appointmentNotifications.map(item => item.appointment_id).filter(Boolean))];
        let appointments = [];
        if (appointmentIds.length) {
            const appointmentsResult = await lordblessSupabase
                .from("client_appointments")
                .select("id, title, starts_at, timezone, duration_minutes, channel, location, meeting_link, instructions, status")
                .eq("client_id", clientId)
                .in("id", appointmentIds);
            if (appointmentsResult.error) throw appointmentsResult.error;
            appointments = appointmentsResult.data || [];
        }
        if (clientId !== LORDBLESS_CLIENT_ACCOUNT.id || requestUserId !== clientAuthLookupUserId) return;

        const appointmentsById = new Map(appointments.map(appointment => [String(appointment.id), appointment]));
        const nextNotifications = [
            ...(consultationResult.data || [])
                .filter(item => item.client_id === clientId)
                .map(item => ({
                    id: item.id,
                    clientId: item.client_id,
                    title: item.title,
                    message: item.message,
                    type: `consultation_${item.event_type}`,
                    createdAt: item.created_at,
                    read: Boolean(item.read_at),
                    databaseNotification: true
                })),
            ...appointmentNotifications.map(item => ({
                id: item.id,
                clientId: item.client_id,
                title: item.title,
                message: item.message,
                type: `appointment_${item.event_type}`,
                createdAt: item.created_at,
                read: Boolean(item.read_at),
                databaseNotification: true,
                appointmentNotification: true,
                appointment: appointmentsById.get(String(item.appointment_id)) || null,
                appointmentEvent: item.event_type
            }))
        ];
        const previousState = JSON.stringify(clientConsultationNotifications.map(item => [item.id, item.read, item.title, item.message]));
        const nextState = JSON.stringify(nextNotifications.map(item => [item.id, item.read, item.title, item.message]));
        clientConsultationNotifications = nextNotifications;
        updateClientMessageBadge();
        if (previousState !== nextState && document.getElementById("view-messages")?.classList.contains("active")) {
            renderClientMessages();
        }
    } catch (error) {
        console.warn("LORDBLESS CLIENT NOTIFICATION REFRESH ERROR:", error?.message || error);
    }
}

async function loadAuthenticatedClientDocuments(clientId) {
    LORDBLESS_CLIENT_ACCOUNT.documents = [];
    LORDBLESS_CLIENT_ACCOUNT.documentRequests = [];
    LORDBLESS_CLIENT_ACCOUNT.documentRequirements = [];
    clientDocumentViewRequestKey = "";
    clientDocumentLoadError = "";
    clientDocumentRequirementLoadError = "";

    if (
        !window.LORDBLESS_DATA ||
        typeof window.LORDBLESS_DATA.getClientDocuments !== "function"
    ) {
        clientDocumentLoadError = "The secure document data reader is unavailable.";
        return;
    }

    const requestUserId = clientAuthLookupUserId;
    const enquiryIds = [...new Set((LORDBLESS_CLIENT_ACCOUNT.transactions || [])
        .map(item => item.enquiryId || item.enquiry_id)
        .filter(Boolean))];

    try {
        const [rows, requestResult, requirementResult] = await Promise.all([
            window.LORDBLESS_DATA.getClientDocuments(clientId),
            lordblessSupabase.from("document_requests").select("*").eq("client_id", clientId).eq("portal", true).order("created_at", { ascending: false }),
            enquiryIds.length
                ? lordblessSupabase.from("enquiry_requirements")
                    .select("id,enquiry_id,document_type,document_name,status,required,client_document_id")
                    .in("enquiry_id", enquiryIds)
                : Promise.resolve({ data: [], error: null })
        ]);
        if (requestResult.error) throw requestResult.error;
        if (
            clientId !== LORDBLESS_CLIENT_ACCOUNT.id ||
            requestUserId !== clientAuthLookupUserId
        ) return;

        LORDBLESS_CLIENT_ACCOUNT.documents = (Array.isArray(rows) ? rows : [])
            .filter(item => item?.client_id === clientId)
            .map(mapAuthenticatedClientDocument);
        LORDBLESS_CLIENT_ACCOUNT.documentRequests = (requestResult.data || [])
            .filter(item => item.client_id === clientId)
            .map(mapAuthenticatedClientDocumentRequest);
        if (requirementResult.error) {
            clientDocumentRequirementLoadError = requirementResult.error.message || "Education pathway requirements could not be loaded.";
        } else {
            LORDBLESS_CLIENT_ACCOUNT.documentRequirements = (requirementResult.data || [])
                .filter(item => enquiryIds.includes(item.enquiry_id));
        }
    } catch (error) {
        clientDocumentLoadError = error?.message || String(error);
        console.error("LORDBLESS CLIENT DOCUMENT LOAD ERROR:", error);
    }
}

async function markVisibleClientDocumentRequestsAsViewed() {
    const clientId = String(LORDBLESS_CLIENT_ACCOUNT.id || "");
    const requests = Array.isArray(LORDBLESS_CLIENT_ACCOUNT.documentRequests)
        ? LORDBLESS_CLIENT_ACCOUNT.documentRequests
        : [];
    const requested = requests.filter(request => request?.status === "requested");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(clientId) || !requested.length) return;

    const requestKey = `${clientId}:${requested.map(request => request.id).sort().join(",")}`;
    if (requestKey === clientDocumentViewRequestKey || clientDocumentViewRequestPromise) return;
    clientDocumentViewRequestKey = requestKey;
    clientDocumentViewRequestPromise = (async () => {
        try {
            const { error } = await lordblessSupabase.rpc("mark_client_document_requests_viewed");
            if (error) throw error;
            if (clientId !== LORDBLESS_CLIENT_ACCOUNT.id) return;
            await loadAuthenticatedClientDocuments(clientId);
            if (clientId === LORDBLESS_CLIENT_ACCOUNT.id) {
                renderDocuments();
                updateClientMessageBadge();
            }
        } catch (error) {
            console.error("LORDBLESS DOCUMENT REQUEST VIEW STATUS ERROR:", error);
            const container = document.getElementById("document-centre-container");
            if (container && !container.querySelector("[data-document-view-status-error]")) {
                container.insertAdjacentHTML("afterbegin", `<p data-document-view-status-error role="alert">Document requests are visible, but their viewed status could not be saved. ${escapeHTML(error?.message || "Please try again later.")}</p>`);
            }
        } finally {
            clientDocumentViewRequestPromise = null;
        }
    })();
    await clientDocumentViewRequestPromise;
}

window.addEventListener("lordbless:client-document-updated", async event => {
    const clientId = event.detail?.clientId;
    if (!clientId || clientId !== LORDBLESS_CLIENT_ACCOUNT.id) return;
    await loadAuthenticatedClientDocuments(clientId);
    if (clientId !== LORDBLESS_CLIENT_ACCOUNT.id) return;
    renderDocuments();
});


function getInitialAssessmentPaymentRequests() {
    const clientId = LORDBLESS_CLIENT_ACCOUNT.id;
    const bridge = window.LORDBLESS_PAYMENT_BRIDGE;

    if (
        !clientId ||
        !clientPortalInitialised ||
        !clientAuthResolvedUserId ||
        clientAuthResolvedUserId !== clientAuthLookupUserId
    ) return [];

    const requests = bridge && typeof bridge.getPaymentRequests === "function"
        ? bridge.getPaymentRequests(clientId)
        : bridge?.load?.().paymentRequests || [];

    const localRequests = (Array.isArray(requests) ? requests : [])
        .filter(request =>
            request &&
            request.clientId === clientId &&
            request.purpose === INITIAL_ASSESSMENT_PURPOSE
        );

    // The database-backed request is shared between devices and supersedes
    // any legacy local assessment request for this same client.
    if (clientAssessmentPayment?.client_id === clientId) {
        return [mapAssessmentPaymentRequest(clientAssessmentPayment)];
    }
    if (clientAssessmentPaymentLoaded) return [];

    return localRequests
        .sort((a, b) =>
            new Date(b.createdAt || 0).getTime() -
            new Date(a.createdAt || 0).getTime()
        );
}


function mapAssessmentPaymentRequest(payment) {
    if (!payment) return null;
    return {
        ...payment,
        id: payment.id,
        clientId: payment.client_id,
        purpose: payment.purpose || INITIAL_ASSESSMENT_PURPOSE,
        reference: payment.reference,
        description: "Initial Assessment & 30-Minute Consultation",
        amount: Number(payment.amount || 1000),
        amountPaid: payment.verification_status === "verified"
            ? Number(payment.amount_received ?? payment.amount)
            : 0,
        receivedAmount: payment.verification_status === "verified"
            ? Number(payment.amount_received ?? payment.amount)
            : null,
        standardAmount: Number(payment.standard_amount ?? payment.standardAmount ?? 1000),
        discountAmount: Number(payment.discount_amount ?? payment.discountAmount ?? 0),
        currency: payment.currency || "GHS",
        verificationStatus: payment.verification_status,
        paymentInstructions: payment.payment_instructions || payment.paymentInstructions || "",
        clientCode: payment.client_code || "ID pending",
        verifiedByName: payment.verified_by_name || "",
        receiptNumber: payment.receipt_number || null,
        receiptIssuedAt: payment.receipt_issued_at || null,
        clientPaymentSubmittedAt: payment.client_payment_submitted_at,
        clientPaymentDate: payment.client_payment_date,
        clientPaymentReference: payment.client_payment_reference,
        requestedDate: payment.created_at,
        databaseAssessment: true
    };
}


function mapAssessmentPaymentReceipt(payment) {
    if (!payment?.receipt_number || payment.verification_status !== "verified") return null;
    return {
        id: payment.receipt_number,
        receiptNumber: payment.receipt_number,
        paymentRequestId: payment.id,
        paymentId: payment.id,
        // Keep the UUID for the authenticated-client ownership filter. The
        // human-readable client code is carried separately for receipt display.
        clientId: payment.client_id,
        clientCode: payment.client_code || "ID pending",
        clientName: LORDBLESS_CLIENT_ACCOUNT.fullName || LORDBLESS_CLIENT_ACCOUNT.name || "Client",
        paymentRequestReference: payment.reference,
        description: "Initial Assessment & 30-Minute Consultation",
        transactionTitle: "Initial Assessment & 30-Minute Consultation",
        amount: Number(payment.amount_received ?? payment.amount),
        standardAmount: Number(payment.standard_amount ?? 1000),
        discountAmount: Number(payment.discount_amount ?? 0),
        currency: payment.currency || "GHS",
        paymentDate: payment.payment_date,
        paymentMethod: "Mobile Money",
        paymentReference: payment.transaction_reference,
        issuedAt: payment.receipt_issued_at,
        verifiedAt: payment.verified_at,
        verifiedByName: payment.verified_by_name || "Finance",
        status: "issued",
        databaseAssessment: true
    };
}


function getClientFinanceReceipts() {
    const localReceipts = Array.isArray(window.LORDBLESS_RECEIPTS)
        ? window.LORDBLESS_RECEIPTS
        : [];
    const databaseReceipt = mapAssessmentPaymentReceipt(clientAssessmentPayment);
    if (!databaseReceipt) return localReceipts;

    return [
        ...localReceipts.filter(receipt =>
            String(receipt?.receiptNumber || receipt?.receipt_number || "") !== databaseReceipt.receiptNumber &&
            String(receipt?.paymentRequestId || receipt?.payment_request_id || "") !== databaseReceipt.paymentRequestId
        ),
        databaseReceipt
    ];
}


async function loadClientOnboardingData(clientId) {
    const requestUserId = clientAuthLookupUserId;
    clientAssessmentPayment = null;
    clientAssessmentPaymentLoaded = false;
    clientConsultationMeeting = null;
    clientConsultationNotifications = [];
    clientOnboardingDataError = "";

    const [paymentResult, meetingResult, notificationsResult, appointmentNotificationsResult, appointmentsResult] = await Promise.all([
        lordblessSupabase
            .from("client_assessment_payment_status")
            .select("*")
            .eq("client_id", clientId)
            .maybeSingle(),
        lordblessSupabase
            .from("client_consultation_meeting_status")
            .select("*")
            .eq("client_id", clientId)
            .maybeSingle(),
        lordblessSupabase
            .from("client_consultation_notifications")
            .select("id, client_id, meeting_id, revision, event_type, title, message, created_at, read_at")
            .eq("client_id", clientId)
            .order("created_at", { ascending: false }),
        lordblessSupabase
            .from("client_appointment_notifications")
            .select("id, client_id, appointment_id, event_type, title, message, created_at, read_at")
            .eq("client_id", clientId)
            .order("created_at", { ascending: false }),
        Promise.resolve(lordblessSupabase
            .from("client_appointments")
            .select("id, title, starts_at, timezone, duration_minutes, channel, location, meeting_link, instructions, status")
            .eq("client_id", clientId)
            .order("starts_at", { ascending: true }))
            .catch(error => ({ data: null, error }))
    ]);

    if (
        clientId !== LORDBLESS_CLIENT_ACCOUNT.id ||
        requestUserId !== clientAuthLookupUserId
    ) return;

    if (paymentResult.error) {
        clientOnboardingDataError = paymentResult.error.message || "Assessment payment data is not available yet.";
        console.warn("LORDBLESS CLIENT ASSESSMENT PAYMENT DATA UNAVAILABLE:", paymentResult.error.message);
    } else if (paymentResult.data?.client_id === clientId) {
        clientAssessmentPayment = paymentResult.data;
    }
    clientAssessmentPaymentLoaded = true;

    if (meetingResult.error) {
        console.warn("LORDBLESS CLIENT CONSULTATION DATA UNAVAILABLE:", meetingResult.error.message);
    } else if (meetingResult.data?.client_id === clientId) {
        clientConsultationMeeting = meetingResult.data;
    }

    if (notificationsResult.error) {
        console.warn("LORDBLESS CLIENT CONSULTATION MESSAGES UNAVAILABLE:", notificationsResult.error.message);
    } else {
        clientConsultationNotifications = (notificationsResult.data || [])
            .filter(item => item.client_id === clientId)
            .map(item => ({
                id: item.id,
                clientId: item.client_id,
                title: item.title,
                message: item.message,
                type: `consultation_${item.event_type}`,
                createdAt: item.created_at,
                read: Boolean(item.read_at),
                databaseNotification: true
            }));
    }

    if (appointmentsResult.error) {
        console.warn("LORDBLESS CLIENT APPOINTMENTS UNAVAILABLE:", appointmentsResult.error.message);
    }
    const appointmentsById = new Map((appointmentsResult.data || []).map(appointment => [
        String(appointment.id),
        appointment
    ]));

    if (appointmentNotificationsResult.error) {
        console.warn("LORDBLESS CLIENT APPOINTMENT MESSAGES UNAVAILABLE:", appointmentNotificationsResult.error.message);
    } else {
        clientConsultationNotifications = [
            ...clientConsultationNotifications,
            ...(appointmentNotificationsResult.data || [])
                .filter(item => item.client_id === clientId)
                .map(item => ({
                    id: item.id,
                    clientId: item.client_id,
                    title: item.title,
                    message: item.message,
                    type: `appointment_${item.event_type}`,
                    createdAt: item.created_at,
                    read: Boolean(item.read_at),
                    databaseNotification: true,
                    appointmentNotification: true,
                    appointment: appointmentsById.get(String(item.appointment_id)) || null,
                    appointmentEvent: item.event_type
                }))
        ];
    }

    if (window.LORDBLESS_CENTRAL_SERVICE_PAYMENTS) {
        try {
            const central = await window.LORDBLESS_CENTRAL_SERVICE_PAYMENTS.loadClient();
            if (clientId !== LORDBLESS_CLIENT_ACCOUNT.id || requestUserId !== clientAuthLookupUserId) return;
            const local = window.LORDBLESS_PAYMENT_BRIDGE?.load?.() || {};
            const keepLocal = list => (Array.isArray(list) ? list : []).filter(item => !item?.databaseServicePayment);
            window.LORDBLESS_PAYMENT_REQUESTS = [
                ...keepLocal(local.paymentRequests),
                ...central.requests
            ];
            window.LORDBLESS_PAYMENTS = [
                ...keepLocal(local.paymentRecords),
                ...central.payments
            ];
            window.LORDBLESS_RECEIPTS = [
                ...keepLocal(local.receipts),
                ...central.receipts
            ];
            window.LORDBLESS_CLIENT_SERVICE_PAYMENT_ERROR = "";
        } catch (error) {
            window.LORDBLESS_CLIENT_SERVICE_PAYMENT_ERROR = error?.message || "Service payment information is temporarily unavailable.";
            console.warn("LORDBLESS CLIENT SERVICE PAYMENTS UNAVAILABLE:", window.LORDBLESS_CLIENT_SERVICE_PAYMENT_ERROR);
        }
    }
}

window.addEventListener("lordbless:client-finance-retry", async () => {
    const clientId = LORDBLESS_CLIENT_ACCOUNT?.id;
    if (!clientId) return;
    try {
        await loadClientOnboardingData(clientId);
    } finally {
        renderClientFinance();
        renderDashboard();
    }
});
window.addEventListener("lordbless:service-payment-submitted", async () => {
    const clientId = LORDBLESS_CLIENT_ACCOUNT?.id;
    if (!clientId) return;
    await loadClientOnboardingData(clientId);
    renderClientFinance();
    renderDashboard();
});


function getClientOnboardingPaymentState() {
    const requests = getInitialAssessmentPaymentRequests();

    if (clientAccountAccessStatus === "active") {
        return { state: "full", request: requests[0] || null };
    }

    const request = requests[0] || null;
    if (!request) {
        return { state: "assessment_pending", request: null };
    }

    const requestStatus = String(request.status || "").toLowerCase();
    const verificationStatus = String(request.verificationStatus || "").toLowerCase();
    const awaitingVerification =
        requestStatus === "awaiting_verification" ||
        verificationStatus === "pending" ||
        Boolean(request.clientPaymentSubmittedAt);

    return {
        state: awaitingVerification ? "awaiting_verification" : "payment_requested",
        request
    };
}


function isClientFullPortalActivated() {
    return clientAccountAccessStatus === "active";
}


function formatOnboardingAmount(request) {
    const amount = Number(request?.amount ?? request?.total ?? 1000);
    const currency = request?.currency || "GHS";
    return `${currency} ${amount.toFixed(2)}`;
}


function renderClientOnboardingPanel() {
    const panel = document.getElementById("client-onboarding-panel");
    if (!panel) return;

    const onboarding = getClientOnboardingPaymentState();
    if (onboarding.state === "full") {
        panel.hidden = true;
        panel.innerHTML = "";
        updateClientPortalGate();
        return;
    }
    const request = onboarding.request;
    const amount = formatOnboardingAmount(request);
    const notice = clientOnboardingNotice
        ? `<p class="client-onboarding-lock-message">${escapeHTML(clientOnboardingNotice)}</p>`
        : "";
    const paymentAvailabilityNotice = clientOnboardingDataError
        ? `<p role="status">Payment request status could not be loaded. Please refresh or contact Finance before making a payment.</p>`
        : !request
            ? `<p>Finance has not issued a shared payment request yet. It will appear in Finance when available.</p>`
            : "";

    if (onboarding.state === "awaiting_verification") {
        panel.innerHTML = `
            <p class="portal-eyebrow">ACCOUNT SETUP</p>
            <span class="client-onboarding-status">PAYMENT AWAITING VERIFICATION</span>
            <h3>Initial Assessment &amp; 30-Minute Consultation</h3>
            <p>Amount payable: ${escapeHTML(amount)}</p>
            <p>Finance must verify payment before your consultation can be scheduled and full Client Portal access is activated.</p>
            ${notice}
        `;
    } else {
        const status = onboarding.state === "payment_requested"
            ? "INITIAL ASSESSMENT & CONSULTATION PAYMENT REQUESTED"
            : "INITIAL ASSESSMENT & CONSULTATION PENDING";

        panel.innerHTML = `
            <p class="portal-eyebrow">ACCOUNT SETUP</p>
            <span class="client-onboarding-status">${status}</span>
            <h3>Initial Assessment &amp; 30-Minute Consultation</h3>
            <p><strong>Amount payable:</strong> ${request ? escapeHTML(amount) : "GHS 1,000.00"}</p>
            ${paymentAvailabilityNotice}
            <p>Pay externally. Send your payment confirmation screenshot to LORDBLESS CONSULTANCY on WhatsApp. Finance must verify payment before your consultation can be scheduled.</p>
            <div class="client-onboarding-actions">
                <button type="button" class="primary-button" data-onboarding-action="view-payment">
                    VIEW PAYMENT REQUEST
                </button>
            </div>
            ${notice}
        `;
    }

    panel.hidden = false;
    updateClientPortalGate();
}


function updateClientPortalGate() {
    const fullAccess = isClientFullPortalActivated();

    document.querySelectorAll('.client-nav-item[data-view="journeys"], .client-nav-item[data-view="documents"], .client-nav-item[data-view="applications"]')
        .forEach(button => {
            button.classList.toggle("is-locked", !fullAccess);
            button.setAttribute("aria-disabled", fullAccess ? "false" : "true");
            button.title = fullAccess ? "" : CLIENT_FULL_ACCESS_LOCK_MESSAGE;
        });
}


function initialiseClientOnboarding() {
    const panel = document.getElementById("client-onboarding-panel");
    if (panel && panel.dataset.onboardingBound !== "true") {
        panel.dataset.onboardingBound = "true";
        panel.addEventListener("click", event => {
            const button = event.target.closest("[data-onboarding-action]");
            if (!button || !panel.contains(button)) return;

            if (button.dataset.onboardingAction === "view-payment") {
                clientOnboardingNotice = "";
                clientPendingPaymentRequestFocus = true;
                showView("payments");
                focusClientPaymentRequest();
            } else if (button.dataset.onboardingAction === "view-receipt") {
                const request = getClientOnboardingPaymentState().request;
                showView("payments");
                setTimeout(() => {
                    const receiptButton = Array.from(
                        document.querySelectorAll('[data-finance-action="view-receipt"]')
                    ).find(item =>
                        item.dataset.receiptId === request?.receiptId ||
                        item.dataset.receiptId === request?.receiptNumber
                    );
                    receiptButton?.click();
                }, 0);
            }
        });
    }

    const refresh = () => {
        renderClientOnboardingPanel();
        if (window.LORDBLESS_CLIENT_ASSESSMENT?.refreshSummary) {
            void window.LORDBLESS_CLIENT_ASSESSMENT.refreshSummary().then(renderDashboard);
        }
        if (document.getElementById("view-payments")?.classList.contains("active")) {
            renderClientFinance();
        }
    };

    window.addEventListener("lordbless:payment-data-updated", event => {
        const payload = event.detail?.payload;
        if (
            payload?.clientId === LORDBLESS_CLIENT_ACCOUNT.id &&
            payload?.purpose === INITIAL_ASSESSMENT_PURPOSE
        ) refresh();
    });

    window.addEventListener("storage", event => {
        if (event.key === "LORDBLESS_PORTAL_DATA_BRIDGE_V1") refresh();
    });

    window.addEventListener("lordbless:assessment-payment-updated", event => {
        const payment = event.detail?.payment;
        if (!payment || payment.client_id !== LORDBLESS_CLIENT_ACCOUNT.id) return;
        clientAssessmentPayment = payment;
        clientAssessmentPaymentLoaded = true;
        clientOnboardingDataError = "";
        renderClientOnboardingPanel();
        renderClientFinance();
        if (window.LORDBLESS_CLIENT_ASSESSMENT?.refreshSummary) {
            void window.LORDBLESS_CLIENT_ASSESSMENT.refreshSummary().then(renderDashboard);
        }
    });
}


async function handleClientPortalSession(session) {

    if (!session?.user) {
        clientAuthLookupUserId = null;
        clientAuthResolvedUserId = null;
        window.location.replace("../portal-login.html");
        return;
    }

    if (clientAuthLookupUserId === session.user.id) {
        return;
    }

    clientAuthLookupUserId = session.user.id;
    clientAuthResolvedUserId = null;

    try {
        let { data: account, error: accountError } =
            await lordblessSupabase
                .from("client_accounts")
                .select("client_id, access_status")
                .eq("auth_user_id", session.user.id)
                .maybeSingle();

        if (accountError) throw accountError;

        if (
            !account ||
            !["activation_required", "active"].includes(account.access_status)
        ) {
            clientAuthLookupUserId = null;
            clientAuthResolvedUserId = null;
            window.location.replace(
                "../portal-login.html?error=client-access-inactive"
            );
            return;
        }

        if (window.LORDBLESS_CLIENT_PORTAL_ROUTING?.resolve) {
            const route = await window.LORDBLESS_CLIENT_PORTAL_ROUTING.resolve(account.access_status);
            account.access_status = route.accessStatus || account.access_status;
            if (route.destination === "autos") {
                window.location.replace("../autos-portal.html");
                return;
            }
            if (route.destination === "restricted") {
                clientAuthLookupUserId = null;
                clientAuthResolvedUserId = null;
                window.location.replace("../portal-login.html?error=client-access-inactive");
                return;
            }
        }

        clientAccountAccessStatus = account.access_status;

        let clientResult = await lordblessSupabase
            .from("clients")
            .select("id, client_code, full_name, email, whatsapp, current_country, nationality")
            .eq("id", account.client_id)
            .maybeSingle();

        if (isClientCodeColumnUnavailable(clientResult.error)) {
            clientResult = await lordblessSupabase
                .from("clients")
                .select("id, full_name, email, whatsapp, current_country, nationality")
                .eq("id", account.client_id)
                .maybeSingle();
        }

        const { data: client, error: clientError } = clientResult;

        if (clientError) throw clientError;
        if (!client || client.id !== account.client_id) {
            throw new Error("The linked client profile is unavailable.");
        }

        applyAuthenticatedClientRecord(client, session.user.email || "");
        populateClientIdentity();
        initialiseClientSettingsForms();
        await loadClientOnboardingData(client.id);
        if (account.access_status === "active") {
            await loadAuthenticatedClientJourneys(client.id);
            await loadAuthenticatedClientDocuments(client.id);
        } else {
            LORDBLESS_CLIENT_ACCOUNT.transactions = [];
            LORDBLESS_CLIENT_ACCOUNT.currentTransactionId = null;
            LORDBLESS_CLIENT_ACCOUNT.documents = [];
        }
        clientAuthResolvedUserId = session.user.id;
        updateClientMessageBadge();
        if (window.LORDBLESS_CLIENT_ASSESSMENT?.refreshSummary) {
            void window.LORDBLESS_CLIENT_ASSESSMENT.refreshSummary().then(renderDashboard);
        }

        const clientApp =
            document.getElementById("client-portal-app");

        if (clientApp) {
            clientApp.style.display = "";
        }

        if (!clientPortalInitialised) {
            clientPortalInitialised = true;
            initialiseClientPortal();
        } else {
            renderDashboard();
            renderClientOnboardingPanel();
            if (account.access_status === "active") {
                renderTransactionHistory();
                renderDocuments();
                renderDashboard();
            } else {
                LORDBLESS_CLIENT_ACCOUNT.transactions = [];
            }
        }
    } catch (error) {
        clientAuthLookupUserId = null;
        clientAuthResolvedUserId = null;
        console.error(
            "LORDBLESS CLIENT ACCOUNT RESOLUTION ERROR:",
            error
        );
        window.location.replace("../portal-login.html?error=client-account-unavailable");
    }

}


function isClientCodeColumnUnavailable(error) {
    if (!error) return false;

    const message = [error.message, error.details, error.hint]
        .filter(Boolean)
        .join(" ");
    if (["42703", "PGRST204"].includes(error.code) && /client_code/i.test(message)) {
        return true;
    }

    return /client_code/i.test(message) &&
        /(column|schema cache|does not exist|could not find|not found)/i.test(message);
}


async function initialiseClientAuth() {

    lordblessSupabase.auth.onAuthStateChange(
        (event, session) => {

            if (event === "INITIAL_SESSION") {
                return;
            }

            void handleClientPortalSession(session);

        }
    );

    try {
        const { data, error } =
            await lordblessSupabase.auth.getSession();

        if (error) throw error;

        await handleClientPortalSession(
            data?.session || null
        );
    } catch (error) {
        console.error(
            "LORDBLESS CLIENT AUTH SESSION ERROR:",
            error
        );
        window.location.assign(
            "../portal-login.html"
        );
    }

}


async function signOutClient() {

    try {
        const { error } =
            await lordblessSupabase.auth.signOut();

        if (error) throw error;

        window.location.assign(
            "../portal-login.html"
        );
    } catch (error) {
        showModal(
            "Unable to Sign Out",
            error?.message || String(error)
        );
    }

}


/* ============================================================
   CLIENT IDENTITY
   ============================================================ */

function populateClientIdentity() {

    const formattedName =
        formatClientName(
            LORDBLESS_CLIENT_ACCOUNT.fullName
        );
    const initials = getClientNameInitials(formattedName);

    document.querySelectorAll("[data-client-initials]").forEach(element => {
        element.textContent = initials;
    });

    const displayClientId = getClientDisplayId();


    setText(
        "client-name",
        formattedName
    );

    setText(
        "client-id",
        displayClientId
    );

    setText(
        "client-email",
        LORDBLESS_CLIENT_ACCOUNT.email
    );


    setText(
        "sidebar-client-name",
        formattedName
    );

    setText(
        "sidebar-client-id",
        displayClientId
    );


    setText(
        "topbar-client-name",
        formattedName
    );

    setText(
        "topbar-client-email",
        LORDBLESS_CLIENT_ACCOUNT.email
    );


    setText(
        "summary-client-id",
        displayClientId
    );

    setText(
    "support-client-id",
    displayClientId
);

    setText(
        "profile-name",
        formattedName
    );

    setText(
        "profile-client-id",
        displayClientId
    );

    setText(
        "profile-email",
        LORDBLESS_CLIENT_ACCOUNT.email
    );

    setText(
        "profile-whatsapp",
        LORDBLESS_CLIENT_ACCOUNT.whatsapp
    );

    setText(
        "profile-nationality",
        LORDBLESS_CLIENT_ACCOUNT.nationality
    );

    setText(
        "profile-country",
        LORDBLESS_CLIENT_ACCOUNT.currentCountry
    );

    setText(
        "profile-account-status",
        ({
            active: "Active",
            activation_required: "Activation required",
            invited: "Invitation pending",
            suspended: "Suspended",
            revoked: "Access revoked",
            closed: "Closed"
        })[clientAccountAccessStatus] || "Unavailable"
    );
    const accountStatusElement = document.getElementById("profile-account-status");
    if (accountStatusElement) {
        accountStatusElement.dataset.statusCategory = clientAccountAccessStatus === "active"
            ? "success"
            : ["activation_required", "invited"].includes(clientAccountAccessStatus)
                ? "warning"
                : ["suspended", "revoked"].includes(clientAccountAccessStatus)
                    ? "error"
                    : "unavailable";
    }
    setText(
        "profile-passport",
        LORDBLESS_CLIENT_ACCOUNT.passportNumber
    );

    setText(
        "profile-passport-issue",
        formatDate(
            LORDBLESS_CLIENT_ACCOUNT.passportIssueDate
        )
    );

    setText(
        "profile-passport-expiry",
        formatDate(
            LORDBLESS_CLIENT_ACCOUNT.passportExpiryDate
        )
    );


    updatePassportProfileStatus();

}


function initialiseClientSettingsForms() {

    const copyClientIdButton = document.querySelector("[data-copy-client-id]");
    if (copyClientIdButton && copyClientIdButton.dataset.initialised !== "true") {
        copyClientIdButton.dataset.initialised = "true";
        copyClientIdButton.addEventListener("click", async () => {
            const clientId = getClientDisplayId();
            const feedback = document.querySelector("[data-copy-client-id-feedback]");
            if (!clientId || clientId === "ID pending") {
                if (feedback) feedback.textContent = "Your Client ID is not available yet.";
                return;
            }
            try {
                await navigator.clipboard.writeText(clientId);
                if (feedback) feedback.textContent = "Client ID copied.";
            } catch (error) {
                console.warn("Unable to copy the Client ID:", error);
                if (feedback) feedback.textContent = "Copy is unavailable in this browser. You can select and copy the ID above.";
            }
        });
    }

    const profileForm = document.getElementById("client-profile-form");
    if (profileForm) {
        profileForm.elements.full_name.value = LORDBLESS_CLIENT_ACCOUNT.fullName || "";
        profileForm.elements.whatsapp.value = LORDBLESS_CLIENT_ACCOUNT.whatsapp || "";
        profileForm.elements.nationality.value = LORDBLESS_CLIENT_ACCOUNT.nationality || "";
        profileForm.elements.current_country.value = LORDBLESS_CLIENT_ACCOUNT.currentCountry || "";

        const lockedNotice = profileForm.querySelector("[data-profile-locked]");
        const saveButton = profileForm.querySelector('[type="submit"]');
        const editButton = document.querySelector("[data-profile-edit]");
        const isActive = clientAccountAccessStatus === "active";
        if (lockedNotice) lockedNotice.hidden = isActive;
        if (saveButton) saveButton.disabled = !isActive;
        if (editButton) {
            editButton.disabled = !isActive;
            editButton.title = isActive ? "Edit your permitted personal information" : "Profile editing requires active Client Portal access";
        }

        if (profileForm.dataset.initialised !== "true") {
            profileForm.dataset.initialised = "true";
            profileForm.addEventListener("submit", saveClientProfile);
            editButton?.addEventListener("click", () => {
                if (clientAccountAccessStatus !== "active") return;
                profileForm.parentElement.querySelector("[data-profile-feedback]").textContent = "";
                profileForm.hidden = false;
                editButton.hidden = true;
                profileForm.elements.full_name.focus();
            });
            profileForm.querySelector("[data-profile-cancel]")?.addEventListener("click", () => {
                profileForm.reset();
                profileForm.elements.full_name.value = LORDBLESS_CLIENT_ACCOUNT.fullName || "";
                profileForm.elements.whatsapp.value = LORDBLESS_CLIENT_ACCOUNT.whatsapp || "";
                profileForm.elements.nationality.value = LORDBLESS_CLIENT_ACCOUNT.nationality || "";
                profileForm.elements.current_country.value = LORDBLESS_CLIENT_ACCOUNT.currentCountry || "";
                profileForm.querySelector("[data-profile-message]").textContent = "";
                profileForm.parentElement.querySelector("[data-profile-feedback]").textContent = "";
                profileForm.hidden = true;
                editButton.hidden = false;
            });
        }
    }

    const passwordForm = document.getElementById("client-password-form");
    if (passwordForm && passwordForm.dataset.initialised !== "true") {
        passwordForm.dataset.initialised = "true";
        passwordForm.addEventListener("submit", changeClientPassword);
    }
}


async function saveClientProfile(event) {

    event.preventDefault();
    const form = event.currentTarget;
    const message = form.querySelector("[data-profile-message]");
    const button = form.querySelector('[type="submit"]');
    const payload = {
        p_full_name: form.elements.full_name.value.trim(),
        p_whatsapp: form.elements.whatsapp.value.trim(),
        p_nationality: form.elements.nationality.value.trim(),
        p_current_country: form.elements.current_country.value.trim()
    };
    const editButton = document.querySelector("[data-profile-edit]");
    const feedback = form.parentElement.querySelector("[data-profile-feedback]");

    if (clientAccountAccessStatus !== "active") {
        message.textContent = "Only an active client account can update profile information.";
        return;
    }
    if (!payload.p_full_name || payload.p_full_name.length > 160 ||
        payload.p_whatsapp.length > 40 || payload.p_nationality.length > 100 ||
        payload.p_current_country.length > 100) {
        message.textContent = "Check the name and field lengths, then try again.";
        return;
    }

    button.disabled = true;
    message.textContent = "Saving profile…";
    try {
        const { data, error } = await lordblessSupabase.rpc("update_my_client_profile", payload);
        if (error) throw error;
        LORDBLESS_CLIENT_ACCOUNT.fullName = data?.full_name ?? payload.p_full_name;
        LORDBLESS_CLIENT_ACCOUNT.whatsapp = data?.whatsapp ?? payload.p_whatsapp;
        LORDBLESS_CLIENT_ACCOUNT.nationality = data?.nationality ?? payload.p_nationality;
        LORDBLESS_CLIENT_ACCOUNT.currentCountry = data?.current_country ?? payload.p_current_country;
        populateClientIdentity();
        form.hidden = true;
        if (editButton) editButton.hidden = false;
        if (feedback) feedback.textContent = "Profile updated.";
    } catch (error) {
        message.textContent = error?.message || "Profile could not be saved.";
    } finally {
        button.disabled = false;
    }
}


async function changeClientPassword(event) {

    event.preventDefault();
    const form = event.currentTarget;
    const message = form.querySelector("[data-password-message]");
    const button = form.querySelector('[type="submit"]');
    const currentPassword = form.elements.current_password.value;
    const password = form.elements.password.value;
    const confirmation = form.elements.confirm_password.value;
    const nonce = form.elements.nonce.value.trim();

    if (!currentPassword) {
        message.textContent = "Enter your current password.";
        return;
    }
    if (password.length < 8) {
        message.textContent = "Use a password with at least 8 characters.";
        return;
    }
    if (password !== confirmation) {
        message.textContent = "The password confirmation does not match.";
        return;
    }

    button.disabled = true;
    message.textContent = "Updating password securely…";
    try {
        const attributes = { current_password: currentPassword, password };
        if (nonce) attributes.nonce = nonce;
        const { error } = await lordblessSupabase.auth.updateUser(attributes);
        if (error?.code === "reauthentication_needed" && !nonce) {
            const { error: reauthError } = await lordblessSupabase.auth.reauthenticate();
            if (reauthError) throw reauthError;
            form.querySelector("[data-client-reauth-field]").hidden = false;
            form.elements.nonce.required = true;
            message.textContent = "A verification code was sent to your registered email. Enter it above, then submit again.";
            return;
        }
        if (error) throw error;
        form.reset();
        form.querySelector("[data-client-reauth-field]").hidden = true;
        form.elements.nonce.required = false;
        message.textContent = "Password updated successfully.";
    } catch (error) {
        message.textContent = error?.message || "Password could not be updated.";
    } finally {
        button.disabled = false;
    }
}


function getClientDisplayId() {
    if (LORDBLESS_CLIENT_ACCOUNT.clientCode) {
        return LORDBLESS_CLIENT_ACCOUNT.clientCode;
    }

    const internalId = String(LORDBLESS_CLIENT_ACCOUNT.id || "").trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
        .test(internalId);

    return isUuid ? "ID pending" : internalId || "ID pending";
}


/* ============================================================
   PASSPORT STATUS
   ============================================================ */

function updatePassportProfileStatus() {

    const statusElement =
        document.querySelector(
            ".profile-status-warning"
        );


    if (!statusElement) {
        return;
    }

    const setPassportStatus = (label, category) => {
        statusElement.textContent = label;
        statusElement.dataset.statusCategory = category;
    };

    const issueDate = LORDBLESS_CLIENT_ACCOUNT.passportIssueDate;
    const expiryDate = LORDBLESS_CLIENT_ACCOUNT.passportExpiryDate;
    if (!LORDBLESS_CLIENT_ACCOUNT.passportNumber) {
        setPassportStatus("Not provided", "unavailable");
        return;
    }
    if (!expiryDate) {
        setPassportStatus("Expiry date unavailable", "unavailable");
        return;
    }

    const expiryStatus =
        getExpiryStatus(
            expiryDate
        );


    if (
        expiryStatus === "expired"
    ) {

        setPassportStatus("Expired", "error");

        return;
    }


    if (
        expiryStatus === "urgent"
    ) {

        setPassportStatus("Renewal required soon", "warning");

        return;
    }


    if (
        expiryStatus === "attention"
    ) {

        setPassportStatus("Renewal approaching", "warning");

        return;
    }


    setPassportStatus(issueDate ? "Not expired" : "Status not confirmed", issueDate ? "success" : "unavailable");

}


/* ============================================================
   NAVIGATION
   ============================================================ */

function initialiseNavigation() {

    document
        .querySelectorAll(
            "[data-view]"
        )
        .forEach(
            button => {

                button.addEventListener(
                    "click",
                    () => {

                        showView(
                            button.dataset.view
                        );

                    }
                );

            }
        );


    document
        .querySelectorAll(
            "[data-view-link]"
        )
        .forEach(
            element => {

                if (element.closest("#dashboard-journey-card")) {
                    return;
                }

                const activate =
                    () => {

                        showView(
                            element.dataset.viewLink
                        );

                    };


                element.addEventListener(
                    "click",
                    activate
                );


                element.addEventListener(
                    "keydown",
                    event => {

                        if (
                            event.key === "Enter" ||
                            event.key === " "
                        ) {

                            event.preventDefault();

                            activate();

                        }

                    }
                );

            }
        );

}


/* ============================================================
   SHOW VIEW
   ============================================================ */

function showView(
    viewName
) {

    if (
        !CLIENT_VIEW_CONFIG[
            viewName
        ]
    ) {

        viewName =
            "overview";

    }

    if (
        ["journeys", "documents", "applications"].includes(viewName) &&
        !isClientFullPortalActivated()
    ) {
        clientOnboardingNotice = CLIENT_FULL_ACCESS_LOCK_MESSAGE;
        renderClientOnboardingPanel();
        viewName = "overview";
    } else if (isClientFullPortalActivated()) {
        clientOnboardingNotice = "";
    }


    document
        .querySelectorAll(
            ".portal-view"
        )
        .forEach(
            view => {

                view.classList.toggle(
                    "active",
                    view.dataset.viewPanel ===
                        viewName
                );

            }
        );


    document
        .querySelectorAll(
            ".client-nav-item"
        )
        .forEach(
            button => {

                button.classList.toggle(
                    "active",
                    button.dataset.view ===
                        viewName
                );

            }
        );

    document.querySelectorAll("#client-mobile-navigation [data-view]").forEach(button => {
        if (button.dataset.view === viewName) button.setAttribute("aria-current", "page");
        else button.removeAttribute("aria-current");
    });


    setText(
        "view-title",
        CLIENT_VIEW_CONFIG[
            viewName
        ].title
    );

    updateClientPortalGate();


    closeMobileSidebar();


    if (
        viewName === "documents"
    ) {

        renderDocuments();
        void markVisibleClientDocumentRequestsAsViewed();

    }

    if (viewName === "applications") {
        const container = document.getElementById("client-applications-container");
        if (container && window.LORDBLESS_CLIENT_APPLICATIONS?.render) {
            void window.LORDBLESS_CLIENT_APPLICATIONS.render(container);
        }
    }


     if (
        viewName === "journeys"
    ) {

        renderTransactionHistory();

    }

    if (
        viewName === "payments"
    ) {

        renderClientFinance();
        const clientId = LORDBLESS_CLIENT_ACCOUNT.id;
        if (clientId && clientAuthResolvedUserId === clientAuthLookupUserId) {
            void loadClientOnboardingData(clientId).then(() => {
                if (clientId !== LORDBLESS_CLIENT_ACCOUNT.id) return;
                renderClientOnboardingPanel();
                renderClientFinance();
                focusClientPaymentRequest();
            });
        }

    }

    if (viewName === "assessment") {
        const container = document.getElementById("client-assessment-container");
        if (container && window.LORDBLESS_CLIENT_ASSESSMENT?.render) {
            void window.LORDBLESS_CLIENT_ASSESSMENT.render(container);
        }
    }

    if (
        viewName === "messages"
    ) {

        renderClientMessages();
        const clientId = LORDBLESS_CLIENT_ACCOUNT.id;
        if (clientId && clientAuthResolvedUserId === clientAuthLookupUserId) {
            void loadClientOnboardingData(clientId).then(() => {
                if (clientId === LORDBLESS_CLIENT_ACCOUNT.id) renderClientMessages();
            });
        }

    }


    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });

}


/* ============================================================
   CLIENT ALERTS
   ============================================================ */

function getClientMessages() {

    const bridge = window.LORDBLESS_PAYMENT_BRIDGE;
    const clientId = LORDBLESS_CLIENT_ACCOUNT.id;

    if (
        !clientId
    ) return [];

    const localMessages = bridge && typeof bridge.getMessages === "function"
        ? bridge.getMessages(clientId)
        : [];
    const messageMap = new Map();
    const documentRequestMessages = (LORDBLESS_CLIENT_ACCOUNT.documentRequests || [])
        .filter(request => request?.databaseRequest === true && request.id && String(request.clientId || request.client_id || "") === String(clientId))
        .map(request => {
            const journey = (LORDBLESS_CLIENT_ACCOUNT.transactions || []).find(item =>
                String(item.enquiryId || item.enquiry_id || "") === String(request.enquiryId || request.enquiry_id || "")
            );
            const requestStatus = String(request.status || "requested").toLowerCase();
            const requestId = String(request.id);
            const relatedDocuments = (LORDBLESS_CLIENT_ACCOUNT.documents || [])
                .filter(item => String(item.documentRequestId || item.document_request_id || "") === requestId)
                .sort((left, right) => new Date(right.uploadedAt || right.uploaded_at || 0) - new Date(left.uploadedAt || left.uploaded_at || 0));
            const latestDocument = relatedDocuments[0];
            const documentStatus = String(latestDocument?.status || "").toLowerCase();
            const notificationTitle = documentStatus === "approved"
                ? "Document Approved"
                : documentStatus === "rejected"
                    ? "Replacement Required"
                    : requestStatus === "uploaded" || documentStatus === "reviewing"
                        ? "Document Received"
                        : "Document Required";
            const notificationMessage = documentStatus === "approved"
                ? `Your ${request.documentName || request.document_name || "document"} has been approved.`
                : documentStatus === "rejected"
                    ? latestDocument?.rejectionReason || latestDocument?.rejection_reason || `Your ${request.documentName || request.document_name || "document"} was rejected. Please upload a replacement.`
                    : requestStatus === "uploaded" || documentStatus === "reviewing"
                        ? `Your ${request.documentName || request.document_name || "document"} was received and is under review.`
                        : request.message || `Please submit ${request.documentName || request.document_name || "the requested document"}.`;
            return {
                id: `NOTIF-DOCUMENT-REQUEST-${requestId}`,
                clientId,
                type: "document_request",
                title: notificationTitle,
                message: notificationMessage,
                createdAt: documentStatus === "approved"
                    ? latestDocument?.approvedAt || latestDocument?.approved_at || request.createdAt || request.created_at || request.sentAt || request.sent_at
                    : documentStatus === "rejected"
                        ? latestDocument?.rejectedAt || latestDocument?.rejected_at || request.createdAt || request.created_at || request.sentAt || request.sent_at
                        : documentStatus === "reviewing"
                            ? latestDocument?.uploadedAt || latestDocument?.uploaded_at || request.createdAt || request.created_at || request.sentAt || request.sent_at
                            : request.createdAt || request.created_at || request.sentAt || request.sent_at,
                read: documentStatus === "approved" || requestStatus !== "requested",
                documentRequestNotification: true,
                documentRequestId: requestId,
                documentName: request.documentName || request.document_name || "Requested document",
                journeyTitle: journey?.title || journey?.destination || "",
                requestStatus,
                documentStatus
            };
        });

    [...(Array.isArray(localMessages) ? localMessages : []), ...clientConsultationNotifications, ...documentRequestMessages]
        .filter(message => message && String(message.clientId) === String(clientId))
        .forEach(message => {
            const key = String(message.id);
            const existing = messageMap.get(key);
            messageMap.set(key, existing ? { ...existing, ...message } : message);
        });

    return Array.from(messageMap.values()).sort((a, b) =>
        new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );

}


function updateClientMessageBadge() {

    const badge = document.getElementById("messages-badge");
    const unreadCount = getClientUnreadMessages().length;
    [badge, document.getElementById("topbar-messages-badge")].filter(Boolean).forEach(item => {
        item.textContent = String(unreadCount);
        item.hidden = unreadCount === 0;
    });

}

function getClientUnreadMessages() {
    return getClientMessages().filter(message => message.read !== true);
}


function renderClientMessages() {

    const container = document.getElementById("messages-container");
    if (!container) return;

    updateClientMessageBadge();
    const messages = getClientMessages();
    const actionableRequests = messages.filter(message =>
        message.documentRequestNotification &&
        ["requested", "viewed", "rejected"].includes(String(message.requestStatus || "").toLowerCase())
    );
    const actionableIds = new Set(actionableRequests.map(message => String(message.id)));
    const newMessages = getClientUnreadMessages().filter(message => !actionableIds.has(String(message.id)));
    const previouslyRead = messages.filter(message => message.read === true && !actionableIds.has(String(message.id)));

    container.innerHTML = `
        <div class="client-message-sections">
            <section class="client-message-section" aria-labelledby="actionable-client-requests-heading">
                <div class="client-message-section-heading">
                    <h3 id="actionable-client-requests-heading">Action Required</h3>
                    <span>${actionableRequests.length}</span>
                </div>
                ${actionableRequests.length
                    ? `<div class="client-message-list">${actionableRequests.map(renderClientMessageCard).join("")}</div>`
                    : '<p class="client-message-empty">You have no outstanding message requests.</p>'}
            </section>
            <section class="client-message-section" aria-labelledby="new-client-messages-heading">
                <div class="client-message-section-heading">
                    <h3 id="new-client-messages-heading">New Messages</h3>
                    <span>${newMessages.length}</span>
                </div>
                ${newMessages.length
                    ? `<div class="client-message-list">${newMessages.map(renderClientMessageCard).join("")}</div>`
                    : '<p class="client-message-empty">You have no new messages.</p>'}
            </section>
            <details class="client-message-section client-message-history">
                <summary class="client-message-section-heading">
                    <h3 id="read-client-messages-heading">Previously Read</h3>
                    <span>${previouslyRead.length}</span>
                </summary>
                ${previouslyRead.length
                    ? `<div class="client-message-list">${previouslyRead.map(renderClientMessageCard).join("")}</div>`
                    : '<p class="client-message-empty">Messages you read will remain here for reference.</p>'}
            </details>
        </div>
    `;
}


function renderClientMessageCard(message) {
    const fullMessage = String(message.message || "").trim();
    const messageWords = fullMessage.split(/\s+/).filter(Boolean);
    const preview = messageWords.slice(0, 22).join(" ") + (messageWords.length > 22 ? "…" : "");
    const appointmentState = message.appointmentNotification
        ? getClientAppointmentState(message)
        : null;
    const appointment = message.appointment;
    let meetingHref = "";

    if (appointment?.meeting_link) {
        try {
            const url = new URL(appointment.meeting_link);
            if (["https:", "http:"].includes(url.protocol)) meetingHref = url.href;
        } catch (_) {
            meetingHref = "";
        }
    }

    return `
        <article
            class="client-message-card${message.read === true ? "" : " is-unread"}"
            data-message-id="${escapeHTML(message.id)}"
            tabindex="0"
        >
            <div class="client-message-card-content">
                <div class="client-message-card-heading">
                    <h3>${escapeHTML(message.title || "Notification")}</h3>
                    ${message.read === true ? "" : '<span class="client-message-unread-label">NEW</span>'}
                </div>
                <p class="client-message-preview">${escapeHTML(preview)}</p>
                ${messageWords.length > 22 ? `<details class="client-message-full"><summary>Read full message</summary><p>${escapeHTML(fullMessage)}</p></details>` : ""}
                <time datetime="${escapeHTML(message.createdAt || "")}">${escapeHTML(formatClientMessageDate(message.createdAt))}</time>
                ${message.documentRequestNotification ? `
                    <div class="client-message-appointment">
                        <strong>${escapeHTML(message.documentName)}</strong>
                        ${message.journeyTitle ? `<span>Journey: ${escapeHTML(message.journeyTitle)}</span>` : ""}
                        ${message.requestStatus === "requested" ? `<span>Request date: ${escapeHTML(formatClientMessageDate(message.createdAt))}</span>` : ""}
                        <button type="button" class="secondary-button" data-message-action="document-request" data-document-request-id="${escapeHTML(message.documentRequestId)}">View Document Request</button>
                    </div>
                ` : ""}
                ${appointmentState ? `
                    <div class="client-message-appointment ${appointmentState.className}">
                        ${appointment?.title ? `<h4>${escapeHTML(appointment.title)}</h4>` : ""}
                        <strong>${escapeHTML(appointmentState.label)}</strong>
                        ${appointment?.starts_at ? `<time datetime="${escapeHTML(appointment.starts_at)}">${escapeHTML(formatClientAppointmentDate(appointment))}</time>` : ""}
                        ${appointment?.timezone ? `<span>Timezone: ${escapeHTML(appointment.timezone)}</span>` : ""}
                        ${appointment?.duration_minutes ? `<span>Duration: ${escapeHTML(appointment.duration_minutes)} minutes</span>` : ""}
                        ${appointment?.channel ? `<span>Channel: ${escapeHTML(String(appointment.channel).replaceAll("_", " "))}</span>` : ""}
                        ${appointment?.channel === "online" && appointment?.meeting_link ? `<span>Platform: ${escapeHTML(getClientMeetingPlatform(appointment.meeting_link))}</span>` : ""}
                        ${appointment?.location ? `<span>Location: ${escapeHTML(appointment.location)}</span>` : ""}
                        ${appointment?.instructions ? `<p>${escapeHTML(appointment.instructions)}</p>` : ""}
                        ${meetingHref ? `<a href="${escapeHTML(meetingHref)}" target="_blank" rel="noopener noreferrer" data-message-external-link>Join ${escapeHTML(getClientMeetingPlatform(appointment.meeting_link))} meeting</a>` : ""}
                    </div>
                ` : ""}
            </div>
            ${message.type === "payment_verified" && message.actionView === "payments" ? `
                <button type="button" class="secondary-button" data-message-action="receipt" data-receipt-id="${escapeHTML(message.actionId || "")}">VIEW RECEIPT</button>
            ` : message.actionView === "payments" ? `
                <button type="button" class="secondary-button" data-message-action="payments">VIEW PAYMENT</button>
            ` : message.actionView === "documents" ? `
                <button type="button" class="secondary-button" data-message-action="documents">VIEW DOCUMENTS</button>
            ` : ""}
        </article>
    `;
}


function getClientMeetingPlatform(meetingLink) {
    try {
        const hostname = new URL(meetingLink).hostname.toLowerCase().replace(/^www\./, "");
        if (hostname.includes("zoom.us")) return "Zoom";
        if (hostname.includes("meet.google.com")) return "Google Meet";
        if (hostname.includes("teams.microsoft.com")) return "Microsoft Teams";
        if (hostname.includes("webex.com")) return "Webex";
        if (hostname.includes("wa.me") || hostname.includes("whatsapp.com")) return "WhatsApp";
        return hostname || "Online meeting";
    } catch (_) {
        return "Online meeting";
    }
}


function getClientAppointmentState(message, now = Date.now()) {
    const appointment = message.appointment;
    const status = String(appointment?.status || "").toLowerCase();

    if (status === "cancelled" || message.appointmentEvent === "cancelled") {
        return { label: "Cancelled appointment", className: "is-cancelled" };
    }
    if (status === "completed" || message.appointmentEvent === "completed") {
        return { label: "Appointment marked completed", className: "is-completed" };
    }

    const startsAt = Date.parse(appointment?.starts_at || "");
    if (!Number.isFinite(startsAt)) {
        return { label: "Appointment details unavailable", className: "is-unknown" };
    }
    if (startsAt <= now) {
        return { label: "Past appointment ? outcome not recorded", className: "is-past" };
    }
    if (status === "scheduled") {
        return { label: "Upcoming appointment", className: "is-upcoming" };
    }
    return { label: "Appointment status unavailable", className: "is-unknown" };
}


function formatClientAppointmentDate(appointment) {
    const date = new Date(appointment?.starts_at || "");
    if (Number.isNaN(date.getTime())) return "Appointment time unavailable";

    const options = {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZone: appointment?.timezone || undefined,
        timeZoneName: "short"
    };

    try {
        return new Intl.DateTimeFormat("en-GB", options).format(date);
    } catch (_) {
        return new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(date);
    }
}


function formatClientMessageDate(value) {

    if (!value) {
        return "";
    }

    const date = new Date(value);

    return Number.isNaN(date.getTime())
        ? ""
        : date.toLocaleDateString("en-GB", {
            day: "numeric",
            month: "long",
            year: "numeric"
        });

}


function initialiseClientMessages() {

    const container = document.getElementById("messages-container");

    updateClientMessageBadge();

    if (clientDocumentRequestRefreshTimer === null) {
        clientDocumentRequestRefreshTimer = window.setInterval(
            () => {
                void refreshAuthenticatedClientDocumentRequests();
                void refreshAuthenticatedClientNotifications();
            },
            60000
        );
    }

    if (container && container.dataset.alertsBound !== "true") {
        container.dataset.alertsBound = "true";

        document.addEventListener("visibilitychange", () => {
            if (document.hidden) return;
            void refreshAuthenticatedClientDocumentRequests();
            void refreshAuthenticatedClientNotifications();
        });

        container.addEventListener("click", event => {
            const card = event.target.closest("[data-message-id]");

            if (!card || !container.contains(card)) {
                return;
            }
            if (event.target.closest("summary")) return;

            const message = getClientMessages().find(item => String(item.id) === String(card.dataset.messageId));
            const bridge = window.LORDBLESS_PAYMENT_BRIDGE;

            if (message?.databaseNotification && !message.documentRequestNotification && message.read !== true) {
                message.read = true;
                clientConsultationNotifications = clientConsultationNotifications.map(item =>
                    item.id === message.id ? { ...item, read: true } : item
                );
                const markRead = message.appointmentNotification
                    ? lordblessSupabase.rpc("mark_client_appointment_notification_read", {
                        p_notification_id: message.id
                    })
                    : lordblessSupabase.rpc("mark_client_consultation_notification_read", {
                        p_notification_id: message.id
                    });
                void markRead.then(({ data, error }) => {
                    const notMarked = Boolean(error) ||
                        (!message.appointmentNotification && data !== true);
                    if (notMarked) {
                        message.read = false;
                        clientConsultationNotifications = clientConsultationNotifications.map(item =>
                            item.id === message.id ? { ...item, read: false } : item
                        );
                        console.error(
                            "Unable to mark consultation message as read:",
                            error?.message || "The notification was not confirmed as read."
                        );
                    }
                    updateClientMessageBadge();
                    if (document.getElementById("view-messages")?.classList.contains("active")) {
                        renderClientMessages();
                    }
                }).catch(error => {
                    message.read = false;
                    clientConsultationNotifications = clientConsultationNotifications.map(item =>
                        item.id === message.id ? { ...item, read: false } : item
                    );
                    console.error("Unable to mark consultation message as read:", error);
                    updateClientMessageBadge();
                    if (document.getElementById("view-messages")?.classList.contains("active")) {
                        renderClientMessages();
                    }
                });
            } else if (!message?.databaseNotification && !message?.documentRequestNotification && message?.read !== true && bridge && typeof bridge.markMessageAsRead === "function") {
                bridge.markMessageAsRead(
                    card.dataset.messageId,
                    LORDBLESS_CLIENT_ACCOUNT.id
                );
            }

            updateClientMessageBadge();

            if (event.target.closest("[data-message-action='document-request']")) {
                const action = event.target.closest("[data-message-action='document-request']");
                const requestId = action.dataset.documentRequestId;
                showView("documents");
                window.setTimeout(() => {
                    const requestAction = Array.from(document.querySelectorAll("[data-request-id]"))
                        .find(element => String(element.dataset.requestId) === String(requestId));
                    const requestCard = requestAction?.closest(".document-request-item") || requestAction;
                    if (requestCard) {
                        requestCard.scrollIntoView({ behavior: "smooth", block: "center" });
                        requestCard.focus?.({ preventScroll: true });
                    }
                }, 150);
            } else if (event.target.closest("[data-message-action='payments']")) {
                showView("payments");
            } else if (event.target.closest("[data-message-action='documents']")) {
                showView("documents");
            } else if (event.target.closest("[data-message-action='receipt']")) {
                const receiptAction = event.target.closest("[data-message-action='receipt']");
                const receiptId = receiptAction.dataset.receiptId;

                showView("payments");

                const receiptButton = Array.from(
                    document.querySelectorAll('[data-finance-action="view-receipt"]')
                ).find(button =>
                    button.getAttribute("data-receipt-id") === receiptId
                );

                if (receiptButton) {
                    receiptButton.click();
                }
            } else if (event.target.closest("a[href]")) {
                window.setTimeout(() => {
                    if (document.getElementById("view-messages")?.classList.contains("active")) {
                        renderClientMessages();
                    }
                }, 0);
            } else {
                renderClientMessages();
            }
        });

        container.addEventListener("keydown", event => {
            if (
                (event.key === "Enter" || event.key === " ") &&
                event.target.matches("[data-message-id]")
            ) {
                event.preventDefault();
                event.target.click();
            }
        });
    }

    window.addEventListener("lordbless:portal-data", () => {
        updateClientMessageBadge();

        if (document.getElementById("view-messages")?.classList.contains("active")) {
            renderClientMessages();
        }
    });

    window.addEventListener("lordbless:payment-data-updated", event => {
        const type = event.detail && event.detail.type;

        if (type === "message-created" || type === "message-read") {
            updateClientMessageBadge();

            if (document.getElementById("view-messages")?.classList.contains("active")) {
                renderClientMessages();
            }
        }
    });

}

/* ============================================================
   CLIENT FINANCE
   ============================================================ */

function renderClientFinance() {

    const container =
        document.getElementById(
            "client-finance-container"
        );


    if (
        !container ||
        !window.LORDBLESS_CLIENT_FINANCE
    ) {

        return;

    }


    window.LORDBLESS_CLIENT_FINANCE.render(container, getClientFinanceData());
}


function getClientFinanceData() {
    return {
            client:
                LORDBLESS_CLIENT_ACCOUNT,

            assessmentPayment:
                clientAssessmentPayment
                    ? mapAssessmentPaymentRequest(clientAssessmentPayment)
                    : null,

            assessmentPaymentLoaded:
                clientAssessmentPaymentLoaded,

            transactions:
                LORDBLESS_CLIENT_ACCOUNT.transactions || [],

                        paymentRequests:
    Array.isArray(
        window.LORDBLESS_PAYMENT_REQUESTS
    )
        ? window.LORDBLESS_PAYMENT_REQUESTS
        : [],

payments:
    Array.isArray(
        window.LORDBLESS_PAYMENTS
    )
        ? window.LORDBLESS_PAYMENTS
        : [],

        receipts: getClientFinanceReceipts(),
        servicePaymentError: window.LORDBLESS_CLIENT_SERVICE_PAYMENT_ERROR || "",
        onboardingDataError: clientOnboardingDataError || ""
    };
}


function focusClientPaymentRequest() {
    if (!clientPendingPaymentRequestFocus) return;

    const requestId = getClientOnboardingPaymentState().request?.id;
    if (!requestId) return;

    const card = Array.from(
        document.querySelectorAll(".lbc-client-finance-request[data-payment-request-id]")
    ).find(item => item.dataset.paymentRequestId === requestId);

    if (!card) return;

    card.scrollIntoView({ behavior: "smooth", block: "center" });
    card.focus({ preventScroll: true });
    clientPendingPaymentRequestFocus = false;
}

/* ============================================================
   DASHBOARD
   ============================================================ */

function renderDashboard() {
    renderDashboardJourneyCard();
    renderDocumentSummary();

    const paymentSummary = window.LORDBLESS_CLIENT_FINANCE?.getDashboardSummary?.(getClientFinanceData());
    const paymentTotal = document.getElementById("dashboard-payment-total");
    const paymentCaption = document.getElementById("dashboard-payment-caption");
    if (paymentTotal && paymentCaption) {
        if (!paymentSummary?.available) {
            paymentTotal.textContent = paymentSummary?.loading ? "Loading…" : "Unavailable";
            paymentCaption.textContent = paymentSummary?.loading ? "Checking payment information" : "Payment details could not be loaded";
        } else {
            const balances = Object.entries(paymentSummary.totals || {});
            paymentTotal.textContent = balances.length
                ? balances.map(([currency, value]) => window.LORDBLESS_CLIENT_FINANCE.formatAmount(value, currency)).join(" · ")
                : "No balance due";
            const details = [`${paymentSummary.requests} outstanding ${paymentSummary.requests === 1 ? "request" : "requests"}`];
            if (paymentSummary.overdue) details.push(`${paymentSummary.overdue} overdue`);
            if (paymentSummary.recentlyVerified) details.push(`${paymentSummary.recentlyVerified} recently verified`);
            paymentCaption.textContent = details.join(" · ");
        }
    }

    const documentsTotal = document.getElementById("dashboard-documents-total");
    const documentsCaption = document.getElementById("dashboard-documents-caption");
    if (documentsTotal && documentsCaption) {
        if (!isClientFullPortalActivated()) {
            documentsTotal.textContent = "Access pending";
            documentsCaption.textContent = "Available after payment verification";
        } else if (clientDocumentLoadError) {
            documentsTotal.textContent = "Unavailable";
            documentsCaption.textContent = "Document information could not be loaded";
        } else {
            const requests = getOutstandingDocumentRequests().length;
            const uploaded = getUploadedDocumentCount();
            documentsTotal.textContent = requests ? `${requests} required` : "Up to date";
            documentsCaption.textContent = `${uploaded} in your library | ${requests} for your account`;
        }
    }

    const assessment = window.LORDBLESS_CLIENT_ASSESSMENT?.getDashboardSummary?.() || { state: "loading" };
    setText("dashboard-assessment-total", assessment.state === "ready" || assessment.state === "empty"
        ? assessment.label
        : assessment.state === "unavailable" ? "Unavailable" : "Loading…");
    setText("dashboard-assessment-caption", assessment.state === "ready"
        ? assessment.detail
        : assessment.state === "empty" ? assessment.detail
            : assessment.state === "unavailable" ? "Assessment status could not be loaded" : "Checking assessment status");

    const unreadCount = getClientUnreadMessages().length;
    setText("dashboard-messages-total", unreadCount ? `${unreadCount} unread` : "Up to date");
    setText("dashboard-messages-caption", unreadCount ? "View your new correspondence" : "No unread messages");
    window.LORDBLESS_CLIENT_SERVICE_AGREEMENT?.renderDashboard?.();
}


function renderDashboardJourneyCard() {
    const host = document.getElementById("dashboard-journey-card");
    if (!host) return;

    const transactions = Array.isArray(LORDBLESS_CLIENT_ACCOUNT.transactions) ? LORDBLESS_CLIENT_ACCOUNT.transactions : [];
    const current = transactions.find(item => String(item.id) === String(selectedDashboardJourneyId))
        || getCurrentTransaction()
        || transactions.find(item => item.operationalStatus === "active" && item.stage !== "completed")
        || transactions[0];

    if (!current) {
        const heading = clientJourneyLoadError ? "Your journey is temporarily unavailable"
            : isClientFullPortalActivated() ? "Your journey will appear here" : "Your journey starts here";
        const message = clientJourneyLoadError ? "Please refresh this page or contact support if the problem continues."
            : isClientFullPortalActivated()
                ? "Your LORDBLESS team will add your journey here when your service or case is determined."
                : "Your journey details will appear after your Initial Assessment & 30-Minute Consultation payment is verified.";
        host.innerHTML = `<div class="dashboard-journey-empty"><div><p class="portal-eyebrow">YOUR LORDBLESS JOURNEY</p><h2>${escapeHTML(heading)}</h2><p>${escapeHTML(message)}</p></div>${!isClientFullPortalActivated() ? '<button type="button" class="dashboard-journey-action" data-view-link="payments">View payment details <span aria-hidden="true">→</span></button>' : ""}</div>`;
        return;
    }

    const stageModel = window.LORDBLESS_JOURNEY_STATE;
    const stage = stageModel.stageLabel(current.stage);
    const completed = current.stage === "completed";
    const onHold = current.operationalStatus === "on_hold" && !completed;
    const status = current.statusMismatch ? "Status needs review"
        : completed ? stageModel.operationalStatusLabel("completed")
            : stageModel.operationalStatusLabel(current.operationalStatus);
    const destination = current.destination || "International journey";
    const presentation = getDashboardDestinationPresentation(destination);
    const journeyOptions = transactions.length > 1
        ? `<label class="dashboard-journey-select-label" for="dashboard-journey-select">Choose journey<select id="dashboard-journey-select">${transactions.map(item => `<option value="${escapeHTML(item.id)}" ${String(item.id) === String(current.id) ? "selected" : ""}>${escapeHTML(item.title || item.destination || "Journey")}</option>`).join("")}</select></label>`
        : "";
    const notice = current.statusMismatch ? "Your journey status is being reviewed by the team."
        : onHold ? "This journey is currently on hold. Your current stage is preserved."
            : "";
    const journeyDocumentAction = getJourneyDocumentAction(current);

    host.innerHTML = `<article class="dashboard-journey-feature ${completed ? "is-completed" : ""} ${onHold ? "is-on-hold" : ""}"><div class="dashboard-journey-copy"><div class="dashboard-journey-kicker"><span class="journey-layer-icon" aria-hidden="true">▱</span><p class="portal-eyebrow">YOUR ${completed ? "COMPLETED" : "ACTIVE"} JOURNEY</p></div><div class="dashboard-journey-heading-row"><div><h2>${escapeHTML(current.title || destination)}</h2><p>${escapeHTML(current.service || "LORDBLESS CONSULTANCY")}</p></div><span class="dashboard-journey-status">${escapeHTML(status)}</span></div><div class="dashboard-journey-stage"><span>Current stage</span><strong>${escapeHTML(stage)}</strong>${notice ? `<small>${escapeHTML(notice)}</small>` : ""}</div>${journeyDocumentAction ? `<div class="journey-client-action"><strong>Action required</strong><p>${escapeHTML(journeyDocumentAction.label)}</p><button type="button" class="dashboard-journey-action" data-view-link="documents">View document request</button></div>` : ""}<div class="dashboard-journey-controls">${journeyOptions}<button type="button" class="dashboard-journey-action" data-view-link="journeys">View journey <span aria-hidden="true">→</span></button></div></div><div class="dashboard-journey-image" role="img" aria-label="${escapeHTML(`${destination} journey`)}" style="--journey-image:url('${escapeHTML(presentation.image)}')">${presentation.flag ? `<img class="dashboard-journey-flag" src="${escapeHTML(presentation.flag)}" alt="${escapeHTML(`${destination} flag`)}">` : '<span class="dashboard-journey-globe" aria-hidden="true">◎</span>'}<span>${escapeHTML(destination)}</span></div></article>`;
}

function getJourneyDocumentAction(transaction) {
    if (clientDocumentLoadError) return null;
    const enquiryId = transaction?.enquiryId || transaction?.enquiry_id;
    if (!enquiryId) return null;
    const request = (LORDBLESS_CLIENT_ACCOUNT.documentRequests || []).find(item =>
        String(item.enquiryId || item.enquiry_id || "") === String(enquiryId) &&
        ["requested", "viewed", "rejected"].includes(String(item.status || "").toLowerCase())
    );
    if (!request) return null;
    const name = request.documentName || request.document_name || request.title || request.name || "requested document";
    return { label: `${String(request.status).toLowerCase() === "rejected" ? "Replace" : "Upload"} ${name}` };
}


function getDashboardDestinationPresentation(destination) {
    const country = String(destination || "").toLowerCase();
    const destinations = [
        { match: /germany|deutschland/, flag: "../images/flags/germany.svg", image: "../images/Tourism/europe-germany-saarschleife.jpg" },
        { match: /canada/, flag: "../images/flags/canada.svg", image: "../images/service-images/education-campus-canada.jpg" },
        { match: /china/, flag: "../images/flags/china.svg", image: "../images/Tourism/tourism-china-shanghai.jpg" },
        { match: /united states|\busa\b|\bus\b/, flag: "../images/flags/united-states.svg", image: "../images/service-images/education-campus-usa.jpg" },
        { match: /france/, flag: "../images/flags/france.svg", image: "../images/Tourism/europe-france-paris.jpg" },
        { match: /belgium/, flag: "../images/flags/belgium.svg", image: "../images/Tourism/europe-belgium-grand-place.jpg" },
        { match: /luxembourg/, flag: "../images/flags/luxembourg.svg", image: "../images/Tourism/europe-luxembourg-old-town.jpg" },
        { match: /netherlands|holland/, flag: "../images/flags/netherlands.svg", image: "../images/Tourism/europe-netherlands-canal-cruise.jpg" },
        { match: /poland/, flag: "../images/flags/poland.svg", image: "../images/service-images/education-campus-poland.jpg" },
        { match: /romania/, flag: "../images/flags/romania.svg", image: "../images/service-images/education-campus-romania.jpg" },
        { match: /serbia/, flag: "../images/flags/serbia.svg", image: "../images/service-images/education-campus-serbia.jpg" },
        { match: /united kingdom|great britain|\buk\b/, flag: "", image: "../images/service-images/education-hero.webp" },
        { match: /australia/, flag: "", image: "../images/service-images/education-hero.webp" }
    ];
    const match = destinations.find(item => item.match.test(country));
    if (match) return match;

    return { flag: "", image: "../images/service-images/education-hero.webp" };
}

/* ============================================================
   DOCUMENT SUMMARY
   ============================================================ */

function renderDocumentSummary() {

    const documents =
        LORDBLESS_CLIENT_ACCOUNT.documents || [];


    const approved =
        documents.filter(
            documentItem =>
                getDocumentStatus(
                    documentItem
                ) === "approved"
        ).length;


    const reviewing =
        documents.filter(
            documentItem =>
                getDocumentStatus(
                    documentItem
                ) === "reviewing"
        ).length;


    const attention =
        documents.filter(
            documentItem =>
                requiresDocumentAttention(
                    documentItem
                )
        ).length;


    setText(
        "documents-total-count",
        clientDocumentLoadError ? "—" : getUploadedDocumentCount(documents)
    );


    setText(
        "documents-approved-count",
        clientDocumentLoadError ? "—" : approved
    );


    setText(
        "documents-review-count",
        clientDocumentLoadError ? "—" : reviewing
    );


    setText(
        "documents-action-count",
        clientDocumentLoadError ? "—" : attention
    );

    setText(
        "documents-request-count",
        clientDocumentLoadError ? "—" : getOutstandingDocumentRequests().length
    );

}


function getUploadedDocumentCount(documents = LORDBLESS_CLIENT_ACCOUNT.documents || []) {
    return documents.filter(documentItem => Boolean(
        documentItem.filename ||
        documentItem.file_name ||
        documentItem.storagePath ||
        documentItem.storage_path
    )).length;
}


function getOutstandingDocumentRequests() {
    const requests = Array.isArray(LORDBLESS_CLIENT_ACCOUNT.documentRequests)
        ? LORDBLESS_CLIENT_ACCOUNT.documentRequests
        : [];
    return requests.filter(request =>
        ["requested", "viewed", "rejected"].includes(String(request?.status || "").toLowerCase())
    );

}


/* ============================================================
   PENDING ACTIONS
   ============================================================ */

function getPendingActionCount() {

    const documents =
        LORDBLESS_CLIENT_ACCOUNT.documents || [];


    const outstandingRequests = getOutstandingDocumentRequests();
    const outstandingRequestIds = new Set(outstandingRequests.map(request => String(request.id || "")));
    const requestedTypes = new Set(outstandingRequests
        .map(request => String(request.documentType || request.document_type || "").toLowerCase())
        .filter(Boolean));
    const documentOnlyActions = documents.filter(
        documentItem => {

            const status =
                getDocumentStatus(
                    documentItem
                );


            if (
                status === "rejected" ||
                status === "expired" ||
                status === "missing"
            ) {
                const documentType = String(documentItem.type || documentItem.document_type || "").toLowerCase();
                const requestId = documentItem.documentRequestId || documentItem.document_request_id;
                return !outstandingRequestIds.has(String(requestId || "")) && !requestedTypes.has(documentType);

            }


            return false;

        }
    ).length;

    const paymentActionCount = (Array.isArray(window.LORDBLESS_PAYMENT_REQUESTS) ? window.LORDBLESS_PAYMENT_REQUESTS : [])
        .filter(request => {
            if (!request || request.clientId !== LORDBLESS_CLIENT_ACCOUNT.id || request.purpose === INITIAL_ASSESSMENT_PURPOSE) return false;
            const status = String(request.status || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
            return ["requested", "viewed", "partially_paid", "payment_rejected", "rejected"].includes(status);
        }).length;

    return outstandingRequests.length + documentOnlyActions + paymentActionCount;

}


/* ============================================================
   CURRENT TRANSACTION
   ============================================================ */

function getCurrentTransaction() {

    return (
        LORDBLESS_CLIENT_ACCOUNT.transactions
            .find(
                transaction =>
                    transaction.id ===
                    LORDBLESS_CLIENT_ACCOUNT.currentTransactionId
            )
    );

}


/* ============================================================
   TRANSACTION HISTORY
   ============================================================ */

function renderTransactionHistory() {

    const container =
        document.getElementById(
            "transaction-history"
        );


    if (!container) {
        return;
    }

    if (clientJourneyLoadError) {
        container.innerHTML = `
            <div class="empty-state-card" role="status">
                <h3>Journeys are temporarily unavailable</h3>
                <p>Please refresh this page or contact support if the problem continues.</p>
            </div>
        `;
        return;
    }


    const transactions =
        LORDBLESS_CLIENT_ACCOUNT.transactions || [];


    if (!transactions.length) {

        container.innerHTML = `

            <div class="empty-state-card">

                <div class="empty-state-icon">
                    ◇
                </div>

                <h3>
                    No journey assigned yet
                </h3>

                <p>
                    Your LORDBLESS CONSULTANCY Team will add your journey here when your service or case is determined.
                </p>

            </div>

        `;

        return;
    }


    const activeTransactions = transactions.filter(item => item.stage !== "completed");
    const selectedActiveIndex = activeTransactions.findIndex(item => String(item.id) === String(LORDBLESS_CLIENT_ACCOUNT.currentTransactionId));
    if (selectedActiveIndex > 0) activeTransactions.unshift(activeTransactions.splice(selectedActiveIndex, 1)[0]);
    const completedTransactions = transactions.filter(item => item.stage === "completed");
    container.innerHTML = `${activeTransactions.map(createTransactionCard).join("")}${completedTransactions.length ? `
        <details class="completed-journeys-disclosure">
            <summary>Completed journeys <span>${completedTransactions.length}</span></summary>
            <div class="completed-journeys-list">${completedTransactions.map(createTransactionCard).join("")}</div>
        </details>` : ""}`;


    container
        .querySelectorAll(
            "[data-transaction-id]"
        )
        .forEach(
            button => {

                button.addEventListener(
                    "click",
                    () => {

                        openTransaction(
                            button.dataset.transactionId
                        );

                    }
                );

            }
        );

    container.querySelectorAll('[data-journey-action="documents"]').forEach(button => {
        button.addEventListener("click", () => showView("documents"));
    });

}


/* ============================================================
   TRANSACTION CARD
   ============================================================ */

function createTransactionCard(transaction) {
    const isCurrent = transaction.id === LORDBLESS_CLIENT_ACCOUNT.currentTransactionId;
    const status = transaction.operationalStatus;
    const isCompleted = transaction.stage === "completed";
    const statusClass = status === "on_hold" && !isCompleted ? "on-hold" : isCompleted ? "completed" : "progress";
    const journeyState = window.LORDBLESS_JOURNEY_STATE;
    const statusLabel = transaction.statusMismatch
        ? "Status needs review"
        : isCompleted
            ? journeyState.operationalStatusLabel("completed")
            : journeyState.operationalStatusLabel(status);
    const destinationPresentation = getDashboardDestinationPresentation(transaction.destination || "");
    const destinationFlag = destinationPresentation.flag
        ? `<img class="journey-card-flag" src="${escapeHTML(destinationPresentation.flag)}" alt="${escapeHTML(transaction.destination || "Destination")} flag">`
        : "";
    const clientAction = transaction.clientAction || transaction.client_action || transaction.nextClientAction || transaction.next_client_action;
    const documentAction = getJourneyDocumentAction(transaction);
    const title = transaction.title || transaction.destination || "Client journey";
    const destination = transaction.destination || "Destination not recorded";
    const stage = journeyState.stageLabel(transaction.stage);

    return `
        <article class="transaction-card ${isCurrent ? "current" : ""} ${isCompleted ? "completed" : ""}">
            <div class="transaction-main">
                <div class="transaction-top">
                    <h3>${destinationFlag}<span>${escapeHTML(title)}</span></h3>
                    <span class="transaction-status ${statusClass}">${escapeHTML(statusLabel)}</span>
                </div>
                <div class="transaction-meta">
                    <span>${escapeHTML(transaction.service || "Service not specified")}</span>
                    <span>${escapeHTML(destination)}</span>
                </div>
                <div class="transaction-stage-summary"><span>Current stage</span><strong>${escapeHTML(stage)}</strong></div>
                ${clientAction && !isCompleted ? `<div class="journey-client-action"><strong>Action required</strong><p>${escapeHTML(clientAction)}</p></div>` : documentAction && !isCompleted ? `<div class="journey-client-action"><strong>Action required</strong><p>${escapeHTML(documentAction.label)}</p><button type="button" class="secondary-button" data-journey-action="documents">View document request</button></div>` : ""}
                ${status === "on_hold" && !isCompleted ? '<p class="journey-status-note">This journey is currently on hold. Your stage is preserved.</p>' : ""}
                ${transaction.statusMismatch ? '<p class="journey-status-note" role="status">Your team is reviewing a mismatch in the recorded journey status.</p>' : ""}
                <details class="journey-milestones-disclosure"><summary>${isCompleted ? "View journey stages" : "View all journey stages"}</summary>${renderJourneyStageTimeline(transaction, journeyState)}</details>
                <div class="transaction-footer">
                    <span>Updated ${formatDate(transaction.updated)}</span>
                    <button type="button" class="transaction-open-button" data-transaction-id="${escapeHTML(transaction.id)}">${isCurrent ? "Open Journey" : "View Journey"} <span aria-hidden="true">&rarr;</span></button>
                </div>
            </div>
        </article>
    `;
}

function renderJourneyStageTimeline(transaction, journeyState) {
    const stages = journeyState.stages;
    const recordedIndex = stages.findIndex(stage => stage.value === transaction.stage);
    const completedJourney = transaction.stage === "completed";
    const currentIndex = Math.max(0, recordedIndex);

    return `
        <div class="journey-timeline" aria-label="Journey stage history">
            ${completedJourney ? `
                <div class="journey-completed-banner" role="status">
                    <span class="journey-completed-icon" aria-hidden="true">✓</span>
                    <div>
                        <span>JOURNEY STATUS</span>
                        <strong>Journey Completed</strong>
                        <p>Historical stages are shown below. Individual stage completion records are unavailable.</p>
                    </div>
                </div>
            ` : `
                <div class="journey-timeline-summary">
                    <span>Recorded stage</span>
                    <strong>${escapeHTML(journeyState.stageLabel(transaction.stage))}</strong>
                </div>
            `}
            <ol class="journey-stage-timeline">
                ${stages.map((stage, index) => {
                    const completed = transaction.stage === "completed" && stage.value === "completed";
                    const current = !completedJourney && index === currentIndex;
                    const lastSavedStage = completedJourney && transaction.stage !== "completed" && index === currentIndex;
                    const earlier = !completedJourney && index < currentIndex;
                    const state = completed ? "completed" : current || lastSavedStage ? "current" : completedJourney ? "history" : earlier ? "earlier" : "upcoming";
                    const label = completed
                        ? "Journey completed"
                        : lastSavedStage
                            ? "Last saved stage"
                            : completedJourney
                                ? ""
                                : current
                                    ? "Current phase"
                                    : earlier
                                        ? "Earlier stage"
                                        : "Upcoming";
                    return `
                        <li class="journey-stage-item ${state}" ${current || completed || lastSavedStage ? 'aria-current="step"' : ""}>
                            <span class="journey-stage-marker" aria-hidden="true">${completed ? "✓" : ""}</span>
                            <span class="journey-stage-copy">
                                <strong>${escapeHTML(stage.label)}</strong>
                                ${label ? `<small>${label}</small>` : ""}
                            </span>
                        </li>
                    `;
                }).join("")}
            </ol>
        </div>
    `;
}


/* ============================================================
   OPEN TRANSACTION
   ============================================================ */

function openTransaction(
    transactionId
) {

    const transaction =
        LORDBLESS_CLIENT_ACCOUNT.transactions
            .find(
                item =>
                    item.id ===
                    transactionId
            );


    if (!transaction) {
        return;
    }


    LORDBLESS_CLIENT_ACCOUNT.currentTransactionId =
        transaction.id;


    renderDashboard();

    renderTransactionHistory();

    renderDocuments();


    showView(
        "journeys"
    );


    requestAnimationFrame(
        () => {

            const card =
                document.querySelector(
                    `[data-transaction-id="${transaction.id}"]`
                );


            if (card) {

                card.scrollIntoView({
                    behavior:
                        "smooth",

                    block:
                        "center"
                });

            }

        }
    );

}


/* ============================================================
   DOCUMENT CENTRE
   ============================================================ */

/*
 * SURGICAL PATCH:
 *
 * The document summary is NOT rendered here.
 *
 * The single summary already belongs to the page-level
 * document interface and is updated by renderDocumentSummary().
 *
 * This function now renders only:
 * - Permanent Document Library heading
 * - Existing document cards
 * - Existing upload interface
 *
 * No duplicate summary.
 * No old .document-upload-panel.
 * No Supabase.
 */

/* ============================================================
   DOCUMENT CENTRE
   ============================================================ */

function renderDocuments() {

    const container =
        document.getElementById(
            "document-centre-container"
        );


    if (!container) {

        return;

    }


    const documents =
        Array.isArray(
            LORDBLESS_CLIENT_ACCOUNT.documents
        )
            ? LORDBLESS_CLIENT_ACCOUNT.documents
            : [];


    const transaction =
        LORDBLESS_CLIENT_ACCOUNT.transactions
            .find(
                item =>
                    item.id ===
                    LORDBLESS_CLIENT_ACCOUNT
                        .currentTransactionId
            );


    /*
     * The dedicated Document Centre now owns
     * the complete document interface:
     *
     * 1. Journey Document Requests
     * 2. Permanent Document Library
     * 3. Universal Upload
     *
     * Admin-created requests are retrieved
     * through portalDataBridge.js.
     */

    if (
        window.LORDBLESS_DOCUMENT_CENTRE &&
        typeof
            window.LORDBLESS_DOCUMENT_CENTRE
                .renderDocumentCentre ===
            "function"
    ) {

        window.LORDBLESS_DOCUMENT_CENTRE
            .renderDocumentCentre(
                container,
                transaction,
                documents,
                LORDBLESS_CLIENT_ACCOUNT,
                LORDBLESS_CLIENT_ACCOUNT.documentRequests,
                LORDBLESS_CLIENT_ACCOUNT.documentRequirements
            );

        window.LORDBLESS_CLIENT_SERVICE_AGREEMENT?.renderDocumentEntry?.(container);

        if (clientDocumentRequirementLoadError) {
            container.insertAdjacentHTML(
                "afterbegin",
                `<p class="client-onboarding-lock-message" role="alert">Education requirement progress is unavailable. ${escapeHTML(clientDocumentRequirementLoadError)}</p>`
            );
        }

        if (clientDocumentLoadError) {
            container.insertAdjacentHTML(
                "afterbegin",
                `<p class="client-onboarding-lock-message" role="alert">Document records could not be loaded, so counts are unavailable. ${escapeHTML(clientDocumentLoadError)}</p>`
            );
        }

        return;

    }


    /*
     * Safety fallback.
     */

    container.innerHTML = `

        <section
            class="document-empty-section"
        >

            <p class="portal-eyebrow">
                DOCUMENT CENTRE
            </p>

            <h3>
                Document Centre unavailable
            </h3>

            <p>
                Please refresh the portal and try again.
            </p>

        </section>

    `;

}

/* ============================================================
   EMPTY DOCUMENT STATE
   ============================================================ */

function createEmptyDocumentState() {

    return `

        <div
            class="empty-state-card"
        >

            <div
                class="empty-state-icon"
            >
                ▣
            </div>

            <h3>
                No documents yet
            </h3>

            <p>
                Upload the documents requested
                for your LORDBLESS journey.
            </p>

            <br>

            <button
                type="button"
                class="primary-button"
                data-document-upload="new"
            >
                Upload Document
            </button>

        </div>

    `;

}


/* ============================================================
   DOCUMENT CARD
   ============================================================ */

function createDocumentCard(
    documentItem
) {

    const status =
        getDocumentStatus(
            documentItem
        );


    const statusLabel =
        getDocumentStatusLabel(
            status
        );


    const statusClass =
        getDocumentStatusClass(
            status
        );


    const expiryStatus =
        getExpiryStatus(
            documentItem.expiryDate
        );


    const expiryText =
        getDocumentExpiryText(
            documentItem
        );


    const actionLabel =
        status === "rejected" ||
        status === "expired"
            ? "Replace Document"
            : "Replace / Update";


    const attentionMessage =
        getDocumentAttentionMessage(
            documentItem
        );


    return `

        <article
            class="
                document-card
                ${statusClass}
            "
        >

            <div
                class="document-card-header"
            >

                <div>

                    <span
                        class="transaction-reference"
                    >
                        ${escapeHTML(
                            documentItem.id
                        )}
                    </span>

                    <h3>
                        ${escapeHTML(
                            documentItem.name
                        )}
                    </h3>

                </div>


                <span
                    class="
                        document-status
                        ${statusClass}
                    "
                >
                    ${escapeHTML(
                        statusLabel
                    )}
                </span>

            </div>


            <div
                class="document-card-meta"
            >

                <span>
                    ${escapeHTML(
                        documentItem.filename ||
                        "No file uploaded"
                    )}
                </span>

                <span>
                    ${escapeHTML(
                        expiryText
                    )}
                </span>

                ${
                    documentItem.issueDate
                        ? `
                            <span>
                                Issued
                                ${formatDate(
                                    documentItem.issueDate
                                )}
                            </span>
                        `
                        : ""
                }

            </div>


            ${
                attentionMessage
                    ? `
                        <div
                            class="
                                document-attention-message
                            "
                        >
                            ${escapeHTML(
                                attentionMessage
                            )}
                        </div>
                    `
                    : ""
            }


            <div
                class="document-card-actions"
            >

                <button
                    type="button"
                    class="secondary-button"
                    data-document-view="${escapeHTML(
                        documentItem.id
                    )}"
                >
                    View Details
                </button>


                ${
                    status !== "approved" ||
                    expiryStatus !== "normal"
                        ? `
                            <button
                                type="button"
                                class="secondary-button"
                                data-document-replace="${escapeHTML(
                                    documentItem.id
                                )}"
                            >
                                ${actionLabel}
                            </button>
                        `
                        : `
                            <button
                                type="button"
                                class="secondary-button"
                                data-document-replace="${escapeHTML(
                                    documentItem.id
                                )}"
                            >
                                Replace / Update
                            </button>
                        `
                }

            </div>

        </article>

    `;

}


/* ============================================================
   DOCUMENT ACTIONS
   ============================================================ */

function attachDocumentActions() {

    document
        .querySelectorAll(
            "[data-document-view]"
        )
        .forEach(
            button => {

                button.addEventListener(
                    "click",
                    () => {

                        const documentItem =
                            findDocument(
                                button.dataset.documentView
                            );


                        if (
                            documentItem
                        ) {

                            showDocumentDetails(
                                documentItem
                            );

                        }

                    }
                );

            }
        );


    document
        .querySelectorAll(
            "[data-document-replace]"
        )
        .forEach(
            button => {

                button.addEventListener(
                    "click",
                    () => {

                        const input =
                            document.getElementById(
                                "client-document-upload"
                            );


                        if (!input) {
                            return;
                        }


                        input.dataset.replaceDocument =
                            button.dataset.documentReplace;


                        input.click();

                    }
                );

            }
        );


    document
        .querySelectorAll(
            "[data-document-upload='new']"
        )
        .forEach(
            button => {

                button.addEventListener(
                    "click",
                    () => {

                        const input =
                            document.getElementById(
                                "client-document-upload"
                            );


                        if (!input) {
                            return;
                        }


                        input.dataset.replaceDocument =
                            "";


                        input.click();

                    }
                );

            }
        );


    const input =
        document.getElementById(
            "client-document-upload"
        );


    if (input) {

        input.addEventListener(
            "change",
            handleDocumentUpload
        );

    }

}


/* ============================================================
   DOCUMENT LOOKUP
   ============================================================ */

function findDocument(
    documentId
) {

    return (
        LORDBLESS_CLIENT_ACCOUNT.documents
            .find(
                documentItem =>
                    documentItem.id ===
                    documentId
            )
    );

}


/* ============================================================
   DOCUMENT UPLOAD
   ============================================================ */

function handleDocumentUpload(
    event
) {

    const file =
        event.target.files?.[0];


    if (!file) {
        return;
    }

    const isLocalDocumentDevelopment = window.location.protocol === "file:" ||
        ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname);
    if (!isLocalDocumentDevelopment && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(LORDBLESS_CLIENT_ACCOUNT?.id || ""))) {
        event.target.value = "";
        showModal(
            "Secure Upload Unavailable",
            "The secure document storage destination is not configured. This file has not been sent or saved. Contact LORDBLESS CONSULTANCY for an approved submission method."
        );
        return;
    }


    const replacementId =
        event.target.dataset.replaceDocument;


    if (replacementId) {

        const documentItem =
            findDocument(
                replacementId
            );


        if (documentItem) {

            documentItem.filename =
                file.name;

            documentItem.status =
                "reviewing";

            documentItem.isCurrent =
                true;

        }


        event.target.value = "";

        delete event.target.dataset.replaceDocument;


        renderDashboard();

        renderDocuments();


        showModal(
            "Document Submitted",
            `${file.name} has been submitted as a replacement and is now marked Under Review.`
        );


        return;

    }


    const nextNumber =
        LORDBLESS_CLIENT_ACCOUNT.documents.length + 1;


    LORDBLESS_CLIENT_ACCOUNT.documents.push({

        id:
            `DOC-${String(
                nextNumber
            ).padStart(
                4,
                "0"
            )}`,

        type:
            "additional",

        name:
            getReadableFileName(
                file.name
            ),

        filename:
            file.name,

        status:
            "reviewing",

        issueDate:
            null,

        expiryDate:
            null,

        isCurrent:
            true

    });


    event.target.value = "";

    delete event.target.dataset.replaceDocument;


    renderDashboard();

    renderDocuments();


    showModal(
        "Document Submitted",
        `${file.name} has been added to your permanent document library and is now Under Review.`
    );

}


/* ============================================================
   DOCUMENT DETAILS
   ============================================================ */

function showDocumentDetails(
    documentItem
) {

    const status =
        getDocumentStatus(
            documentItem
        );


    const expiryText =
        documentItem.expiryDate
            ? `Expiry date: ${formatDate(
                documentItem.expiryDate
            )}`
            : "No expiry date recorded.";


    const issueText =
        documentItem.issueDate
            ? `Issue date: ${formatDate(
                documentItem.issueDate
            )}`
            : "Issue date: Not recorded.";


    let message =

        `Document: ${documentItem.name}\n` +

        `File: ${
            documentItem.filename ||
            "Not uploaded"
        }\n` +

        `Status: ${
            getDocumentStatusLabel(
                status
            )
        }\n` +

        `${issueText}\n` +

        `${expiryText}`;


    const attention =
        getDocumentAttentionMessage(
            documentItem
        );


    if (attention) {

        message +=
            `\n\n${attention}`;

    }


    showModal(
        documentItem.name,
        message
    );

}


/* ============================================================
   DOCUMENT STATUS
   ============================================================ */

function getDocumentStatus(
    documentItem
) {

    if (!documentItem) {
        return "missing";
    }


    if (
        documentItem.status ===
        "rejected"
    ) {

        return "rejected";

    }


    if (
        documentItem.status ===
        "expired"
    ) {

        return "expired";

    }


    if (
        documentItem.expiryDate &&
        getExpiryStatus(
            documentItem.expiryDate
        ) === "expired"
    ) {

        return "expired";

    }


    return (
        documentItem.status ||
        "missing"
    );

}


/* ============================================================
   DOCUMENT STATUS LABEL
   ============================================================ */

function getDocumentStatusLabel(
    status
) {

    const labels = {

        missing:
            "Missing",

        uploaded:
            "Uploaded",

        reviewing:
            "Under Review",

        approved:
            "Approved",

        rejected:
            "Rejected",

        expired:
            "Expired",

        superseded:
            "Superseded"

    };


    return (
        labels[status] ||
        "Pending"
    );

}


/* ============================================================
   DOCUMENT STATUS CSS CLASS
   ============================================================ */

function getDocumentStatusClass(
    status
) {

    const allowed = [

        "missing",
        "uploaded",
        "reviewing",
        "approved",
        "rejected",
        "expired",
        "superseded"

    ];


    return allowed.includes(
        status
    )
        ? status
        : "reviewing";

}


/* ============================================================
   EXPIRY STATUS
   ============================================================ */

function getExpiryStatus(
    expiryDate
) {

    if (!expiryDate) {

        return "normal";

    }


    const expiry =
        new Date(
            expiryDate
        );


    if (
        Number.isNaN(
            expiry.getTime()
        )
    ) {

        return "normal";

    }


    const now =
        new Date();


    const difference =
        expiry.getTime() -
        now.getTime();


    if (
        difference <= 0
    ) {

        return "expired";

    }


    const days =
        difference /
        (
            1000 *
            60 *
            60 *
            24
        );


    if (
        days <= 90
    ) {

        return "urgent";

    }


    if (
        days <= 180
    ) {

        return "attention";

    }


    return "normal";

}


/* ============================================================
   DOCUMENT EXPIRY TEXT
   ============================================================ */

function getDocumentExpiryText(
    documentItem
) {

    if (
        !documentItem.expiryDate
    ) {

        return "No expiry date";

    }


    const expiryStatus =
        getExpiryStatus(
            documentItem.expiryDate
        );


    if (
        expiryStatus ===
        "expired"
    ) {

        return `Expired ${formatDate(
            documentItem.expiryDate
        )}`;

    }


    if (
        expiryStatus ===
        "urgent"
    ) {

        return `Expires ${formatDate(
            documentItem.expiryDate
        )} • Renewal required soon`;

    }


    if (
        expiryStatus ===
        "attention"
    ) {

        return `Expires ${formatDate(
            documentItem.expiryDate
        )} • Renewal approaching`;

    }


    return `Expires ${formatDate(
        documentItem.expiryDate
    )}`;

}


/* ============================================================
   DOCUMENT ATTENTION
   ============================================================ */

function requiresDocumentAttention(
    documentItem
) {

    if (!documentItem) {
        return false;
    }


    const status =
        getDocumentStatus(
            documentItem
        );


    if (
        status === "rejected" ||
        status === "expired" ||
        status === "missing"
    ) {

        return true;

    }


    const expiryStatus =
        getExpiryStatus(
            documentItem.expiryDate
        );


    return (
        expiryStatus === "urgent"
    );

}


/* ============================================================
   DOCUMENT ATTENTION MESSAGE
   ============================================================ */

function getDocumentAttentionMessage(
    documentItem
) {

    const status =
        getDocumentStatus(
            documentItem
        );


    if (
        status === "rejected"
    ) {

        return (
            "This document was rejected. " +
            "Please upload a corrected replacement."
        );

    }


    if (
        status === "expired"
    ) {

        return (
            "This document has expired. " +
            "Please upload a current replacement."
        );

    }


    const expiryStatus =
        getExpiryStatus(
            documentItem.expiryDate
        );


    if (
        expiryStatus === "urgent"
    ) {

        return (
            "This document expires within " +
            "3 months. Renewal is recommended."
        );

    }


    if (
        status === "missing"
    ) {

        return (
            "This document is required " +
            "but has not been uploaded."
        );

    }


    return "";

}


/* ============================================================
   READABLE FILE NAME
   ============================================================ */

function getReadableFileName(
    filename
) {

    if (!filename) {
        return "Additional Document";
    }


    const name =
        filename
            .replace(
                /\.[^/.]+$/,
                ""
            )
            .replace(
                /[-_]+/g,
                " "
            )
            .trim();


    if (!name) {
        return "Additional Document";
    }


    return name.replace(
        /\b\w/g,
        letter =>
            letter.toUpperCase()
    );

}


/* ============================================================
   ACTIONS
   ============================================================ */

function initialiseActions() {

    document
        .querySelectorAll(
            "[data-action]"
        )
        .forEach(
            button => {

                button.addEventListener(
                    "click",
                    event => {

                        const action =
                            button.dataset.action;


                        if (
                            action ===
                            "view-current-journey"
                        ) {

                            event.preventDefault();

                            const current =
                                getCurrentTransaction();


                            if (current) {

                                showView(
                                    "journeys"
                                );


                                requestAnimationFrame(
                                    () => {

                                        const currentCard =
                                            document.querySelector(
                                                `[data-transaction-id="${current.id}"]`
                                            );


                                        if (
                                            currentCard
                                        ) {

                                            currentCard.scrollIntoView({
                                                behavior:
                                                    "smooth",

                                                block:
                                                    "center"
                                            });

                                        }

                                    }
                                );

                            }


                            return;

                        }


                        if (
                            action ===
                            "complete-pending-actions"
                        ) {

                            event.preventDefault();

                            showView(
                                "documents"
                            );

                            return;

                        }


                        if (
                            action ===
                            "sign-out"
                        ) {

                            event.preventDefault();
                            signOutClient();

                        }

                    }
                );

            }
        );

}


/* ============================================================
   MOBILE SIDEBAR
   ============================================================ */

function initialiseMobileSidebar() {

    const button =
        document.getElementById(
            "mobile-sidebar-button"
        );


    const sidebar =
        document.getElementById(
            "client-sidebar"
        );


    const overlay =
        document.getElementById(
            "sidebar-overlay"
        );


    if (
        !button ||
        !sidebar ||
        !overlay
    ) {

        return;

    }


    button.addEventListener(
        "click",
        () => {

            const open =
                sidebar.classList.contains(
                    "open"
                );


            if (open) {

                closeMobileSidebar();

                return;

            }


            sidebar.classList.add(
                "open"
            );

            overlay.classList.add(
                "open"
            );

            button.setAttribute(
                "aria-expanded",
                "true"
            );
            document.getElementById("mobile-more-button")?.setAttribute("aria-expanded", "true");

        }
    );


    overlay.addEventListener(
        "click",
        closeMobileSidebar
    );

    const moreButton = document.getElementById("mobile-more-button");
    if (moreButton) {
        moreButton.addEventListener("click", () => {
            if (sidebar.classList.contains("open")) {
                closeMobileSidebar();
            } else {
                button.click();
            }
        });
    }

}


/* ============================================================
   CLOSE MOBILE SIDEBAR
   ============================================================ */

function closeMobileSidebar() {

    const sidebar =
        document.getElementById(
            "client-sidebar"
        );


    const overlay =
        document.getElementById(
            "sidebar-overlay"
        );


    const button =
        document.getElementById(
            "mobile-sidebar-button"
        );


    if (sidebar) {

        sidebar.classList.remove(
            "open"
        );

    }


    if (overlay) {

        overlay.classList.remove(
            "open"
        );

    }


    if (button) {

        button.setAttribute(
            "aria-expanded",
            "false"
        );

    }

    const moreButton = document.getElementById("mobile-more-button");
    if (moreButton) moreButton.setAttribute("aria-expanded", "false");

}


/* ============================================================
   MODAL
   ============================================================ */

function initialiseModal() {

    const modal =
        document.getElementById(
            "portal-modal"
        );


    const closeButton =
        document.getElementById(
            "modal-close"
        );


    const actionButton =
        document.getElementById(
            "modal-action"
        );


    if (!modal) {
        return;
    }


    if (closeButton) {

        closeButton.addEventListener(
            "click",
            closePortalModal
        );

    }


    if (actionButton) {

        actionButton.addEventListener(
            "click",
            closePortalModal
        );

    }


    modal.addEventListener(
        "click",
        event => {

            if (
                event.target ===
                modal
            ) {

                closePortalModal();

            }

        }
    );


    document.addEventListener(
        "keydown",
        event => {

            if (
                event.key ===
                    "Escape" &&
                modal.classList.contains(
                    "open"
                )
            ) {

                closePortalModal();

            }

        }
    );

}


/* ============================================================
   SHOW MODAL
   ============================================================ */

function showModal(
    title,
    description
) {

    const modal =
        document.getElementById(
            "portal-modal"
        );


    if (!modal) {
        return;
    }


    setText(
        "modal-title",
        title
    );


    setText(
        "modal-description",
        description
    );


    modal.classList.add(
        "open"
    );


    modal.setAttribute(
        "aria-hidden",
        "false"
    );


    const closeButton =
        document.getElementById(
            "modal-close"
        );


    if (closeButton) {

        setTimeout(
            () => {

                closeButton.focus();

            },
            50
        );

    }

}


/* ============================================================
   CLOSE MODAL
   ============================================================ */

function closePortalModal() {

    const modal =
        document.getElementById(
            "portal-modal"
        );


    if (!modal) {
        return;
    }


    modal.classList.remove(
        "open"
    );

    const action = document.getElementById("modal-action");
    if (action) action.hidden = false;


    modal.setAttribute(
        "aria-hidden",
        "true"
    );

}


/* ============================================================
   HELPER: SET TEXT
   ============================================================ */

function setText(
    id,
    value
) {

    const element =
        document.getElementById(
            id
        );


    if (element) {

        element.textContent =
            value ??
            "";

    }

}


/* ============================================================
   HELPER: FORMAT CLIENT NAME
   ============================================================ */

function formatClientName(
    name
) {

    if (!name) {
        return "";
    }


    return String(name)
        .toLowerCase()
        .replace(
            /\b\w/g,
            letter =>
                letter.toUpperCase()
        );

}

function getClientNameInitials(name) {
    const words = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (!words.length) return "";
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return `${words[0].charAt(0)}${words[words.length - 1].charAt(0)}`.toUpperCase();
}


/* ============================================================
   HELPER: SERVICE INITIAL
   ============================================================ */

function getServiceInitial(
    serviceKey
) {

    const initials = {

        careers:
            "C",

        travel:
            "T",

        business:
            "B",

        tourism:
            "T",

        study:
            "S",

        education:
            "E",

        mobility:
            "M"

    };


    return (
        initials[
            String(
                serviceKey ||
                ""
            ).toLowerCase()
        ] ||
        "LB"
    );

}


/* ============================================================
   HELPER: FORMAT DATE
   ============================================================ */

function formatDate(
    dateString
) {

    if (!dateString) {

        return "Date unavailable";

    }


    const date =
        new Date(
            dateString
        );


    if (
        Number.isNaN(
            date.getTime()
        )
    ) {

        return String(
            dateString
        );

    }


    return new Intl.DateTimeFormat(
        "en-GB",
        {
            day:
                "2-digit",

            month:
                "short",

            year:
                "numeric"
        }
    ).format(
        date
    );

}


/* ============================================================
   HELPER: ESCAPE HTML
   ============================================================ */

function escapeHTML(
    value
) {

    if (
        value === null ||
        value === undefined
    ) {

        return "";

    }


    return String(value)

        .replace(
            /&/g,
            "&amp;"
        )

        .replace(
            /</g,
            "&lt;"
        )

        .replace(
            />/g,
            "&gt;"
        )

        .replace(
            /"/g,
            "&quot;"
        )

        .replace(
            /'/g,
            "&#039;"
        );

}


/* ============================================================
   GLOBAL ACCESS
   ============================================================ */

window.LORDBLESS_CLIENT_ACCOUNT =
    LORDBLESS_CLIENT_ACCOUNT;


window.showClientView =
    showView;


window.openTransaction =
    openTransaction;


window.closePortalModal =
    closePortalModal;


/* ============================================================
   DOM READY
   ============================================================ */

document.addEventListener(
    "DOMContentLoaded",
    initialiseClientAuth
);
