/* =========================================
   LORDBLESS ADMIN PORTAL
   DEVELOPMENT VERSION
========================================= */


/* =========================================
   APPLICATION STATE
========================================= */

const state = {

    currentView: "dashboard",

    assessmentClientFilter: "",

    enquiries: [],

    portalClients: [],

    portalClientAccounts: [],

    portalClientsLoadedForUser: null,

    portalClientLoadError: "",

    adminDocuments: [],

    adminDocumentRequests: [],

    adminDocumentsLoadedForUser: null,

    adminDocumentLoadError: "",

    journeys: [],

    journeyPathwaySummaries: {},

    journeyPathwayLoadError: "",

    journeyLoadError: "",

    journeyAssignees: [],

    enquiryDataSource: "loading",

    enquiryLoadError: "",

    authReady: false,

    authSession: null,

    authUser: null,

    adminIdentity: null,

    authResolvingUserId: null,

    authError: "",

    search: "",

    statusFilter: "all"

};

let LORDBLESS_ADMIN_DASHBOARD_SUMMARY_CACHE = {
    userId: null,
    loadedAt: 0,
    promise: null,
    values: {}
};


/* =========================================
   CURRENT ADMIN USER
========================================= */

let LORDBLESS_CURRENT_USER = null;


function getCurrentUser() {

    return LORDBLESS_CURRENT_USER;

}


function getCurrentUserAccess() {

    return getAccessSummary(
        getCurrentUser()
    );

}


/* =========================================
   DOM
========================================= */

const appContent =
    document.getElementById(
        "app-content"
    );


const pageTitle =
    document.getElementById(
        "page-title"
    );


const enquiryModal =
    document.getElementById(
        "enquiry-modal"
    );


const modalContent =
    document.getElementById(
        "modal-content"
    );


const closeModal =
    document.getElementById(
        "close-modal"
    );


/* =========================================
   INITIALISE
========================================= */

document.addEventListener(
    "DOMContentLoaded",
    () => {

        setupNavigation();

        setupModal();

        setupAdminDocumentRequestEvents();

        setupAdminAuth();

    }
);


function setupAdminAuth() {

    showAdminAuthGate(
        "Checking for an existing Admin session..."
    );

    lordblessSupabase.auth.onAuthStateChange(
        (event, session) => {

            if (event === "INITIAL_SESSION") {
                return;
            }

            state.authError = "";
            applyAdminAuthSession(session);

        }
    );

    lordblessSupabase.auth
        .getSession()
        .then(({ data, error }) => {

            state.authError =
                error?.message || "";

            applyAdminAuthSession(
                data?.session || null
            );

        })
        .catch(error => {

            state.authError =
                error?.message ||
                String(error);

            applyAdminAuthSession(null);

        });

    document
        .querySelector(".logout-button")
        ?.addEventListener(
            "click",
            signOutAdmin
        );

}


function applyAdminAuthSession(session) {

    const previousUserId =
        state.authUser?.id || null;

    state.authSession =
        session || null;

    state.authUser =
        session?.user || null;

    if (!state.authUser) {

        state.authReady = true;
        state.adminIdentity = null;
        state.authResolvingUserId = null;
        LORDBLESS_CURRENT_USER = null;
        window.LORDBLESS_CURRENT_USER = null;

        state.enquiries = [];
        state.portalClients = [];
        state.portalClientAccounts = [];
        state.portalClientsLoadedForUser = null;
        state.portalClientLoadError = "";
        state.adminDocuments = [];
        state.adminDocumentRequests = [];
        state.adminDocumentsLoadedForUser = null;
        state.adminDocumentLoadError = "";
        state.journeys = [];
        state.journeyLoadError = "";
        state.journeyAssignees = [];
        state.enquiryDataSource = "loading";
        state.enquiryLoadError = "";

        showAdminAuthGate(
            state.authError
        );

        return;

    }

    const authUser = state.authUser;

    if (state.adminIdentity?.id === authUser.id) {
        state.authReady = true;
        return;
    }

    if (state.authResolvingUserId === authUser.id) {
        return;
    }

    state.authReady = false;
    state.authResolvingUserId = authUser.id;
    state.authError = "";
    state.journeys = [];
    state.journeyLoadError = "";
    state.journeyAssignees = [];
    showAdminAuthGate("Resolving your staff access...");

    void resolveAdminAccessContext(authUser)
        .then(async identity => {

            if (state.authUser?.id !== authUser.id) {
                return;
            }

            state.authResolvingUserId = null;
            state.adminIdentity = identity;
            state.authReady = true;
            LORDBLESS_CURRENT_USER = identity;
            window.LORDBLESS_CURRENT_USER = identity;
            state.authError = "";

            hideAdminAuthGate();
            updateAdminIdentity(authUser, identity);
            applyAdminNavigationAccess();

            if (!hasPermission(identity, "enquiries.read")) {
                state.enquiries = [];
                state.enquiryDataSource = "not_authorized";
                state.enquiryLoadError = "Your staff permissions do not include enquiry access.";
            }

            const allowedView = getFirstPermittedAdminView(
                identity,
                state.currentView
            );

            if (!allowedView) {
                state.currentView = "";
                if (appContent) {
                    appContent.innerHTML = `
                        <section class="section">
                            <div class="section-header">
                                <div>
                                    <h2>No Admin modules assigned</h2>
                                    <p class="section-subtitle">Contact an Overall Admin to request the permissions required for your work.</p>
                                </div>
                            </div>
                        </section>
                    `;
                }
                return;
            }

            if (hasPermission(identity, "journeys.read")) {
                await loadAdminJourneys();
            }

            if (hasPermission(identity, "consultations.manage")) {
                void window.LORDBLESS_ADMIN_SETTINGS?.loadAppointmentTimezoneDefault?.();
            }

            state.currentView = allowedView;
            renderView(allowedView);

            if (
                previousUserId !== authUser.id &&
                hasPermission(identity, "enquiries.read")
            ) {
                loadAdminEnquiries();
            }

        })
        .catch(error => {

            if (state.authUser?.id !== authUser.id) {
                return;
            }

            state.authResolvingUserId = null;
            state.adminIdentity = null;
            state.authReady = true;
            LORDBLESS_CURRENT_USER = null;
            window.LORDBLESS_CURRENT_USER = null;
            state.authError = error?.message || String(error);
            showAdminAuthGate(state.authError);

        });

}


async function resolveAdminAccessContext(authUser) {

    const { data: profile, error: profileError } =
        await lordblessSupabase
            .from("staff_profiles")
            .select("user_id, display_name, active")
            .eq("user_id", authUser.id)
            .maybeSingle();

    if (profileError) throw profileError;
    if (!profile?.active) {
        throw new Error("This account is not assigned an active LORDBLESS staff profile.");
    }

    const [rolesResult, permissionsResult, desksResult] =
        await Promise.all([
            lordblessSupabase
                .from("staff_roles")
                .select("role_code, is_primary")
                .eq("user_id", authUser.id),
            lordblessSupabase
                .from("staff_permissions")
                .select("permission_code")
                .eq("user_id", authUser.id),
            lordblessSupabase
                .from("staff_desks")
                .select("desk_id, desks(code, name)")
                .eq("user_id", authUser.id)
        ]);

    if (rolesResult.error) throw rolesResult.error;
    if (permissionsResult.error) throw permissionsResult.error;
    if (desksResult.error) throw desksResult.error;

    const roles = rolesResult.data || [];
    if (!roles.length) {
        throw new Error("This staff profile has no role assignment.");
    }

    const roleCodes = roles.map(item => item.role_code);
    let rolePermissionCodes = [];

    if (roleCodes.length) {
        const { data, error } = await lordblessSupabase
            .from("role_permissions")
            .select("permission_code")
            .in("role_code", roleCodes);

        if (error) throw error;
        rolePermissionCodes = (data || [])
            .map(item => item.permission_code);
    }

    let desks = (desksResult.data || [])
        .map(item => ({
            id: item.desk_id,
            code: item.desks?.code || "",
            name: item.desks?.name || ""
        }))
        .filter(item => item.code);

    const permissions = [...new Set([
        ...rolePermissionCodes,
        ...(permissionsResult.data || []).map(item => item.permission_code)
    ])];

    const isOverallAdmin =
        roleCodes.includes("overall_admin") ||
        permissions.includes("admin.all");

    if (isOverallAdmin) {
        const { data: allDesks, error: allDesksError } =
            await lordblessSupabase
                .from("desks")
                .select("id, code, name")
                .eq("active", true);

        if (allDesksError) throw allDesksError;
        desks = allDesks || [];
    }

    const primaryRole =
        roles.find(item => item.is_primary)?.role_code ||
        roles[0].role_code;

    return {
        id: authUser.id,
        userId: authUser.id,
        name: profile.display_name || authUser.email || "Staff member",
        role: primaryRole,
        roleCodes,
        permissions,
        desks,
        deskIds: desks.map(item => item.code),
        desk: desks[0]?.code || null,
        isOverallAdmin
    };

}


const ADMIN_VIEW_PERMISSIONS = {
    dashboard: "dashboard.read",
    enquiries: "enquiries.read",
    clients: "clients.read",
    followups: "followups.read",
    documents: "documents.read",
    autos: "autos.manage",
    finance: "finance.read",
    digitalProducts: "digital_products.manage",
    assessments: "applications.read",
    stories: "stories.read",
    team: "admin.all",
    settings: "settings.read"
};


function getFirstPermittedAdminView(user, requestedView) {

    if (
        ADMIN_VIEW_PERMISSIONS[requestedView] &&
        hasAdminViewPermission(user, requestedView)
    ) {
        return requestedView;
    }

    const availableView = Object.entries(ADMIN_VIEW_PERMISSIONS)
        .find(([view]) => hasAdminViewPermission(user, view));

    return availableView?.[0] || null;

}

function hasAdminViewPermission(user, view) {
    if (!user) return false;
    if (view === "autos") return hasPermission(user, "autos.manage");
    if (["enquiries", "documents", "followups"].includes(view) && hasPermission(user, "autos.manage")) {
        return true;
    }
    return hasPermission(user, ADMIN_VIEW_PERMISSIONS[view]);
}


function applyAdminNavigationAccess() {

    const user = getCurrentUser();
    if (!user) return;

    document.querySelectorAll("[data-view]").forEach(item => {
        const permission = ADMIN_VIEW_PERMISSIONS[item.dataset.view];
        if (!permission) return;
        item.hidden = !hasAdminViewPermission(user, item.dataset.view);
    });

}


function showAdminAuthGate(message = "") {

    const adminApp =
        document.querySelector(".admin-app");

    if (adminApp) {
        adminApp.inert = true;
        adminApp.setAttribute(
            "aria-hidden",
            "true"
        );
    }

    let gate =
        document.getElementById(
            "admin-auth-gate"
        );

    if (!gate) {
        gate = document.createElement("div");
        gate.id = "admin-auth-gate";
        gate.setAttribute("role", "dialog");
        gate.setAttribute("aria-modal", "true");
        gate.style.cssText =
            "position:fixed;inset:0;z-index:9999;display:grid;place-items:center;padding:24px;background:#0b1730;";
        document.body.appendChild(gate);
    }

    gate.innerHTML = `
        <section style="width:min(100%, 440px);padding:36px;background:#fff;border-radius:16px;box-shadow:0 24px 80px rgba(0,0,0,.28);">
            <div class="topbar-label">LORDBLESS CONSULTANCY</div>
            <h1 style="margin:12px 0 8px;color:#0b1730;">Admin sign in</h1>
            <p style="margin:0 0 24px;color:#667085;">Sign in with your Admin account to continue.</p>
            <form id="admin-auth-form">
                <label for="admin-auth-email">Email</label>
                <input id="admin-auth-email" class="search-input" type="email" autocomplete="username" required style="display:block;width:100%;margin:8px 0 18px;">
                <label for="admin-auth-password">Password</label>
                <input id="admin-auth-password" class="search-input" type="password" autocomplete="current-password" required style="display:block;width:100%;margin:8px 0 18px;">
                <button class="button" type="submit" ${state.authReady ? "" : "disabled"}>Sign in</button>
                <p id="admin-auth-message" role="alert" style="margin:14px 0 0;color:#9b1c1c;"></p>
                <button id="admin-auth-sign-out" class="button" type="button" ${state.authUser ? "" : "hidden"} style="margin-top:12px;">Sign out</button>
            </form>
        </section>
    `;

    const status =
        gate.querySelector(
            "#admin-auth-message"
        );

    if (status) {
        status.textContent = message;
    }

    gate
        .querySelector("#admin-auth-sign-out")
        ?.addEventListener("click", signOutAdmin);

    gate
        .querySelector("#admin-auth-form")
        ?.addEventListener(
            "submit",
            async event => {

                event.preventDefault();

                const email =
                    gate.querySelector(
                        "#admin-auth-email"
                    ).value.trim();

                const password =
                    gate.querySelector(
                        "#admin-auth-password"
                    ).value;

                const submitButton =
                    gate.querySelector(
                        'button[type="submit"]'
                    );

                if (submitButton) {
                    submitButton.disabled = true;
                }

                let result;

                try {
                    result =
                        await lordblessSupabase.auth
                            .signInWithPassword({
                                email,
                                password
                            });
                } catch (error) {
                    if (status) {
                        status.textContent =
                            error?.message ||
                            String(error);
                    }
                    if (submitButton) {
                        submitButton.disabled = false;
                    }
                    return;
                }

                const { data, error } = result;

                if (error) {
                    if (status) {
                        status.textContent =
                            error.message;
                    }
                    if (submitButton) {
                        submitButton.disabled = false;
                    }
                    return;
                }

                state.authError = "";
                applyAdminAuthSession(
                    data.session
                );

            }
        );

}


function hideAdminAuthGate() {

    document
        .getElementById("admin-auth-gate")
        ?.remove();

    const adminApp =
        document.querySelector(".admin-app");

    if (adminApp) {
        adminApp.inert = false;
        adminApp.removeAttribute(
            "aria-hidden"
        );
    }

}


function updateAdminIdentity(user, identity = getCurrentUser()) {

    const displayName =
        identity?.name ||
        user.user_metadata?.full_name ||
        user.email ||
        "Staff member";

    const nameElement =
        document.querySelector(
            ".profile-info strong"
        );

    const roleElement =
        document.querySelector(
            ".profile-info span"
        );

    const avatar =
        document.querySelector(
            ".profile-avatar"
        );

    if (nameElement) {
        nameElement.textContent = displayName;
    }

    if (roleElement) {
        roleElement.textContent = getRoleLabel(identity?.role);
    }

    if (avatar) {
        avatar.textContent =
            displayName.charAt(0).toUpperCase();
    }

}


async function signOutAdmin() {

    try {
        const { error } =
            await lordblessSupabase.auth.signOut();

        if (error) throw error;

        state.authError = "";
        applyAdminAuthSession(null);
    } catch (error) {
        console.error(
            "LORDBLESS ADMIN SIGN OUT ERROR:",
            error
        );
        window.alert(
            `Unable to sign out: ${error.message}`
        );
    }

}


async function requestClientPortalAccess(clientId, action = "create", options = {}) {

    if (
        !state.authUser ||
        !getCurrentUser() ||
        !hasPermission(getCurrentUser(), "clients.portal_access")
    ) {
        throw new Error("You are not authorized to request Client Portal access.");
    }

    const { data, error } =
        await lordblessSupabase.functions.invoke(
            "create-client-portal-access",
            {
                body: action === "resend_invitation"
                    ? { client_id: clientId, action }
                    : { client_id: clientId }
            }
        );

    if (error) throw error;

    if (
        action === "create" &&
        options.ensureAssessment !== false &&
        ["invited", "activation_required"].includes(data?.access_status)
    ) {
        if (!hasPermission(getCurrentUser(), "finance.requests")) {
            return { ...data, assessmentRequestSkipped: true };
        }

        const { data: assessmentData, error: assessmentError } = await lordblessSupabase.rpc(
            "request_initial_assessment_payment",
            { p_client_id: clientId }
        );
        if (assessmentError) {
            return { ...data, assessmentRequestError: assessmentError.message || "The assessment request could not be ensured." };
        }
        LORDBLESS_ASSESSMENT_FINANCE_LOADED = false;
        LORDBLESS_ASSESSMENT_FINANCE_LOADED_AT = 0;
        return {
            ...data,
            assessmentPayment: assessmentData?.payment || null,
            assessmentRequestCreated: Boolean(assessmentData?.created)
        };
    }

    return data;

}


window.requestClientPortalAccess =
    requestClientPortalAccess;


async function loadAdminEnquiries() {

    const requestUserId =
        state.authUser?.id;

    if (!requestUserId) {
        return;
    }

    try {

        const {
            data,
            error
        } = await lordblessSupabase
            .from("enquiries")
            .select("*, client:clients(*)");


        if (state.authUser?.id !== requestUserId) {
            return;
        }


        if (error) {
            throw error;
        }


        state.enquiries =
            (data || []).map(
                mapSupabaseEnquiry
            );

        state.enquiryDataSource =
            "supabase";

        state.enquiryLoadError = "";

    } catch (error) {

        if (state.authUser?.id !== requestUserId) {
            return;
        }

        console.error(
            "LORDBLESS ADMIN ENQUIRIES SUPABASE ERROR:",
            error
        );

        const isLocalDevelopment =
            window.location.protocol === "file:" ||
            ["localhost", "127.0.0.1", "::1"]
                .includes(window.location.hostname);

        if (
            isLocalDevelopment &&
            state.adminIdentity?.isOverallAdmin
        ) {
            state.enquiries = [
                ...LORDBLESS_MOCK_DATA.enquiries
            ];
            state.enquiryDataSource =
                "development_fallback";
        } else {
            state.enquiries = [];
            state.enquiryDataSource =
                "error";
        }

        state.enquiryLoadError =
            error?.message ||
            String(error);

    }


    if (
        state.currentView === "dashboard" ||
        state.currentView === "enquiries"
    ) {
        renderView(state.currentView);
    }

}


function mapSupabaseEnquiry(record) {

    const details =
        record.data ||
        record.enquiry_data ||
        record.form_data ||
        record.payload ||
        record;

    const relatedClient = Array.isArray(record.client)
        ? record.client[0]
        : record.client;

    const client =
        relatedClient ||
        details.client ||
        {};

    const clientName =
        client.fullName || client.full_name || client.name ||
        record.client_name || record.full_name || details.clientName || "";

    const services =
        record.services ||
        details.services ||
        [];

    return {
        ...record,
        ...details,
        id: record.id || details.id || "",
        reference:
            record.reference || record.enquiry_reference ||
            details.reference || record.id || "",
        desk: record.desk || details.desk || "unassigned",
        client: {
            ...client,
            id: client.id || record.client_id || details.clientId || "",
            clientCode: client.client_code || client.clientCode || "",
            fullName: clientName,
            name: client.name || clientName,
            email: client.email || record.client_email || record.email || "",
            whatsapp:
                client.whatsapp || client.phone ||
                record.client_whatsapp || record.whatsapp || "",
            currentCountry:
                client.currentCountry || client.current_country ||
                record.current_country || "",
            nationality: client.nationality || record.nationality || ""
        },
        services: Array.isArray(services)
            ? services
            : services ? [services] : [],
        journey: record.journey || details.journey || {},
        status: record.status || details.status || "new",
        createdAt:
            record.submitted_at || record.submission_timestamp ||
            details.submittedAt || details.submitted_at ||
            record.createdAt || record.created_at || details.createdAt || details.created_at || "",
        notes: Array.isArray(record.notes) ? record.notes : details.notes || [],
        followups:
            Array.isArray(record.followups)
                ? record.followups
                : details.followups || []
    };

}


function renderEnquiryDataNotice() {

    if (state.enquiryDataSource === "loading") {
        return `
            <div class="section-subtitle" role="status">
                Loading enquiries from Supabase...
            </div>
        `;
    }

    if (state.enquiryDataSource === "development_fallback") {
        return `
            <div class="section-subtitle" role="alert">
                Supabase enquiries could not be loaded. Showing development fixtures.
                ${escapeHTML(state.enquiryLoadError)}
            </div>
        `;
    }

    if (state.enquiryDataSource === "error") {
        return `
            <div class="section-subtitle" role="alert">
                Supabase enquiries could not be loaded. No mock records are displayed.
                ${escapeHTML(state.enquiryLoadError)}
            </div>
        `;
    }

    if (state.enquiryDataSource === "scope_unavailable") {
        return `
            <div class="section-subtitle" role="status">
                ${escapeHTML(state.enquiryLoadError)}
            </div>
        `;
    }

    return "";

}


/* =========================================
   DOCUMENT REQUEST EVENTS
========================================= */

function setupAdminDocumentRequestEvents() {

    window.addEventListener(
        "lordbless:document-request-created",
        event => {

            const request =
                event?.detail;


            if (!request) {
                return;
            }

            if (request.databaseRequest) {
                state.adminDocumentsLoadedForUser = null;
                void loadAdminDocumentRecords().then(() => {
                    if (state.currentView === "documents") renderAdminDocuments();
                });
                return;
            }


            const requests =
                LORDBLESS_ADMIN_DOCUMENT_DATA.requests;


            const alreadyExists =
                requests.some(
                    item =>
                        item.id === request.id
                );


            if (!alreadyExists) {

                requests.unshift(
                    request
                );

            }


            if (
                state.currentView ===
                "documents"
            ) {

                renderAdminDocuments();

            }

        }
    );

}


/* =========================================
   NAVIGATION
========================================= */

function setMobileNavigationOpen(isOpen) {
    const sidebar = document.querySelector(".sidebar");
    const menuToggle = document.querySelector(".admin-menu-toggle");
    const sidebarBackdrop = document.querySelector(".admin-sidebar-backdrop");
    const isCompactNavigation = window.innerWidth <= 900;

    sidebar?.classList.toggle("is-open", isOpen);
    if (sidebar) sidebar.inert = isCompactNavigation && !isOpen;
    document.body.classList.toggle("admin-navigation-open", isOpen);
    if (menuToggle) {
        menuToggle.setAttribute("aria-expanded", String(isOpen));
        menuToggle.setAttribute("aria-label", isOpen ? "Close navigation" : "Open navigation");
    }
    if (sidebarBackdrop) {
        sidebarBackdrop.hidden = !isOpen;
        sidebarBackdrop.tabIndex = isOpen ? 0 : -1;
    }
}

function setupNavigation() {

    const sidebar = document.querySelector(".sidebar");
    const menuToggle = document.querySelector(".admin-menu-toggle");
    const sidebarBackdrop = document.querySelector(".admin-sidebar-backdrop");
    const isCompactNavigation = () => window.innerWidth <= 900;

    setMobileNavigationOpen(false);
    window.addEventListener("resize", () => {
        if (!isCompactNavigation()) setMobileNavigationOpen(false);
        else if (!sidebar?.classList.contains("is-open") && sidebar) sidebar.inert = true;
    });

    menuToggle?.addEventListener("click", () => {
        setMobileNavigationOpen(!sidebar?.classList.contains("is-open"));
    });
    sidebarBackdrop?.addEventListener("click", () => setMobileNavigationOpen(false));
    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && sidebar?.classList.contains("is-open")) {
            setMobileNavigationOpen(false);
            menuToggle?.focus();
        }
    });

    document
        .querySelectorAll(
            ".nav-item[data-view]"
        )
        .forEach(button => {

            button.addEventListener(
                "click",
                () => {

                    const view =
                        button.dataset.view;

                    setMobileNavigationOpen(false);

                    state.currentView =
                        view;

                    setActiveNavigation(
                        view
                    );

                    renderView(
                        view
                    );

                }
            );

        });

}

function setActiveNavigation(
    view
) {

    document
        .querySelectorAll(
            ".nav-item[data-view]"
        )
        .forEach(item => {

            item.classList.toggle(
                "active",
                item.dataset.view === view
            );

        });

    const financeToggle = document.querySelector('.nav-item[data-view="finance"]');
    if (financeToggle) financeToggle.setAttribute("aria-expanded", String(view === "finance"));

}


/* =========================================
   FINANCE WORKSPACE
========================================= */

function renderFinanceWorkspace() {

    const template =
        document.getElementById(
            "finance-template"
        );

    if (!template) {

        appContent.innerHTML = `
            <div class="empty-state">
                Finance workspace could not be loaded.
            </div>
        `;

        console.error(
            "LORDBLESS FINANCE: finance-template not found."
        );

        return;
    }


    appContent.innerHTML = "";

    appContent.appendChild(
        template.content.cloneNode(true)
    );


    setupFinanceNavigation();

    renderFinanceView(
        "overview"
    );

}


/* =========================================
   FINANCE INTERNAL NAVIGATION
========================================= */

function setupFinanceNavigation() {
    const financeNavigation = document.getElementById("finance-main-subnav");
    if (!financeNavigation || financeNavigation.dataset.bound === "true") return;
    financeNavigation.dataset.bound = "true";
    financeNavigation.addEventListener("click", event => {
        const item = event.target.closest("[data-finance-view]");
        const view = item?.dataset.financeView;
        if (!view) return;
        financeNavigation.querySelectorAll("[data-finance-view]").forEach(navItem => {
            navItem.classList.toggle("active", navItem === item);
            if (navItem === item) navItem.setAttribute("aria-current", "page");
            else navItem.removeAttribute("aria-current");
        });
        setMobileNavigationOpen(false);
        renderFinanceView(view);
    });

}


/* =========================================
   FINANCE SUB-VIEWS
========================================= */

/* =========================================
   FINANCE SUB-VIEWS
========================================= */

let LORDBLESS_FINANCE_ACTIVE_VIEW = "overview";
let LORDBLESS_ASSESSMENT_FINANCE_REQUESTS = [];
let LORDBLESS_ASSESSMENT_FINANCE_LOADED = false;
let LORDBLESS_ASSESSMENT_FINANCE_LOADED_AT = 0;
let LORDBLESS_ASSESSMENT_FINANCE_LOADING = false;
let LORDBLESS_ASSESSMENT_FINANCE_ERROR = "";
let LORDBLESS_CENTRAL_SERVICE_PAYMENTS_LOADED_AT = 0;
let LORDBLESS_CENTRAL_SERVICE_PAYMENTS_LOADING = false;
let LORDBLESS_CENTRAL_SERVICE_PAYMENTS_ERROR = "";
let LORDBLESS_CENTRAL_SERVICE_PAYMENTS_DATA = { requests: [], submissions: [], payments: [], receipts: [] };


async function loadAdminCentralServicePayments(force = false) {
    if (LORDBLESS_CENTRAL_SERVICE_PAYMENTS_LOADING) return;
    if (!force && Date.now() - LORDBLESS_CENTRAL_SERVICE_PAYMENTS_LOADED_AT < 15000) return;
    if (!window.LORDBLESS_CENTRAL_SERVICE_PAYMENTS) return;
    LORDBLESS_CENTRAL_SERVICE_PAYMENTS_LOADING = true;
    try {
        LORDBLESS_CENTRAL_SERVICE_PAYMENTS_DATA =
            await window.LORDBLESS_CENTRAL_SERVICE_PAYMENTS.loadAdmin(force);
        LORDBLESS_CENTRAL_SERVICE_PAYMENTS_ERROR = "";
        const bridge = window.LORDBLESS_PAYMENT_BRIDGE;
        bridge?.setRemotePaymentSnapshot?.({
            paymentRequests: LORDBLESS_CENTRAL_SERVICE_PAYMENTS_DATA.requests,
            paymentRecords: LORDBLESS_CENTRAL_SERVICE_PAYMENTS_DATA.payments,
            receipts: LORDBLESS_CENTRAL_SERVICE_PAYMENTS_DATA.receipts
        });
        const legacy = bridge?.load?.() || {};
        const keepLegacy = list => (Array.isArray(list) ? list : []).filter(item => !item?.databaseServicePayment);
        window.LORDBLESS_PAYMENT_REQUESTS = [
            ...keepLegacy(legacy.paymentRequests),
            ...LORDBLESS_CENTRAL_SERVICE_PAYMENTS_DATA.requests
        ];
        window.LORDBLESS_PAYMENTS = [
            ...keepLegacy(legacy.paymentRecords),
            ...LORDBLESS_CENTRAL_SERVICE_PAYMENTS_DATA.payments
        ];
        window.LORDBLESS_RECEIPTS = [
            ...keepLegacy(legacy.receipts),
            ...LORDBLESS_CENTRAL_SERVICE_PAYMENTS_DATA.receipts
        ];
    } catch (error) {
        LORDBLESS_CENTRAL_SERVICE_PAYMENTS_ERROR = error?.message || "Service payment records could not be loaded.";
    } finally {
        LORDBLESS_CENTRAL_SERVICE_PAYMENTS_LOADING = false;
        LORDBLESS_CENTRAL_SERVICE_PAYMENTS_LOADED_AT = Date.now();
        if (["overview", "payments", "verification", "receipts", "reports"].includes(LORDBLESS_FINANCE_ACTIVE_VIEW)) {
            renderFinanceView(LORDBLESS_FINANCE_ACTIVE_VIEW);
        }
    }
}


function getFinancePaymentRequests() {

    if (
        window.LORDBLESS_PAYMENT_BRIDGE &&
        typeof window.LORDBLESS_PAYMENT_BRIDGE.load === "function"
    ) {
        const data =
            window.LORDBLESS_PAYMENT_BRIDGE.load();

        const local = Array.isArray(data.paymentRequests) ? data.paymentRequests : [];
        return mergeAdminAssessmentRequests(local);
    }

    return Array.isArray(
        window.LORDBLESS_PAYMENT_REQUESTS
    )
        ? mergeAdminAssessmentRequests(window.LORDBLESS_PAYMENT_REQUESTS)
        : mergeAdminAssessmentRequests([]);

}


function mergeAdminAssessmentRequests(localRequests) {
    const assessmentRequests = Array.isArray(window.LORDBLESS_ASSESSMENT_FINANCE_HISTORY)
        ? window.LORDBLESS_ASSESSMENT_FINANCE_HISTORY
        : [];
    const databaseClients = new Set(assessmentRequests.flatMap(request => [
        request.clientId,
        request.clientCode,
        request.clientUuid
    ].filter(Boolean).map(String)));
    const databaseReferences = new Set(assessmentRequests.map(request => String(request.reference || "")).filter(Boolean));
    return [
        ...(Array.isArray(localRequests) ? localRequests : []).filter(request => {
            const assessmentLike = request?.purpose === "initial_assessment_consultation" ||
                request?.requestType === "initial_assessment_consultation" ||
                /initial assessment.*consultation/i.test(String(request?.description || "")) ||
                /initial assessment.*consultation/i.test(String(request?.requestType || ""));
            const clientKeys = [request?.clientId, request?.client_id, request?.clientUuid, request?.client_code]
                .filter(Boolean).map(String);
            return !(assessmentLike && (
                databaseReferences.has(String(request?.reference || request?.invoiceNumber || "")) ||
                clientKeys.some(clientKey => databaseClients.has(clientKey))
            ));
        }),
        ...assessmentRequests
    ];
}


function loadAdminAssessmentFinanceRequests() {
    if (LORDBLESS_ASSESSMENT_FINANCE_LOADING) return;
    if (
        LORDBLESS_ASSESSMENT_FINANCE_LOADED &&
        Date.now() - LORDBLESS_ASSESSMENT_FINANCE_LOADED_AT < 10000
    ) return;
    LORDBLESS_ASSESSMENT_FINANCE_LOADED = false;
    LORDBLESS_ASSESSMENT_FINANCE_LOADING = true;

    return lordblessSupabase
        .from("client_assessment_payments")
        .select("id, client_id, client_name, client_code, reference, amount, standard_amount, discount_amount, currency, purpose, status, verification_status, payment_instructions, client_payment_submitted_at, client_payment_date, client_payment_reference, verified_by, verified_by_name, verified_at, amount_received, payment_date, transaction_reference, receipt_number, receipt_issued_at, created_at")
        .order("created_at", { ascending: true })
        .then(({ data, error }) => {
            LORDBLESS_ASSESSMENT_FINANCE_ERROR = error?.message || "";
            LORDBLESS_ASSESSMENT_FINANCE_REQUESTS = (data || []).map(item => ({
                ...item,
                clientId: item.client_id,
                clientUuid: item.client_id,
                clientName: item.client_name,
                clientCode: item.client_code || "ID pending",
                description: "Initial Assessment & 30-Minute Consultation",
                transactionTitle: "Initial Assessment & 30-Minute Consultation",
                requestType: "initial_assessment_consultation",
                createdAt: item.created_at,
                paymentDate: item.payment_date,
                transactionReference: item.transaction_reference,
                standardAmount: Number(item.standard_amount ?? 1000),
                discountAmount: Number(item.discount_amount ?? 0),
                paymentInstructions: item.payment_instructions || "",
                verificationStatus: item.verification_status,
                verifiedByName: item.verified_by_name || "",
                receiptId: item.receipt_number || null,
                receiptNumber: item.receipt_number || null,
                verification: item.verification_status === "verified" ? {
                    status: "confirmed",
                    receivedAmount: Number(item.amount_received ?? item.amount),
                    amountReceived: Number(item.amount_received ?? item.amount),
                    currency: item.currency,
                    paymentDate: item.payment_date,
                    transactionReference: item.transaction_reference,
                    verifiedAt: item.verified_at,
                    verifiedBy: item.verified_by_name || item.verified_by
                } : null,
                databaseAssessment: true
            }));
            window.LORDBLESS_ASSESSMENT_FINANCE_HISTORY = LORDBLESS_ASSESSMENT_FINANCE_REQUESTS;
            window.LORDBLESS_ASSESSMENT_FINANCE_RECEIPTS = LORDBLESS_ASSESSMENT_FINANCE_REQUESTS
                .filter(item => item.receipt_number && item.verificationStatus === "verified")
                .map(item => ({
                    id: item.receipt_number,
                    receiptNumber: item.receipt_number,
                    paymentRequestId: item.id,
                    paymentId: item.id,
                    clientId: item.clientUuid,
                    clientCode: item.clientCode,
                    clientName: item.clientName,
                    paymentRequestReference: item.reference,
                    description: "Initial Assessment & 30-Minute Consultation",
                    amount: Number(item.amount_received ?? item.amount),
                    standardAmount: item.standardAmount,
                    discountAmount: item.discountAmount,
                    currency: item.currency,
                    paymentDate: item.payment_date,
                    paymentMethod: "Mobile Money",
                    paymentReference: item.transaction_reference,
                    issuedAt: item.receipt_issued_at,
                    verifiedAt: item.verified_at,
                    verifiedByName: item.verifiedByName,
                    status: "issued",
                    databaseAssessment: true
                }));
            LORDBLESS_ASSESSMENT_FINANCE_LOADED = true;
        })
        .catch(error => {
            LORDBLESS_ASSESSMENT_FINANCE_ERROR = error?.message || "Assessment payment requests could not be loaded.";
            LORDBLESS_ASSESSMENT_FINANCE_REQUESTS = [];
            window.LORDBLESS_ASSESSMENT_FINANCE_HISTORY = [];
            window.LORDBLESS_ASSESSMENT_FINANCE_RECEIPTS = [];
            LORDBLESS_ASSESSMENT_FINANCE_LOADED = true;
        })
        .finally(() => {
            LORDBLESS_ASSESSMENT_FINANCE_LOADING = false;
            LORDBLESS_ASSESSMENT_FINANCE_LOADED_AT = Date.now();
            if (["overview", "payments", "verification", "receipts", "reports"].includes(LORDBLESS_FINANCE_ACTIVE_VIEW)) {
                renderFinanceView(LORDBLESS_FINANCE_ACTIVE_VIEW);
            }
            if (state.currentView === "clients") renderAdminClients();
        });
}

window.addEventListener("lordbless:assessment-payment-request-created", () => {
    LORDBLESS_ASSESSMENT_FINANCE_LOADED = false;
    LORDBLESS_ASSESSMENT_FINANCE_LOADED_AT = 0;
    loadAdminAssessmentFinanceRequests();
});

window.addEventListener("lordbless:central-service-payment-updated", () => {
    LORDBLESS_CENTRAL_SERVICE_PAYMENTS_LOADED_AT = 0;
    void loadAdminCentralServicePayments(true);
});


/* =========================================
   NORMALISE RICH PAYMENT REQUEST
========================================= */

function normaliseFinancePaymentRequest(
    payload
) {

    const context =
        window.LORDBLESS_FINANCE_PAYMENT_CONTEXT || {};

    const items =
        Array.isArray(payload.items)
            ? payload.items
            : [];

    const itemNames =
        items
            .map(item => item.name)
            .filter(Boolean);

    const now =
        new Date().toISOString();

    const supportedCurrencies = ["GHS", "EUR", "USD"];
    const currency = [
        payload.currency,
        payload.currencyCode,
        payload.currency_code,
        payload.primaryCurrency,
        payload.primary_currency,
        payload.paymentCurrency,
        payload.payment_currency,
        payload.requestCurrency,
        payload.request_currency
    ]
        .map(value => String(value || "").trim().toUpperCase())
        .find(value => supportedCurrencies.includes(value)) || "EUR";

    const amount = Number(
        payload.total ?? payload.amount ?? payload.amountDue ?? payload.amount_due ?? 0
    );

    return {

        id:
            payload.id ||
            `PAY-${Date.now()}-${Math.random()
                .toString(36)
                .slice(2, 8)
                .toUpperCase()}`,

        reference:
            payload.reference ||
            payload.invoiceNumber ||
            `LBC-PAY-${Date.now()}`,

        invoiceNumber:
            payload.invoiceNumber || null,

        clientId:
            payload.clientId ||
            payload.client_id ||
            payload.client?.id ||
            context.clientId ||
            null,

        clientName:
            payload.clientName ||
            payload.client_name ||
            payload.client?.name ||
            payload.client?.fullName ||
            payload.client?.full_name ||
            [payload.client?.firstName, payload.client?.lastName].filter(Boolean).join(" ") ||
            context.clientName ||
            "Client",

        clientEmail:
            payload.clientEmail ||
            payload.client_email ||
            payload.client?.email ||
            payload.client?.emailAddress ||
            context.clientEmail ||
            "",

        clientCode:
            payload.clientCode ||
            payload.client_code ||
            payload.client?.clientCode ||
            payload.client?.client_code ||
            context.clientCode ||
            "",

        transactionId:
            payload.transactionId ||
            payload.enquiryReference ||
            context.transactionId ||
            null,

        transactionTitle:
            context.transactionTitle ||
            payload.enquiryReference ||
            "Journey",

        destination:
            context.destination ||
            "",

        service:
            context.service ||
            null,

        requestType:
            itemNames.join(", ") ||
            "Service Fee",

        description:
            payload.clientMessage ||
            itemNames.join(", ") ||
            "Payment Request",

        amount:
            Number.isFinite(amount) ? amount : 0,

        currency:
            currency,

        requestedDate:
            payload.createdAt ||
            now,

        dueDate:
            payload.dueDate ||
            null,

        paymentInstructions:
            payload.paymentInstructions ||
            "",

        internalNote:
            payload.adminNote ||
            "",

        delivery: {
            portal: true,
            email:
                payload.delivery?.email !== false,
            whatsapp:
                payload.delivery?.whatsapp !== false
        },

        status:
            "requested",

        verificationStatus:
            "not_verified",

        receiptId:
            null,

        createdAt:
            payload.createdAt ||
            now,

        updatedAt:
            now

    };

}


/* =========================================
   PAYMENT REQUEST CREATED
========================================= */

function bindFinancePaymentEvents() {

    if (
        window.__LORDBLESS_FINANCE_PAYMENT_EVENTS_BOUND
    ) {
        return;
    }

    window.__LORDBLESS_FINANCE_PAYMENT_EVENTS_BOUND =
        true;


    document.addEventListener(
        "lordbless:payment-request-created",
        function (event) {

            const payload =
                event.detail;

            if (!payload) {
                return;
            }


            const request =
                normaliseFinancePaymentRequest(
                    payload
                );


            window.LORDBLESS_FINANCE_PAYMENT_CONTEXT =
                null;


            if (
                window.LORDBLESS_PAYMENT_BRIDGE &&
                typeof window
                    .LORDBLESS_PAYMENT_BRIDGE
                    .savePaymentRequest ===
                    "function"
            ) {

                window.LORDBLESS_PAYMENT_BRIDGE
                    .savePaymentRequest(
                        request
                    );

            }


            if (
                LORDBLESS_FINANCE_ACTIVE_VIEW ===
                "verification"
            ) {

                renderFinanceView(
                    "verification"
                );

            }

        }
    );


    document.addEventListener(
        "lordbless:payment-verified",
        function () {

            if (
                LORDBLESS_FINANCE_ACTIVE_VIEW ===
                "verification"
            ) {

                renderFinanceView(
                    "verification"
                );

            }

        }
    );


    document.addEventListener(
        "lordbless:receipt-issued",
        function () {

            if (
                LORDBLESS_FINANCE_ACTIVE_VIEW ===
                "receipts"
            ) {

                renderFinanceView(
                    "receipts"
                );

            }

        }
    );

}


/* =========================================
   PAYMENT REQUEST SELECTOR
========================================= */

function openFinancePaymentRequest() {

    const clients =
        getAdminClients();

    const container =
        document.getElementById(
            "finance-content"
        );

    if (
        !container ||
        !clients.length
    ) {

        alert(
            "No clients are currently available."
        );

        return;

    }


    container.innerHTML = `

        <div class="finance-view">

            <div class="section-header">

                <div>

                    <p class="section-eyebrow">
                        FINANCE
                    </p>

                    <h2>
                        Request Payment
                    </h2>

                    <p class="section-description">
                        Select the client and journey for this payment request.
                    </p>

                </div>

            </div>


            <div class="finance-content-card">

                <div class="lbc-payment-form-grid">

                    <div class="lbc-payment-form-group">

                        <label for="finance-payment-client">
                            Client
                        </label>

                        <select
                            id="finance-payment-client"
                        >

                            <option value="">
                                Select client
                            </option>

                            ${clients.map(client => `
                                <option value="${escapeHTML(client.id)}">
                                    ${escapeHTML(
                                        client.name ||
                                        client.fullName ||
                                        client.id
                                    )}
                                </option>
                            `).join("")}

                        </select>

                    </div>


                    <div class="lbc-payment-form-group">

                        <label for="finance-payment-journey">
                            Journey
                        </label>

                        <select
                            id="finance-payment-journey"
                            disabled
                        >

                            <option value="">
                                Select journey
                            </option>

                        </select>

                    </div>

                </div>


                <div class="lbc-payment-actions">

                    <button
                        type="button"
                        class="button button-secondary"
                        id="finance-payment-cancel"
                    >
                        Cancel
                    </button>

                    <button
                        type="button"
                        class="button button-primary"
                        id="finance-payment-continue"
                        disabled
                    >
                        Continue
                    </button>

                </div>

            </div>

        </div>

    `;


    const clientSelect =
        document.getElementById(
            "finance-payment-client"
        );

    const journeySelect =
        document.getElementById(
            "finance-payment-journey"
        );

    const continueButton =
        document.getElementById(
            "finance-payment-continue"
        );

    const cancelButton =
        document.getElementById(
            "finance-payment-cancel"
        );


    clientSelect.addEventListener(
        "change",
        function () {

            const clientId =
                clientSelect.value;

            journeySelect.innerHTML = `
                <option value="">
                    Select journey
                </option>
            `;

            journeySelect.disabled =
                !clientId;

            continueButton.disabled =
                true;


            if (!clientId) {
                return;
            }


            const journeys =
                getAdminClientJourneys(
                    clientId
                );


            journeys.forEach(
                journey => {

                    const option =
                        document.createElement(
                            "option"
                        );

                    option.value =
                        journey.id;

                    option.textContent =
                        journey.title ||
                        journey.name ||
                        journey.id;

                    journeySelect.appendChild(
                        option
                    );

                }
            );

        }
    );


    journeySelect.addEventListener(
        "change",
        function () {

            continueButton.disabled =
                !journeySelect.value;

        }
    );


    cancelButton.addEventListener(
        "click",
        function () {

            renderFinanceView(
                "payments"
            );

        }
    );


    continueButton.addEventListener(
        "click",
        function () {

            const clientId =
                clientSelect.value;

            const journeyId =
                journeySelect.value;

            const client =
                clients.find(
                    item =>
                        item.id === clientId
                );

            const journey =
                getAdminClientJourneys(
                    clientId
                ).find(
                    item =>
                        item.id === journeyId
                );


            if (
                !client ||
                !journey
            ) {
                return;
            }


            window.LORDBLESS_FINANCE_PAYMENT_CONTEXT = {

                clientId:
                    client.id,

                clientName:
                    client.name ||
                    client.fullName ||
                    "",

                transactionId:
                    journey.id,

                transactionTitle:
                    journey.title ||
                    journey.name ||
                    "Journey",

                destination:
                    journey.destination ||
                    "",

                service:
                    journey.service ||
                    null

            };


            if (
                window.LORDBLESS_PAYMENT_REQUEST &&
                typeof window
                    .LORDBLESS_PAYMENT_REQUEST
                    .render ===
                    "function"
            ) {

                const enquiry = {

                    id:
                        journey.id,

                    enquiry_reference:
                        journey.id,

                    reference:
                        journey.id,

                    client:
                        client,

                    clientName:
                        client.name ||
                        client.fullName ||
                        "",

                    email:
                        client.email ||
                        "",

                    destination:
                        journey.destination ||
                        "",

                    service:
                        journey.service ||
                        null,

                    services:
                        journey.service
                            ? [journey.service]
                            : []

                };


               window.LORDBLESS_PAYMENT_REQUEST
    .render(
        container,
        client,
        journey,
        {
            currency: "EUR"
        }
    );

            } else {

                alert(
                    "Payment Request engine is not available."
                );

            }

        }
    );

}


/* =========================================
   FINANCE SUB-VIEWS
========================================= */

function renderFinanceView(
    view
) {

    LORDBLESS_FINANCE_ACTIVE_VIEW =
        view;

    document.querySelectorAll("#finance-main-subnav [data-finance-view]").forEach(item => {
        item.classList.toggle("active", item.dataset.financeView === view);
        if (item.dataset.financeView === view) item.setAttribute("aria-current", "page");
        else item.removeAttribute("aria-current");
    });


    const container =
        document.getElementById(
            "finance-content"
        );

    if (!container) {
        return;
    }

    if (["overview", "payments", "verification", "receipts", "reports"].includes(view)) {
        loadAdminAssessmentFinanceRequests();
        void loadAdminCentralServicePayments();
    }


    bindFinancePaymentEvents();


    switch (view) {


        /* =====================================
           OVERVIEW
        ===================================== */

        case "overview":

            if (window.LORDBLESS_FINANCIAL_MANAGEMENT?.render) {
                void window.LORDBLESS_FINANCIAL_MANAGEMENT.render(container, "overview");
            } else {

                container.innerHTML = `

                    <div class="empty-state">

                        <h3>
                            Finance Dashboard
                        </h3>

                        <p>
                            Finance Dashboard could not be loaded.
                        </p>

                    </div>

                `;

            }

            break;

        case "transactions":
        case "accounts":
            if (window.LORDBLESS_FINANCIAL_MANAGEMENT?.render) {
                void window.LORDBLESS_FINANCIAL_MANAGEMENT.render(container, view);
            } else {
                container.innerHTML = `<div class="empty-state"><h3>Finance ${view}</h3><p>The finance workspace could not be loaded.</p></div>`;
            }
            break;


        /* =====================================
           PAYMENTS
        ===================================== */


        case "payments": {

            container.innerHTML = `

                <div class="finance-view finance-payments-view">

                    <div class="finance-payments-actionbar">

                        <div class="finance-payment-subnav" aria-label="Payment operations">
                            <button type="button" class="button button-secondary" data-finance-payment-subview="verification">Awaiting verification</button>
                            <button type="button" class="button button-secondary" data-finance-payment-subview="catalogue">Payment Catalogue</button>
                        </div>

                        <button
                            type="button"
                            class="button button-primary"
                            id="finance-request-payment"
                        >
                            + Request Payment
                        </button>

                    </div>


                    <div
                        id="finance-payments-engine"
                        class="finance-payments-engine"
                    ></div>

                </div>

            `;


            const paymentsEngine =
                document.getElementById(
                    "finance-payments-engine"
                );


            if (
                window.LORDBLESS_ADMIN_PAYMENTS &&
                typeof window
                    .LORDBLESS_ADMIN_PAYMENTS
                    .render ===
                    "function"
            ) {

                window.LORDBLESS_ADMIN_PAYMENTS
                    .render(
                        paymentsEngine,
                        getAdminClients()
                    );

            } else {

                paymentsEngine.innerHTML = `

                    <div class="empty-state">

                        <h3>
                            Payments module could not be loaded.
                        </h3>

                    </div>

                `;

            }


            const requestButton =
                document.getElementById(
                    "finance-request-payment"
                );


            if (requestButton) {

                requestButton.addEventListener(
                    "click",
                    openFinancePaymentRequest
                );

            }

            container.querySelector("[data-finance-payment-subview='verification']")?.addEventListener("click", () => renderFinanceView("verification"));
            container.querySelector("[data-finance-payment-subview='catalogue']")?.addEventListener("click", () => {
                if (window.LORDBLESS_PAYMENT_CATALOGUE?.render) void window.LORDBLESS_PAYMENT_CATALOGUE.render(container);
                else container.innerHTML = `<p role="alert">The Payment Catalogue module could not be loaded.</p>`;
            });


            break;

        }

        case "sales":
            container.innerHTML = `<div class="finance-view"><div class="section-header"><div><span class="section-eyebrow">FUTURE SALES</span><h2>Sales</h2><p>Sales reporting will appear when approved product orders and payment integrations are enabled.</p></div></div><section class="finance-content-card"><h3>Sales foundation</h3><p>Gateway transaction and settlement foundations are prepared. Checkout, live Paystack processing, product delivery and sales figures are not active.</p></section></div>`;
            break;


       /* =====================================
           VERIFICATION
        ===================================== */

        case "verification": {

            loadAdminAssessmentFinanceRequests();
            const localRequests = getFinancePaymentRequests().filter(request => !request?.databaseServicePayment);
            const databaseClientIds = new Set(
                LORDBLESS_ASSESSMENT_FINANCE_REQUESTS.map(request => request.clientId)
            );
            const centralSubmissions = (LORDBLESS_CENTRAL_SERVICE_PAYMENTS_DATA.submissions || [])
                .filter(item => item.verificationStatus === "pending");
            const requestsWithPendingSubmission = new Set(
                centralSubmissions.map(item => item.paymentRequestId).filter(Boolean)
            );
            const centralOutstandingRequests = (LORDBLESS_CENTRAL_SERVICE_PAYMENTS_DATA.requests || [])
                .filter(request =>
                    !["paid", "cancelled", "canceled"].includes(String(request.status || "").toLowerCase()) &&
                    !requestsWithPendingSubmission.has(request.id)
                );
            const requests = [
                ...localRequests.filter(request =>
                    !(request?.purpose === "initial_assessment_consultation" && databaseClientIds.has(request.clientId))
                ),
                ...centralSubmissions,
                ...centralOutstandingRequests,
                ...LORDBLESS_ASSESSMENT_FINANCE_REQUESTS
            ].filter(
                        request =>
                            request &&
                            !["cancelled", "canceled", "paid"].includes(String(request.status || "").toLowerCase()) &&
                            String(request.verificationStatus || "").toLowerCase() !== "verified"
                    );


            container.innerHTML = `

                <div class="finance-view">

                    <div class="section-header">

                        <div>

                            <p class="section-eyebrow">
                                FINANCE VERIFICATION
                            </p>

                            <h2>
                                Payment Verification
                            </h2>

                            <p class="section-description">
                                Verify payments received before they are marked as paid.
                            </p>

                        </div>

                    </div>


                    ${LORDBLESS_ASSESSMENT_FINANCE_ERROR
                        ? `<p class="section-description" role="alert">Persistent assessment payments are unavailable: ${escapeHTML(LORDBLESS_ASSESSMENT_FINANCE_ERROR)}</p>`
                        : LORDBLESS_ASSESSMENT_FINANCE_LOADING
                            ? `<p class="section-description">Loading persistent assessment payment requests…</p>`
                            : ""}


                    ${
                        requests.length
                            ? `
                                <div class="finance-content-card">

                                    <div class="lbc-finance-client-table-wrap">

                                        <table class="lbc-finance-client-table">

                                            <thead>

                                                <tr>
                                                    <th>Reference</th>
                                                    <th>Client</th>
                                                    <th>Journey</th>
                                                    <th>Client ID</th>
                                                    <th>Standard fee</th>
                                                    <th>Discount</th>
                                                    <th>Amount due</th>
                                            <th>Payment / verification status</th>
                                                    <th>Action</th>
                                                </tr>

                                            </thead>

                                            <tbody>

                                                ${requests.map(
                                                    request => `

                                                        <tr>

                                                            <td>
                                                                ${escapeHTML(
                                                                    request.reference ||
                                                                    request.invoiceNumber ||
                                                                    request.id
                                                                )}
                                                            </td>

                                                            <td>
                                                                ${escapeHTML(
                                                                    request.clientName ||
                                                                    request.client?.name ||
                                                                    "Client"
                                                                )}
                                                            </td>

                                                            <td>
                                                                ${escapeHTML(
                                                                    request.purpose === "initial_assessment_consultation"
                                                                        ? "No journey assigned"
                                                                        : request.transactionTitle ||
                                                                            request.enquiryReference ||
                                                                            "Journey"
                                                                )}
                                                            </td>

                                                            <td>
                                                                ${escapeHTML(request.clientCode || "ID pending")}
                                                            </td>

                                                            <td>
                                                                ${escapeHTML(`${request.currency || "GHS"} ${Number(request.standardAmount ?? 1000).toFixed(2)}`)}
                                                            </td>

                                                            <td>
                                                                ${escapeHTML(`${request.currency || "GHS"} ${Number(request.discountAmount ?? 0).toFixed(2)}`)}
                                                            </td>

                                                            <td>
                                                                ${escapeHTML(
                                                                    `${request.currency || "EUR"} ${Number(
                                                                        request.amount ||
                                                                        request.total ||
                                                                        0
                                                                    ).toFixed(2)}`
                                                                )}
                                                            </td>

                                                            <td>
                                                                ${escapeHTML(`${request.status || "Requested"} / ${request.verificationStatus || "not_verified"}`)}
                                                            </td>

                                                            <td>

                                                                <button
                                                                    type="button"
                                                                    class="button button-primary"
                                                                    data-finance-verify="${escapeHTML(
                                                                        request.id
                                                                    )}"
                                                                >
                                                                    Verify
                                                                </button>

                                                            </td>

                                                        </tr>

                                                    `
                                                ).join("")}

                                            </tbody>

                                        </table>

                                    </div>

                                </div>
                            `
                            : `
                                <div class="empty-state">

                                    <h3>
                                        No payments awaiting verification
                                    </h3>

                                    <p>
                                        Verified payment requests will move to the payment history.
                                    </p>

                                </div>
                            `
                    }

                </div>

            `;


            container
                .querySelectorAll(
                    "[data-finance-verify]"
                )
                .forEach(
                    button => {

                        button.addEventListener(
                            "click",
                            function () {

                                const requestId =
                                    button.dataset
                                        .financeVerify;
                                const selectedRequest = requests.find(request => request.id === requestId);

                                if (
                                    window
                                        .LORDBLESS_PAYMENT_VERIFICATION &&
                                    typeof window
                                        .LORDBLESS_PAYMENT_VERIFICATION
                                        .render ===
                                        "function"
                                ) {

                                    window
                                        .LORDBLESS_PAYMENT_VERIFICATION
                                        .render(
                                            container,
                                            selectedRequest?.databaseAssessment || selectedRequest?.databaseServicePayment
                                                ? selectedRequest
                                                : requestId,
                                            {
                                                onClose:
                                                    function () {
                                                        LORDBLESS_ASSESSMENT_FINANCE_LOADED = false;
                                                        LORDBLESS_ASSESSMENT_FINANCE_LOADED_AT = 0;
                                                        LORDBLESS_ASSESSMENT_FINANCE_REQUESTS = [];
                                                        renderFinanceView(
                                                            "verification"
                                                        );
                                                    }
                                            }
                                        );

                                }

                            }
                        );

                    }
                );

            break;

        }


        /* =====================================
           RECEIPTS
        ===================================== */

        case "receipts": {

            loadAdminAssessmentFinanceRequests();

            const requests =
                getFinancePaymentRequests()
                    .filter(
                        request =>
                            request &&
                            request.verificationStatus ===
                                "verified" &&
                            !request.receiptId
                    );

            const assessmentReceipts = LORDBLESS_ASSESSMENT_FINANCE_REQUESTS
                .filter(request => request.receipt_number && request.verificationStatus === "verified");


            container.innerHTML = `

                <div class="finance-view">

                    <div class="section-header">

                        <div>

                            <p class="section-eyebrow">
                                FINANCE RECEIPTS
                            </p>

                            <h2>
                                Receipts
                            </h2>

                            <p class="section-description">
                                Issue official receipts for verified payments.
                            </p>

                        </div>

                    </div>


                    ${
                        requests.length
                            ? `
                                <div class="finance-content-card">

                                    <div class="lbc-finance-client-table-wrap">

                                        <table class="lbc-finance-client-table">

                                            <thead>

                                                <tr>
                                                    <th>Reference</th>
                                                    <th>Client</th>
                                                    <th>Amount</th>
                                                    <th>Verified</th>
                                                    <th>Action</th>
                                                </tr>

                                            </thead>

                                            <tbody>

                                                ${requests.map(
                                                    request => `

                                                        <tr>

                                                            <td>
                                                                ${escapeHTML(
                                                                    request.reference ||
                                                                    request.id
                                                                )}
                                                            </td>

                                                            <td>
                                                                ${escapeHTML(
                                                                    request.clientName ||
                                                                    "Client"
                                                                )}
                                                            </td>

                                                            <td>
                                                                ${escapeHTML(
                                                                    `${request.currency || "EUR"} ${Number(
                                                                        request.amount || 0
                                                                    ).toFixed(2)}`
                                                                )}
                                                            </td>

                                                            <td>
                                                                Verified
                                                            </td>

                                                            <td>

                                                                <button
                                                                    type="button"
                                                                    class="button button-primary"
                                                                    data-finance-receipt="${escapeHTML(
                                                                        request.id
                                                                    )}"
                                                                >
                                                                    Issue Receipt
                                                                </button>

                                                            </td>

                                                        </tr>

                                                    `
                                                ).join("")}

                                            </tbody>

                                        </table>

                                    </div>

                                </div>
                            `
                            : `
                                <div class="empty-state">

                                    <h3>
                                        No receipts awaiting issuance
                                    </h3>

                                    <p>
                                        Receipts become available after Finance verification.
                                    </p>

                                </div>
                            `
                    }

                    ${LORDBLESS_CENTRAL_SERVICE_PAYMENTS_DATA.receipts.length ? `
                        <section class="finance-content-card" aria-labelledby="central-service-receipts-heading">
                            <div class="section-header">
                                <div>
                                    <p class="section-eyebrow">CENTRAL SERVICE RECEIPTS</p>
                                    <h3 id="central-service-receipts-heading">Verified service payments</h3>
                                    <p class="section-description">Receipts are issued automatically when Finance verifies a payment.</p>
                                </div>
                            </div>
                            <div class="lbc-finance-client-table-wrap">
                                <table class="lbc-finance-client-table">
                                    <thead><tr><th>Receipt</th><th>Payment request</th><th>Client</th><th>Amount paid</th><th>Issued</th><th>Action</th></tr></thead>
                                    <tbody>${LORDBLESS_CENTRAL_SERVICE_PAYMENTS_DATA.receipts.map(receipt => `
                                        <tr>
                                            <td>${escapeHTML(receipt.receiptNumber)}</td>
                                            <td>${escapeHTML(receipt.paymentRequestReference)}</td>
                                            <td>${escapeHTML(receipt.clientName)}<br><small>${escapeHTML(receipt.clientCode || "ID pending")}</small></td>
                                            <td>${escapeHTML(receipt.currency)} ${Number(receipt.amount || 0).toFixed(2)}</td>
                                            <td>${escapeHTML(receipt.issuedAt || "")}</td>
                                            <td><button type="button" class="button button-secondary" data-central-receipt-view="${escapeHTML(receipt.id)}">View receipt</button></td>
                                        </tr>
                                    `).join("")}</tbody>
                                </table>
                            </div>
                        </section>
                    ` : ""}

                    ${assessmentReceipts.length ? `
                        <section class="finance-content-card" aria-labelledby="assessment-receipts-heading">
                            <div class="section-header">
                                <div>
                                    <p class="section-eyebrow">DATABASE-BACKED RECEIPTS</p>
                                    <h3 id="assessment-receipts-heading">Initial Assessment receipts</h3>
                                    <p class="section-description">Receipts are issued atomically after Finance verifies the payment.</p>
                                </div>
                            </div>
                            <div class="lbc-finance-client-table-wrap">
                                <table class="lbc-finance-client-table">
                                    <thead><tr><th>Receipt</th><th>Payment request</th><th>Client</th><th>Standard fee</th><th>Discount</th><th>Amount paid</th><th>Verified by</th><th>Action</th></tr></thead>
                                    <tbody>${assessmentReceipts.map(request => `
                                        <tr>
                                            <td>${escapeHTML(request.receipt_number)}</td>
                                            <td>${escapeHTML(request.reference)}</td>
                                            <td>${escapeHTML(request.clientName)}<br><small>${escapeHTML(request.clientCode || "ID pending")}</small></td>
                                            <td>GHS ${Number(request.standardAmount ?? 1000).toFixed(2)}</td>
                                            <td>GHS ${Number(request.discountAmount ?? 0).toFixed(2)}</td>
                                            <td>GHS ${Number(request.amount_received ?? request.amount).toFixed(2)}</td>
                                            <td>${escapeHTML(request.verifiedByName || "Finance")}</td>
                                            <td><button type="button" class="button button-secondary" data-assessment-receipt-view="${escapeHTML(request.id)}">View receipt</button></td>
                                        </tr>
                                    `).join("")}</tbody>
                                </table>
                            </div>
                        </section>
                    ` : ""}

                </div>

            `;


            container
                .querySelectorAll(
                    "[data-finance-receipt]"
                )
                .forEach(
                    button => {

                        button.addEventListener(
                            "click",
                            function () {

                                const requestId =
                                    button.dataset
                                        .financeReceipt;

                                if (
                                    window
                                        .LORDBLESS_RECEIPT_GENERATOR &&
                                    typeof window
                                        .LORDBLESS_RECEIPT_GENERATOR
                                        .render ===
                                        "function"
                                ) {

                                    window
                                        .LORDBLESS_RECEIPT_GENERATOR
                                        .render(
                                            container,
                                            requestId,
                                            {
                                                onIssued:
                                                    function () {
                                                        renderFinanceView(
                                                            "receipts"
                                                        );
                                                    },

                                                onClose:
                                                    function () {
                                                        renderFinanceView(
                                                            "receipts"
                                                        );
                                                    }
                                            }
                                        );

                                }

                            }
                        );

                    }
                );

            container.querySelectorAll("[data-assessment-receipt-view]").forEach(button => {
                button.addEventListener("click", () => {
                    const request = assessmentReceipts.find(item => item.id === button.dataset.assessmentReceiptView);
                    if (!request || !window.LORDBLESS_RECEIPT_GENERATOR?.preview) return;

                    const receipt = {
                        id: request.receipt_number,
                        receiptNumber: request.receipt_number,
                        status: "issued",
                        paymentRequestId: request.id,
                        paymentRequestReference: request.reference,
                        clientId: request.clientCode || "ID pending",
                        clientName: request.clientName,
                        transactionTitle: "Initial Assessment & 30-Minute Consultation",
                        description: "Initial Assessment & 30-Minute Consultation",
                        amount: Number(request.amount_received ?? request.amount),
                        standardAmount: request.standardAmount,
                        discountAmount: request.discountAmount,
                        currency: "GHS",
                        paymentDate: request.payment_date,
                        paymentMethod: "Mobile Money",
                        paymentReference: request.transaction_reference,
                        issuedAt: request.receipt_issued_at,
                        verifiedAt: request.verified_at,
                        verifiedByName: request.verifiedByName
                    };
                    const overlay = document.createElement("div");
                    overlay.className = "lbc-assessment-receipt-preview";
                    overlay.style.cssText = "position:fixed;inset:0;z-index:10000;background:rgba(10,20,35,.72);display:grid;place-items:center;padding:20px;";
                    overlay.innerHTML = `<div role="dialog" aria-modal="true" aria-label="Official payment receipt" style="background:#fff;max-width:900px;width:100%;max-height:92vh;overflow:auto;padding:24px;border-radius:12px"><button type="button" data-close-assessment-receipt style="float:right">Close</button><div data-assessment-receipt-content></div></div>`;
                    document.body.appendChild(overlay);
                    window.LORDBLESS_RECEIPT_GENERATOR.preview(
                        overlay.querySelector("[data-assessment-receipt-content]"),
                        receipt
                    );
                    overlay.querySelector("[data-close-assessment-receipt]").addEventListener("click", () => overlay.remove());
                    overlay.addEventListener("click", event => {
                        if (event.target === overlay) overlay.remove();
                    });
                });
            });

            container.querySelectorAll("[data-central-receipt-view]").forEach(button => {
                button.addEventListener("click", () => {
                    const receipt = LORDBLESS_CENTRAL_SERVICE_PAYMENTS_DATA.receipts
                        .find(item => item.id === button.dataset.centralReceiptView);
                    if (!receipt || !window.LORDBLESS_RECEIPT_GENERATOR?.preview) return;

                    const overlay = document.createElement("div");
                    overlay.className = "lbc-central-receipt-preview";
                    overlay.style.cssText = "position:fixed;inset:0;z-index:10000;background:rgba(10,20,35,.72);display:grid;place-items:center;padding:20px;";
                    overlay.innerHTML = `<div role="dialog" aria-modal="true" aria-label="Official payment receipt" style="background:#fff;max-width:900px;width:100%;max-height:92vh;overflow:auto;padding:24px;border-radius:12px"><button type="button" data-close-central-receipt style="float:right">Close</button><div data-central-receipt-content></div></div>`;
                    document.body.appendChild(overlay);
                    window.LORDBLESS_RECEIPT_GENERATOR.preview(
                        overlay.querySelector("[data-central-receipt-content]"),
                        receipt
                    );
                    overlay.querySelector("[data-close-central-receipt]").addEventListener("click", () => overlay.remove());
                    overlay.addEventListener("click", event => {
                        if (event.target === overlay) overlay.remove();
                    });
                });
            });

            break;

        }


        /* =====================================
           REPORTS
        ===================================== */

        case "reports":

            if (window.LORDBLESS_FINANCIAL_MANAGEMENT?.render) {
                void window.LORDBLESS_FINANCIAL_MANAGEMENT.render(container, "reports");
            } else {
                container.innerHTML = `<div class="empty-state"><h3>Financial Management</h3><p>The financial reports workspace could not be loaded.</p></div>`;
            }

            break;


        default:

            renderFinanceView(
                "overview"
            );

    }

    if (
        LORDBLESS_ASSESSMENT_FINANCE_ERROR &&
        ["overview", "payments", "receipts", "reports"].includes(view)
    ) {
        container.insertAdjacentHTML(
            "afterbegin",
            `<p class="section-description" role="alert">Persistent initial assessment payments could not be loaded: ${escapeHTML(LORDBLESS_ASSESSMENT_FINANCE_ERROR)}</p>`
        );
    }
    if (LORDBLESS_CENTRAL_SERVICE_PAYMENTS_ERROR && ["overview", "payments", "verification", "receipts", "reports"].includes(view)) {
        container.insertAdjacentHTML(
            "afterbegin",
            `<p class="section-description" role="alert">Central service payment records could not be loaded: ${escapeHTML(LORDBLESS_CENTRAL_SERVICE_PAYMENTS_ERROR)}</p>`
        );
    }

}

/* =========================================
   VIEW ROUTER
========================================= */

function renderView(
    view
) {

    if (
        !state.authReady ||
        !state.authUser ||
        !state.adminIdentity
    ) {
        showAdminAuthGate(
            state.authError
        );
        return;
    }

    state.currentView =
        view;
    document.body.dataset.adminView = view;

    const requiredPermission =
        ADMIN_VIEW_PERMISSIONS[view];

    if (
        requiredPermission &&
        !hasAdminViewPermission(getCurrentUser(), view)
    ) {
        view = getFirstPermittedAdminView(
            getCurrentUser(),
            ""
        );

        if (!view) {
            state.currentView = "";
            if (appContent) {
                appContent.innerHTML = `
                    <section class="section">
                        <div class="section-header">
                            <div>
                                <h2>No Admin modules assigned</h2>
                                <p class="section-subtitle">Contact an Overall Admin to request the permissions required for your work.</p>
                            </div>
                        </div>
                    </section>
                `;
            }
            return;
        }

        state.currentView = view;
    }


    const titles = {

        dashboard:
            "Dashboard",

        enquiries:
            "Enquiries",

        clients:
            "Clients",

        followups:
            "Follow-ups",

                documents:
            "Documents",

        autos:
            "LORDBLESS AUTOS Catalogue",

        finance:
            "Finance",

        digitalProducts:
            "Digital Products & Resources",

        payments:
            "Payments",

        assessments:
            "Assessments",

        stories:
            "Stories",

        team:
            "Team & Access",

        settings:
            "Settings"

    };


    pageTitle.textContent =
        titles[view] ||
        "Dashboard";


    setActiveNavigation(
        view
    );


    switch (view) {

        case "dashboard":

            renderDashboard();

            break;


        case "enquiries":

            renderEnquiries();

            break;


        case "clients":

            renderAdminClients();
            void Promise.all([
                loadAdminPortalClients(),
                loadAdminJourneys()
            ]).then(() => {
                if (state.currentView === "clients") renderAdminClients();
            });

            break;


        case "followups":

            void renderFollowupsWorkspace();

            break;


        
        case "documents":

            renderAdminDocuments();

            break;

        case "autos":

            if (window.LORDBLESS_AUTOS_ADMIN?.render) {
                void window.LORDBLESS_AUTOS_ADMIN.render(appContent);
            } else {
                renderPlaceholder("LORDBLESS AUTOS Catalogue", "The catalogue manager could not be loaded.");
            }

            break;

        case "digitalProducts":
            if (window.LORDBLESS_DIGITAL_PRODUCTS_ADMIN?.render) {
                void window.LORDBLESS_DIGITAL_PRODUCTS_ADMIN.render(appContent);
            } else {
                renderPlaceholder("Digital Products & Resources", "The product management module could not be loaded.");
            }
            break;

        case "finance":

            renderFinanceWorkspace();

            break;


        case "assessments":

            if (window.LORDBLESS_ASSESSMENTS?.render) {
                const clientId = state.assessmentClientFilter;
                state.assessmentClientFilter = "";
                void window.LORDBLESS_ASSESSMENTS.render(appContent, clientId ? { clientId } : {});
            } else {
                renderPlaceholder(
                    "Assessments",
                    "The assessment decision workspace could not be loaded."
                );
            }

            break;


        case "stories":

            renderPlaceholder(
                "Stories",
                "LORDBLESS Stories management will appear here."
            );

            break;


        case "team":
            if (window.LORDBLESS_TEAM_ACCESS?.render) {
                void window.LORDBLESS_TEAM_ACCESS.render(appContent);
            } else {
                renderPlaceholder("Team & Access", "The team administration component could not be loaded.");
            }

            break;


        case "settings":

            if (window.LORDBLESS_ADMIN_SETTINGS?.render) {
                void window.LORDBLESS_ADMIN_SETTINGS.render(appContent);
            } else {
                renderPlaceholder("Settings", "The Settings module could not be loaded.");
            }

            break;


        default:

            renderDashboard();

    }

}

/* =========================================================
   LORDBLESS ADMIN — CLIENTS WORKSPACE
   MOCK / FRONTEND STAGE

   PRINCIPLE:
   One client collection. Other modules read from it.
   Do not create duplicate client datasets.
========================================================= */


const LORDBLESS_ADMIN_CLIENT_STATE = {

    search: "",

    statusFilter: "all"

};


/* =========================================================
   CLIENT DATA HELPERS
========================================================= */

function getAdminClients() {

    if (
        typeof LORDBLESS_ADMIN_DOCUMENT_DATA === "undefined"
    ) {
        return [];
    }


    const isLocalDevelopment =
        window.location.protocol === "file:" ||
        ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname);

    const fixtureClients =
        isLocalDevelopment &&
        Array.isArray(
            LORDBLESS_ADMIN_DOCUMENT_DATA.clients
        )
            ? LORDBLESS_ADMIN_DOCUMENT_DATA.clients
            : [];

    const enquiryClients = state.enquiries
        .map(enquiry => enquiry.client)
        .filter(client => client?.id)
        .map(client => ({
            ...client,
            clientCode: client.clientCode || client.client_code || "",
            name: client.name || client.fullName || "Client",
            fullName: client.fullName || client.name || "Client"
        }));

    const clients = [
        ...fixtureClients,
        ...(state.portalClients || []),
        ...enquiryClients.filter(client =>
            !fixtureClients.some(fixture => fixture.id === client.id) &&
            !(state.portalClients || []).some(profile => profile.id === client.id)
        )
    ];

    return clients.filter(
        client =>
            canCurrentAdminAccessClient(
                client.id
            )
    );

}


async function loadAdminPortalClients() {
    const user = state.adminIdentity;
    if (!user?.isOverallAdmin || state.portalClientsLoadedForUser === user.id) return;

    state.portalClientsLoadedForUser = user.id;
    state.portalClientLoadError = "";

    try {
        const { data: accounts, error: accountError } = await lordblessSupabase
            .from("client_accounts")
            .select("client_id, access_status, activated_at");
        if (accountError) throw accountError;

        const accountRows = Array.isArray(accounts) ? accounts : [];
        const clientIds = [...new Set(accountRows.map(account => account.client_id).filter(Boolean))];
        if (!clientIds.length) {
            state.portalClients = [];
            state.portalClientAccounts = accountRows;
            return;
        }

        let clientResult = await lordblessSupabase
            .from("clients")
            .select("id, client_code, full_name, email, whatsapp, current_country, nationality")
            .in("id", clientIds);

        if (
            clientResult.error &&
            /client_code/i.test(clientResult.error.message || "") &&
            /(column|schema cache|does not exist|could not find)/i.test(clientResult.error.message || "")
        ) {
            clientResult = await lordblessSupabase
                .from("clients")
                .select("id, full_name, email, whatsapp, current_country, nationality")
                .in("id", clientIds);
        }

        if (clientResult.error) throw clientResult.error;

        const accountsByClient = new Map(accountRows.map(account => [account.client_id, account]));
        state.portalClients = (clientResult.data || []).map(client => {
            const account = accountsByClient.get(client.id);
            const name = client.full_name || "Client";
            return {
                ...client,
                name,
                fullName: name,
                clientCode: client.client_code || "",
                currentCountry: client.current_country || "",
                accessStatus: account?.access_status || "",
                activatedAt: account?.activated_at || ""
            };
        });
        state.portalClientAccounts = accountRows;
        await loadAdminDocumentRecords();
    } catch (error) {
        state.portalClientLoadError = error?.message || String(error);
        state.portalClientsLoadedForUser = null;
        console.error("LORDBLESS ADMIN CLIENT DIRECTORY ERROR:", error);
    }
}


function getAdminClientDisplayId(client) {
    const permanentId = client?.clientCode || client?.client_code;
    if (permanentId) return permanentId;

    const internalId = String(client?.id || "").trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
        .test(internalId);

    return isUuid ? "ID pending" : internalId || "ID pending";
}


/* =========================================================
   DESK ACCESS BOUNDARY

   This UI filter preserves prototype journey fixtures.
   Persistent journey rows are scoped by Supabase RLS using
   client access or their optional internal staff/desk assignment.
========================================================= */

function getCurrentAdminDesk() {

    const user =
        getCurrentUser();

    return user
        ? user.desk || null
        : null;

}


function currentAdminHasAllDeskAccess() {

    const user =
        getCurrentUser();

    if (!user) {
        return false;
    }

    if (user.isOverallAdmin === true) {
        return true;
    }

    const role =
        String(user.role || "")
            .toLowerCase();

    const desk =
        String(user.desk || "")
            .toLowerCase();

    return (
        desk === "all" ||
        desk === "all_desks" ||
        desk === "all-desks" ||
        role === "super_admin" ||
        role === "super admin"
    );

}


function getJourneyDeskId(
    journey
) {

    if (!journey) {
        return "unassigned";
    }

    /* Future journey records should carry desk directly. */

    if (journey.desk) {
        return journey.desk;
    }

    if (journey.deskId) {
        return journey.deskId;
    }

    const destination =
        String(journey.destination || "")
            .trim()
            .toLowerCase();

    if (
        destination === "canada" ||
        destination === "usa" ||
        destination === "us" ||
        destination === "united states" ||
        destination === "united states of america"
    ) {
        return "canada";
    }

    if (destination === "china") {
        return "china";
    }

    const europeDestinations = [
        "germany",
        "france",
        "united kingdom",
        "uk",
        "ireland",
        "netherlands",
        "belgium",
        "austria",
        "switzerland",
        "italy",
        "spain",
        "portugal",
        "poland",
        "sweden",
        "norway",
        "denmark",
        "finland",
        "europe"
    ];

    if (
        europeDestinations.includes(
            destination
        )
    ) {
        return "germany_europe";
    }

    return "unassigned";

}


function canCurrentAdminAccessJourney(
    journey
) {

    if (!journey) {
        return false;
    }

    if (currentAdminHasAllDeskAccess()) {
        return true;
    }

    if (journey.isSupabase === true) {
        // These rows have already been scoped by the database RLS policy.
        return true;
    }

    const user = getCurrentUser();
    if (journey.internalAssigneeId === user?.id) {
        return true;
    }

    const allowedDesks = Array.isArray(user?.deskIds)
        ? user.deskIds
        : [getCurrentAdminDesk()].filter(Boolean);

    return allowedDesks.includes(
        getJourneyDeskId(journey)
    );

}


function mapSupabaseJourney(record) {

    const assignedDesk =
        state.adminIdentity?.desks?.find(
            desk => desk.id === record.desk_id
        );

    return {
        id: record.id,
        clientId: record.client_id,
        enquiryId: record.enquiry_id || null,
        journeyType: record.journey_type || "",
        title: record.title || "",
        destination: record.destination || "",
        service: record.service || "",
        pathwayCode: record.pathway_code || "",
        stage: window.LORDBLESS_JOURNEY_STATE.normalizeStage(record.stage),
        operationalStatus: window.LORDBLESS_JOURNEY_STATE.normalizeOperationalStatus(record.operational_status),
        internalAssigneeId: record.internal_assignee_id || null,
        deskId: record.desk_id || null,
        desk: assignedDesk?.code || "",
        deskName: assignedDesk?.name || assignedDesk?.code || "",
        createdAt: record.created_at || "",
        updatedAt: record.updated_at || "",
        isSupabase: true
    };

}


async function loadAdminJourneys(clientId = null) {

    if (
        !state.adminIdentity ||
        !(hasPermission(state.adminIdentity, "journeys.read") || hasPermission(state.adminIdentity, "autos.manage"))
    ) {
        return [];
    }

    const requestUserId = state.adminIdentity.id;

    let query = lordblessSupabase
        .from("client_journeys_internal_access")
        .select("*")
        .order("created_at", { ascending: true });

    if (clientId) {
        query = query.eq("client_id", clientId);
    }

    let result;
    try {
        result = await query;
    } catch (error) {
        if (state.adminIdentity?.id !== requestUserId) return [];
        state.journeyLoadError = error?.message || String(error);
        console.error("LORDBLESS ADMIN JOURNEYS SUPABASE ERROR:", error);
        return [];
    }

    const { data, error } = result;
    if (state.adminIdentity?.id !== requestUserId) return [];

    if (error) {
        state.journeyLoadError = error.message || String(error);
        console.error("LORDBLESS ADMIN JOURNEYS SUPABASE ERROR:", error);
        return [];
    }

    state.journeyLoadError = "";
    let mapped = (data || []).map(mapSupabaseJourney);
    if (state.adminIdentity?.id !== requestUserId) return [];

    state.journeyPathwayLoadError = "";
    if (mapped.length) {
        try {
            const pathwayResult = await lordblessSupabase
                .from("client_journeys")
                .select("id,pathway_code")
                .in("id", mapped.map(item => item.id));
            if (state.adminIdentity?.id !== requestUserId) return [];
            if (pathwayResult.error) throw pathwayResult.error;
            const pathwayByJourneyId = new Map((pathwayResult.data || []).map(item => [item.id, item.pathway_code || ""]));
            mapped = mapped.map(item => ({ ...item, pathwayCode: pathwayByJourneyId.get(item.id) || item.pathwayCode || "" }));
        } catch (error) {
            state.journeyPathwayLoadError = error?.message || "Pathway values could not be loaded.";
        }
    }

    if (clientId) {
        state.journeys = [
            ...state.journeys.filter(item => item.clientId !== clientId),
            ...mapped
        ];
    } else {
        state.journeys = mapped;
    }

    return mapped;

}


async function loadAdminJourneyAssignees() {

    if (
        !state.adminIdentity ||
        !(hasPermission(state.adminIdentity, "journeys.write") || hasPermission(state.adminIdentity, "autos.manage"))
    ) {
        return [];
    }

    const requestUserId = state.adminIdentity.id;

    let result;
    try {
        result = await lordblessSupabase
            .from("staff_profiles")
            .select("user_id, display_name")
            .eq("active", true)
            .order("display_name", { ascending: true });
    } catch (error) {
        if (state.adminIdentity?.id !== requestUserId) return [];
        console.error("LORDBLESS JOURNEY ASSIGNEES SUPABASE ERROR:", error);
        return state.journeyAssignees;
    }

    const { data, error } = result;
    if (state.adminIdentity?.id !== requestUserId) return [];

    if (error) {
        console.error("LORDBLESS JOURNEY ASSIGNEES SUPABASE ERROR:", error);
        return state.journeyAssignees;
    }

    state.journeyAssignees = data || [];
    return state.journeyAssignees;

}


function getAdminClientJourneys(
    clientId
) {

    const mockJourneys = typeof LORDBLESS_DOCUMENT_JOURNEYS !== "undefined" &&
        Array.isArray(LORDBLESS_DOCUMENT_JOURNEYS)
            ? LORDBLESS_DOCUMENT_JOURNEYS
            : [];

    const journeys = [
        ...state.journeys,
        ...mockJourneys
    ].filter((journey, index, collection) =>
        collection.findIndex(item => item.id === journey.id) === index
    );

    return journeys
        .filter(
            journey =>
                journey.clientId === clientId
        )
        .filter(
            canCurrentAdminAccessJourney
        );

}


function canCurrentAdminAccessClient(
    clientId
) {

    if (currentAdminHasAllDeskAccess()) {
        return true;
    }

    return getAdminClientJourneys(clientId).length > 0 ||
        (hasPermission(getCurrentUser(), "autos.manage") && state.enquiries.some(enquiry =>
            getEnquiryClientId(enquiry) === clientId && isAutosEnquiryRecord(enquiry)
        ));

}


function getAdminClientJourney(
    clientId
) {

    return (
        getAdminClientJourneys(clientId)[0]
        || null
    );

}


function getAdminClientDocuments(
    clientId
) {

    if (
        typeof LORDBLESS_ADMIN_DOCUMENT_DATA === "undefined"
    ) {
        return [];
    }

    const visibleJourneys =
        getAdminClientJourneys(clientId);

    const visibleJourneyIds =
        new Set(
            visibleJourneys.map(
                journey => journey.id
            )
        );

    const records = getCurrentAdminDocumentRecords();
    return records
        .filter(
            document =>
                document.clientId === clientId
        )
        .filter(
            document => {

                if (currentAdminHasAllDeskAccess()) {
                    return true;
                }

                if (document.transactionId) {
                    return visibleJourneyIds.has(
                        document.transactionId
                    );
                }

                /* Client-level documents are reusable account assets. */
                return canCurrentAdminAccessClient(
                    clientId
                );

            }
        );

}


function isAdminDocumentLocalDevelopment() {
    return window.location.protocol === "file:" ||
        ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname);
}


function getCurrentAdminDocumentRecords() {
    return isAdminDocumentLocalDevelopment()
        ? LORDBLESS_ADMIN_DOCUMENT_DATA.documents
        : Array.isArray(state.adminDocuments) ? state.adminDocuments : [];
}


function getCurrentAdminDocumentRequests() {
    return isAdminDocumentLocalDevelopment()
        ? LORDBLESS_ADMIN_DOCUMENT_DATA.requests
        : Array.isArray(state.adminDocumentRequests) ? state.adminDocumentRequests : [];
}


async function loadAdminDocumentRecords(force = false) {
    if (isAdminDocumentLocalDevelopment()) {
        initialiseAdminDocumentData();
        return;
    }
    const user = state.adminIdentity;
    if (!user?.id || (!force && state.adminDocumentsLoadedForUser === user.id)) return;
    state.adminDocumentsLoadedForUser = user.id;
    state.adminDocuments = [];
    state.adminDocumentRequests = [];
    state.adminDocumentLoadError = "";
    if (!hasPermission(getCurrentUser(), "documents.read") && !hasPermission(getCurrentUser(), "autos.manage")) {
        state.adminDocumentLoadError = "Document read permission is required to view client documents.";
        return;
    }

    const [documentsResult, requestsResult] = await Promise.all([
        lordblessSupabase.from("client_documents").select("*"),
        lordblessSupabase.from("document_requests").select("*")
    ]);
    let clients = getAdminClients();
    const clientById = new Map(clients.map(client => [String(client.id), client]));
    const relatedClientIds = [...new Set([...(documentsResult.data || []), ...(requestsResult.data || [])]
        .map(row => String(row.client_id || "")).filter(id => id && !clientById.has(id)))];
    if (relatedClientIds.length) {
        const { data: relatedClients, error: relatedClientsError } = await lordblessSupabase
            .from("clients")
            .select("id, client_code, full_name")
            .in("id", relatedClientIds);
        if (!relatedClientsError && Array.isArray(relatedClients)) {
            clients = [...clients, ...relatedClients.map(client => ({
                ...client,
                name: client.full_name || "Client",
                fullName: client.full_name || "Client",
                clientCode: client.client_code || ""
            }))];
            relatedClients.forEach(client => clientById.set(String(client.id), client));
        }
    }
    if (documentsResult.error) {
        state.adminDocumentLoadError = documentsResult.error.message || "Client documents could not be loaded.";
    } else {
        state.adminDocuments = (documentsResult.data || []).map(row => {
            const client = clients.find(item => item.id === row.client_id);
            return {
                ...row,
                id: row.id,
                clientId: row.client_id,
                clientName: client?.name || row.client_name || "Client",
                clientCode: client?.clientCode || client?.client_code || row.client_code || "Not assigned",
                type: row.document_type || row.type || "other",
                name: row.document_name || row.name || row.title || row.document_type || "Document",
                filename: row.file_name || row.original_filename || row.filename || "",
                status: row.status || row.review_status || "uploaded",
                issueDate: row.issue_date || row.issued_at || null,
                expiryDate: row.expiry_date || row.expires_at || null,
                transactionId: row.journey_id || row.client_journey_id || null,
                uploadedAt: row.uploaded_at || row.created_at || null,
                databaseDocument: true
            };
        });
    }
    if (requestsResult.error) {
        state.adminDocumentLoadError = [state.adminDocumentLoadError, requestsResult.error.message || "Document requests could not be loaded."]
            .filter(Boolean).join(" ");
    } else {
        state.adminDocumentRequests = (requestsResult.data || []).map(row => {
            const client = clients.find(item => item.id === row.client_id);
            const journey = getAdminClientJourneys(row.client_id).find(item => item.id === (row.journey_id || row.client_journey_id));
            const requestedName = row.document_name || row.document_type || row.title || "Document";
            return {
                ...row,
                id: row.id,
                clientId: row.client_id,
                clientName: client?.name || "Client",
                clientCode: client?.clientCode || client?.client_code || row.client_code || "Not assigned",
                transactionId: row.journey_id || row.client_journey_id || null,
                transactionTitle: journey?.title || "",
                documentNames: Array.isArray(row.document_names) ? row.document_names : [requestedName],
                status: row.status || "requested",
                deadline: row.due_date || row.deadline || "",
                message: row.message || row.notes || "",
                databaseRequest: true
            };
        });
    }
}


function getAdminClientStatus(
    clientId
) {

    const journey =
        getAdminClientJourney(
            clientId
        );


    const account = state.portalClientAccounts.find(item => item.client_id === clientId);
    const journeyStatusLabel = journey
        ? `${window.LORDBLESS_JOURNEY_STATE.stageLabelForJourney(journey.stage, journey)} · ${window.LORDBLESS_JOURNEY_STATE.operationalStatusLabel(journey.operationalStatus)}`
        : "";

    if (account?.access_status === "active") {
        return {
            value: "active",
            label: journey
                ? `Portal Active · Journey ${journeyStatusLabel}`
                : "Portal Active · No Journey Assigned"
        };
    }

    if (account?.access_status === "activation_required") {
        return { value: "limited", label: "Limited Portal Access" };
    }

    if (account?.access_status === "invited") {
        return { value: "invited", label: "Invitation Pending" };
    }

    if (journey) {
        return {
            value: "journey",
            label: `Journey ${journeyStatusLabel} · Portal Not Active`
        };
    }

    return { value: "inactive", label: "Prospective Enquiry" };

}


/* =========================================================
   CLIENT FILTERING
========================================================= */

function getFilteredAdminClients() {

    const clients =
        getAdminClients();

    const search =
        LORDBLESS_ADMIN_CLIENT_STATE.search
            .trim()
            .toLowerCase();

    const statusFilter =
        LORDBLESS_ADMIN_CLIENT_STATE.statusFilter;


    return clients.filter(
        client => {

            const journey =
                getAdminClientJourney(
                    client.id
                );

            const status =
                getAdminClientStatus(
                    client.id
                );


            const searchableText = [

                client.id,
                client.clientCode,
                client.name,
                client.fullName,
                client.email,
                status.label,

                journey
                    ? journey.id
                    : "",

                journey
                    ? journey.title
                    : "",

                journey
                    ? journey.destination
                    : "",

                journey
                    ? journey.service
                    : ""

            ]
                .join(" ")
                .toLowerCase();


            const matchesSearch =
                !search ||
                searchableText.includes(
                    search
                );


            const matchesStatus =
                statusFilter === "all" ||
                (statusFilter === "invited_or_limited" && ["invited", "limited"].includes(status.value)) ||
                status.value === statusFilter;


            return (
                matchesSearch &&
                matchesStatus
            );

        }
    );

}


/* =========================================================
   CLIENTS PAGE
========================================================= */

function renderAdminClients() {

    if (hasPermission(getCurrentUser(), "finance.read") && !LORDBLESS_ASSESSMENT_FINANCE_LOADED && !LORDBLESS_ASSESSMENT_FINANCE_LOADING) {
        void loadAdminAssessmentFinanceRequests();
    }

    if (!isAdminDocumentLocalDevelopment() && state.adminIdentity?.id && state.adminDocumentsLoadedForUser !== state.adminIdentity.id) {
        void loadAdminDocumentRecords().then(() => {
            if (state.currentView === "clients") renderAdminClients();
        });
    }

    const clients =
        getFilteredAdminClients();

    const allClients =
        getAdminClients();


    appContent.innerHTML = `

        <section class="admin-section lbc-clients-page">

            <div class="section-header">

                <div>

                    <p class="section-eyebrow">
                        CLIENT MANAGEMENT
                    </p>

                    <h2>
                        Clients
                    </h2>

                    <p class="section-description">
                        View client accounts, active onboarding and linked enquiry records.
                    </p>

                </div>

                <div class="lbc-clients-count">
                    ${clients.length} of ${allClients.length} visible records
                </div>

            </div>


            <div class="lbc-client-toolbar">

                <div class="lbc-client-search">

                    <input
                        type="search"
                        id="admin-client-search"
                        placeholder="Search clients..."
                        value="${escapeHTML(
                            LORDBLESS_ADMIN_CLIENT_STATE.search
                        )}"
                        autocomplete="off"
                        aria-label="Search clients"
                    >

                </div>


                <div class="lbc-client-filter">

                    <select
                        id="admin-client-status-filter"
                        aria-label="Filter clients by status"
                    >

                        <option
                            value="all"
                            ${
                                LORDBLESS_ADMIN_CLIENT_STATE.statusFilter === "all"
                                    ? "selected"
                                    : ""
                            }
                        >
                            All clients
                        </option>

                        <option
                            value="active"
                            ${
                                LORDBLESS_ADMIN_CLIENT_STATE.statusFilter === "active"
                                    ? "selected"
                                    : ""
                            }
                        >
                            Portal active
                        </option>

                        <option
                            value="journey"
                            ${LORDBLESS_ADMIN_CLIENT_STATE.statusFilter === "journey" ? "selected" : ""}
                        >
                            Journey assigned, portal not active
                        </option>

                        <option
                            value="invited_or_limited"
                            ${LORDBLESS_ADMIN_CLIENT_STATE.statusFilter === "invited_or_limited" ? "selected" : ""}
                        >
                            Invited or limited access
                        </option>

                        <option
                            value="inactive"
                            ${
                                LORDBLESS_ADMIN_CLIENT_STATE.statusFilter === "inactive"
                                    ? "selected"
                                    : ""
                            }
                        >
                            Prospective enquiry
                        </option>

                    </select>

                </div>

            </div>


            <div class="lbc-client-list">

                ${state.portalClientLoadError ? `<p class="section-subtitle" role="alert">Activated client accounts could not be loaded: ${escapeHTML(state.portalClientLoadError)}</p>` : ""}

                ${
                    clients.length
                        ? `<div class="table-wrapper"><table class="admin-client-directory"><thead><tr><th>Client</th><th>Contact</th><th>Registration</th><th>Portal access</th><th>Assigned desk</th><th>Journey</th><th>Documents</th><th></th></tr></thead><tbody>${clients.map(renderAdminClientRow).join("")}</tbody></table></div>`
                        : `
                            <div class="lbc-client-empty">

                                <h3>
                                    No clients found
                                </h3>

                                <p>
                                    Try a different search or filter.
                                </p>

                            </div>
                        `
                }

            </div>

        </section>

    `;


    setupAdminClientEvents();

}


/* =========================================================
   CLIENT ROW
========================================================= */

function renderAdminClientRow(client) {
    const journeys = getAdminClientJourneys(client.id);
    const journey = journeys[0] || null;
    const documents = getAdminClientDocuments(client.id);
    const account = state.portalClientAccounts.find(item => item.client_id === client.id);
    const paymentRequest = (LORDBLESS_ASSESSMENT_FINANCE_REQUESTS || []).find(item =>
        String(item.clientUuid || item.clientId || "") === String(client.id)
    );
    const canReadRegistration = hasPermission(getCurrentUser(), "finance.read");
    const registration = paymentRequest?.verificationStatus === "verified" && paymentRequest?.status === "paid"
        ? "Registered"
        : paymentRequest
            ? "Initial payment not verified"
            : canReadRegistration && LORDBLESS_ASSESSMENT_FINANCE_LOADED
                ? (LORDBLESS_ASSESSMENT_FINANCE_ERROR ? "Payment status unavailable" : "Review registration")
                : "Registration unverified";
    const clientName = client.name || client.fullName || "Unnamed Client";
    const portalStatus = account?.access_status || client.accessStatus || "not created";
    const journeyStatus = journey
        ? `${window.LORDBLESS_JOURNEY_STATE.stageLabelForJourney(journey.stage, journey)} · ${window.LORDBLESS_JOURNEY_STATE.operationalStatusLabel(journey.operationalStatus)}`
        : "No journey assigned";
    const assignedDesk = journey
        ? window.LORDBLESS_ADMIN_ACCESS?.getJourneyDeskLabel(journey) || "Assigned"
        : "Unassigned";

    return `<tr>
        <td><strong>${escapeHTML(clientName)}</strong><br><small>${escapeHTML(getAdminClientDisplayId(client))}</small></td>
        <td>${escapeHTML(client.email || "—")}<br><small>${escapeHTML(client.whatsapp || "")}</small></td>
        <td><span class="status ${registration === "Registered" ? "status-completed" : "status-reviewing"}">${escapeHTML(registration)}</span></td>
        <td><span class="status ${portalStatus === "active" ? "status-completed" : "status-reviewing"}">${escapeHTML(portalStatus.replaceAll("_", " "))}</span></td>
        <td>${escapeHTML(assignedDesk)}</td>
        <td>${journey ? `<strong>${escapeHTML(journey.title || journey.journeyType || "Journey")}</strong><br>` : ""}${escapeHTML(journeyStatus)}${journeys.length > 1 ? `<br><small>+${journeys.length - 1} more</small>` : ""}</td>
        <td>${documents.length}</td>
        <td><button type="button" class="button button-secondary lbc-client-view-btn" data-client-id="${escapeHTML(client.id)}">View Client</button></td>
    </tr>`;

}

/* =========================================================
   CLIENT EVENTS
========================================================= */

function setupAdminClientEvents() {

    const searchInput =
        document.getElementById(
            "admin-client-search"
        );

    const statusFilter =
        document.getElementById(
            "admin-client-status-filter"
        );


    if (searchInput) {

        searchInput.addEventListener(
            "input",
            event => {

                LORDBLESS_ADMIN_CLIENT_STATE.search =
                    event.target.value;

                renderAdminClients();

            }
        );

    }


    if (statusFilter) {

        statusFilter.addEventListener(
            "change",
            event => {

                LORDBLESS_ADMIN_CLIENT_STATE.statusFilter =
                    event.target.value;

                renderAdminClients();

            }
        );

    }


    document
        .querySelectorAll(
            ".lbc-client-view-btn"
        )
        .forEach(
            button => {

                button.addEventListener(
                    "click",
                    () => {

                        openAdminClient(
                            button.dataset.clientId
                        );

                    }
                );

            }
        );

}


/* =========================================================
   CLIENT SUMMARY
========================================================= */

window.openAdminAssessmentClient = clientId => {
    state.assessmentClientFilter = String(clientId || "");
    document.querySelector('.nav-item[data-view="assessments"]')?.click();
};

function openAdminClient(
    clientId
) {

    const client =
        getAdminClients().find(
            item =>
                item.id === clientId
        );

    if (!client) {
        return;
    }


    const modal =
        document.getElementById(
            "enquiry-modal"
        );


    const modalBody =
        document.getElementById(
            "modal-content"
        );


    if (!modal || !modalBody) {
        return;
    }


    const linkedEnquiries = state.enquiries.filter(enquiry =>
        getEnquiryClientId(enquiry) === String(client.id)
    );
    const linkedEnquiry = linkedEnquiries[0];
    const enquiry = linkedEnquiry || {
        id: null,
        client_id: String(client.id),
        reference: getAdminClientDisplayId(client),
        full_name: client.fullName || client.name || "Client",
        email: client.email || "",
        whatsapp: client.whatsapp || "",
        current_country: client.currentCountry || client.current_country || "",
        nationality: client.nationality || "",
        client
    };
    const linkedClient = enquiry.client || {};
    enquiry.client = {
        ...linkedClient,
        ...client,
        id: client.id,
        fullName: client.fullName || client.full_name || client.name || linkedClient.fullName || linkedClient.full_name || "Client",
        email: client.email || linkedClient.email || "",
        whatsapp: client.whatsapp || linkedClient.whatsapp || client.phone || linkedClient.phone || "",
        currentCountry: client.currentCountry || client.current_country || linkedClient.currentCountry || linkedClient.current_country || "",
        nationality: client.nationality || linkedClient.nationality || ""
    };
    enquiry.linkedEnquiries = linkedEnquiries;
    const activeReference = String(enquiry.reference || enquiry.id || client.id);
    const canCreate = Boolean(
        isSupabaseClientId(client.id) &&
        state.authUser &&
        getCurrentUser() &&
        hasPermission(getCurrentUser(), "clients.portal_access")
    );

    enquiryModal.dataset.clientDetailsReference = activeReference;
    modal.classList.remove("hidden");
    renderAdminEnquiryClientView(enquiry, {
        entryPoint: "clients",
        assignedJourneys: getAdminClientJourneys(client.id),
        loading: Boolean(isSupabaseClientId(client.id)),
        account: null,
        canCreate,
        canManageAccess: canCreate,
        message: ""
    });

    if (!isSupabaseClientId(client.id)) return;

    Promise.all([
        loadClientPortalAccount(client.id),
        loadAdminAssessmentState(client.id, { includeConsultation: !isAutosEnquiryRecord(enquiry), isAutos: isAutosEnquiryRecord(enquiry), enquiryId: enquiry.id }),
        loadAdminJourneys(client.id),
        loadAdminJourneyAssignees(),
        loadAdminClientMessages(client.id)
    ]).then(([account, assessment, , , clientMessages]) => {
        if (
            modal.classList.contains("hidden") ||
            enquiryModal.dataset.clientDetailsReference !== activeReference
        ) return;

        renderAdminEnquiryClientView(enquiry, {
            ...assessment,
            clientMessages: clientMessages.messages,
            clientMessageError: clientMessages.error,
            entryPoint: "clients",
            assignedJourneys: getAdminClientJourneys(client.id),
            account,
            canCreate: canCreate && !account,
            canManageAccess: canCreate,
            canResend: Boolean(canCreate && account?.access_status === "invited"),
            message: ""
        });
    }).catch(error => {
        if (
            modal.classList.contains("hidden") ||
            enquiryModal.dataset.clientDetailsReference !== activeReference
        ) return;
        renderAdminEnquiryClientView(enquiry, {
            entryPoint: "clients",
            assignedJourneys: getAdminClientJourneys(client.id),
            error: error?.message || "Unable to load Client Portal access status.",
            canCreate: false,
            account: null
        });
    });

}


/* =========================================================
   DOCUMENT WORKSPACE STATE
========================================================= */

const LORDBLESS_ADMIN_DOCUMENT_STATE = {

    search: "",

    clientFilter: "all",

    statusFilter: "all",

    journeyFilter: "all"

};


/* =========================================================
   LORDBLESS ADMIN — MULTI-CLIENT DOCUMENT WORKSPACE
   MOCK / FRONTEND STAGE
========================================================= */


/* =========================================================
   MULTI-CLIENT MOCK DATA
========================================================= */

const LORDBLESS_ADMIN_DOCUMENT_DATA = {

    clients: [
        {
            id: "LBC-CLIENT-0001",
            name: "KWAME MENSAH",
            email: "kwame@example.com",
            fullName: "KWAME MENSAH"
        },
        {
            id: "LBC-CLIENT-0002",
            name: "AMA BOATENG",
            email: "ama@example.com",
            fullName: "AMA BOATENG"
        },
        {
            id: "LBC-CLIENT-0003",
            name: "JOHN SMITH",
            email: "john@example.com",
            fullName: "JOHN SMITH"
        },
        {
            id: "LBC-CLIENT-0004",
            name: "ABENA MENSAH",
            email: "abena@example.com",
            fullName: "ABENA MENSAH"
        },
        {
            id: "LBC-CLIENT-0005",
            name: "DANIEL OWUSU",
            email: "daniel@example.com",
            fullName: "DANIEL OWUSU"
        },
        {
            id: "LBC-CLIENT-0006",
            name: "AKOSUA ADJEI",
            email: "akosua@example.com",
            fullName: "AKOSUA ADJEI"
        },
        {
            id: "LBC-CLIENT-0007",
            name: "MICHAEL ASANTE",
            email: "michael@example.com",
            fullName: "MICHAEL ASANTE"
        },
        {
            id: "LBC-CLIENT-0008",
            name: "GRACE OSEI",
            email: "grace@example.com",
            fullName: "GRACE OSEI"
        },
        {
            id: "LBC-CLIENT-0009",
            name: "SAMUEL FRIMPONG",
            email: "samuel@example.com",
            fullName: "SAMUEL FRIMPONG"
        },
        {
            id: "LBC-CLIENT-0010",
            name: "ESTHER BOATENG",
            email: "esther@example.com",
            fullName: "ESTHER BOATENG"
        },
        {
            id: "LBC-CLIENT-0011",
            name: "PATRICK ADU",
            email: "patrick@example.com",
            fullName: "PATRICK ADU"
        },
        {
            id: "LBC-CLIENT-0012",
            name: "RACHEL ASAMOAH",
            email: "rachel@example.com",
            fullName: "RACHEL ASAMOAH"
        },
        {
            id: "LBC-CLIENT-0013",
            name: "ERIC OPOKU",
            email: "eric@example.com",
            fullName: "ERIC OPOKU"
        },
        {
            id: "LBC-CLIENT-0014",
            name: "FELICIA ARTHUR",
            email: "felicia@example.com",
            fullName: "FELICIA ARTHUR"
        },
        {
            id: "LBC-CLIENT-0015",
            name: "ISAAC KUMI",
            email: "isaac@example.com",
            fullName: "ISAAC KUMI"
        },
        {
            id: "LBC-CLIENT-0016",
            name: "LINDA YAAH",
            email: "linda@example.com",
            fullName: "LINDA YAAH"
        },
        {
            id: "LBC-CLIENT-0017",
            name: "BENJAMIN QUAYE",
            email: "benjamin@example.com",
            fullName: "BENJAMIN QUAYE"
        },
        {
            id: "LBC-CLIENT-0018",
            name: "JOYCE DARKO",
            email: "joyce@example.com",
            fullName: "JOYCE DARKO"
        },
        {
            id: "LBC-CLIENT-0019",
            name: "RICHARD AMPOFO",
            email: "richard@example.com",
            fullName: "RICHARD AMPOFO"
        },
        {
            id: "LBC-CLIENT-0020",
            name: "PRISCILLA ASANTE",
            email: "priscilla@example.com",
            fullName: "PRISCILLA ASANTE"
        }
    ],

    documents: [],

    requests: [],

    journeys: []

};


/* =========================================================
   JOURNEY DATA
========================================================= */

const LORDBLESS_DOCUMENT_JOURNEYS = [

    {
        id: "LBC-2026-00021",
        clientId: "LBC-CLIENT-0001",
        title: "Germany Career Journey",
        destination: "Germany",
        service: "LORDBLESS GLOBAL CAREERS"
    },

    {
        id: "LBC-2026-00022",
        clientId: "LBC-CLIENT-0002",
        title: "Germany Career Journey",
        destination: "Germany",
        service: "LORDBLESS GLOBAL CAREERS"
    },

    {
        id: "LBC-2026-00023",
        clientId: "LBC-CLIENT-0003",
        title: "China Business Trip",
        destination: "China",
        service: "LORDBLESS BUSINESS"
    },

    {
        id: "LBC-2026-00024",
        clientId: "LBC-CLIENT-0004",
        title: "UK Travel Journey",
        destination: "United Kingdom",
        service: "LORDBLESS TRAVEL"
    },

    {
        id: "LBC-2026-00025",
        clientId: "LBC-CLIENT-0005",
        title: "Germany Career Journey",
        destination: "Germany",
        service: "LORDBLESS GLOBAL CAREERS"
    },

    {
        id: "LBC-2026-00026",
        clientId: "LBC-CLIENT-0006",
        title: "Canada Career Journey",
        destination: "Canada",
        service: "LORDBLESS GLOBAL CAREERS"
    },

    {
        id: "LBC-2026-00027",
        clientId: "LBC-CLIENT-0007",
        title: "China Business Trip",
        destination: "China",
        service: "LORDBLESS BUSINESS"
    },

    {
        id: "LBC-2026-00028",
        clientId: "LBC-CLIENT-0008",
        title: "France Travel Journey",
        destination: "France",
        service: "LORDBLESS TRAVEL"
    },

    {
        id: "LBC-2026-00029",
        clientId: "LBC-CLIENT-0009",
        title: "Germany Career Journey",
        destination: "Germany",
        service: "LORDBLESS GLOBAL CAREERS"
    },

    {
        id: "LBC-2026-00030",
        clientId: "LBC-CLIENT-0010",
        title: "UK Travel Journey",
        destination: "United Kingdom",
        service: "LORDBLESS TRAVEL"
    }

];


/* =========================================================
   GENERATE MOCK DOCUMENTS
========================================================= */

function buildAdminDocument(
    id,
    clientId,
    type,
    name,
    filename,
    status,
    expiryDate = null
) {

    const client =
        LORDBLESS_ADMIN_DOCUMENT_DATA.clients.find(
            item =>
                item.id === clientId
        );

    const journey =
        LORDBLESS_DOCUMENT_JOURNEYS.find(
            item =>
                item.clientId === clientId
        );

    return {

        id,

        clientId,

        clientName:
            client
                ? client.name
                : "Unknown Client",

        type,

        name,

        filename,

        status,

        issueDate:
            type === "passport"
                ? "2021-12-16"
                : null,

        expiryDate,

        isCurrent: true,

        version: 1,

        transactionId:
            journey
                ? journey.id
                : null,

        transactionTitle:
            journey
                ? journey.title
                : null,

        uploadedAt:
            "2026-09-21",

        approvedAt:
            status === "approved"
                ? "2026-09-21"
                : null

    };

}


/* =========================================================
   BUILD REALISTIC MOCK DOCUMENT SET
========================================================= */

function initialiseAdminDocumentData() {

    if (
        LORDBLESS_ADMIN_DOCUMENT_DATA.documents.length
    ) {

        return;

    }

    const clients =
        LORDBLESS_ADMIN_DOCUMENT_DATA.clients;


    clients.forEach(
        (client, index) => {

            const number =
                String(index + 1)
                    .padStart(4, "0");


            const passportExpiry =
                index % 5 === 0
                    ? "2026-10-15"
                    : index % 5 === 1
                        ? "2027-01-20"
                        : "2028-04-12";


            /*
             * Passport
             */

            LORDBLESS_ADMIN_DOCUMENT_DATA.documents.push(

                buildAdminDocument(
                    `DOC-${number}-P`,
                    client.id,
                    "passport",
                    "International Passport",
                    `passport-${number}.pdf`,
                    index % 4 === 0
                        ? "approved"
                        : "approved",
                    passportExpiry
                )

            );


            /*
             * CV
             */

            LORDBLESS_ADMIN_DOCUMENT_DATA.documents.push(

                buildAdminDocument(
                    `DOC-${number}-C`,
                    client.id,
                    "cv",
                    "Curriculum Vitae",
                    `cv-${number}.pdf`,
                    "approved"
                )

            );


            /*
             * Third document varies by client.
             */

            const thirdDocuments = [

                [
                    "professional_certificate",
                    "Professional / Vocational Certificate"
                ],

                [
                    "academic_certificate",
                    "Academic Certificate / Degree"
                ],

                [
                    "academic_transcript",
                    "Academic Transcript"
                ],

                [
                    "employment_certificate",
                    "Employment Certificate / Experience Letter"
                ],

                [
                    "bank_statement",
                    "Bank Statement / Bank Letter"
                ]

            ];


            const selected =
                thirdDocuments[
                    index %
                    thirdDocuments.length
                ];


            const thirdStatus =
                index % 4 === 0
                    ? "reviewing"
                    : index % 4 === 1
                        ? "approved"
                        : index % 4 === 2
                            ? "approved"
                            : "rejected";


            LORDBLESS_ADMIN_DOCUMENT_DATA.documents.push(

                buildAdminDocument(
                    `DOC-${number}-3`,
                    client.id,
                    selected[0],
                    selected[1],
                    `${selected[0]}-${number}.pdf`,
                    thirdStatus
                )

            );


            /*
             * Fourth document for selected clients.
             */

            if (
                index % 2 === 0
            ) {

                LORDBLESS_ADMIN_DOCUMENT_DATA.documents.push(

                    buildAdminDocument(
                        `DOC-${number}-4`,
                        client.id,
                        "proof_of_address",
                        "Proof of Address",
                        `proof-of-address-${number}.pdf`,
                        index % 3 === 0
                            ? "reviewing"
                            : "approved"
                    )

                );

            }

        }
    );


    /*
     * Existing request-style records.
     */

    LORDBLESS_ADMIN_DOCUMENT_DATA.requests = [

        {
            id: "DOCREQ-0001",
            clientId: "LBC-CLIENT-0001",
            clientName: "KWAME MENSAH",
            transactionId: "LBC-2026-00021",
            transactionTitle: "Germany Career Journey",
            documentNames: [
                "Academic Certificate / Degree"
            ],
            status: "requested",
            deadline: "2026-09-30",
            message:
                "Please upload your academic certificate / degree for your Germany career journey."
        },

        {
            id: "DOCREQ-0002",
            clientId: "LBC-CLIENT-0004",
            clientName: "ABENA MENSAH",
            transactionId: "LBC-2026-00024",
            transactionTitle: "UK Travel Journey",
            documentNames: [
                "Bank Statement / Bank Letter",
                "Travel Insurance"
            ],
            status: "requested",
            deadline: "2026-09-28",
            message:
                "Please provide the requested financial and travel documents."
        },

        {
            id: "DOCREQ-0003",
            clientId: "LBC-CLIENT-0007",
            clientName: "MICHAEL ASANTE",
            transactionId: "LBC-2026-00027",
            transactionTitle: "China Business Trip",
            documentNames: [
                "Business Registration / Incorporation Document"
            ],
            status: "completed",
            deadline: "2026-09-18",
            message:
                "Business registration document received and approved."
        },

        {
            id: "DOCREQ-0004",
            clientId: "LBC-CLIENT-0010",
            clientName: "ESTHER BOATENG",
            transactionId: "LBC-2026-00030",
            transactionTitle: "UK Travel Journey",
            documentNames: [
                "Invitation Letter"
            ],
            status: "requested",
            deadline: "2026-10-02",
            message:
                "Please upload the invitation letter for your journey."
        }

    ];

}


function canCurrentAdminAccessDocument(
    document
) {

    if (!document) {
        return false;
    }

    if (currentAdminHasAllDeskAccess()) {
        return true;
    }

    if (document.databaseDocument === true) {
        // Supabase RLS already scopes AUTOS documents to China Desk/Overall Admin.
        return true;
    }

    if (document.transactionId) {

        const journey =
            typeof LORDBLESS_DOCUMENT_JOURNEYS !== "undefined"
                ? LORDBLESS_DOCUMENT_JOURNEYS.find(
                    item =>
                        item.id === document.transactionId
                )
                : null;

        return canCurrentAdminAccessJourney(
            journey
        );

    }

    /* Client-level documents are reusable account assets. */

    return canCurrentAdminAccessClient(
        document.clientId
    );

}


function canCurrentAdminAccessDocumentRequest(
    request
) {

    if (!request) {
        return false;
    }

    if (currentAdminHasAllDeskAccess()) {
        return true;
    }

    if (request.databaseRequest === true) {
        // The database query is already restricted by the request RLS policy.
        return true;
    }

    if (request.transactionId) {

        const journey =
            typeof LORDBLESS_DOCUMENT_JOURNEYS !== "undefined"
                ? LORDBLESS_DOCUMENT_JOURNEYS.find(
                    item =>
                        item.id === request.transactionId
                )
                : null;

        return canCurrentAdminAccessJourney(
            journey
        );

    }

    return canCurrentAdminAccessClient(
        request.clientId
    );

}


/* Public bridge for other admin components that need the same\n   desk boundary. There is deliberately one access policy. */

window.LORDBLESS_ADMIN_ACCESS = {

    getCurrentDesk:
        getCurrentAdminDesk,

    hasAllDeskAccess:
        currentAdminHasAllDeskAccess,

    getJourneyDesk:
        getJourneyDeskId,

    getJourneyDeskLabel:
        journey => {

            const deskId =
                getJourneyDeskId(journey);

            const labels = {
                canada_us:
                    "Canada & U.S. Desk",
                germany_europe:
                    "Germany & Europe Desk",
                china:
                    "China Desk",
                unassigned:
                    "Unassigned"
            };

            return labels[deskId] || deskId;

        },

    canAccessJourney:
        canCurrentAdminAccessJourney,

    canAccessClient:
        canCurrentAdminAccessClient,

    canAccessDocument:
        canCurrentAdminAccessDocument,

    canAccessDocumentRequest:
        canCurrentAdminAccessDocumentRequest,

    getVisibleClients:
        getAdminClients,

    getVisibleJourneys:
        getAdminClientJourneys,

    getVisibleDocuments:
        getAdminClientDocuments

};


/* =========================================================
   MAIN DOCUMENT VIEW
   LORDBLESS ADMIN — DOCUMENT WORKSPACE

   Permanent client document library + journey-aware requests.
   Frontend/mock stage. Supabase/RLS will become the real
   security boundary later.
========================================================= */

function getAdminDocumentWorkspaceData() {

    if (isAdminDocumentLocalDevelopment()) initialiseAdminDocumentData();

    const documents = getCurrentAdminDocumentRecords()
        .filter(canCurrentAdminAccessDocument);

    const requests = getCurrentAdminDocumentRequests()
        .filter(canCurrentAdminAccessDocumentRequest);

    const clients = getAdminClients();

    return {
        documents,
        requests,
        clients
    };
}


function getFilteredAdminDocuments() {

    const data = getAdminDocumentWorkspaceData();

    const search =
        String(LORDBLESS_ADMIN_DOCUMENT_STATE.search || "")
            .trim()
            .toLowerCase();

    const clientFilter =
        LORDBLESS_ADMIN_DOCUMENT_STATE.clientFilter || "all";

    const statusFilter =
        LORDBLESS_ADMIN_DOCUMENT_STATE.statusFilter || "all";

    const journeyFilter =
        LORDBLESS_ADMIN_DOCUMENT_STATE.journeyFilter || "all";

    return data.documents.filter(document => {

        const searchable = [
            document.id,
            document.name,
            document.filename,
            document.clientName,
            document.clientId,
            document.transactionId,
            document.transactionTitle,
            document.type
        ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();

        const matchesSearch =
            !search || searchable.includes(search);

        const matchesClient =
            clientFilter === "all" ||
            document.clientId === clientFilter;

        const matchesStatus =
            statusFilter === "all" ||
            document.status === statusFilter;

        const matchesJourney =
            journeyFilter === "all" ||
            document.transactionId === journeyFilter;

        return (
            matchesSearch &&
            matchesClient &&
            matchesStatus &&
            matchesJourney
        );
    });
}


async function renderAdminDocuments() {

    try {

        appContent.innerHTML = `<section class="admin-section"><p>Loading client documents…</p></section>`;
        await loadAdminDocumentRecords();

        const data = getAdminDocumentWorkspaceData();

        const documents = getFilteredAdminDocuments();

        const reviewing =
            documents.filter(
                document => document.status === "reviewing"
            );

        const requested =
            data.requests.filter(
                request => request.portal !== false && request.portal !== 0 &&
                    ["requested", "viewed", "rejected"].includes(String(request.status || "").toLowerCase())
            );

        const approved =
            data.documents.filter(
                document => document.status === "approved"
            );

        const attention =
            data.documents.filter(
                getAdminDocumentAttention
            );

        const journeys =
            Array.isArray(LORDBLESS_DOCUMENT_JOURNEYS)
                ? LORDBLESS_DOCUMENT_JOURNEYS.filter(
                    canCurrentAdminAccessJourney
                )
                : [];

        const clientOptions = data.clients
            .map(client => `
                <option
                    value="${escapeHTML(client.id)}"
                    ${
                        LORDBLESS_ADMIN_DOCUMENT_STATE.clientFilter === client.id
                            ? "selected"
                            : ""
                    }
                >
                    ${escapeHTML(client.name || client.fullName || client.id)}
                </option>
            `)
            .join("");

        const journeyOptions = journeys
            .map(journey => `
                <option
                    value="${escapeHTML(journey.id)}"
                    ${
                        LORDBLESS_ADMIN_DOCUMENT_STATE.journeyFilter === journey.id
                            ? "selected"
                            : ""
                    }
                >
                    ${escapeHTML(journey.title || journey.id)}
                </option>
            `)
            .join("");

        appContent.innerHTML = `

            <div class="lbc-document-workspace">

                <div class="lbc-document-header">

                    <div class="lbc-document-header-content">

                        <p class="portal-eyebrow">
                            DOCUMENT MANAGEMENT
                        </p>

                        <h2>Documents</h2>

                        <p>
                            Review, track and manage permanent client documents
                            and journey-specific document requests.
                        </p>
                        ${state.adminDocumentLoadError ? `<p role="alert">${escapeHTML(state.adminDocumentLoadError)}</p>` : ""}

                    </div>

                    <div class="lbc-document-header-actions">

                        <button
                            type="button"
                            id="admin-create-document-request"
                            class="lbc-document-btn lbc-document-btn-primary"
                            ${hasPermission(getCurrentUser(), "documents.review") || hasPermission(getCurrentUser(), "autos.manage") ? "" : "disabled title=\"Document review permission is required\""}
                        >
                            + Request Document
                        </button>

                    </div>

                </div>


                <div class="lbc-document-summary-grid">

                    ${adminDocumentSummaryCard(
                        "To Review",
                        reviewing.length,
                        "Documents awaiting review"
                    )}

                    ${adminDocumentSummaryCard(
                        "Requested",
                        requested.length,
                        "Open document requests"
                    )}

                    ${adminDocumentSummaryCard(
                        "Approved",
                        approved.length,
                        "Approved reusable documents"
                    )}

                    ${adminDocumentSummaryCard(
                        "Attention",
                        attention.length,
                        "Expiry or document issues"
                    )}

                </div>


                <section class="lbc-document-section">

                    <div class="lbc-document-section-header">

                        <div class="lbc-document-section-title">
                            <h3>Document Review Queue</h3>
                            <span>${reviewing.length}</span>
                        </div>

                    </div>

                    <div id="admin-document-review-container">
                        ${renderAdminDocumentReviewTable(reviewing)}
                    </div>

                </section>


                <section class="lbc-document-section">

                    <div class="lbc-document-section-header">

                        <div class="lbc-document-section-title">
                            <h3>Document Library</h3>
                            <span>${documents.length}</span>
                        </div>

                    </div>

                    <div class="lbc-document-toolbar">

                        <div class="lbc-document-toolbar-left">

                            <div class="lbc-document-search">
                                <input
                                    type="search"
                                    id="admin-document-search"
                                    placeholder="Search documents, clients or journeys..."
                                    value="${escapeHTML(LORDBLESS_ADMIN_DOCUMENT_STATE.search || "")}"
                                    autocomplete="off"
                                    aria-label="Search documents"
                                >
                            </div>

                        </div>

                        <div class="lbc-document-toolbar-right">

                            <select
                                id="admin-document-client-filter"
                                class="lbc-document-filter"
                                aria-label="Filter by client"
                            >
                                <option value="all">All clients</option>
                                ${clientOptions}
                            </select>

                            <select
                                id="admin-document-status-filter"
                                class="lbc-document-filter"
                                aria-label="Filter by document status"
                            >
                                <option
                                    value="all"
                                    ${LORDBLESS_ADMIN_DOCUMENT_STATE.statusFilter === "all" ? "selected" : ""}
                                >All statuses</option>
                                <option
                                    value="reviewing"
                                    ${LORDBLESS_ADMIN_DOCUMENT_STATE.statusFilter === "reviewing" ? "selected" : ""}
                                >Under review</option>
                                <option
                                    value="approved"
                                    ${LORDBLESS_ADMIN_DOCUMENT_STATE.statusFilter === "approved" ? "selected" : ""}
                                >Approved</option>
                                <option
                                    value="rejected"
                                    ${LORDBLESS_ADMIN_DOCUMENT_STATE.statusFilter === "rejected" ? "selected" : ""}
                                >Rejected</option>
                            </select>

                            <select
                                id="admin-document-journey-filter"
                                class="lbc-document-filter"
                                aria-label="Filter by journey"
                            >
                                <option value="all">All journeys</option>
                                ${journeyOptions}
                            </select>

                        </div>

                    </div>

                    <div id="admin-document-library-container">
                        ${renderAdminDocumentLibraryTable(documents)}
                    </div>

                </section>


                <section class="lbc-document-section">

                    <div class="lbc-document-section-header">

                        <div class="lbc-document-section-title">
                            <h3>Document Requests</h3>
                            <span>${data.requests.length}</span>
                        </div>

                    </div>

                    <div id="admin-document-request-container">
                        ${renderAdminDocumentRequests(data.requests)}
                    </div>

                </section>


                <section class="lbc-document-section">

                    <div class="lbc-document-section-header">

                        <div class="lbc-document-section-title">
                            <h3>Client Document Overview</h3>
                            <span>${data.clients.length}</span>
                        </div>

                    </div>

                    <div
                        class="lbc-document-table-wrapper"
                        id="admin-client-document-container"
                    >
                        ${renderAdminClientDocumentTable(data.clients, data.documents)}
                    </div>

                </section>

                <section class="lbc-document-section" data-system-agreement-documents>
                    <div class="lbc-document-section-header"><div class="lbc-document-section-title"><h3>Signed Client Service Agreements</h3></div></div>
                    <p role="status">Loading permanent agreement records…</p>
                </section>

            </div>

        `;

        attachAdminDocumentWorkspaceEvents();
        void loadAdminSystemAgreementDocuments(appContent.querySelector("[data-system-agreement-documents]"));

    } catch (error) {

        console.error(
            "LORDBLESS Documents workspace failed to render:",
            error
        );

        appContent.innerHTML = `
            <section class="admin-section">
                <div class="lbc-document-empty">
                    <div class="lbc-document-empty-icon">!</div>
                    <h4>Documents could not be loaded</h4>
                    <p>
                        The Documents workspace encountered an error.
                        Please refresh the portal and try again.
                    </p>
                </div>
            </section>
        `;

    }
}

async function loadAdminSystemAgreementDocuments(host) {
    if (!host) return;
    try {
        const clientId = LORDBLESS_ADMIN_DOCUMENT_STATE.clientFilter === "all" ? null : LORDBLESS_ADMIN_DOCUMENT_STATE.clientFilter;
        const { data, error } = await lordblessSupabase.rpc("list_client_service_agreements_for_staff", { p_client_id: clientId });
        if (error) throw error;
        const records = Array.isArray(data) ? data : [];
        host.innerHTML = `<div class="lbc-document-section-header"><div class="lbc-document-section-title"><h3>Signed Client Service Agreements</h3><span>${records.length}</span></div></div>${records.length ? `<div class="lbc-document-table-wrapper"><table class="lbc-document-table"><thead><tr><th>Permanent Client ID</th><th>Client</th><th>Version</th><th>Accepted</th><th>Acceptance reference</th><th>Action</th></tr></thead><tbody>${records.map(item => `<tr><td>${escapeHTML(item.client_code || "Unavailable")}</td><td>${escapeHTML(item.legal_name || "Client")}</td><td>v${escapeHTML(item.version || "")}</td><td>${escapeHTML(formatDate(item.accepted_at))}</td><td>${escapeHTML(item.acceptance_reference || "")}</td><td><a class="lbc-document-btn lbc-document-btn-secondary" href="../service-agreement.html?acceptance=${encodeURIComponent(item.acceptance_id)}" target="_blank" rel="noopener">View signed agreement</a></td></tr>`).join("")}</tbody></table></div>` : '<p>No signed Client Service Agreements are recorded for the selected client scope.</p>'}`;
    } catch (error) {
        host.innerHTML = `<div class="lbc-document-section-header"><div class="lbc-document-section-title"><h3>Signed Client Service Agreements</h3></div></div><p role="status">Permanent agreement records are available after the unapplied agreement migration is installed. ${escapeHTML(error?.message || "")}</p>`;
    }
}


/* =========================================================
   SUMMARY CARD
========================================================= */

function adminDocumentSummaryCard(
    label,
    value,
    note
) {

    return `
        <article class="lbc-document-summary-card">
            <div class="lbc-document-summary-label">
                ${escapeHTML(label)}
            </div>
            <div class="lbc-document-summary-value">
                ${escapeHTML(String(value))}
            </div>
            <div class="lbc-document-summary-note">
                ${escapeHTML(note)}
            </div>
        </article>
    `;
}


/* =========================================================
   REVIEW QUEUE
========================================================= */

function renderAdminDocumentReviewTable(documents) {

    if (!documents.length) {
        return `
            <div class="lbc-document-empty">
                <div class="lbc-document-empty-icon">✓</div>
                <h4>Review queue is clear</h4>
                <p>
                    There are currently no client documents awaiting administrative review.
                </p>
            </div>
        `;
    }

    return `
        <div class="lbc-document-table-wrapper">
            <table class="lbc-document-table">
                <thead>
                    <tr>
                        <th>Document</th>
                        <th>Client</th>
                        <th>Journey</th>
                        <th>Uploaded</th>
                        <th>Status</th>
                        <th>Action</th>
                    </tr>
                </thead>
                <tbody>
                    ${documents.map(document => `
                        <tr>
                            <td>
                                <div class="lbc-document-document-name">
                                    ${escapeHTML(document.name || "Document")}
                                </div>
                                <div class="lbc-document-secondary">
                                    ${escapeHTML(document.filename || document.id || "—")}
                                </div>
                            </td>
                            <td>
                                <div class="lbc-document-client-name">
                                    ${escapeHTML(document.clientName || "Unknown client")}
                                </div>
                                <div class="lbc-document-secondary">
                                    ${escapeHTML(document.clientCode || "ID pending")}
                                </div>
                            </td>
                            <td>
                                ${escapeHTML(document.transactionTitle || "Client library")}
                            </td>
                            <td>
                                ${formatDate(document.uploadedAt)}
                            </td>
                            <td>
                                <span class="lbc-document-status status-reviewing">
                                    Under Review
                                </span>
                            </td>
                            <td>
                                <button
                                    type="button"
                                    class="lbc-document-btn lbc-document-btn-primary admin-document-review-btn"
                                    data-document-id="${escapeHTML(document.id)}"
                                >
                                    Review
                                </button>
                            </td>
                        </tr>
                    `).join("")}
                </tbody>
            </table>
        </div>
    `;
}


/* =========================================================
   DOCUMENT LIBRARY
========================================================= */

function getAdminDocumentStatusLabel(status) {

    const labels = {
        reviewing: "Under Review",
        approved: "Approved",
        rejected: "Rejected",
        pending: "Pending"
    };

    return labels[status] || "Unknown";
}


function getAdminDocumentStatusClass(status) {

    const classes = {
        reviewing: "status-reviewing",
        approved: "status-approved",
        rejected: "status-rejected",
        pending: "status-pending"
    };

    return classes[status] || "";
}


function renderAdminDocumentLibraryTable(documents) {

    if (!documents.length) {
        return `
            <div class="lbc-document-empty">
                <div class="lbc-document-empty-icon">⌕</div>
                <h4>No documents found</h4>
                <p>
                    Adjust the search or filters to view other documents.
                </p>
            </div>
        `;
    }

    return `
        <div class="lbc-document-table-wrapper">
            <table class="lbc-document-table">
                <thead>
                    <tr>
                        <th>Document</th>
                        <th>Client</th>
                        <th>Journey</th>
                        <th>Status</th>
                        <th>Validity</th>
                        <th>Action</th>
                    </tr>
                </thead>
                <tbody>
                    ${documents.map(document => {

                        const validity =
                            getAdminDocumentValidityStatus(document);

                        return `
                            <tr>
                                <td>
                                    <div class="lbc-document-document-name">
                                        ${escapeHTML(document.name || "Document")}
                                    </div>
                                    <div class="lbc-document-secondary">
                                        ${escapeHTML(document.filename || document.id || "—")}
                                    </div>
                                </td>

                                <td>
                                    <div class="lbc-document-client-name">
                                        ${escapeHTML(document.clientName || "Unknown client")}
                                    </div>
                                    <div class="lbc-document-secondary">
                                        ${escapeHTML(document.clientCode || "ID pending")}
                                    </div>
                                </td>

                                <td>
                                    ${escapeHTML(document.transactionTitle || "Client library")}
                                </td>

                                <td>
                                    <span class="lbc-document-status ${getAdminDocumentStatusClass(document.status)}">
                                        ${escapeHTML(getAdminDocumentStatusLabel(document.status))}
                                    </span>
                                </td>

                                <td>
                                    <span class="lbc-document-status ${validity.value === "normal" ? "status-approved" : "status-rejected"}">
                                        ${escapeHTML(validity.label)}
                                    </span>
                                </td>

                                <td>
                                    <button
                                        type="button"
                                        class="lbc-document-btn lbc-document-btn-secondary admin-document-view-btn"
                                        data-document-id="${escapeHTML(document.id)}"
                                    >
                                        View
                                    </button>
                                </td>
                            </tr>
                        `;
                    }).join("")}
                </tbody>
            </table>
        </div>
    `;
}


/* =========================================================
   DOCUMENT REQUESTS
========================================================= */

function renderAdminDocumentRequests(requests) {

    if (!requests.length) {
        return `
            <div class="lbc-document-empty">
                <div class="lbc-document-empty-icon">✓</div>
                <h4>No document requests</h4>
                <p>
                    There are currently no document requests visible to this desk.
                </p>
            </div>
        `;
    }

    return `
        <div class="lbc-document-request-grid">
            ${requests.map(request => `
                <article class="lbc-document-request-card">

                    <div class="lbc-document-request-header">
                        <div>
                            <div class="lbc-document-request-title">
                                ${escapeHTML(request.documentNames?.join(", ") || "Document Request")}
                            </div>
                            <div class="lbc-document-request-client">
                                ${escapeHTML(request.clientName || "Unknown client")} · ${escapeHTML(request.clientCode || "ID pending")}
                            </div>
                        </div>

                        <span class="lbc-document-status ${request.status === "completed" ? "status-approved" : "status-reviewing"}">
                            ${escapeHTML(request.status || "requested")}
                        </span>
                    </div>

                    <div class="lbc-document-request-meta-row">
                        <div class="lbc-document-request-meta">
                            <span class="lbc-document-request-meta-label">Journey</span>
                            <span class="lbc-document-request-meta-value">
                                ${escapeHTML(request.transactionTitle || request.transactionId || "—")}
                            </span>
                        </div>

                        <div class="lbc-document-request-meta">
                            <span class="lbc-document-request-meta-label">Deadline</span>
                            <span class="lbc-document-request-meta-value">
                                ${formatDate(request.deadline)}
                            </span>
                        </div>
                    </div>

                    <div class="lbc-document-request-message">
                        ${escapeHTML(request.message || "No additional instructions.")}
                    </div>

                    <div class="lbc-document-card-actions">
                        <button
                            type="button"
                            class="lbc-document-btn lbc-document-btn-secondary admin-document-request-view-btn"
                            data-request-id="${escapeHTML(request.id)}"
                        >
                            View Request
                        </button>
                    </div>

                </article>
            `).join("")}
        </div>
    `;
}


/* =========================================================
   CLIENT DOCUMENT OVERVIEW
========================================================= */

function renderAdminClientDocumentTable(clients, documents) {

    if (!clients.length) {
        return `
            <div class="lbc-document-empty">
                <div class="lbc-document-empty-icon">—</div>
                <h4>No clients available</h4>
                <p>No clients are currently visible to this desk.</p>
            </div>
        `;
    }

    return `
        <table class="lbc-document-table">
            <thead>
                <tr>
                    <th>Client</th>
                    <th>Journey</th>
                    <th>Documents</th>
                    <th>Attention</th>
                    <th>Action</th>
                </tr>
            </thead>
            <tbody>
                ${clients.map(client => {

                    const clientDocuments = documents.filter(
                        document => document.clientId === client.id
                    );

                    const clientAttention = clientDocuments.filter(
                        getAdminDocumentAttention
                    ).length;

                    const journey =
                        getAdminClientJourney(client.id);

                    return `
                        <tr>
                            <td>
                                <div class="lbc-document-client-name">
                                    ${escapeHTML(client.name || client.fullName || client.id)}
                                </div>
                                <div class="lbc-document-secondary">
                                    ${escapeHTML(getAdminClientDisplayId(client))}
                                </div>
                            </td>

                            <td>
                                ${escapeHTML(journey?.title || "—")}
                            </td>

                            <td>
                                ${clientDocuments.length}
                            </td>

                            <td>
                                ${clientAttention}
                            </td>

                            <td>
                                <button
                                    type="button"
                                    class="lbc-document-btn lbc-document-btn-secondary admin-client-documents-btn"
                                    data-client-id="${escapeHTML(client.id)}"
                                >
                                    View Documents
                                </button>
                            </td>
                        </tr>
                    `;
                }).join("")}
            </tbody>
        </table>
    `;
}


/* =========================================================
   FILTERS + ACTIONS
   Event delegation keeps the workspace stable after every
   filter/search refresh and prevents duplicate listeners.
========================================================= */

function attachAdminDocumentWorkspaceEvents() {

    const workspace =
        document.querySelector(".lbc-document-workspace");

    if (!workspace) {
        return;
    }

    workspace.addEventListener("input", event => {

        if (event.target.id !== "admin-document-search") {
            return;
        }

        LORDBLESS_ADMIN_DOCUMENT_STATE.search =
            event.target.value;

        refreshAdminDocumentWorkspace();
    });


    workspace.addEventListener("change", event => {

        const id = event.target.id;

        if (id === "admin-document-client-filter") {
            LORDBLESS_ADMIN_DOCUMENT_STATE.clientFilter =
                event.target.value;
        }

        if (id === "admin-document-status-filter") {
            LORDBLESS_ADMIN_DOCUMENT_STATE.statusFilter =
                event.target.value;
        }

        if (id === "admin-document-journey-filter") {
            LORDBLESS_ADMIN_DOCUMENT_STATE.journeyFilter =
                event.target.value;
        }

        if (
            id === "admin-document-client-filter" ||
            id === "admin-document-status-filter" ||
            id === "admin-document-journey-filter"
        ) {
            refreshAdminDocumentWorkspace();
        }
    });


    workspace.addEventListener("click", event => {

        const reviewButton =
            event.target.closest(".admin-document-review-btn");

        if (reviewButton) {
            openAdminDocumentReview(
                reviewButton.dataset.documentId
            );
            return;
        }

        const viewButton =
            event.target.closest(".admin-document-view-btn");

        if (viewButton) {
            openAdminDocumentReview(
                viewButton.dataset.documentId
            );
            return;
        }

        const requestButton =
            event.target.closest(".admin-document-request-view-btn");

        if (requestButton) {
            openAdminDocumentRequest(
                requestButton.dataset.requestId
            );
            return;
        }

        const clientButton =
            event.target.closest(".admin-client-documents-btn");

        if (clientButton) {
            filterAdminDocumentsToClient(
                clientButton.dataset.clientId
            );
            return;
        }

        const createButton =
            event.target.closest("#admin-create-document-request");

        if (createButton) {
            openNewAdminDocumentRequest();
        }
    });
}


function refreshAdminDocumentWorkspace() {

    const currentScroll = window.scrollY;

    renderAdminDocuments();

    window.scrollTo({
        top: currentScroll,
        behavior: "auto"
    });
}


function filterAdminDocumentsToClient(clientId) {

    if (!clientId) {
        return;
    }

    LORDBLESS_ADMIN_DOCUMENT_STATE.clientFilter = clientId;

    const filter =
        document.getElementById("admin-document-client-filter");

    if (filter) {
        filter.value = clientId;
    }

    refreshAdminDocumentWorkspace();
}


/* =========================================================
   VALIDITY / ATTENTION
========================================================= */

function getAdminDocumentValidityStatus(document) {

    if (!document || !document.expiryDate) {
        return {
            value: "normal",
            label: "No expiry date"
        };
    }

    const expiry = new Date(
        `${document.expiryDate}T00:00:00`
    );

    if (Number.isNaN(expiry.getTime())) {
        return {
            value: "normal",
            label: "Expiry date unavailable"
        };
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const days = Math.ceil(
        (expiry.getTime() - today.getTime()) /
        86400000
    );

    if (days < 0) {
        return {
            value: "critical",
            label: "Expired"
        };
    }

    if (days < 90) {
        return {
            value: "urgent",
            label: "Urgent · expires within 3 months"
        };
    }

    if (days <= 180) {
        return {
            value: "attention",
            label: "Attention · expires within 6 months"
        };
    }

    return {
        value: "normal",
        label: "Valid"
    };
}


function getAdminDocumentAttention(document) {

    if (!document) {
        return false;
    }

    if (document.status === "rejected") {
        return true;
    }

    if (document.status !== "approved") {
        return false;
    }

    const validity =
        getAdminDocumentValidityStatus(document);

    return validity.value !== "normal";
}


/* =========================================================
   DOCUMENT REVIEW
========================================================= */

function openAdminDocumentReview(documentId) {

    const selected =
        getCurrentAdminDocumentRecords().find(
            document => document.id === documentId
        );

    if (!selected || !canCurrentAdminAccessDocument(selected)) {
        return;
    }

    const client =
        getAdminClients().find(
            item => item.id === selected.clientId
        );

    if (selected.databaseDocument) {
        renderDatabaseDocumentReview(selected, client);
        enquiryModal.classList.remove("hidden");
        return;
    }

    const transaction =
        LORDBLESS_DOCUMENT_JOURNEYS.find(
            item => item.id === selected.transactionId
        );

    if (typeof renderDocumentReview === "function") {

        renderDocumentReview(
            modalContent,
            selected,
            client,
            transaction
        );

        enquiryModal.classList.remove("hidden");

        if (typeof initialiseDocumentReview === "function") {
            initialiseDocumentReview(
                selected,
                client,
                transaction
            );
        }

        return;
    }

    const validity =
        getAdminDocumentValidityStatus(selected);

    modalContent.innerHTML = `
        <div class="lbc-document-modal-content">

            <div class="lbc-document-modal-header">
                <div class="lbc-document-modal-title">
                    <h3>${escapeHTML(selected.name || "Document")}</h3>
                    <p>${escapeHTML(selected.filename || selected.id || "")}</p>
                </div>
            </div>

            <div class="lbc-client-document-details">
                <div class="lbc-client-document-meta">
                    <strong>Client</strong>
                    <span>${escapeHTML(client?.name || selected.clientName || "—")}</span>
                </div>
                <div class="lbc-client-document-meta">
                    <strong>Journey</strong>
                    <span>${escapeHTML(transaction?.title || "Client library")}</span>
                </div>
                <div class="lbc-client-document-meta">
                    <strong>Status</strong>
                    <span>${escapeHTML(getAdminDocumentStatusLabel(selected.status))}</span>
                </div>
                <div class="lbc-client-document-meta">
                    <strong>Validity</strong>
                    <span>${escapeHTML(validity.label)}</span>
                </div>
            </div>

        </div>
    `;

    enquiryModal.classList.remove("hidden");
}

async function renderDatabaseDocumentReview(selected, client) {
    const linkedRequest = state.adminDocumentRequests.find(request => request.id === selected.document_request_id);
    const relatedEnquiry = state.enquiries.find(enquiry => enquiry.id === linkedRequest?.enquiry_id);
    const canReview = hasPermission(getCurrentUser(), "documents.review") ||
        (isAutosEnquiryRecord(relatedEnquiry) && hasPermission(getCurrentUser(), "autos.manage"));
    modalContent.innerHTML = `
        <div class="lbc-document-modal-content">
            <h3>${escapeHTML(selected.name || "Document")}</h3>
            <div class="lbc-client-document-meta"><strong>Client</strong><span>${escapeHTML(client?.name || selected.clientName || "Client")} · ${escapeHTML(selected.clientCode || "ID pending")}</span></div>
            <div class="lbc-client-document-meta"><strong>File name</strong><span>${escapeHTML(selected.filename || "Not available")}</span></div>
            <div class="lbc-client-document-meta"><strong>Status</strong><span>${escapeHTML(getAdminDocumentStatusLabel(selected.status))}</span></div>
            <div class="lbc-client-document-meta"><strong>Uploaded</strong><span>${escapeHTML(formatDate(selected.uploadedAt))}</span></div>
            ${selected.storage_path ? '<button type="button" class="button" data-open-private-document>Open secure preview</button>' : '<p>No private file is attached to this record.</p>'}
            ${canReview && ["uploaded", "reviewing"].includes(selected.status) ? '<label for="database-document-review-note">Review note</label><textarea id="database-document-review-note" rows="4" placeholder="A reason is required when rejecting."></textarea><button type="button" class="button button-primary" data-review-document="approved">Approve</button><button type="button" class="button" data-review-document="rejected">Reject</button>' : canReview ? "" : "<p>Document review permission is required to change this status.</p>"}
            <h4>Review history</h4><div data-document-review-history>Loading history…</div>
            <p data-database-document-message role="status" aria-live="polite"></p>
        </div>`;
    const setMessage = value => {
        const target = modalContent.querySelector("[data-database-document-message]");
        if (target) target.textContent = value;
    };
    modalContent.querySelector("[data-open-private-document]")?.addEventListener("click", async event => {
        const button = event.currentTarget;
        const preview = window.open("about:blank", "_blank");
        if (!preview) {
            setMessage("Allow pop-ups to open this private document.");
            return;
        }
        preview.opener = null;
        button.disabled = true;
        try {
            const { data, error } = await lordblessSupabase.storage.from("lordbless-client-documents").createSignedUrl(selected.storage_path, 300);
            if (error) throw error;
            if (!data?.signedUrl) throw new Error("Supabase did not return a secure preview link.");
            preview.location.replace(data.signedUrl);
            setMessage("Secure preview link expires in five minutes.");
        } catch (error) {
            preview.close();
            setMessage(error?.message || "The private file could not be opened.");
        } finally {
            button.disabled = false;
        }
    });
    const historyHost = modalContent.querySelector("[data-document-review-history]");
    const { data: history, error: historyError } = await lordblessSupabase
        .from("document_review_history").select("action, note, created_at")
        .eq("document_id", selected.id).order("created_at", { ascending: false });
    if (!historyHost || !modalContent.contains(historyHost)) return;
    historyHost.innerHTML = historyError
        ? `Review history unavailable: ${escapeHTML(historyError.message)}`
        : history?.length
            ? history.map(item => `<p><strong>${escapeHTML(item.action)}</strong> · ${escapeHTML(formatDate(item.created_at))}${item.note ? `<br>${escapeHTML(item.note)}` : ""}</p>`).join("")
            : "No review history yet.";
    modalContent.querySelectorAll("[data-review-document]").forEach(button => button.addEventListener("click", async event => {
        const action = event.currentTarget.dataset.reviewDocument;
        const note = modalContent.querySelector("#database-document-review-note")?.value || "";
        if (action === "rejected" && !note.trim()) return setMessage("Enter a reason before rejecting the document.");
        event.currentTarget.disabled = true;
        try {
            const { data, error } = await lordblessSupabase.rpc("review_client_document", {
                p_document_id: selected.id,
                p_action: action,
                p_note: note,
                p_expected_updated_at: selected.updated_at || selected.updatedAt
            });
            if (error) throw error;
            if (data !== selected.id) throw new Error("Supabase did not confirm the review decision.");
            state.adminDocumentsLoadedForUser = null;
            await renderAdminDocuments();
            const refreshed = getCurrentAdminDocumentRecords().find(item => item.id === selected.id);
            if (refreshed) await renderDatabaseDocumentReview(refreshed, client);
        } catch (error) {
            setMessage(error?.message || "Unable to save the review decision.");
            event.currentTarget.disabled = false;
        }
    }));
}


/* =========================================================
   REQUEST VIEW
========================================================= */

function openAdminDocumentRequest(requestId) {

    const request =
        getCurrentAdminDocumentRequests().find(
            item => item.id === requestId
        );

    if (!request || !canCurrentAdminAccessDocumentRequest(request)) {
        return;
    }

    modalContent.innerHTML = `
        <div class="lbc-document-modal-content">

            <div class="lbc-document-modal-header">
                <div class="lbc-document-modal-title">
                    <h3>Document Request</h3>
                    <p>${escapeHTML(request.id || "")}</p>
                </div>
            </div>

            <div class="lbc-client-document-details">
                <div class="lbc-client-document-meta">
                    <strong>Client</strong>
                                    <span>${escapeHTML(request.clientName || "—")} · ${escapeHTML(request.clientCode || "ID pending")}</span>
                </div>
                <div class="lbc-client-document-meta">
                    <strong>Journey</strong>
                    <span>${escapeHTML(request.transactionTitle || request.transactionId || "—")}</span>
                </div>
                <div class="lbc-client-document-meta">
                    <strong>Deadline</strong>
                    <span>${formatDate(request.deadline)}</span>
                </div>
                <div class="lbc-client-document-meta">
                    <strong>Status</strong>
                    <span>${escapeHTML(request.status || "requested")}</span>
                </div>
            </div>

            <div class="lbc-document-request-message">
                <strong>Documents requested</strong>
                <p>
                    ${escapeHTML(request.documentNames?.join(", ") || "—")}
                </p>
            </div>

            <div class="lbc-document-request-message">
                ${escapeHTML(request.message || "No additional instructions.")}
            </div>

        </div>
    `;

    enquiryModal.classList.remove("hidden");
}


/* =========================================================
   NEW DOCUMENT REQUEST — D4
========================================================= */

function openNewAdminDocumentRequest() {
    if (!hasPermission(getCurrentUser(), "documents.review") && !hasPermission(getCurrentUser(), "autos.manage")) {
        window.alert("Document review permission is required to create a request.");
        return;
    }

    /* =====================================================
       D4 — DOCUMENT REQUEST SETUP

       Step 1:
       Client
       Journey
       Document
       Request Type

       Step 2:
       Existing documentRequest.js composer
    ===================================================== */


    /* -----------------------------------------------------
       VERIFY SHARED REQUEST COMPONENT
    ----------------------------------------------------- */

    if (
        typeof window.LORDBLESS_DOCUMENT_REQUEST ===
        "undefined" ||
        typeof window.LORDBLESS_DOCUMENT_REQUEST.render !==
        "function"
    ) {

        alert(
            "The Document Request component is not available."
        );

        return;

    }


    /* -----------------------------------------------------
       INITIALISE ADMIN DOCUMENT DATA
    ----------------------------------------------------- */

    if (isAdminDocumentLocalDevelopment()) initialiseAdminDocumentData();


    /* -----------------------------------------------------
       GET CLIENTS WITHIN CURRENT DESK SCOPE
    ----------------------------------------------------- */

    const clients =
        getAdminClients();


    if (
        !Array.isArray(clients) ||
        !clients.length
    ) {

        alert(
            "No clients are currently available in your desk scope."
        );

        return;

    }


    /* -----------------------------------------------------
       SHARED DOCUMENT CATALOGUE
       ----------------------------------------------------- */

    const documentCatalogue = (window.LORDBLESS_DOCUMENT_TYPES || []).map(item => [item.id, item.name]);


    /* -----------------------------------------------------
       STEP 1 MODAL
    ----------------------------------------------------- */

    modalContent.innerHTML = `

        <div class="lbc-document-modal-content">


            <div class="lbc-document-modal-header">

                <div class="lbc-document-modal-title">

                    <span class="section-eyebrow">
                        DOCUMENT REQUEST · STEP 1
                    </span>

                    <h3>
                        Create Document Request
                    </h3>

                    <p>
                        Select the client, journey, document
                        and reason for the request.
                    </p>

                </div>

            </div>


            <form
                id="admin-document-request-setup-form"
            >


                <div class="lbc-form-grid">


                    <!-- CLIENT -->

                    <div class="lbc-form-field">

                        <label
                            for="admin-request-client"
                        >
                            Client
                        </label>

                        <select
                            id="admin-request-client"
                            name="clientId"
                            required
                        >

                            <option value="">
                                Select client
                            </option>

                            ${clients.map(client => `

                                <option
                                    value="${escapeHTML(client.id)}"
                                >
                                    ${escapeHTML(
                                        client.fullName ||
                                        client.name ||
                                        client.id
                                    )}
                                    ·
                                    ${escapeHTML(getAdminClientDisplayId(client))}
                                </option>

                            `).join("")}

                        </select>

                    </div>


                    ${isAdminDocumentLocalDevelopment() ? "" : `<div class="lbc-form-field">
                        <label for="admin-request-enquiry">Enquiry</label>
                        <select id="admin-request-enquiry" name="enquiryId" required disabled>
                            <option value="">Select client first</option>
                        </select>
                    </div>`}


                    <!-- JOURNEY -->

                    <div class="lbc-form-field">

                        <label
                            for="admin-request-journey"
                        >
                            Journey
                        </label>

                        <select
                            id="admin-request-journey"
                            name="transactionId"
                            ${isAdminDocumentLocalDevelopment() ? "required" : ""}
                        >

                            <option value="">
                                Select client first
                            </option>

                        </select>

                    </div>


                    <!-- DOCUMENT -->

                    <div class="lbc-form-field">

                        <label
                            for="admin-request-document"
                        >
                            Document Required
                        </label>

                        <select
                            id="admin-request-document"
                            name="documentType"
                            required
                        >

                            <option value="">
                                Select document
                            </option>

                            ${documentCatalogue.map(item => `

                                <option
                                    value="${escapeHTML(item[0])}"
                                >
                                    ${escapeHTML(item[1])}
                                </option>

                            `).join("")}

                        </select>

                    </div>


                    <div class="lbc-form-field" id="admin-request-custom-document-field" hidden>
                        <label for="admin-request-custom-document-name">Custom document name</label>
                        <input id="admin-request-custom-document-name" name="customDocumentName" type="text" maxlength="180" autocomplete="off">
                    </div>

                    <div class="lbc-form-field">
                        <label for="admin-request-requirement">Existing requirement (optional)</label>
                        <select id="admin-request-requirement" name="requirementId" disabled>
                            <option value="">No linked requirement</option>
                        </select>
                    </div>


                    <!-- REQUEST TYPE -->

                    <div class="lbc-form-field">

                        <label
                            for="admin-request-type"
                        >
                            Request Type
                        </label>

                        <select
                            id="admin-request-type"
                            name="requestType"
                            required
                        >

                            <option value="missing">
                                Missing document
                            </option>

                            <option value="replacement">
                                Replacement required
                            </option>

                            <option value="expired">
                                Expired / no longer valid
                            </option>

                            <option value="additional">
                                Additional document
                            </option>

                        </select>

                    </div>


                </div>


                <div
                    id="admin-request-setup-error"
                    class="lbc-document-form-error"
                    hidden
                ></div>


                <div class="lbc-document-modal-actions">


                    <button
                        type="button"
                        class="btn btn-secondary"
                        id="admin-request-setup-cancel"
                    >
                        Cancel
                    </button>


                    <button
                        type="submit"
                        class="btn btn-primary"
                    >
                        Continue
                    </button>


                </div>


            </form>

        </div>

    `;


    /* -----------------------------------------------------
       OPEN MODAL
    ----------------------------------------------------- */

    enquiryModal.classList.remove(
        "hidden"
    );


    /* -----------------------------------------------------
       GET FORM ELEMENTS
    ----------------------------------------------------- */

    const clientSelect =
        document.getElementById(
            "admin-request-client"
        );


    const journeySelect =
        document.getElementById(
            "admin-request-journey"
        );

    const enquirySelect = document.getElementById("admin-request-enquiry");
    const requirementSelect = document.getElementById("admin-request-requirement");
    const documentSelect = document.getElementById("admin-request-document");
    const customDocumentField = document.getElementById("admin-request-custom-document-field");
    const customDocumentInput = document.getElementById("admin-request-custom-document-name");
    const enquiriesById = new Map();
    const requirementsById = new Map();


    const form =
        document.getElementById(
            "admin-document-request-setup-form"
        );


    const cancelButton =
        document.getElementById(
            "admin-request-setup-cancel"
        );


    /* -----------------------------------------------------
       POPULATE JOURNEYS FOR SELECTED CLIENT
    ----------------------------------------------------- */

    function populateJourneyOptions(
        clientId
    ) {

        if (!journeySelect) {
            return;
        }


        const journeys =
            getAdminClientJourneys(
                clientId
            );


        if (
            !Array.isArray(journeys) ||
            !journeys.length
        ) {

            journeySelect.innerHTML = `

                <option value="">
                    No visible journey available
                </option>

            `;

            return;

        }


        journeySelect.innerHTML = `

            <option value="">
                Select journey
            </option>

            ${journeys.map(journey => `

                <option
                    value="${escapeHTML(journey.id)}"
                >

                    ${escapeHTML(
                        journey.title ||
                        "Client Journey"
                    )}

                    ·

                    ${escapeHTML(
                        journey.id
                    )}

                </option>

            `).join("")}

        `;

    }

    async function populateEnquiryOptions(clientId) {
        if (!enquirySelect) return;
        enquirySelect.disabled = true;
        enquirySelect.innerHTML = '<option value="">Loading enquiries…</option>';
        enquiriesById.clear();
        requirementSelect && (requirementSelect.disabled = true);
        if (!clientId) {
            enquirySelect.innerHTML = '<option value="">Select client first</option>';
            return;
        }
        try {
            const { data, error } = await lordblessSupabase.rpc("list_client_document_enquiries", { p_client_id: clientId });
            if (error) throw error;
            for (const enquiry of data || []) enquiriesById.set(enquiry.enquiry_id, enquiry);
            enquirySelect.innerHTML = data?.length
                ? '<option value="">Select the correct enquiry</option>' + data.map((item, index) => `<option value="${escapeHTML(item.enquiry_id)}">Enquiry ${index + 1} · ${escapeHTML(formatDate(item.created_at))}</option>`).join("")
                : '<option value="">No enquiry is available for this client</option>';
            enquirySelect.disabled = !data?.length;
        } catch (error) {
            enquirySelect.innerHTML = '<option value="">Unable to load enquiries</option>';
            const errorBox = document.getElementById("admin-request-setup-error");
            if (errorBox) {
                errorBox.textContent = error?.message || "The client's enquiries could not be loaded.";
                errorBox.hidden = false;
            }
        }
    }

    async function populateRequirementOptions() {
        if (!requirementSelect) return;
        const enquiryId = enquirySelect?.value;
        const documentType = documentSelect?.value;
        requirementSelect.disabled = true;
        requirementSelect.innerHTML = '<option value="">No linked requirement</option>';
        requirementsById.clear();
        if (!enquiryId || !documentType) return;
        const { data, error } = await lordblessSupabase
            .from("enquiry_requirements")
            .select("id, enquiry_id, document_type, document_name, status, required")
            .eq("enquiry_id", enquiryId)
            .eq("document_type", documentType);
        if (error) {
            const errorBox = document.getElementById("admin-request-setup-error");
            if (errorBox) {
                errorBox.textContent = error.message || "Requirements could not be loaded.";
                errorBox.hidden = false;
            }
            return;
        }
        for (const requirement of data || []) requirementsById.set(requirement.id, requirement);
        if (data?.length) {
            requirementSelect.innerHTML += data.map(item => `<option value="${escapeHTML(item.id)}">${escapeHTML(item.document_name || item.document_type)}${item.required ? " · Required" : " · Optional"}</option>`).join("");
            requirementSelect.disabled = false;
        }
    }


    /* -----------------------------------------------------
       CLIENT CHANGE
    ----------------------------------------------------- */

    if (clientSelect) {

        clientSelect.addEventListener(
            "change",
            event => {
                populateJourneyOptions(
                    event.target.value
                );
                void populateEnquiryOptions(event.target.value);
            }
        );

    }

    enquirySelect?.addEventListener("change", () => void populateRequirementOptions());
    documentSelect?.addEventListener("change", () => {
        const isCustom = documentSelect.value === "other_supporting_document";
        if (customDocumentField) customDocumentField.hidden = !isCustom;
        if (customDocumentInput) customDocumentInput.required = isCustom;
        void populateRequirementOptions();
    });


    /* -----------------------------------------------------
       CANCEL
    ----------------------------------------------------- */

    if (cancelButton) {

        cancelButton.addEventListener(
            "click",
            closeEnquiryModal
        );

    }


    /* -----------------------------------------------------
       STEP 1 SUBMIT → STEP 2
    ----------------------------------------------------- */

    if (form) {

        form.addEventListener(
            "submit",
            async event => {

                event.preventDefault();


                const formData =
                    new FormData(
                        form
                    );


                const clientId =
                    String(
                        formData.get(
                            "clientId"
                        ) ||
                        ""
                    );


                const transactionId =
                    String(
                        formData.get(
                            "transactionId"
                        ) ||
                        ""
                    );


                const documentType =
                    String(
                        formData.get(
                            "documentType"
                        ) ||
                        ""
                    );


                const requestType =
                    String(
                        formData.get(
                            "requestType"
                        ) ||
                        "missing"
                    );

                const enquiryId = String(formData.get("enquiryId") || "");
                const requirementId = String(formData.get("requirementId") || "") || null;
                const customDocumentName = String(formData.get("customDocumentName") || "").trim();


                const client =
                    clients.find(
                        item =>
                            item.id ===
                            clientId
                    ) ||
                    null;


                const journey =
                    getAdminClientJourneys(
                        clientId
                    ).find(
                        item =>
                            item.id ===
                            transactionId
                    ) ||
                    null;


                const catalogueItem =
                    documentCatalogue.find(
                        item =>
                            item[0] ===
                            documentType
                    );

                const selectedEnquiry = enquiriesById.get(enquiryId);
                const requiresEnquiry = !isAdminDocumentLocalDevelopment() && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(clientId);
                const selectedRequirement = requirementId ? requirementsById.get(requirementId) : null;
                const documentName = documentType === "other_supporting_document"
                    ? customDocumentName
                    : catalogueItem?.[1] || "";


                /* -----------------------------------------
                   VALIDATION
                ----------------------------------------- */

                if (
                    !client ||
                    (requiresEnquiry && !selectedEnquiry) ||
                    (isAdminDocumentLocalDevelopment() && !journey) ||
                    !catalogueItem ||
                    !documentName ||
                    (requirementId && !selectedRequirement)
                ) {

                    const errorBox =
                        document.getElementById(
                            "admin-request-setup-error"
                        );


                    if (errorBox) {

                        errorBox.textContent =
                        "Select a valid client and enquiry, and choose a document. Select a journey in local mock mode. Enter the custom document name when requested.";

                        errorBox.hidden =
                            false;

                    }

                    return;

                }


                /* -----------------------------------------
                   CREATE REQUIREMENT OBJECT

                   This is NOT a new permanent document.

                   It is a journey-specific requirement
                   that will be linked to the client's
                   permanent document library later.
                ----------------------------------------- */

                const requirement = {
                    requirementId: selectedRequirement?.id || null,
                    documentType: catalogueItem[0],
                    name: documentName,
                    status: selectedRequirement?.status || "required"
                };
                const requestJourney = { ...(journey || {}), enquiryId: enquiryId || null };


                /* -----------------------------------------
                   STEP 2
                ----------------------------------------- */

                modalContent.innerHTML = `

                    <div
                        class="lbc-document-modal-content"
                    >


                        <div
                            class="lbc-document-modal-header"
                        >

                            <div
                                class="lbc-document-modal-title"
                            >

                                <span
                                    class="section-eyebrow"
                                >
                                    DOCUMENT REQUEST · STEP 2
                                </span>


                                <h3>
                                    Request
                                    ${escapeHTML(
                                        requirement.name
                                    )}
                                </h3>


                                <p>

                                    ${escapeHTML(
                                        client.fullName ||
                                        client.name ||
                                        client.id
                                    )}

                                    ·

                                    ${escapeHTML(
                                        requestJourney.title ||
                                        requestJourney.id
                                    )}

                                </p>

                            </div>

                        </div>


                        <div
                            id="admin-d4-request-container"
                        ></div>


                    </div>

                `;


                const container =
                    document.getElementById(
                        "admin-d4-request-container"
                    );


                if (!container) {
                    return;
                }


                /* -----------------------------------------
                   OPEN EXISTING REQUEST COMPOSER
                ----------------------------------------- */

                window
                    .LORDBLESS_DOCUMENT_REQUEST
                    .render(
                        container,
                        client,
                        requestJourney,
                        requirement,
                        requestType
                    );

            }
        );

    }

}

/* =========================================================
   CLOSE DOCUMENT MODAL
========================================================= */

function closeAdminDocumentModal() {

    enquiryModal.classList.add("hidden");

    if (modalContent) {
        modalContent.innerHTML = "";
    }
}


/* =========================================
   DASHBOARD
========================================= */

function getRecentEnquiries(enquiries, limit = 5) {
    return enquiries
        .map((enquiry, index) => ({ enquiry, index }))
        .sort((left, right) => {
            const leftTime = Date.parse(left.enquiry.submittedAt || left.enquiry.submitted_at || left.enquiry.submission_timestamp || left.enquiry.createdAt || left.enquiry.created_at || "") || 0;
            const rightTime = Date.parse(right.enquiry.submittedAt || right.enquiry.submitted_at || right.enquiry.submission_timestamp || right.enquiry.createdAt || right.enquiry.created_at || "") || 0;
            return rightTime - leftTime || left.index - right.index;
        })
        .slice(0, limit)
        .map(item => item.enquiry);
}

async function loadAdminDashboardSummary() {
    const user = getCurrentUser();
    if (!user?.id) return;

    const cache = LORDBLESS_ADMIN_DASHBOARD_SUMMARY_CACHE;
    if (cache.userId === user.id && cache.loadedAt && Date.now() - cache.loadedAt < 15000) {
        if (state.currentView === "dashboard") applyDashboardSummaryValues(cache.values);
        return;
    }
    if (cache.userId === user.id && cache.promise) return cache.promise;

    const tasks = [];
    const addCount = (key, load) => tasks.push({ key, load });
    const has = permission => hasPermission(user, permission);

    if (has("clients.read") && has("finance.read")) addCount("clients", async () => {
        const { data, error } = await lordblessSupabase.from("client_assessment_payments")
            .select("client_id").eq("status", "paid").eq("verification_status", "verified");
        if (error) throw error;
        return { count: new Set((data || []).map(payment => payment.client_id).filter(Boolean)).size };
    });
    if (has("journeys.read")) addCount("journeys", () => lordblessSupabase
        .from("client_journeys_internal_access").select("id", { count: "exact", head: true })
        .eq("operational_status", "active"));
    if (has("applications.read")) addCount("assessments", async () => {
        const { data, error } = await lordblessSupabase.rpc("list_client_assessment_queue");
        if (error) throw error;
        const awaiting = (data || []).filter(record => (record.enquiries || []).some(enquiry => {
            const rawServices = Array.isArray(enquiry.services) && enquiry.services.length
                ? enquiry.services
                : enquiry.service ? (Array.isArray(enquiry.service) ? enquiry.service : [enquiry.service]) : [];
            const inferredServices = ["education", "careers", "travel", "business", "mobility", "general"]
                .filter(key => enquiry[key] && typeof enquiry[key] === "object");
            const requested = rawServices.length ? rawServices.map(String)
                : inferredServices.length ? inferredServices
                    : [enquiry.is_education ? "education" : "general"];
            return requested.some(service => !(enquiry.service_decisions || []).some(decision => decision.service_code === service));
        }));
        return { count: awaiting.length };
    });
    if (has("documents.review")) addCount("documents", () => {
        if (isAdminDocumentLocalDevelopment()) {
            return { count: getAdminDocumentWorkspaceData().documents.filter(document => document.status === "reviewing").length };
        }
        return lordblessSupabase.from("client_documents").select("id", { count: "exact", head: true })
            .eq("status", "reviewing");
    });
    if (has("finance.read")) addCount("payments", async () => {
        const [assessmentResult, centralResult] = await Promise.all([
            lordblessSupabase.from("client_assessment_payments")
                .select("id", { count: "exact", head: true })
                .not("status", "in", "(paid,cancelled)"),
            lordblessSupabase.rpc("list_admin_client_service_payments")
        ]);

        if (assessmentResult.error) throw assessmentResult.error;
        if (centralResult.error) throw centralResult.error;

        const requests = centralResult.data?.requests;

        if (!Array.isArray(requests)) {
            throw new Error("Service payment requests could not be loaded.");
        }

        const outstandingCount = requests.filter(item => {
            const request = item.record || item;
            return !["paid", "cancelled"].includes(request.status);
        }).length;

        return {
            count: (assessmentResult.count || 0) + outstandingCount
        };
    });
    if (has("consultations.manage")) addCount("appointments", () => lordblessSupabase
        .from("client_appointments").select("id", { count: "exact", head: true })
        .eq("status", "scheduled").gte("starts_at", new Date().toISOString()));
    if (has("followups.read")) addCount("overdueFollowups", () => lordblessSupabase
        .from("portal_followups").select("id", { count: "exact", head: true })
        .lt("due_date", new Date().toISOString().slice(0, 10))
        .not("status", "in", "(completed,cancelled)"));

    const startedForUser = user.id;
    cache.userId = startedForUser;
    cache.promise = Promise.all(tasks.map(async task => {
        try {
            const result = await task.load();
            if (result?.error) throw result.error;
            return [task.key, { value: Number(result?.count || 0), error: false }];
        } catch (error) {
            console.warn(`LORDBLESS ADMIN DASHBOARD ${task.key.toUpperCase()} SUMMARY UNAVAILABLE:`, error);
            return [task.key, { value: "Unavailable", error: true }];
        }
    })).then(results => {
        if (state.authUser?.id !== startedForUser) return;
        cache.promise = null;
        cache.loadedAt = Date.now();
        cache.values = Object.fromEntries(results);
        if (state.currentView === "dashboard") applyDashboardSummaryValues(cache.values);
    });

    return cache.promise;
}

function applyDashboardSummaryValues(values) {
    Object.entries(values || {}).forEach(([key, result]) => {
        const element = appContent.querySelector(`[data-dashboard-metric="${key}"]`);
        if (!element) return;
        element.textContent = String(result.value);
        element.title = result.error ? "This count is currently unavailable." : "";
    });
}

function renderDashboard() {
    const user = getCurrentUser();
    const canReadEnquiries = hasAdminViewPermission(user, "enquiries");
    const hasLiveEnquiryData = canReadEnquiries && state.enquiryDataSource === "supabase";
    const enquiries = hasLiveEnquiryData ? state.enquiries : [];
    const enquiryMetricValue = hasLiveEnquiryData ? null : state.enquiryDataSource === "loading" ? "Loading" : "Unavailable";
    const total = enquiries.length;
    const newCount = enquiries.filter(enquiry => enquiry.status === "new").length;
    const reviewingCount = enquiries.filter(enquiry => enquiry.status === "reviewing").length;
    const contactedCount = enquiries.filter(enquiry => enquiry.status === "contacted").length;
    const recentEnquiries = getRecentEnquiries(enquiries);
    const metrics = [
        ["enquiries", "New Enquiries", canReadEnquiries ? (hasLiveEnquiryData ? newCount : enquiryMetricValue) : "—", "New submissions to review", "enquiries", "✉", "enquiries.read"],
        ["clients", "Registered Clients", hasPermission(user, "finance.read") ? "Loading" : "Unavailable", "Initial assessment payment verified", "clients", "♙", "clients.read"],
        ["journeys", "Active Journeys", "Loading", "Journeys currently in progress", "clients", "➜", "journeys.read"],
        ["payments", "Payment Follow-up", "Loading", "Open assessment and service requests", "finance", "¤", "finance.read"]
    ].filter(([key, , , , view, , permission]) =>
        (key !== "enquiries" || hasAdminViewPermission(user, "enquiries")) &&
        hasAdminViewPermission(user, view) && hasPermission(user, permission)
    );
    const attention = [
        ["assessments", "Assessments requiring attention", "assessments"],
        ["documents", "Documents awaiting review", "documents"],
        ["appointments", "Upcoming appointments", "clients"],
        ["overdueFollowups", "Overdue follow-ups", "followups"]
    ].filter(([, , view]) => hasAdminViewPermission(user, view));

    appContent.innerHTML = `
        <section class="dashboard-primary-grid" aria-label="Operational summary">
            ${metrics.map(([key, label, initial, description, view, icon]) => `
                <button type="button" class="dashboard-primary-card" data-dashboard-view="${view}">
                    <span class="dashboard-primary-icon" aria-hidden="true">${icon}</span>
                    <span class="dashboard-primary-label">${label}</span>
                    <strong ${key !== "enquiries" ? `data-dashboard-metric="${key}"` : ""} aria-live="polite">${initial}</strong>
                    <small>${description}</small>
                </button>`).join("")}
        </section>
        ${canReadEnquiries && hasLiveEnquiryData ? `
            <div class="dashboard-enquiry-breakdown" aria-label="Enquiry status summary">
                <span>${total} total enquiries</span><span>${reviewingCount} under review</span><span>${contactedCount} contacted</span>
            </div>` : ""}
        ${attention.length ? `
            <section class="dashboard-overview" aria-labelledby="dashboard-attention-title">
                <div class="dashboard-overview-heading"><div><h2 id="dashboard-attention-title">Needs Attention</h2><p>Current work requiring a staff action.</p></div></div>
                <div class="dashboard-attention-grid">${attention.map(([key, label, view]) => `
                    <button type="button" class="dashboard-attention-card" data-dashboard-view="${view}">
                        <span>${label}</span><strong data-dashboard-metric="${key}" aria-live="polite">Loading</strong>
                    </button>`).join("")}</div>
            </section>` : ""}
        ${canReadEnquiries && !hasLiveEnquiryData ? `
            <section class="section" role="status"><p>${state.enquiryDataSource === "loading" ? "Loading live enquiries from Supabase…" : "Live enquiry data is unavailable. No fixture records are shown on the dashboard."}</p>${state.enquiryDataSource === "error" ? `<p>${escapeHTML(state.enquiryLoadError)}</p>` : ""}</section>` : ""}
        ${hasLiveEnquiryData ? `<section class="section dashboard-recent-enquiries">
            <div class="section-header"><div><h2 class="section-title">Recent Enquiries</h2><div class="section-subtitle">Newest submissions received by LORDBLESS.</div></div><button class="button button-secondary" id="view-all-enquiries" type="button">View All</button></div>
            <div class="table-wrapper">${enquiryTable(recentEnquiries)}</div>
        </section>` : ""}
    `;

    appContent.querySelectorAll("[data-dashboard-view]").forEach(button => button.addEventListener("click", () => {
        state.currentView = button.dataset.dashboardView;
        renderView(state.currentView);
    }));
    document.getElementById("view-all-enquiries")?.addEventListener("click", () => {
        state.currentView = "enquiries";
        state.statusFilter = "all";
        renderView("enquiries");
    });
    attachEnquiryRows();
    void loadAdminDashboardSummary();
}

/* =========================================
   ENQUIRIES
========================================= */

function renderEnquiries() {

    const filtered =
        getFilteredEnquiries();


    appContent.innerHTML = `

        <section class="section">

            ${renderEnquiryDataNotice()}

            <div class="section-header">

                <div>

                    <h2 class="section-title">
                        All Enquiries
                    </h2>

                    <div class="section-subtitle">
                        Search and manage LORDBLESS client enquiries.
                    </div>

                </div>

            </div>


            <div class="toolbar">

                <input
                    id="enquiry-search"
                    class="search-input"
                    type="search"
                    placeholder="Search reference, client, email or service..."
                    value="${escapeHTML(
                        state.search
                    )}"
                >


                <select
                    id="status-filter"
                    class="filter-select"
                >

                    <option value="all">
                        All statuses
                    </option>

                    ${LORDBLESS_MOCK_DATA
                        .statuses
                        .map(
                            status => `

                                <option
                                    value="${escapeHTML(
                                        status
                                    )}"
                                >

                                    ${escapeHTML(
                                        LORDBLESS_STATUS_LABELS[
                                            status
                                        ] ||
                                        status
                                    )}

                                </option>

                            `
                        )
                        .join("")
                    }

                </select>

            </div>


            <div class="table-wrapper">

                ${enquiryTable(
                    filtered
                )}

            </div>

        </section>

    `;


    const searchInput =
        document.getElementById(
            "enquiry-search"
        );


    const statusFilter =
        document.getElementById(
            "status-filter"
        );


    statusFilter.value =
        state.statusFilter;


    searchInput.addEventListener(
        "input",
        event => {

            state.search =
                event.target.value;

            renderEnquiries();

        }
    );


    statusFilter.addEventListener(
        "change",
        event => {

            state.statusFilter =
                event.target.value;

            renderEnquiries();

        }
    );


    attachEnquiryRows();

}


async function updateAdminEnquiryStatus(enquiry, nextStatus) {

    const allowedStatuses = Array.isArray(LORDBLESS_MOCK_DATA.statuses)
        ? LORDBLESS_MOCK_DATA.statuses
        : [];

    if (!enquiry || !allowedStatuses.includes(nextStatus)) {
        return { ok: false, error: "Choose a valid enquiry status." };
    }

    if (!hasPermission(getCurrentUser(), "enquiries.write")) {
        return { ok: false, error: "You do not have permission to update enquiries." };
    }

    const previousStatus = enquiry.status;

    try {
        if (state.enquiryDataSource === "supabase") {
            const { data, error } = await lordblessSupabase.rpc(
                "update_enquiry_status",
                {
                    p_enquiry_id: enquiry.id,
                    p_status: nextStatus
                }
            );

            if (error) throw error;
            if (data !== nextStatus) {
                throw new Error("The enquiry status was not confirmed as saved.");
            }
        } else if (
            window.location.protocol !== "file:" &&
            !["localhost", "127.0.0.1", "::1"].includes(window.location.hostname)
        ) {
            throw new Error("Enquiry status persistence is unavailable until the status update migration is applied.");
        }

        enquiry.status = nextStatus;
        state.enquiries = state.enquiries.map(item =>
            item.id === enquiry.id ? { ...item, status: nextStatus } : item
        );

        if (["dashboard", "enquiries"].includes(state.currentView)) {
            renderView(state.currentView);
        }

        return { ok: true };
    } catch (error) {
        enquiry.status = previousStatus;
        return { ok: false, error: error?.message || String(error) };
    }
}


window.LORDBLESS_ADMIN_UPDATE_ENQUIRY_STATUS = updateAdminEnquiryStatus;


/* =========================================
   FILTER ENQUIRIES
========================================= */

function getFilteredEnquiries() {

    const search =
        state.search
            .trim()
            .toLowerCase();


    return getRecentEnquiries(state.enquiries, state.enquiries.length).filter(
        enquiry => {

            const matchesStatus =
                state.statusFilter === "all" ||
                enquiry.status ===
                    state.statusFilter;


            if (!matchesStatus) {

                return false;

            }


            if (!search) {

                return true;

            }


            const searchable = [

                enquiry.reference,

                enquiry.client.fullName,

                enquiry.client.email,

                enquiry.client.whatsapp,

                enquiry.client.currentCountry,

                ...(enquiry.services || []),

                enquiry.journey.destination

            ]
                .join(" ")
                .toLowerCase();


            return searchable.includes(
                search
            );

        }
    );

}


/* =========================================
   ENQUIRY TABLE
========================================= */

function enquiryTable(
    enquiries
) {

    if (!enquiries.length) {

        return `

            <div class="empty-state">

                <div class="empty-state-title">
                    No enquiries found
                </div>

                <div class="empty-state-text">
                    Try changing your search or filter.
                </div>

            </div>

        `;

    }


    return `

        <table class="enquiry-table">

            <thead>

                <tr>

                    <th>
                        Reference
                    </th>

                    <th>
                        Client
                    </th>

                    <th>
                        Service
                    </th>

                    <th>
                        Destination
                    </th>

                    <th>
                        Status
                    </th>

                    <th>
                        Date
                    </th>

                    <th>
                        Action
                    </th>

                </tr>

            </thead>


            <tbody>

                ${enquiries
                    .map(
                        enquiry => `

                            <tr
                                class="enquiry-row"
                                data-reference="${escapeHTML(
                                    enquiry.reference
                                )}"
                            >

                                <td>

                                    <strong>
                                        ${escapeHTML(
                                            enquiry.reference
                                        )}
                                    </strong>

                                </td>


                                <td>
                                    ${escapeHTML(
                                        enquiry.client.fullName
                                    )}
                                </td>


                                <td>
                                    ${escapeHTML(
                                        formatServices(
                                            enquiry.services
                                        )
                                    )}
                                </td>


                                <td>${escapeHTML(getEnquiryDestination(enquiry) || "—")}</td>


                                <td>
                                    <select
                                        class="filter-select enquiry-status-select"
                                        data-enquiry-status
                                        data-enquiry-reference="${escapeHTML(enquiry.reference || "")}"
                                        aria-label="Update status for ${escapeHTML(enquiry.reference || "this enquiry")}"
                                        ${hasPermission(getCurrentUser(), "enquiries.write") ? "" : "disabled"}
                                    >
                                        ${LORDBLESS_MOCK_DATA.statuses.map(status => `
                                            <option value="${escapeHTML(status)}" ${enquiry.status === status ? "selected" : ""}>
                                                ${escapeHTML(LORDBLESS_STATUS_LABELS[status] || status)}
                                            </option>
                                        `).join("")}
                                    </select>
                                    <span data-enquiry-status-message role="status" aria-live="polite"></span>
                                </td>


                                <td>
                                    ${formatAdminDate(
                                        enquiry.createdAt
                                    )}
                                </td>

                                <td>
                                    <button
                                        type="button"
                                        class="button button-secondary"
                                        data-view-enquiry
                                        data-enquiry-reference="${escapeHTML(
                                            enquiry.reference || ""
                                        )}"
                                        aria-label="View enquiry details for ${escapeHTML(
                                            enquiry.reference || "this enquiry"
                                        )}"
                                    >
                                        VIEW ENQUIRY
                                    </button>
                                </td>

                            </tr>

                        `
                    )
                    .join("")
                }

            </tbody>

        </table>

    `;

}

function getEnquiryDestination(enquiry = {}) {
    const journey = enquiry.journey && typeof enquiry.journey === "object" ? enquiry.journey : {};
    const travel = enquiry.travel && typeof enquiry.travel === "object" ? enquiry.travel : {};
    const education = enquiry.education && typeof enquiry.education === "object" ? enquiry.education : {};
    const destination =
        journey.destination || enquiry.destination || travel.destination ||
        education.destination || enquiry.mobility?.destination || "";
    if (destination && typeof destination === "object") {
        return [destination.city, destination.region, destination.country, destination.name]
            .filter(Boolean).join(", ").trim();
    }
    return String(destination || "").trim();
}

function formatAdminDate(value) {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("en-GB", {
        day: "2-digit", month: "short", year: "numeric"
    });
}


/* =========================================
   ENQUIRY OPENING
========================================= */

function attachEnquiryRows() {

    document.querySelectorAll("[data-enquiry-status]").forEach(select => {
        select.addEventListener("click", event => event.stopPropagation());
        select.addEventListener("change", async () => {
            const enquiry = state.enquiries.find(item =>
                item.reference === select.dataset.enquiryReference
            );
            const previousStatus = enquiry?.status || "new";
            const message = select.parentElement?.querySelector("[data-enquiry-status-message]");
            if (!enquiry) return;

            select.disabled = true;
            if (message) message.textContent = "Saving…";

            const result = await updateAdminEnquiryStatus(enquiry, select.value);
            if (!result.ok) {
                select.value = previousStatus;
                select.disabled = !hasPermission(getCurrentUser(), "enquiries.write");
                if (message) message.textContent = result.error;
                return;
            }

            if (message) message.textContent = "Saved";
        });
    });

    document
        .querySelectorAll("[data-view-enquiry]")
        .forEach(button => {

            button.addEventListener(
                "click",
                event => {
                    event.preventDefault();
                    event.stopPropagation();
                    openAdminEnquiryClient(
                        button.dataset.enquiryReference
                    );
                }
            );

        });

}


function getEnquiryClientId(enquiry) {
    return String(
        enquiry?.client_id ||
        enquiry?.client?.id ||
        ""
    ).trim();
}

function isAutosEnquiryRecord(enquiry = {}) {
    const services = Array.isArray(enquiry.services)
        ? enquiry.services
        : [enquiry.services || enquiry.service].filter(Boolean);
    const identity = [
        ...services,
        enquiry.business?.businessType,
        enquiry.business?.productCategory,
        enquiry.businessType
    ].filter(Boolean).join(" ").toLowerCase();
    return identity.includes("autos") || identity.includes("vehicle sourcing");
}


function isSupabaseClientId(clientId) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
        .test(String(clientId || ""));
}


async function loadClientPortalAccount(clientId) {
    const { data, error } = await lordblessSupabase
        .from("client_accounts")
        .select("client_id, auth_user_id, access_status")
        .eq("client_id", clientId)
        .maybeSingle();

    if (error) throw error;
    return data || null;
}


function renderAdminEnquiryClientView(enquiry, portalState) {
    if (
        !window.LORDBLESS_CLIENT_DETAILS ||
        typeof window.LORDBLESS_CLIENT_DETAILS.renderEnquiry !== "function"
    ) {
        modalContent.innerHTML = `
            <div class="empty-state" role="alert">
                Client Details could not be loaded.
            </div>
        `;
        return;
    }

    const clientId = getEnquiryClientId(enquiry);
    const hasPersistentClient = isSupabaseClientId(clientId);
    const autosEnquiry = isAutosEnquiryRecord(enquiry);

    const clientDocuments = portalState?.clientDocuments || [];
    const documentAttentionCount = clientDocuments.filter(document => {
        const status = String(document.status || document.review_status || "uploaded").toLowerCase();
        if (status === "rejected") return true;
        if (status !== "approved") return false;
        const expiryDate = document.expiry_date || document.expires_at || document.expiryDate || "";
        return Boolean(expiryDate) && getAdminDocumentValidityStatus({ expiryDate }).value !== "normal";
    }).length;

    window.LORDBLESS_CLIENT_DETAILS.renderEnquiry(
        modalContent,
        {
            enquiry,
            client: enquiry.client || {},
            clientId: getEnquiryClientId(enquiry),
            linkedEnquiries: enquiry.linkedEnquiries || [],
            canOpenClientProfile: hasPermission(getCurrentUser(), "clients.read"),
            entryPoint: portalState?.entryPoint || "enquiries",
            assignedJourneys: portalState?.assignedJourneys || getAdminClientJourneys(clientId),
            canReadProfessionalAssessment: hasPermission(getCurrentUser(), "applications.read"),
            canReadApplications: hasPersistentClient && hasPermission(getCurrentUser(), "applications.read"),
            canWriteApplications: hasPersistentClient && hasPermission(getCurrentUser(), "applications.write"),
            canReadFinance: hasPermission(getCurrentUser(), "finance.read"),
            canReadJourneys: hasPermission(getCurrentUser(), "journeys.read") || hasPermission(getCurrentUser(), "autos.manage"),
            canWriteJourneys: hasPermission(getCurrentUser(), "journeys.write") || hasPermission(getCurrentUser(), "autos.manage"),
            portalState: portalState || {},
            canReadAssessment: !autosEnquiry && hasPersistentClient && hasPermission(getCurrentUser(), "finance.read"),
            canCreateAssessment: !autosEnquiry && hasPersistentClient && hasPermission(getCurrentUser(), "finance.requests"),
            canScheduleConsultation: !autosEnquiry && hasPersistentClient && hasPermission(getCurrentUser(), "consultations.manage"),
            canCompleteConsultation: !autosEnquiry && hasPersistentClient && hasPermission(getCurrentUser(), "consultations.manage"),
            assessmentPayment: autosEnquiry ? null : portalState?.assessmentPayment || null,
            consultationMeeting: autosEnquiry ? null : portalState?.consultationMeeting || null,
            serviceAgreementStatus: portalState?.serviceAgreementStatus || null,
            serviceAgreementError: portalState?.serviceAgreementError || "",
            assessmentError: portalState?.assessmentError || "",
            appointments: portalState?.appointments || [],
            appointmentError: portalState?.appointmentError || "",
            canManageAppointments: !autosEnquiry && hasPersistentClient && hasPermission(getCurrentUser(), "consultations.manage"),
            canReadMessages: hasPersistentClient && (hasPermission(getCurrentUser(), "messages.read") || hasPermission(getCurrentUser(), "consultations.manage")),
            clientMessages: portalState?.clientMessages || [],
            clientMessageError: portalState?.clientMessageError || "",
            professionalAssessments: portalState?.professionalAssessments || [],
            clientQuestionnaires: portalState?.clientQuestionnaires || [],
            professionalAssessmentHistory: portalState?.professionalAssessmentHistory || [],
            professionalAssessmentError: portalState?.professionalAssessmentError || "",
            clientDocuments,
            documentAttentionCount,
            documentRequests: portalState?.documentRequests || [],
            documentError: portalState?.documentError || "",
            canReadDocuments: Boolean(portalState?.canReadDocuments),
            clientFollowups: portalState?.clientFollowups || [],
            followupError: portalState?.followupError || "",
            canReadFollowups: hasPersistentClient && Boolean(portalState?.canReadFollowups),
            canWriteFollowups: hasPersistentClient && Boolean(portalState?.canWriteFollowups)
        }
    );

    const autosCustomerPortal = modalContent.querySelector("[data-autos-customer-portal]");
    if (autosEnquiry && autosCustomerPortal && window.LORDBLESS_AUTOS_CUSTOMER_ADMIN?.mount) {
        window.LORDBLESS_AUTOS_CUSTOMER_ADMIN.mount(autosCustomerPortal, {
            clientId,
            enquiryId: enquiry.id,
            clientName: enquiry.client?.full_name || enquiry.client?.fullName || enquiry.client_name || "Client",
            enquiryReference: enquiry.reference || enquiry.enquiry_reference || enquiry.id
        });
    }

    bindAdminAssessmentActions(enquiry, portalState || {});

    if (isSupabaseClientId(clientId) && (hasPermission(getCurrentUser(), "journeys.read") || hasPermission(getCurrentUser(), "autos.manage"))) {
        renderAdminJourneyPanel(clientId);
    }
    if (isSupabaseClientId(clientId) && hasPermission(getCurrentUser(), "applications.read")) {
        renderAdminApplicationsPanel(clientId);
    }

    modalContent.querySelector("[data-client-open-documents]")?.addEventListener("click", event => {
        const button = event.currentTarget;
        const targetClientId = button.dataset.clientId;
        if (!targetClientId) return;
        enquiryModal.classList.add("hidden");
        LORDBLESS_ADMIN_DOCUMENT_STATE.clientFilter = targetClientId;
        renderView("documents");
    });

    const createButton = modalContent.querySelector(
        '[data-client-portal-action="create"]'
    );
    if (createButton) createButton.addEventListener("click", async event => {
        event.preventDefault();
        event.stopPropagation();

        const clientId = createButton.dataset.clientId;
        const activeReference =
            enquiryModal.dataset.clientDetailsReference;
        const message = modalContent.querySelector(
            "[data-client-portal-message]"
        );
        createButton.disabled = true;
        if (message) message.textContent = "Creating Client Portal access…";

        try {
            const result = await requestClientPortalAccess(clientId, "create", {
                ensureAssessment: !isAutosEnquiryRecord(enquiry)
            });
            const portalAccount = await loadClientPortalAccount(clientId);
            const assessmentState = await loadAdminAssessmentState(clientId, {
                includeConsultation: !isAutosEnquiryRecord(enquiry), isAutos: isAutosEnquiryRecord(enquiry), enquiryId: enquiry.id
            });
            if (
                enquiryModal.classList.contains("hidden") ||
                enquiryModal.dataset.clientDetailsReference !== activeReference
            ) return;

            const outcome = result?.already_linked
                ? "Portal access is already linked to this client."
                : result?.existing_auth_user_linked
                    ? "The existing Auth account has been linked to this client."
                    : "The Client Portal invitation was created.";

            renderAdminEnquiryClientView(enquiry, {
                ...portalState,
                ...assessmentState,
                account: portalAccount,
                canCreate: false,
                canResend: Boolean(
                    portalState.canManageAccess &&
                    portalAccount?.access_status === "invited"
                ),
                message: result?.assessmentRequestError
                    ? `${outcome} Initial assessment request could not be ensured: ${result.assessmentRequestError}`
                    : result?.assessmentRequestSkipped
                        ? `${outcome} Finance payment-request permission is required to ensure the assessment request.`
                        : assessmentState.assessmentPayment || result?.assessmentPayment
                            ? `${outcome} Initial assessment payment request is ready in Finance.`
                            : assessmentState.assessmentError
                                ? `${outcome} Assessment request status: ${assessmentState.assessmentError}`
                                : outcome
            });
        } catch (error) {
            if (
                enquiryModal.classList.contains("hidden") ||
                enquiryModal.dataset.clientDetailsReference !== activeReference
            ) return;

            if (message) {
                message.textContent = error?.message ||
                    "Unable to create Client Portal access.";
            }
            createButton.disabled = false;
        }
    });

    const resendButton = modalContent.querySelector(
        '[data-client-portal-action="resend-invitation"]'
    );
    if (resendButton) resendButton.addEventListener("click", async event => {
        event.preventDefault();
        event.stopPropagation();

        const clientId = resendButton.dataset.clientId;
        const activeReference =
            enquiryModal.dataset.clientDetailsReference;
        const message = modalContent.querySelector(
            "[data-client-portal-message]"
        );
        resendButton.disabled = true;
        resendButton.textContent = "SENDING ACCOUNT EMAIL…";
        if (message) message.textContent = "Sending a fresh invitation or password recovery link…";

        try {
            const result = await requestClientPortalAccess(
                clientId,
                "resend_invitation"
            );
            const portalAccount = await loadClientPortalAccount(clientId);
            if (
                enquiryModal.classList.contains("hidden") ||
                enquiryModal.dataset.clientDetailsReference !== activeReference
            ) return;

            renderAdminEnquiryClientView(enquiry, {
                ...portalState,
                account: portalAccount,
                canCreate: false,
                canResend: Boolean(
                    portalState.canManageAccess &&
                    portalAccount?.access_status === "invited"
                ),
                message: result?.invitation_resent
                    ? "A fresh Client Portal invitation was sent."
                    : result?.password_recovery_sent
                        ? "This account has already confirmed its email. A password recovery link was sent."
                    : "The invitation request was processed."
            });
        } catch (error) {
            if (
                enquiryModal.classList.contains("hidden") ||
                enquiryModal.dataset.clientDetailsReference !== activeReference
            ) return;

            if (message) {
                message.textContent = error?.message ||
                    "Unable to resend the Client Portal invitation.";
            }
            resendButton.disabled = false;
            resendButton.textContent = "RESEND INVITATION";
        }
    });
}

async function loadAdminClientMessages(clientId) {
    const user = getCurrentUser();
    const canReadConsultationMessages = hasPermission(user, "messages.read");
    const canReadAppointmentMessages = hasPermission(user, "consultations.manage");
    const loads = [];

    if (canReadConsultationMessages) {
        loads.push(lordblessSupabase.from("client_consultation_notifications")
            .select("id, client_id, event_type, title, message, created_at, read_at")
            .eq("client_id", clientId)
            .order("created_at", { ascending: false }));
    }
    if (canReadAppointmentMessages) {
        loads.push(lordblessSupabase.from("client_appointment_notifications")
            .select("id, client_id, event_type, title, message, created_at, read_at")
            .eq("client_id", clientId)
            .order("created_at", { ascending: false }));
    }
    if (!loads.length) return { messages: [], error: "Message permission is required." };

    const results = await Promise.all(loads);
    const errors = results.filter(result => result.error).map(result => result.error.message || "Message history could not be loaded.");
    const messages = results.flatMap(result => (result.data || []).map(item => ({
        ...item,
        createdAt: item.created_at,
        readAt: item.read_at,
        type: item.event_type
    }))).sort((left, right) => (Date.parse(right.createdAt || "") || 0) - (Date.parse(left.createdAt || "") || 0));
    return { messages, error: errors.join(" ") };
}


async function loadAdminAssessmentState(clientId, { includeConsultation = true, isAutos = false, enquiryId = null } = {}) {
    isAutos = isAutos || (hasPermission(getCurrentUser(), "autos.manage") && state.enquiries.some(enquiry =>
        getEnquiryClientId(enquiry) === clientId && isAutosEnquiryRecord(enquiry)
    ));
    const scopedEnquiryId = isAutos
        ? enquiryId || state.enquiries.find(enquiry => getEnquiryClientId(enquiry) === clientId && isAutosEnquiryRecord(enquiry))?.id || null
        : null;
    const result = {
        assessmentPayment: null,
        consultationMeeting: null,
        assessmentError: "",
        appointments: [],
        appointmentError: "",
        clientDocuments: [],
        documentRequests: [],
        documentError: "",
        canReadDocuments: hasPermission(getCurrentUser(), "documents.read") || (isAutos && hasPermission(getCurrentUser(), "autos.manage")),
        clientFollowups: [],
        serviceAgreementStatus: null,
        serviceAgreementError: "",
        followupError: "",
        canReadFollowups: hasPermission(getCurrentUser(), "followups.read") || (isAutos && hasPermission(getCurrentUser(), "autos.manage")),
        canWriteFollowups: hasPermission(getCurrentUser(), "followups.write") || (isAutos && hasPermission(getCurrentUser(), "autos.manage"))
    };
    result.professionalAssessments = [];
    result.clientQuestionnaires = [];
    result.professionalAssessmentHistory = [];
    result.professionalAssessmentError = "";
    if (isSupabaseClientId(clientId) && hasPermission(getCurrentUser(), "clients.read")) {
        const { data: agreementStatus, error: agreementError } = await lordblessSupabase.rpc("admin_client_service_agreement_status", { p_client_id: clientId });
        if (agreementError) result.serviceAgreementError = agreementError.message || "Service agreement status could not be loaded.";
        else result.serviceAgreementStatus = agreementStatus || null;
    }
    if (hasPermission(getCurrentUser(), "applications.read")) {
        const [decisionsResult, questionnairesResult, historyResult] = await Promise.all([
            lordblessSupabase.from("client_assessment_decisions")
                .select("id,client_id,enquiry_id,service_code,decision,assessment_reason,admin_comments,reviewer_name,reviewed_at,updated_at")
                .eq("client_id", clientId).order("updated_at", { ascending: false }),
            lordblessSupabase.from("client_assessments")
                .select("id,client_id,enquiry_id,status,current_step,submitted_at,updated_at")
                .eq("client_id", clientId).order("updated_at", { ascending: false }),
            lordblessSupabase.from("client_assessment_decision_history")
                .select("id,client_id,enquiry_id,service_code,previous_decision,decision,assessment_reason,admin_comments,reviewer_name,changed_at")
                .eq("client_id", clientId).order("changed_at", { ascending: false }).limit(25)
        ]);
        const assessmentErrors = [decisionsResult, questionnairesResult, historyResult]
            .filter(query => query.error).map(query => query.error.message || "Assessment information could not be loaded.");
        if (assessmentErrors.length) result.professionalAssessmentError = assessmentErrors.join(" ");
        else {
            result.professionalAssessments = decisionsResult.data || [];
            result.clientQuestionnaires = questionnairesResult.data || [];
            result.professionalAssessmentHistory = historyResult.data || [];
        }
    }
    if (result.canReadDocuments) {
        let requestsQuery = lordblessSupabase.from("document_requests").select("*").eq("client_id", clientId).order("created_at", { ascending: false });
        if (scopedEnquiryId) requestsQuery = requestsQuery.eq("enquiry_id", scopedEnquiryId);
        const [documents, requests] = await Promise.all([
            lordblessSupabase.from("client_documents").select("*").eq("client_id", clientId),
            requestsQuery
        ]);
        if (documents.error || requests.error) {
            result.documentError = documents.error?.message || requests.error?.message || "Document records could not be loaded.";
        } else {
            const requestIds = new Set((requests.data || []).map(request => request.id));
            result.clientDocuments = scopedEnquiryId
                ? (documents.data || []).filter(document => requestIds.has(document.document_request_id))
                : documents.data || [];
            result.documentRequests = requests.data || [];
        }
    }
    if (result.canReadFollowups) {
        let followupsQuery = lordblessSupabase
            .from("portal_followups")
            .select("id, client_id, due_date, priority, task_type, notes, status, created_at, completed_at")
            .eq("client_id", clientId)
            .order("due_date", { ascending: true });
        if (scopedEnquiryId) followupsQuery = followupsQuery.eq("enquiry_id", scopedEnquiryId);
        const { data, error } = await followupsQuery;
        if (error) result.followupError = error.message || "Follow-up records could not be loaded.";
        else {
            const followups = data || [];
            const staffIds = [...new Set(followups.map(item => item.assigned_to).filter(Boolean))];
            let staffNames = new Map();
            if (staffIds.length) {
                const staffResult = await lordblessSupabase.from("staff_profiles")
                    .select("user_id,display_name").in("user_id", staffIds);
                if (!staffResult.error) staffNames = new Map((staffResult.data || []).map(person => [person.user_id, person.display_name]));
            }
            result.clientFollowups = followups.map(item => ({
                ...item,
                assigned_staff_name: item.assigned_to ? staffNames.get(item.assigned_to) || "Staff member" : "Unassigned"
            }));
        }
    }
    if (includeConsultation && hasPermission(getCurrentUser(), "finance.read")) {
        const { data: payment, error: paymentError } = await lordblessSupabase
            .from("client_assessment_payments")
            .select("*")
            .eq("client_id", clientId)
            .maybeSingle();
        if (paymentError) {
            result.assessmentError = paymentError.message || "Assessment payment data is unavailable.";
        } else {
            result.assessmentPayment = payment || null;

            if (!payment && hasPermission(getCurrentUser(), "finance.requests")) {
                const { data: account, error: accountError } = await lordblessSupabase
                    .from("client_accounts")
                    .select("access_status")
                    .eq("client_id", clientId)
                    .maybeSingle();
                if (accountError) {
                    result.assessmentError = accountError.message || "Client onboarding status is unavailable.";
                } else if (["invited", "activation_required"].includes(account?.access_status)) {
                    const { data: ensuredRequest, error: ensureError } = await lordblessSupabase.rpc(
                        "request_initial_assessment_payment",
                        { p_client_id: clientId }
                    );
                    if (ensureError) {
                        result.assessmentError = ensureError.message || "The initial assessment request could not be ensured.";
                    } else {
                        result.assessmentPayment = ensuredRequest?.payment || null;
                        LORDBLESS_ASSESSMENT_FINANCE_LOADED = false;
                        LORDBLESS_ASSESSMENT_FINANCE_LOADED_AT = 0;
                    }
                }
            }
        }
    }

    if (!includeConsultation || !hasPermission(getCurrentUser(), "consultations.manage")) return result;
    const { data: appointments, error: appointmentsError } = await lordblessSupabase
        .from("client_appointments")
        .select("*")
        .eq("client_id", clientId)
        .order("starts_at", { ascending: false });
    if (appointmentsError) {
        result.appointmentError = appointmentsError.message || "Appointment data is unavailable.";
    } else {
        result.appointments = appointments || [];
    }

    const { data: meeting, error: meetingError } = await lordblessSupabase
        .from("client_consultation_meetings")
        .select("*")
        .eq("client_id", clientId)
        .maybeSingle();
    if (meetingError) {
        result.assessmentError = meetingError.message || "Consultation details are unavailable.";
        return result;
    }
    result.consultationMeeting = meeting || null;

    return result;
}


async function refreshAdminClientAssessment(enquiry, portalState, messageText = "") {
    const clientId = getEnquiryClientId(enquiry);
    const assessment = await loadAdminAssessmentState(clientId, {
        includeConsultation: !isAutosEnquiryRecord(enquiry), isAutos: isAutosEnquiryRecord(enquiry), enquiryId: enquiry.id
    });
    if (
        enquiryModal.classList.contains("hidden") ||
        enquiryModal.dataset.clientDetailsReference !== String(enquiry.reference || enquiry.id || "")
    ) return;
    renderAdminEnquiryClientView(enquiry, { ...portalState, ...assessment });
    if (messageText) {
        const message = modalContent.querySelector("[data-assessment-message]");
        if (message) message.textContent = messageText;
    }
}


function bindAdminAssessmentActions(enquiry, portalState) {
    const requestForm = modalContent.querySelector("[data-assessment-request-form]");
    if (requestForm) {
        const discountInput = requestForm.querySelector('[name="discount_amount"]');
        const payableAmount = requestForm.querySelector("[data-assessment-payable-amount]");
        const updatePayablePreview = () => {
            const discount = Number(discountInput?.value || 0);
            if (payableAmount) payableAmount.textContent = Math.max(0, 1000 - discount).toFixed(2);
        };
        discountInput?.addEventListener("input", updatePayablePreview);
        requestForm.addEventListener("submit", async event => {
            event.preventDefault();
            const button = requestForm.querySelector('[type="submit"]');
            const message = modalContent.querySelector("[data-assessment-message]");
            const discount = Number(discountInput?.value);
            if (!Number.isFinite(discount) || discount < 0 || discount >= 1000 || Math.round(discount * 100) !== discount * 100) {
                if (message) message.textContent = "Enter a discount from GHS 0.00 to less than GHS 1,000.00, with up to two decimal places.";
                return;
            }

            button.disabled = true;
            if (message) message.textContent = requestForm.dataset.action === "update"
                ? "Updating the existing payment request…"
                : "Creating the assessment payment request…";
            try {
                const { data, error } = requestForm.dataset.action === "update"
                    ? await lordblessSupabase.rpc("update_initial_assessment_payment_discount", {
                        p_payment_id: requestForm.dataset.paymentId,
                        p_discount_amount: discount
                    })
                    : await lordblessSupabase.rpc("request_initial_assessment_payment", {
                        p_client_id: requestForm.dataset.clientId,
                        p_discount_amount: discount
                    });
                if (error) throw error;

                LORDBLESS_ASSESSMENT_FINANCE_LOADED = false;
                const successMessage = requestForm.dataset.action === "update"
                    ? data?.updated ? "The existing payment request was updated." : "The existing request already has that amount."
                    : data?.created ? "The assessment payment request was created." : "The existing payment request was reused without changing its saved amount.";
                await refreshAdminClientAssessment(enquiry, portalState, successMessage);
            } catch (error) {
                if (message) message.textContent = error?.message || "Unable to save the assessment payment request.";
                button.disabled = false;
            }
        });
    }

    const instructionsForm = modalContent.querySelector("[data-assessment-instructions-form]");
    if (instructionsForm) instructionsForm.addEventListener("submit", async event => {
        event.preventDefault();
        const button = instructionsForm.querySelector('[type="submit"]');
        const message = modalContent.querySelector("[data-assessment-message]");
        const instructions = new FormData(instructionsForm).get("payment_instructions");
        button.disabled = true;
        if (message) message.textContent = "Saving approved payment instructions…";
        try {
            const { error } = await lordblessSupabase.rpc(
                "set_initial_assessment_payment_instructions",
                {
                    p_payment_id: instructionsForm.dataset.paymentId,
                    p_payment_instructions: String(instructions || "").trim()
                }
            );
            if (error) throw error;
            await refreshAdminClientAssessment(
                enquiry,
                portalState,
                "Finance-approved payment instructions saved."
            );
        } catch (error) {
            if (message) message.textContent = error?.message || "Unable to save payment instructions.";
            button.disabled = false;
        }
    });

    const form = modalContent.querySelector("[data-consultation-form]");
    if (form) form.addEventListener("submit", async event => {
        event.preventDefault();
        const button = form.querySelector('[type="submit"]');
        const message = modalContent.querySelector("[data-assessment-message]");
        const fields = new FormData(form);
        const localStart = `${fields.get("meeting_date")}T${fields.get("meeting_time")}:00`;
        button.disabled = true;
        if (message) message.textContent = "Saving the consultation…";
        try {
            const { data, error } = await lordblessSupabase.rpc("schedule_client_consultation", {
                p_client_id: form.dataset.clientId,
                p_local_start: localStart,
                p_timezone: fields.get("timezone"),
                p_duration_minutes: Number(fields.get("duration_minutes")),
                p_mode: fields.get("mode"),
                p_location: fields.get("location") || null,
                p_meeting_link: fields.get("meeting_link") || null,
                p_instructions: fields.get("instructions") || null
            });
            if (error) throw error;
            await refreshAdminClientAssessment(
                enquiry,
                portalState,
                data?.unchanged
                    ? "Meeting details are unchanged."
                    : "Consultation scheduled and the Client Portal message is available."
            );
        } catch (error) {
            if (message) message.textContent = error?.message || "Unable to save the consultation.";
            button.disabled = false;
        }
    });

    const cancelButton = modalContent.querySelector("[data-consultation-cancel]");
    if (cancelButton) cancelButton.addEventListener("click", async () => {
        const reason = window.prompt("Optional cancellation note for the client:", "");
        if (reason === null) return;
        cancelButton.disabled = true;
        const message = modalContent.querySelector("[data-assessment-message]");
        if (message) message.textContent = "Cancelling the consultation…";
        try {
            const { data, error } = await lordblessSupabase.rpc("cancel_client_consultation", {
                p_client_id: cancelButton.dataset.clientId,
                p_reason: reason || null
            });
            if (error) throw error;
            await refreshAdminClientAssessment(
                enquiry,
                portalState,
                data?.unchanged
                    ? "This consultation was already cancelled."
                    : "Consultation cancelled and the Client Portal message is available."
            );
        } catch (error) {
            if (message) message.textContent = error?.message || "Unable to cancel the consultation.";
            cancelButton.disabled = false;
        }
    });

    const completeConsultationButton = modalContent.querySelector("[data-consultation-complete]");
    if (completeConsultationButton) completeConsultationButton.addEventListener("click", async () => {
        completeConsultationButton.disabled = true;
        const message = modalContent.querySelector("[data-assessment-message]");
        if (message) message.textContent = "Recording initial consultation completion…";
        try {
            const { data, error } = await lordblessSupabase.rpc("mark_initial_client_consultation_completed", {
                p_client_id: completeConsultationButton.dataset.clientId
            });
            if (error) throw error;
            await refreshAdminClientAssessment(enquiry, portalState,
                data?.unchanged ? "The initial consultation was already recorded as completed." : "Initial consultation marked completed. The applicable agreement is now available in the Client Portal.");
        } catch (error) {
            if (message) message.textContent = error?.message || "Initial consultation completion could not be recorded.";
            completeConsultationButton.disabled = false;
        }
    });

    const appointmentForm = modalContent.querySelector("[data-client-appointment-form]");
    if (appointmentForm) appointmentForm.addEventListener("submit", async event => {
        event.preventDefault();
        const button = appointmentForm.querySelector('[type="submit"]');
        const message = modalContent.querySelector("[data-appointment-message]");
        const fields = new FormData(appointmentForm);
        button.disabled = true;
        if (message) message.textContent = "Saving appointment and creating the Client Portal message…";
        try {
            const { error } = await lordblessSupabase.rpc("save_client_appointment", {
                p_client_id: appointmentForm.dataset.clientId,
                p_appointment_id: appointmentForm.dataset.appointmentId || null,
                p_title: String(fields.get("title") || "").trim(),
                p_local_start: `${fields.get("meeting_date")}T${fields.get("meeting_time")}:00`,
                p_timezone: fields.get("timezone"),
                p_duration_minutes: Number(fields.get("duration_minutes")),
                p_channel: fields.get("channel"),
                p_location: fields.get("location") || null,
                p_meeting_link: fields.get("meeting_link") || null,
                p_instructions: fields.get("instructions") || null
            });
            if (error) throw error;
            await refreshAdminClientAssessment(enquiry, portalState, appointmentForm.dataset.appointmentId
                ? "Appointment rescheduled. A message is available in the Client Portal."
                : "Appointment saved. A message is available in the Client Portal.");
        } catch (error) {
            if (message) message.textContent = error?.message || "Unable to save the appointment.";
            button.disabled = false;
        }
    });

    modalContent.querySelectorAll("[data-appointment-edit]").forEach(button => {
        button.addEventListener("click", () => {
            const appointment = (portalState?.appointments || []).find(item => String(item.id) === button.dataset.appointmentEdit);
            if (!appointment) return;
            const form = modalContent.querySelector("[data-client-appointment-form]");
            if (!form) return;
            const setField = (name, value) => {
                const input = form.elements.namedItem(name);
                if (input) input.value = value ?? "";
            };
            const parts = new Intl.DateTimeFormat("en-CA", {
                timeZone: appointment.timezone || "UTC",
                year: "numeric", month: "2-digit", day: "2-digit",
                hour: "2-digit", minute: "2-digit", hourCycle: "h23"
            }).formatToParts(new Date(appointment.starts_at));
            const part = type => parts.find(item => item.type === type)?.value || "";
            setField("title", appointment.title);
            setField("meeting_date", `${part("year")}-${part("month")}-${part("day")}`);
            setField("meeting_time", `${part("hour")}:${part("minute")}`);
            setField("timezone", appointment.timezone || "UTC");
            setField("duration_minutes", appointment.duration_minutes || 30);
            setField("channel", appointment.channel || "online");
            setField("location", appointment.location || "");
            setField("meeting_link", appointment.meeting_link || "");
            setField("instructions", appointment.instructions || "");
            form.dataset.appointmentId = appointment.id;
            const submit = form.querySelector("[data-appointment-submit]");
            if (submit) submit.textContent = "SAVE RESCHEDULED APPOINTMENT";
            form.scrollIntoView({ behavior: "smooth", block: "center" });
        });
    });

    modalContent.querySelectorAll("[data-appointment-status]").forEach(button => {
        button.addEventListener("click", async () => {
            button.disabled = true;
            const message = modalContent.querySelector("[data-appointment-message]");
            if (message) message.textContent = "Updating appointment status…";
            try {
                const { error } = await lordblessSupabase.rpc("set_client_appointment_status", {
                    p_appointment_id: button.dataset.appointmentId,
                    p_status: button.dataset.appointmentStatus
                });
                if (error) throw error;
                await refreshAdminClientAssessment(enquiry, portalState, "Appointment updated and the Client Portal message was created.");
            } catch (error) {
                if (message) message.textContent = error?.message || "Unable to update the appointment.";
                button.disabled = false;
            }
        });
    });

    const followupForm = modalContent.querySelector("[data-client-followup-form]");
    if (followupForm) followupForm.addEventListener("submit", async event => {
        event.preventDefault();
        const button = followupForm.querySelector('[type="submit"]');
        const message = followupForm.querySelector("[data-client-followup-message]");
        const fields = new FormData(followupForm);
        const activeReference = enquiryModal.dataset.clientDetailsReference;
        if (button) button.disabled = true;
        if (message) message.textContent = "Saving follow-up…";
        try {
            const selectedTaskType = String(fields.get("task_type") || "other");
            const isAutosActivity = selectedTaskType.startsWith("autos:");
            const activityLabel = isAutosActivity
                ? followupForm.querySelector('[name="task_type"] option:checked')?.textContent || "AUTOS activity"
                : "";
            const enteredNotes = String(fields.get("notes") || "").trim();
            const notes = isAutosActivity
                ? `AUTOS ACTIVITY: ${activityLabel}${enteredNotes ? `\n${enteredNotes}` : ""}`
                : enteredNotes;
            const { error } = await lordblessSupabase.from("portal_followups").insert({
                client_id: followupForm.dataset.clientId,
                enquiry_id: isSupabaseClientId(enquiry.id) ? enquiry.id : null,
                created_by: state.adminIdentity?.id,
                due_date: fields.get("due_date"),
                priority: fields.get("priority"),
                task_type: isAutosActivity ? "other" : selectedTaskType,
                notes,
                status: "open"
            });
            if (error) throw error;
            if (enquiryModal.classList.contains("hidden") || enquiryModal.dataset.clientDetailsReference !== activeReference) return;
            const updatedState = await loadAdminAssessmentState(followupForm.dataset.clientId, {
                includeConsultation: !isAutosEnquiryRecord(enquiry), isAutos: isAutosEnquiryRecord(enquiry), enquiryId: enquiry.id
            });
            if (enquiryModal.classList.contains("hidden") || enquiryModal.dataset.clientDetailsReference !== activeReference) return;
            renderAdminEnquiryClientView(enquiry, { ...portalState, ...updatedState });
            const updatedMessage = modalContent.querySelector("[data-client-followup-message]");
            if (updatedMessage) updatedMessage.textContent = "Follow-up saved.";
        } catch (error) {
            if (message) message.textContent = error?.message || "Unable to save the follow-up.";
            if (button) button.disabled = false;
        }
    });
}


async function openAdminEnquiryClient(reference) {
    const enquiry = state.enquiries.find(item =>
        item.reference === reference || item.id === reference
    );
    if (!enquiry || !modalContent || !enquiryModal) return;

    const clientId = getEnquiryClientId(enquiry);
    const canCreate = Boolean(
        isSupabaseClientId(clientId) &&
        state.authUser &&
        getCurrentUser() &&
        hasPermission(getCurrentUser(), "clients.portal_access")
    );

    enquiryModal.dataset.clientDetailsReference = String(reference || "");
    enquiryModal.classList.remove("hidden");
    renderAdminEnquiryClientView(enquiry, {
        loading: Boolean(clientId),
        account: null,
        canCreate,
        canManageAccess: canCreate,
        message: ""
    });

    if (!isSupabaseClientId(clientId)) {
        renderAdminEnquiryClientView(enquiry, {
            entryPoint: "enquiries",
            assignedJourneys: [],
            canReadJourneys: false,
            canWriteJourneys: false,
            canReadAssessment: false,
            canCreateAssessment: false,
            canScheduleConsultation: false,
            canManageAppointments: false,
            canReadDocuments: false,
            canReadFollowups: false,
            canWriteFollowups: false,
            clientDocuments: [],
            documentRequests: [],
            appointments: [],
            clientFollowups: [],
            portalState: { account: null, canCreate: false },
            canCreate: false,
            account: null
        });
        return;
    }

    try {
        const [account, assessment, , , clientMessages] = await Promise.all([
            loadClientPortalAccount(clientId),
            loadAdminAssessmentState(clientId, { includeConsultation: !isAutosEnquiryRecord(enquiry), isAutos: isAutosEnquiryRecord(enquiry), enquiryId: enquiry.id }),
            loadAdminJourneys(clientId),
            loadAdminJourneyAssignees(),
            loadAdminClientMessages(clientId)
        ]);
        if (
            enquiryModal.dataset.clientDetailsReference !== String(reference || "") ||
            enquiryModal.classList.contains("hidden")
        ) return;

        renderAdminEnquiryClientView(enquiry, {
            ...assessment,
            clientMessages: clientMessages.messages,
            clientMessageError: clientMessages.error,
            account,
            canCreate: canCreate && !account,
            canManageAccess: canCreate,
            canResend: Boolean(canCreate && account?.access_status === "invited"),
            message: ""
        });
    } catch (error) {
        if (
            enquiryModal.dataset.clientDetailsReference !== String(reference || "") ||
            enquiryModal.classList.contains("hidden")
        ) return;

        renderAdminEnquiryClientView(enquiry, {
            error: error?.message || "Unable to load Client Portal access status.",
            canCreate: false,
            account: null
        });
    }
}


function isEducationJourneyEnquiry(enquiry = {}) {
    if (isAutosEnquiryRecord(enquiry)) return false;
    const services = Array.isArray(enquiry.services)
        ? enquiry.services
        : [enquiry.services || enquiry.service].filter(Boolean);
    return services.some(value => /education|study|university/i.test(String(value || "")));
}

function isEducationJourneyService(service) {
    return /education|study|university/i.test(String(service || ""));
}

async function getJourneyPathwaySnapshot(enquiryId) {
    const [requirementsResult, requestsResult] = await Promise.all([
        lordblessSupabase.from("enquiry_requirements")
            .select("id,status,client_document_id,enquiry_id")
            .eq("enquiry_id", enquiryId),
        lordblessSupabase.from("document_requests")
            .select("id,requirement_id,enquiry_id")
            .eq("enquiry_id", enquiryId)
    ]);
    if (requirementsResult.error || requestsResult.error) {
        return { error: requirementsResult.error || requestsResult.error, requirements: [], requests: [] };
    }
    return {
        requirements: requirementsResult.data || [],
        requests: requestsResult.data || []
    };
}

function renderAdminJourneyPanel(clientId) {
    const panel = Array.from(modalContent.querySelectorAll("[data-client-journey-panel]"))
        .find(item => item.dataset.clientId === clientId);
    if (!panel) return;

    const journeyState = window.LORDBLESS_JOURNEY_STATE;
    const isAutosJourneyPanel = panel.dataset.isAutos === "true";
    const isEducationJourneyPanel = panel.dataset.isEducation === "true";
    const canWriteJourneys = hasPermission(getCurrentUser(), "journeys.write") || (isAutosJourneyPanel && hasPermission(getCurrentUser(), "autos.manage"));
    const list = panel.querySelector("[data-client-journey-list]");
    const journeys = state.journeys.filter(item => item.clientId === clientId);
    const assignmentDisclosure = panel.querySelector("[data-assign-another-journey]");
    if (assignmentDisclosure) {
        assignmentDisclosure.open = journeys.length === 0;
        const summary = assignmentDisclosure.querySelector("summary");
        if (summary) {
            summary.hidden = journeys.length === 0;
            summary.textContent = "Assign Another Journey";
        }
    }

    if (list) {
        if (state.journeyLoadError) {
            list.textContent = `Journeys could not be loaded: ${state.journeyLoadError}`;
        } else if (!journeys.length) {
            list.innerHTML = "<p>No journeys have been assigned yet.</p>";
        } else {
            list.innerHTML = journeys.map(journey => `
                    <article class="client-journey-summary">
                        <strong>${escapeHTML(journey.title || journey.journeyType || "Client journey")}</strong>
                        <span>Current stage: ${escapeHTML(journeyState.stageLabelForJourney(journey.stage, isAutosJourneyPanel ? { ...journey, service: "LORDBLESS AUTOS" } : journey))}</span>
                        <span>Operational status: ${escapeHTML(journeyState.operationalStatusLabel(journey.operationalStatus))}${journey.operationalStatus === "on_hold" ? " · This journey is currently on hold." : ""}</span>
                        <span>${escapeHTML(journey.destination || "—")} · ${escapeHTML(journey.service || "—")}</span>
                        ${journey.internalAssigneeId
                            ? `<span>Internal assignee: ${escapeHTML(state.journeyAssignees.find(item => item.user_id === journey.internalAssigneeId)?.display_name || "Assigned staff member")}</span>`
                            : ""}
                        ${journey.desk
                            ? `<span>Internal team: ${escapeHTML(state.adminIdentity?.desks?.find(item => item.code === journey.desk)?.name || journey.desk)}</span>`
                            : ""}
                        ${isEducationJourneyPanel && isEducationJourneyService(journey.service) && journey.enquiryId && journey.enquiryId === panel.dataset.enquiryId ? `
                            <div class="client-journey-pathway" data-journey-pathway="${escapeHTML(journey.id)}">
                                <strong>Education pathway${journey.pathwayCode ? `: ${escapeHTML((window.LORDBLESS_EDUCATION_PATHWAYS || []).find(item => item.value === journey.pathwayCode)?.label || journey.pathwayCode)}` : " not confirmed"}</strong>
                                ${canWriteJourneys ? `<form data-confirm-journey-pathway data-journey-id="${escapeHTML(journey.id)}" data-enquiry-id="${escapeHTML(journey.enquiryId)}">
                                    <label>Pathway<select name="pathway_code" required><option value="">Select a pathway</option>${(window.LORDBLESS_EDUCATION_PATHWAYS || []).map(item => `<option value="${escapeHTML(item.value)}" ${journey.pathwayCode === item.value ? "selected" : ""}>${escapeHTML(item.label)}</option>`).join("")}</select></label>
                                    <button type="submit" class="button button-secondary">Confirm Pathway</button>
                                    <p data-pathway-message role="status" aria-live="polite">${escapeHTML(state.journeyPathwaySummaries[journey.id]?.message || "")}</p>
                                </form>` : ""}
                                ${state.journeyPathwayLoadError && !journey.pathwayCode ? `<p role="alert">The saved pathway could not be read. Check the authenticated pathway_code column access for this Admin role. ${escapeHTML(state.journeyPathwayLoadError)}</p>` : ""}
                            </div>
                        ` : ""}
                        ${isEducationJourneyPanel && isEducationJourneyService(journey.service) && (!journey.enquiryId || journey.enquiryId !== panel.dataset.enquiryId) ? `<span role="alert">Education pathway requirements are unavailable until this journey is linked to the correct Education enquiry.</span>` : ""}
                        ${!isAutosJourneyPanel && ((journey.stage === "completed") !== (journey.operationalStatus === "completed")) ? `<span role="status">The saved journey stage and operational status do not match. Updating this record will reconcile them.</span>` : ""}
                        <span>Assigned: ${escapeHTML(formatDate(journey.createdAt))}</span>
                        <div class="client-journey-history" data-journey-history="${escapeHTML(journey.id)}" aria-live="polite">Loading journey history...</div>
                        ${canWriteJourneys ? `
                            <form data-journey-update-form data-journey-id="${escapeHTML(journey.id)}">
                                <label>Current journey stage<select name="stage" required>${journeyState.stagesForJourney(isAutosJourneyPanel ? { ...journey, service: "LORDBLESS AUTOS" } : journey).map(stage => `<option value="${stage.value}" ${journey.stage === stage.value ? "selected" : ""}>${escapeHTML(stage.label)}</option>`).join("")}</select></label>
                                <label>Operational status<select name="operational_status" required>${journeyState.operationalStatuses.map(status => `<option value="${status.value}" ${journey.operationalStatus === status.value ? "selected" : ""}>${escapeHTML(status.label)}</option>`).join("")}</select></label>
                                <label>Internal note (not shared with client)<textarea name="internal_note" maxlength="3000" rows="2"></textarea></label>
                                <button type="submit" class="button button-secondary">UPDATE</button>
                                <p data-journey-update-message role="status" aria-live="polite"></p>
                            </form>
                        ` : ""}
                    </article>
                `).join("");
        }
    }

    const journeyIds = journeys.map(journey => journey.id);
    const journeyById = new Map(journeys.map(journey => [journey.id, journey]));
    if (journeyIds.length) {
        lordblessSupabase.from("client_journey_stage_history")
            .select("id,journey_id,previous_stage,new_stage,previous_operational_status,new_operational_status,internal_note,changed_by_name,created_at")
            .in("journey_id", journeyIds)
            .order("created_at", { ascending: false })
            .then(({ data, error }) => {
                for (const journeyId of journeyIds) {
                    const journeyRecord = journeyById.get(journeyId) || {};
                    const target = panel.querySelector(`[data-journey-history="${CSS.escape(journeyId)}"]`);
                    if (!target || !target.isConnected) continue;
                    if (error) {
                        target.textContent = `Journey history unavailable: ${error.message}`;
                        continue;
                    }
                    const entries = (data || []).filter(item => item.journey_id === journeyId);
                    target.innerHTML = entries.length
                        ? `<h5>Journey history</h5>${entries.map(item => `
                            <p><strong>${escapeHTML(journeyState.stageLabelForJourney(item.new_stage, isAutosJourneyPanel ? { ...journeyRecord, service: "LORDBLESS AUTOS" } : journeyRecord))}</strong>
                            ${item.previous_stage ? ` · from ${escapeHTML(journeyState.stageLabelForJourney(item.previous_stage, isAutosJourneyPanel ? { ...journeyRecord, service: "LORDBLESS AUTOS" } : journeyRecord))}` : " · journey assigned"}
                            ${item.previous_operational_status ? ` · ${escapeHTML(journeyState.operationalStatusLabel(item.previous_operational_status))} → ${escapeHTML(journeyState.operationalStatusLabel(item.new_operational_status))}` : ` · ${escapeHTML(journeyState.operationalStatusLabel(item.new_operational_status))}`}
                            · ${escapeHTML(formatDate(item.created_at))}
                            · ${escapeHTML(item.changed_by_name || "Staff")}</p>
                            ${item.internal_note ? `<p>${escapeHTML(item.internal_note)}</p>` : ""}
                        `).join("")}`
                        : "No stage changes recorded yet.";
                }
            })
            .catch(error => {
                panel.querySelectorAll("[data-journey-history]").forEach(target => {
                    target.textContent = `Journey history unavailable: ${error?.message || "Unable to load history."}`;
                });
            });
    }

    list?.querySelectorAll("[data-journey-update-form]").forEach(form => {
        const stageField = form.elements.stage;
        const operationalStatusField = form.elements.operational_status;
        const reconcileCompletion = () => {
            if (isAutosJourneyPanel) return;
            if (stageField.value === "completed") operationalStatusField.value = "completed";
            else if (operationalStatusField.value === "completed") operationalStatusField.value = "active";
        };
        stageField.addEventListener("change", reconcileCompletion);
        operationalStatusField.addEventListener("change", reconcileCompletion);
        form.addEventListener("submit", async event => {
            event.preventDefault();
            reconcileCompletion();
            const button = form.querySelector('[type="submit"]');
            const message = form.querySelector("[data-journey-update-message]");
            if (button) button.disabled = true;
            if (message) message.textContent = "Saving journey stage, status and internal note…";
            try {
                const { data: updatedJourney, error } = await lordblessSupabase.rpc("update_client_journey_progress", {
                    p_journey_id: form.dataset.journeyId,
                    p_stage: form.elements.stage.value,
                    p_operational_status: form.elements.operational_status.value,
                    p_internal_note: form.elements.internal_note.value.trim()
                });
                if (error) throw error;
                if (!updatedJourney) throw new Error("Journey was not updated. Check your access and try again.");
                await loadAdminJourneys(clientId);
                renderAdminJourneyPanel(clientId);
                const updatedForm = modalContent.querySelector(`[data-journey-update-form][data-journey-id="${CSS.escape(form.dataset.journeyId)}"]`);
                const updatedMessage = updatedForm?.querySelector("[data-journey-update-message]");
                if (updatedMessage) updatedMessage.textContent = "Journey update and history saved.";
            } catch (error) {
                if (message) message.textContent = error?.message || "Unable to update journey.";
                if (button) button.disabled = false;
            }
        });
    });

    list?.querySelectorAll("[data-confirm-journey-pathway]").forEach(form => {
        if (form.dataset.bound === "true") return;
        form.dataset.bound = "true";
        form.addEventListener("submit", async event => {
            event.preventDefault();
            const button = form.querySelector('[type="submit"]');
            const message = form.querySelector("[data-pathway-message]");
            const pathwayCode = String(form.elements.pathway_code?.value || "").trim();
            const pathway = (window.LORDBLESS_EDUCATION_PATHWAYS || []).find(item => item.value === pathwayCode);
            if (!pathway) {
                if (message) message.textContent = "Select a valid Education pathway.";
                return;
            }
            if (button) button.disabled = true;
            if (message) message.textContent = "Checking enquiry and generating document requirements…";
            try {
                const { data: enquiry, error: enquiryError } = await lordblessSupabase
                    .from("enquiries")
                    .select("*")
                    .eq("id", form.dataset.enquiryId)
                    .eq("client_id", clientId)
                    .maybeSingle();
                if (enquiryError) throw enquiryError;
                if (!enquiry) throw new Error("This journey has no valid enquiry associated with the selected client.");
                if (!isEducationJourneyEnquiry(enquiry)) throw new Error("Automatic pathway requirements can only be generated for a verified Education enquiry.");
                const { data: linkedJourney, error: journeyError } = await lordblessSupabase
                    .from("client_journeys_internal_access")
                    .select("id,client_id,enquiry_id")
                    .eq("id", form.dataset.journeyId)
                    .eq("client_id", clientId)
                    .eq("enquiry_id", enquiry.id)
                    .maybeSingle();
                if (journeyError) throw journeyError;
                if (!linkedJourney) throw new Error("This Education journey is not validly linked to the selected client's enquiry.");

                const before = await getJourneyPathwaySnapshot(enquiry.id);
                const { data: rpcResult, error: rpcError } = await lordblessSupabase.rpc("generate_journey_document_requirements", {
                    p_journey_id: form.dataset.journeyId,
                    p_pathway_code: pathwayCode
                });
                if (rpcError) throw rpcError;

                const after = await getJourneyPathwaySnapshot(enquiry.id);
                const beforeRequirementIds = new Set(before.requirements.map(item => item.id));
                const beforeRequestIds = new Set(before.requests.map(item => item.id));
                const newRequirements = after.requirements.filter(item => !beforeRequirementIds.has(item.id));
                const newRequests = after.requests.filter(item => !beforeRequestIds.has(item.id));
                const reusedDocumentCount = newRequirements.filter(item =>
                    String(item.status || "").toLowerCase() === "satisfied" && item.client_document_id
                ).length;
                const summaryAvailable = !before.error && !after.error;
                const rpcSummary = rpcResult && typeof rpcResult === "object" ? rpcResult : {};
                const getCount = (keys, fallback) => {
                    for (const key of keys) {
                        if (Number.isFinite(Number(rpcSummary[key]))) return Number(rpcSummary[key]);
                    }
                    return fallback;
                };
                const counts = {
                    requests: getCount(["generated_requests", "requests_generated", "request_count"], newRequests.length),
                    reused: getCount(["reused_documents", "documents_reused", "reused_document_count"], reusedDocumentCount),
                    existing: getCount(["existing_requirements", "requirements_existing", "existing_requirement_count"], before.requirements.length)
                };
                const summaryMessage = summaryAvailable
                    ? `Pathway confirmed. ${counts.requests} requests generated · ${counts.reused} existing documents reused · ${counts.existing} requirements already existed.`
                    : `Pathway confirmed and generation completed. Requirement summary unavailable: ${(before.error || after.error)?.message || "permission or read error"}`;

                state.journeyPathwaySummaries[form.dataset.journeyId] = { message: summaryMessage, pathwayCode };
                const localJourney = state.journeys.find(item => item.id === form.dataset.journeyId);
                if (localJourney) localJourney.pathwayCode = pathwayCode;
                await loadAdminJourneys(clientId);
                const refreshedJourney = state.journeys.find(item => item.id === form.dataset.journeyId);
                if (refreshedJourney) refreshedJourney.pathwayCode = pathwayCode;
                await loadAdminDocumentRecords(true);
                if (state.currentView === "documents") await renderAdminDocuments();
                renderAdminJourneyPanel(clientId);
                const updatedMessage = list?.querySelector(`[data-confirm-journey-pathway][data-journey-id="${CSS.escape(form.dataset.journeyId)}"] [data-pathway-message]`);
                if (updatedMessage) updatedMessage.textContent = summaryMessage;
            } catch (error) {
                if (message) message.textContent = error?.message || "Pathway confirmation failed.";
                if (button) button.disabled = false;
            }
        });
    });

    const deskSelect = panel.querySelector('[name="desk_id"]');
    if (deskSelect && deskSelect.dataset.optionsLoaded !== "true") {
        for (const desk of state.adminIdentity?.desks || []) {
            const option = document.createElement("option");
            option.value = desk.id;
            option.textContent = desk.name || desk.code;
            deskSelect.appendChild(option);
        }
        deskSelect.dataset.optionsLoaded = "true";
    }

    const assigneeSelect = panel.querySelector('[name="internal_assignee_id"]');
    if (assigneeSelect && assigneeSelect.dataset.optionsLoaded !== "true") {
        for (const staff of state.journeyAssignees) {
            const option = document.createElement("option");
            option.value = staff.user_id;
            option.textContent = staff.display_name || "Staff member";
            assigneeSelect.appendChild(option);
        }
        assigneeSelect.dataset.optionsLoaded = "true";
    }

    const form = panel.querySelector("[data-client-journey-form]");
    if (!form || form.dataset.bound === "true") return;
    form.dataset.bound = "true";
    form.addEventListener("submit", async event => {
        event.preventDefault();
        const submit = form.querySelector('[type="submit"]');
        const message = panel.querySelector("[data-client-journey-message]");
        const fields = new FormData(form);
        const payload = {
            client_id: clientId,
            enquiry_id: panel.dataset.enquiryId || null,
            journey_type: String(fields.get("journey_type") || "").trim(),
            title: String(fields.get("title") || "").trim(),
            destination: String(fields.get("destination") || "").trim(),
            service: String(fields.get("service") || "").trim(),
            stage: String(fields.get("stage") || "enquiry"),
            operational_status: String(fields.get("operational_status") || "active"),
            internal_assignee_id: String(fields.get("internal_assignee_id") || "") || null,
            desk_id: String(fields.get("desk_id") || "") || null
        };

        const normalizeJourneyValue = value => String(value || "").trim().toLocaleLowerCase();
        const duplicateJourney = state.journeys.some(journey =>
            journey.clientId === clientId &&
            normalizeJourneyValue(journey.journeyType) === normalizeJourneyValue(payload.journey_type) &&
            normalizeJourneyValue(journey.service) === normalizeJourneyValue(payload.service) &&
            normalizeJourneyValue(journey.destination) === normalizeJourneyValue(payload.destination)
        );
        if (duplicateJourney) {
            if (message) message.textContent = "This client already has the same journey type, service, and destination assigned.";
            return;
        }

        if (submit) submit.disabled = true;
        if (message) message.textContent = "Assigning journey…";
        try {
            const { error } = await lordblessSupabase.from("client_journeys").insert(payload);
            if (error) throw error;
            form.reset();
            await loadAdminJourneys(clientId);
            renderAdminJourneyPanel(clientId);
            const assignmentDisclosure = form.closest("[data-assign-another-journey]");
            if (assignmentDisclosure) {
                assignmentDisclosure.open = false;
                const summary = assignmentDisclosure.querySelector("summary");
                if (summary) {
                    summary.hidden = false;
                    summary.textContent = "Assign Another Journey";
                }
            }
            const updatedMessage = panel.querySelector("[data-client-journey-message]");
            if (updatedMessage) updatedMessage.textContent = "Journey assigned.";
        } catch (error) {
            if (message) message.textContent = error?.message || "Unable to assign journey.";
            if (submit) submit.disabled = false;
        }
    });
}

const ADMIN_APPLICATION_TYPES = [
    ["university_admission", "University or college admission"],
    ["vocational_training", "Vocational training or Ausbildung"],
    ["scholarship", "Scholarship"],
    ["employment", "Employment"],
    ["professional_recognition", "Professional recognition or licensing"],
    ["visa", "Visa"],
    ["immigration_residence", "Immigration or residence"],
    ["conference_programme", "Conference or international programme"],
    ["business", "Business-related application"],
    ["other", "Other"]
];
const ADMIN_APPLICATION_STATUSES = [
    ["preparing", "Preparing"], ["submitted", "Submitted"], ["under_review", "Under review"],
    ["additional_information_required", "Additional information required"], ["interview_scheduled", "Interview scheduled"],
    ["successful", "Successful / approved"], ["unsuccessful", "Unsuccessful"], ["withdrawn", "Withdrawn"], ["closed", "Closed"]
];

function renderAdminApplicationsPanel(clientId) {
    const panel = Array.from(modalContent.querySelectorAll("[data-client-applications-panel]"))
        .find(item => item.dataset.clientId === clientId);
    if (!panel) return;
    const content = async () => {
        const { data, error } = await lordblessSupabase.rpc("list_client_applications", { p_client_id: clientId });
        if (error) throw error;
        if (!panel.isConnected) return;
        const result = data && typeof data === "object" ? data : {};
        const journeys = Array.isArray(result.journeys) ? result.journeys : [];
        const applications = Array.isArray(result.applications) ? result.applications : [];
        const history = Array.isArray(result.history) ? result.history : [];
        const canWrite = panel.dataset.canWrite === "true" && hasPermission(getCurrentUser(), "applications.write");
        if (!journeys.length) {
            panel.innerHTML = '<p>No journeys are associated with this client yet. Assign a journey before recording an external application.</p>';
            return;
        }
        const field = (label, name, value = "", type = "text", required = false, extra = "") => `<label>${label}<input name="${name}" type="${type}" value="${escapeHTML(value || "")}" ${required ? "required" : ""} ${extra}></label>`;
        const select = (label, name, options, value) => `<label>${label}<select name="${name}" required>${options.map(([key, text]) => `<option value="${key}" ${key === value ? "selected" : ""}>${text}</option>`).join("")}</select></label>`;
        const renderForm = (journey, app = null) => `
            <form class="admin-application-form" data-admin-application-form data-journey-id="${escapeHTML(journey.id)}" data-application-id="${escapeHTML(app?.id || "")}" hidden>
                <h5>${app ? "Edit application" : "Add application"} · ${escapeHTML(journey.title || journey.service || "Journey")}</h5>
                <div class="admin-application-form-grid">
                    ${field("Application title", "title", app?.title, "text", true, 'maxlength="180"')}
                    ${select("Application type", "application_type", ADMIN_APPLICATION_TYPES, app?.application_type || "university_admission")}
                    ${field("Institution, employer or organisation", "institution_name", app?.institution_name, "text", true, 'maxlength="180"')}
                    ${field("Destination country", "destination_country", app?.destination_country || journey.destination, "text", false, 'maxlength="100"')}
                    ${field("Application reference (optional)", "application_reference", app?.application_reference, "text", false, 'maxlength="120"')}
                    ${select("Application status", "status", ADMIN_APPLICATION_STATUSES, app?.status || "preparing")}
                    ${field("Submission date", "submitted_at", app?.submitted_at, "date")}
                    ${field("Expected decision date", "expected_decision_at", app?.expected_decision_at, "date")}
                </div>
                <label>Client-facing update<textarea name="client_update" rows="2" maxlength="2000">${escapeHTML(app?.client_update || "")}</textarea></label>
                <label>Action required from client<textarea name="action_required" rows="2" maxlength="1000">${escapeHTML(app?.action_required || "")}</textarea></label>
                <label>Internal staff notes (confidential)<textarea name="internal_notes" rows="2" maxlength="3000">${escapeHTML(app?.internal_notes || "")}</textarea></label>
                <label class="admin-application-visible"><input name="client_visible" type="checkbox" ${app?.client_visible === false ? "" : "checked"}> Make this application visible in the Client Portal</label>
                <div class="admin-application-actions"><button type="submit" class="button button-primary">Save Application</button><button type="button" class="button button-secondary" data-cancel-application>Cancel</button></div>
                <p data-application-message role="status" aria-live="polite"></p>
            </form>`;
        panel.innerHTML = journeys.map(journey => {
            const journeyApplications = applications.filter(app => app.journey_id === journey.id);
            return `<section class="admin-application-journey"><header><div><h4>${escapeHTML(journey.title || journey.service || "Client journey")}</h4><p>${escapeHTML([journey.destination, journey.service].filter(Boolean).join(" · ") || "Journey details not recorded")}</p></div>${canWrite ? `<button type="button" class="button button-secondary" data-add-application="${escapeHTML(journey.id)}">Add Application</button>` : ""}</header>
                ${journeyApplications.length ? journeyApplications.map(app => {
                    const appHistory = history.filter(item => item.application_id === app.id);
                    return `<article class="admin-application-card"><div class="admin-application-card-heading"><div><h5>${escapeHTML(app.title)}</h5><p>${escapeHTML(app.institution_name)}${app.destination_country ? ` · ${escapeHTML(app.destination_country)}` : ""}</p></div><span class="admin-application-status">${escapeHTML((ADMIN_APPLICATION_STATUSES.find(([key]) => key === app.status)?.[1]) || app.status)}</span></div>
                        <div class="admin-application-meta"><span>${escapeHTML((ADMIN_APPLICATION_TYPES.find(([key]) => key === app.application_type)?.[1]) || app.application_type)}</span><span>${app.submitted_at ? `Submitted ${escapeHTML(formatDate(app.submitted_at))}` : "Not submitted"}</span><span>Updated ${escapeHTML(formatDate(app.updated_at))}</span></div>
                        <details class="admin-application-details"><summary>View application details and history</summary><dl><dt>Reference</dt><dd>${escapeHTML(app.application_reference || "Not recorded")}</dd><dt>Expected decision</dt><dd>${escapeHTML(app.expected_decision_at ? formatDate(app.expected_decision_at) : "Not recorded")}</dd><dt>Client-facing update</dt><dd>${escapeHTML(app.client_update || "None")}</dd><dt>Client action</dt><dd>${escapeHTML(app.action_required || "None")}</dd><dt>Internal notes</dt><dd>${escapeHTML(app.internal_notes || "None")}</dd></dl><h6>Decision and update history</h6>${appHistory.length ? `<ol>${appHistory.map(item => `<li><strong>${item.action === "created" ? "Created" : "Updated"}</strong> · ${escapeHTML(item.reviewer_name)} · ${escapeHTML(formatDate(item.changed_at))}<details><summary>Recorded changes</summary><pre>${escapeHTML(JSON.stringify(item.new_data || {}, null, 2))}</pre></details></li>`).join("")}</ol>` : "<p>No history available.</p>"}</details>
                        ${canWrite ? `<button type="button" class="button button-secondary" data-edit-application="${escapeHTML(app.id)}">Edit Application</button>${renderForm(journey, app)}` : ""}</article>`;
                }).join("") : "<p>No applications are recorded for this journey yet.</p>"}
                ${canWrite ? renderForm(journey) : ""}</section>`;
        }).join("");

        panel.querySelectorAll("[data-add-application]").forEach(button => button.addEventListener("click", () => {
            const form = panel.querySelector(`[data-admin-application-form][data-journey-id="${CSS.escape(button.dataset.addApplication)}"][data-application-id=""]`);
            if (form) { form.hidden = false; form.querySelector('[name="title"]')?.focus(); }
        }));
        panel.querySelectorAll("[data-edit-application]").forEach(button => button.addEventListener("click", () => {
            const form = panel.querySelector(`[data-admin-application-form][data-application-id="${CSS.escape(button.dataset.editApplication)}"]`);
            if (form) { form.hidden = false; form.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
        }));
        panel.querySelectorAll("[data-cancel-application]").forEach(button => button.addEventListener("click", () => { button.closest("form")?.reset(); button.closest("form").hidden = true; }));
        panel.querySelectorAll("[data-admin-application-form]").forEach(form => form.addEventListener("submit", async event => {
            event.preventDefault();
            if (!hasPermission(getCurrentUser(), "applications.write")) return;
            const submit = form.querySelector('[type="submit"]');
            const message = form.querySelector("[data-application-message]");
            const values = new FormData(form);
            submit.disabled = true;
            if (message) message.textContent = "Saving application…";
            const dateOrNull = name => String(values.get(name) || "") || null;
            try {
                const { error } = await lordblessSupabase.rpc("save_client_application", {
                    p_client_id: clientId,
                    p_journey_id: form.dataset.journeyId,
                    p_application_id: form.dataset.applicationId || null,
                    p_title: String(values.get("title") || "").trim(),
                    p_application_type: String(values.get("application_type") || ""),
                    p_institution_name: String(values.get("institution_name") || "").trim(),
                    p_destination_country: String(values.get("destination_country") || "").trim(),
                    p_application_reference: String(values.get("application_reference") || "").trim(),
                    p_submitted_at: dateOrNull("submitted_at"),
                    p_status: String(values.get("status") || "preparing"),
                    p_expected_decision_at: dateOrNull("expected_decision_at"),
                    p_client_update: String(values.get("client_update") || "").trim(),
                    p_action_required: String(values.get("action_required") || "").trim(),
                    p_internal_notes: String(values.get("internal_notes") || "").trim(),
                    p_client_visible: values.get("client_visible") === "on"
                });
                if (error) throw error;
                renderAdminApplicationsPanel(clientId);
            } catch (error) {
                if (message) message.textContent = error?.message || "The application could not be saved.";
                submit.disabled = false;
            }
        }));
    };
    content().catch(error => {
        if (panel.isConnected) panel.innerHTML = `<p role="alert">Applications could not be loaded: ${escapeHTML(error?.message || "Unknown error")}</p>`;
    });
}

function openEnquiry(
    reference
) {

    const enquiry =
        state.enquiries.find(
            item =>
                item.reference ===
                reference
        );


    if (!enquiry) {

        return;

    }


    renderEnquiryDetail(
    modalContent,
    enquiry,
    enquiry.client || null
);

    enquiryModal.classList.remove(
        "hidden"
    );

    if (
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
            .test(String(enquiry.client?.id || ""))
    ) {
        void Promise.all([
            loadAdminJourneys(enquiry.client.id),
            loadAdminJourneyAssignees()
        ]).then(() => renderAdminJourneyPanel(enquiry.client.id));
    }

    const portalAccessButton =
        modalContent.querySelector(
            '[data-enquiry-action="create-client-access"]'
        );

    if (portalAccessButton) {
        portalAccessButton.addEventListener("click", async () => {
            const clientId = portalAccessButton.dataset.clientId;
            const message = modalContent.querySelector(
                "[data-enquiry-action-message]"
            );

            portalAccessButton.disabled = true;
            if (message) message.textContent = "Creating Client Portal access…";

            try {
                const result = await requestClientPortalAccess(clientId, "create", {
                    ensureAssessment: !isAutosEnquiryRecord(enquiry)
                });
                const assessmentState = await loadAdminAssessmentState(clientId, {
                    includeConsultation: !isAutosEnquiryRecord(enquiry), isAutos: isAutosEnquiryRecord(enquiry), enquiryId: enquiry.id
                });
                if (message) {
                    const accessMessage = result?.already_linked
                        ? "This client already has linked Client Portal access."
                        : result?.existing_auth_user_linked
                            ? "The existing Auth account was linked to this client; no duplicate identity was created."
                            : "Client Portal invitation created successfully.";
                    message.textContent = result?.assessmentRequestError
                        ? `${accessMessage} Initial assessment request could not be ensured: ${result.assessmentRequestError}`
                        : result?.assessmentRequestSkipped
                            ? `${accessMessage} Finance payment-request permission is required to ensure the assessment request.`
                            : assessmentState.assessmentPayment || result?.assessmentPayment
                                ? `${accessMessage} Initial assessment payment request is ready in Finance.`
                                : assessmentState.assessmentError
                                    ? `${accessMessage} Assessment request status: ${assessmentState.assessmentError}`
                                    : accessMessage;
                }
                portalAccessButton.textContent = "Portal Access Linked";
            } catch (error) {
                if (message) {
                    message.textContent =
                        error?.message || "Unable to create Client Portal access.";
                }
                portalAccessButton.disabled = false;
            }
        });
    }

    const initialAssessmentPaymentButton =
        modalContent.querySelector(
            '[data-enquiry-action="request-initial-assessment-payment"]'
        );

    if (initialAssessmentPaymentButton) {
        initialAssessmentPaymentButton.addEventListener("click", () => {
            if (
                !window.LORDBLESS_PAYMENT_REQUEST ||
                typeof window.LORDBLESS_PAYMENT_REQUEST.render !== "function"
            ) {
                window.alert("Payment Request engine is not available.");
                return;
            }

            closeEnquiryModal();
            window.LORDBLESS_PAYMENT_REQUEST.render(
                document.body,
                enquiry.client,
                null,
                {
                    purpose: "initial_assessment_consultation",
                    initialAssessment: true,
                    currency: "GHS",
                    databaseAssessment: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
                        String(enquiry.client?.id || "")
                    )
                }
            );
        });
    }


    initialiseStatusManager(
        enquiry
    );


    initialiseNotes(
        enquiry
    );


    initialiseFollowups(
        enquiry
    );

}

/* =========================================
   TEAM ACCESS INITIALISATION
========================================= */

function initialiseTeamAccess() {

    /*
       Team & Access is now rendered
       dynamically through renderView().
       
       No static event binding is required
       during application startup.
    */

    return;

}


/* =========================================
   PLACEHOLDER
========================================= */

function renderPlaceholder(
    title,
    message
) {

    appContent.innerHTML = `

        <section class="section">

            <div class="empty-state">

                <div class="empty-state-title">
                    ${escapeHTML(title)}
                </div>

                <div class="empty-state-text">
                    ${escapeHTML(message)}
                </div>

            </div>

        </section>

    `;

}


/* =========================================
   STAT CARD
========================================= */

function statCard(
    label,
    value,
    description
) {

    return `

        <div class="stat-card">

            <div class="stat-label">
                ${escapeHTML(label)}
            </div>

            <div class="stat-value">
                ${escapeHTML(
                    String(value)
                )}
            </div>

            <div class="stat-description">
                ${escapeHTML(
                    description
                )}
            </div>

        </div>

    `;

}


/* =========================================
   FORMAT SERVICES
========================================= */

function formatServices(
    services
) {

    if (
        !Array.isArray(services) ||
        !services.length
    ) {

        return "Not provided";

    }


    return services
        .map(
            service => {
                const normalized = String(service || "").toLowerCase().replace(/[-_]/g, " ").trim();
                const labels = {
                    education: "Global Education",
                    careers: "Global Careers",
                    "travel tourism": "Travel & Tourism",
                    travel: "Travel & Tourism",
                    tourism: "Travel & Tourism",
                    "business services": "Business Services",
                    business: "Business Services",
                    "gold services": "Gold Services",
                    mobility: "Global Settlement",
                    autos: "LORDBLESS AUTOS"
                };
                return labels[normalized] || normalized.replace(/\b\w/g, character => character.toUpperCase());
            }
        )
        .join(", ");

}


/* =========================================
   FORMAT DATE
========================================= */

function formatDate(
    date
) {

    if (!date) {

        return "Not provided";

    }


    return new Date(
        date
    ).toLocaleDateString(
        "en-GB",
        {
            day: "2-digit",
            month: "short",
            year: "numeric"
        }
    );

}


/* =========================================
   HTML ESCAPING
========================================= */

function escapeHTML(
    value
) {

    return String(
        value ?? ""
    )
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


/* =========================================
   MODAL
========================================= */

function setupModal() {

    if (!closeModal) {

        return;

    }


    closeModal.addEventListener(
        "click",
        closeEnquiryModal
    );


    document
        .querySelector(
            ".modal-backdrop"
        )
        ?.addEventListener(
            "click",
            closeEnquiryModal
        );


    document.addEventListener(
        "keydown",
        event => {

            if (
                event.key ===
                "Escape"
            ) {

                closeEnquiryModal();

            }

        }
    );

}


function closeEnquiryModal() {

    if (!enquiryModal) {

        return;

    }


    enquiryModal.classList.add(
        "hidden"
    );

}


/* =========================================
   DEVELOPMENTadmin/admin.js
========================================= */

console.log(
    "LORDBLESS ADMIN PORTAL: Development UI loaded."
);
