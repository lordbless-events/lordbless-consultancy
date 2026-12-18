/* LORDBLESS AUTOS catalogue administration. Access is also enforced by database RLS. */
window.LORDBLESS_AUTOS_ADMIN = (() => {
    const BUCKET = "lordbless-autos-catalogue";
    const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
    const REVERIFY_FIELDS = [
        "make", "model", "year", "mileage_km", "condition", "fuel_type",
        "transmission", "drivetrain", "engine", "description",
        "supplier_name", "supplier_vehicle_id", "supplier_listing_url"
    ];
    let root;
    let vehicles = [];
    let activeVehicle = null;
    let photos = [];
    let notice = "";
    let error = "";
    let busy = false;
    let bulkPackage = { vehiclesFile: null, mappingFile: null, imageFiles: [], records: null, mapping: null, photoFiles: null, preflight: null, config: null };
    let bulkStatus = "Select a vehicle package, photo mapping, and matching image files, then validate before import.";
    let bulkErrors = [];
    let catalogueSearch = "";
    let catalogueFilters = { status: "all", verification: "all", availability: "all" };
    let cataloguePage = 1;
    let selectedVehicleIds = new Set();
    let coverVehicleIds = new Set();
    let coverStatusError = "";
    const CATALOGUE_PAGE_SIZE = 15;

    async function render(container) {
        root = container;
        root.innerHTML = '<section class="section"><p>Loading AUTOS catalogue…</p></section>';
        if (typeof lordblessSupabase === "undefined") {
            root.innerHTML = '<section class="section"><p role="alert">The Supabase client is unavailable. No local/mock catalogue is shown.</p></section>';
            return;
        }
        await loadData();
        renderWorkspace();
    }

    async function loadData() {
        error = "";
        const { data, error: queryError } = await lordblessSupabase
            .from("autos_vehicles")
            .select("*")
            .order("reference", { ascending: true });
        if (queryError) {
            vehicles = [];
            error = `Catalogue records could not be loaded: ${queryError.message}`;
            return;
        }
        vehicles = data || [];
        coverVehicleIds = new Set();
        coverStatusError = "";
        const vehicleIds = vehicles.map(vehicle => vehicle.id).filter(Boolean);
        for (let offset = 0; offset < vehicleIds.length; offset += 100) {
            const { data: coverRows, error: coverError } = await lordblessSupabase
                .from("autos_vehicle_photos")
                .select("vehicle_id,is_cover")
                .in("vehicle_id", vehicleIds.slice(offset, offset + 100));
            if (coverError) {
                coverStatusError = coverError.message || "Cover photo status could not be loaded.";
                coverVehicleIds.clear();
                break;
            }
            for (const photo of coverRows || []) if (photo.is_cover) coverVehicleIds.add(photo.vehicle_id);
        }
        if (activeVehicle) {
            activeVehicle = vehicles.find(vehicle => vehicle.id === activeVehicle.id) || null;
            await loadPhotos();
        }
    }

    async function loadPhotos() {
        photos = [];
        if (!activeVehicle) return;
        const { data, error: photoError } = await lordblessSupabase
            .from("autos_vehicle_photos")
            .select("*")
            .eq("vehicle_id", activeVehicle.id)
            .order("sort_order", { ascending: true });
        if (photoError) {
            error = `Vehicle photos could not be loaded: ${photoError.message}`;
            return;
        }
        photos = await Promise.all((data || []).map(async photo => {
            const { data: signed, error: signError } = await lordblessSupabase.storage.from(BUCKET).createSignedUrl(photo.storage_path, 3600);
            return { ...photo, signedUrl: signError ? "" : signed?.signedUrl || "" };
        }));
    }

    function renderWorkspace() {
        const selected = activeVehicle || {};
        const escape = escapeHTML;
        const supplierUrl = safeSupplierUrl(activeVehicle?.supplier_listing_url);
        const opt = (value, label, current) => `<option value="${escape(value)}" ${current === value ? "selected" : ""}>${escape(label)}</option>`;
        const canManage = typeof hasPermission === "function" && hasPermission(typeof getCurrentUser === "function" ? getCurrentUser() : null, "autos.manage");
        root.innerHTML = `<section class="section autos-admin">
            <div class="section-header"><div><h2>LORDBLESS AUTOS Catalogue</h2><p class="section-subtitle">Draft, verify and publish catalogue records. Public visitors see only verified, published vehicles.</p></div><div class="autos-admin-toolbar"><button type="button" class="secondary-button" data-autos-import-toggle ${canManage ? "" : "hidden"}>Import Vehicle Batch</button><button type="button" class="primary-button" data-autos-new>New draft</button></div></div>
            ${error ? `<p class="autos-admin-alert is-error" role="alert">${escape(error)}</p>` : ""}
            ${notice ? `<p class="autos-admin-alert" role="status">${escape(notice)}</p>` : ""}
            ${canManage ? renderBulkImporter(escape) : ""}
            <div class="autos-admin-layout">
                <aside class="autos-admin-records">
                    <h3>Vehicle records (${vehicles.length})</h3>
                    <div class="autos-admin-catalogue-filters">
                        <label>Search<input type="search" data-autos-search value="${escape(catalogueSearch)}" placeholder="Reference, make, model, year"></label>
                        <label>Publication<select data-autos-filter="status">${catalogueFilterOptions("status", escape)}</select></label>
                        <label>Verification<select data-autos-filter="verification">${catalogueFilterOptions("verification", escape)}</select></label>
                        <label>Availability<select data-autos-filter="availability">${catalogueFilterOptions("availability", escape)}</select></label>
                    </div>
                    <div data-autos-record-results>${renderRecordResults(escape, canManage)}</div>
                </aside>
                <div class="autos-admin-editor">
                    <form id="autos-admin-vehicle-form">
                        <div class="autos-admin-form-heading"><h3>${activeVehicle ? `Edit ${escape(activeVehicle.reference)}` : "Create a vehicle draft"}</h3><p>Confirm supplier details before setting verification to verified or publishing.</p>${activeVehicle?.verified_at ? `<p class="autos-admin-verification-meta">Last verified: ${escape(new Date(activeVehicle.verified_at).toLocaleString())}</p>` : ""}</div>
                        <div class="autos-admin-fields">
                            <label>LORDBLESS reference<input name="reference" required pattern="LBC-CAR-[0-9]{4}" maxlength="12" placeholder="LBC-CAR-0001" value="${escape(selected.reference || "")}" ${activeVehicle ? "readonly" : ""}></label>
                            <label>Make<input name="make" maxlength="80" value="${escape(selected.make || "")}"></label>
                            <label>Model / variant<input name="model" maxlength="160" value="${escape(selected.model || "")}"></label>
                            <label>Year<input name="year" type="number" min="2016" max="2100" value="${escape(selected.year || "")}"></label>
                            <label>Mileage (km)<input name="mileage_km" type="number" min="0" value="${escape(selected.mileage_km ?? "")}"></label>
                            <label>Body type<input name="body_type" maxlength="60" value="${escape(selected.body_type || "")}"></label>
                            <label>Condition<input name="condition" maxlength="60" value="${escape(selected.condition || "")}"></label>
                            <label>Fuel / powertrain<input name="fuel_type" maxlength="60" value="${escape(selected.fuel_type || "")}"></label>
                            <label>Transmission<input name="transmission" maxlength="60" value="${escape(selected.transmission || "")}"></label>
                            <label>Drivetrain<input name="drivetrain" maxlength="60" value="${escape(selected.drivetrain || "")}"></label>
                            <label>Engine<input name="engine" maxlength="60" value="${escape(selected.engine || "")}"></label>
                            <label>Supplier name<input name="supplier_name" maxlength="160" value="${escape(selected.supplier_name || "CBBase")}"></label>
                            <label>Supplier / source ID<input name="supplier_vehicle_id" maxlength="120" value="${escape(selected.supplier_vehicle_id || "")}"></label>
                            <label>Supplier listing URL<input name="supplier_listing_url" type="url" maxlength="1000" value="${escape(selected.supplier_listing_url || "")}"></label>
                            <label>Verification status<select name="verification_status">${opt("pending", "Pending confirmation", selected.verification_status || "pending")}${opt("verified", "Verified", selected.verification_status)}${opt("conflict", "Conflict — keep draft", selected.verification_status)}</select></label>
                            <label>Catalogue status<select name="status">${opt("draft", "Draft", selected.status || "draft")}${opt("published", "Published", selected.status)}${opt("unavailable", "Unavailable", selected.status)}</select></label>
                            <label>Customer availability<select name="availability_status">${opt("available_ghana", "Available in Ghana", selected.availability_status || "available_sourcing")}${opt("available_sourcing", "Available for Sourcing", selected.availability_status || "available_sourcing")}${opt("reserved", "Reserved", selected.availability_status)}${opt("sold", "Sold", selected.availability_status)}</select></label>
                            <label>Promotional order<input name="promotional_order" type="number" min="0" step="1" value="${escape(selected.promotional_order ?? 0)}"></label>
                            <label class="autos-admin-featured"><input name="is_featured" type="checkbox" ${selected.is_featured ? "checked" : ""}> Feature on public AUTOS showcases</label>
                            <label class="autos-admin-wide">Verification notes<textarea name="verification_notes" rows="3" maxlength="4000">${escape(selected.verification_notes || "")}</textarea></label>
                            <label class="autos-admin-wide">Public description<textarea name="description" rows="3" maxlength="2000">${escape(selected.description || "")}</textarea></label>
                        </div>
                        <div class="autos-admin-actions"><button type="submit" class="primary-button" ${busy ? "disabled" : ""}>Save vehicle</button>${activeVehicle ? `${supplierUrl ? `<a href="${escape(supplierUrl)}" target="_blank" rel="noopener noreferrer">Open supplier listing</a>` : ""}<button type="button" class="secondary-button" data-autos-preview>Preview public listing</button>` : ""}</div>
                    </form>
                    ${activeVehicle ? renderPhotoManager(escape) : `<p class="autos-admin-photo-note">Save the draft before adding photographs. Add only photographs matched to this exact vehicle. The multi-file upload is the dependable fallback; CBBase images are not hotlinked.</p>`}
                </div>
            </div>
        </section>`;
        bindWorkspaceEvents();
    }

    function catalogueFilterOptions(key, escape) {
        const options = key === "status"
            ? [["all", "All publication statuses"], ["draft", "Draft"], ["published", "Published"], ["unavailable", "Unavailable"]]
            : key === "verification"
                ? [["all", "All verification statuses"], ["verified", "Verified"], ["pending", "Pending"], ["conflict", "Conflict"]]
                : [["all", "All availability statuses"], ["available_ghana", "Available in Ghana"], ["available_sourcing", "Available for sourcing"], ["reserved", "Reserved"], ["sold", "Sold"]];
        return options.map(([value, label]) => `<option value="${escape(value)}" ${catalogueFilters[key] === value ? "selected" : ""}>${escape(label)}</option>`).join("");
    }

    function getFilteredCatalogueVehicles() {
        const query = catalogueSearch.trim().toLowerCase();
        return vehicles.filter(vehicle => {
            const searchable = [vehicle.reference, vehicle.make, vehicle.model, vehicle.year].filter(value => value != null).join(" ").toLowerCase();
            return (!query || searchable.includes(query))
                && (catalogueFilters.status === "all" || vehicle.status === catalogueFilters.status)
                && (catalogueFilters.verification === "all" || vehicle.verification_status === catalogueFilters.verification)
                && (catalogueFilters.availability === "all" || vehicle.availability_status === catalogueFilters.availability);
        });
    }

    function getPublicationExclusions(vehicle) {
        const reasons = [];
        if (vehicle.status !== "draft") reasons.push(`status is ${vehicle.status || "unset"}`);
        if (vehicle.verification_status !== "verified") reasons.push(`verification is ${vehicle.verification_status || "unset"}`);
        if (!vehicle.verified_at) reasons.push("verified metadata is missing");
        if (!Number.isInteger(Number(vehicle.year)) || Number(vehicle.year) < 2016) reasons.push("model year is missing or below 2016");
        if (!String(vehicle.make || "").trim()) reasons.push("make is missing");
        if (!String(vehicle.model || "").trim()) reasons.push("model is missing");
        if (coverStatusError) reasons.push("cover photo status could not be verified");
        else if (!coverVehicleIds.has(vehicle.id)) reasons.push("cover photo is missing");
        return reasons;
    }

    function renderRecordResults(escape, canManage) {
        const filtered = getFilteredCatalogueVehicles();
        const pageCount = Math.max(1, Math.ceil(filtered.length / CATALOGUE_PAGE_SIZE));
        cataloguePage = Math.min(Math.max(1, cataloguePage), pageCount);
        const start = (cataloguePage - 1) * CATALOGUE_PAGE_SIZE;
        const pageRows = filtered.slice(start, start + CATALOGUE_PAGE_SIZE);
        const pageAllSelected = pageRows.length > 0 && pageRows.every(vehicle => selectedVehicleIds.has(vehicle.id));
        const selected = vehicles.filter(vehicle => selectedVehicleIds.has(vehicle.id));
        const eligibleCount = selected.filter(vehicle => getPublicationExclusions(vehicle).length === 0).length;
        const checkbox = vehicle => canManage ? `<label class="autos-admin-select-record" aria-label="Select ${escape(vehicle.reference)}"><input type="checkbox" data-autos-select="${escape(vehicle.id)}" ${selectedVehicleIds.has(vehicle.id) ? "checked" : ""} ${busy ? "disabled" : ""}><span class="autos-admin-visually-hidden">Select ${escape(vehicle.reference)}</span></label>` : "";
        return `<div class="autos-admin-selection-toolbar">
                ${canManage ? `<label class="autos-admin-select-page"><input type="checkbox" data-autos-select-page ${pageAllSelected ? "checked" : ""} ${!pageRows.length || busy ? "disabled" : ""}> Select this page</label>` : ""}
                <span>${filtered.length ? `Showing ${start + 1}–${Math.min(start + CATALOGUE_PAGE_SIZE, filtered.length)} of ${filtered.length}` : "No matching vehicles"} · ${selected.length} selected</span>
                ${canManage ? `<button type="button" class="secondary-button" data-autos-bulk-publish ${!selected.length || busy ? "disabled" : ""}>Review &amp; publish selected (${eligibleCount} eligible)</button>` : ""}
            </div>
            <div class="autos-admin-record-list">${pageRows.length ? pageRows.map(vehicle => `<article class="autos-admin-record ${vehicle.id === activeVehicle?.id ? "is-selected" : ""}">${checkbox(vehicle)}<button type="button" data-autos-edit="${escape(vehicle.id)}"><strong>${escape(vehicle.reference)}</strong><span>${escape([vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(" ") || "Details pending")}</span><small>${escape(vehicle.status)} · ${escape(vehicle.verification_status)}</small></button></article>`).join("") : `<p>No catalogue records match these filters.</p>`}</div>
            <nav class="autos-admin-pagination" aria-label="Catalogue record pages"><button type="button" data-autos-page="prev" ${cataloguePage <= 1 ? "disabled" : ""}>Previous</button><span>Page ${cataloguePage} of ${pageCount}</span><button type="button" data-autos-page="next" ${cataloguePage >= pageCount ? "disabled" : ""}>Next</button></nav>`;
    }

    function refreshRecordResults() {
        const container = root?.querySelector("[data-autos-record-results]");
        if (!container) return;
        const canManage = typeof hasPermission === "function" && hasPermission(typeof getCurrentUser === "function" ? getCurrentUser() : null, "autos.manage");
        container.innerHTML = renderRecordResults(escapeHTML, canManage);
        bindRecordResultEvents();
    }

    function bindRecordResultEvents() {
        root.querySelectorAll("[data-autos-select]").forEach(input => input.addEventListener("change", () => {
            if (input.checked) selectedVehicleIds.add(input.dataset.autosSelect);
            else selectedVehicleIds.delete(input.dataset.autosSelect);
            refreshRecordResults();
        }));
        root.querySelector("[data-autos-select-page]")?.addEventListener("change", event => {
            const rows = getFilteredCatalogueVehicles();
            const start = (cataloguePage - 1) * CATALOGUE_PAGE_SIZE;
            rows.slice(start, start + CATALOGUE_PAGE_SIZE).forEach(vehicle => event.currentTarget.checked ? selectedVehicleIds.add(vehicle.id) : selectedVehicleIds.delete(vehicle.id));
            refreshRecordResults();
        });
        root.querySelectorAll("[data-autos-page]").forEach(button => button.addEventListener("click", () => {
            cataloguePage += button.dataset.autosPage === "next" ? 1 : -1;
            refreshRecordResults();
        }));
        root.querySelector("[data-autos-bulk-publish]")?.addEventListener("click", publishSelectedVehicles);
    }

    async function publishSelectedVehicles() {
        if (busy) return;
        const identity = typeof getCurrentUser === "function" ? getCurrentUser() : null;
        if (typeof hasPermission !== "function" || !hasPermission(identity, "autos.manage")) {
            error = "The current Admin identity does not have autos.manage.";
            renderWorkspace();
            return;
        }
        const selected = vehicles.filter(vehicle => selectedVehicleIds.has(vehicle.id));
        const eligible = selected.filter(vehicle => getPublicationExclusions(vehicle).length === 0);
        const excluded = selected.filter(vehicle => getPublicationExclusions(vehicle).length > 0);
        if (!selected.length || !eligible.length) {
            error = selected.length ? "No selected vehicles meet the publication requirements." : "Select one or more vehicle records first.";
            renderWorkspace();
            return;
        }
        const exclusionSummary = excluded.length ? `\n\nExcluded (${excluded.length}):\n${excluded.map(vehicle => `${vehicle.reference}: ${getPublicationExclusions(vehicle).join(", ")}`).join("\n")}` : "\n\nExcluded: none.";
        const confirmation = `Selected vehicles: ${selected.length}\nEligible for publication: ${eligible.length}${exclusionSummary}\n\nPublish the eligible drafts now?`;
        if (!window.confirm(confirmation)) return;
        busy = true;
        root.querySelector(".autos-admin")?.setAttribute("aria-busy", "true");
        const published = [], failed = [];
        try {
            const { data: authData, error: authError } = await lordblessSupabase.auth.getUser();
            if (authError || !authData?.user || authData.user.id !== identity?.id) throw new Error("Admin identity and authenticated Supabase session do not match. No vehicle was published.");
            if (!hasPermission(identity, "autos.manage")) throw new Error("The current Admin identity no longer has autos.manage. No vehicle was published.");
            for (const vehicle of eligible) {
                const { data, error: updateError } = await lordblessSupabase.from("autos_vehicles")
                    .update({ status: "published" })
                    .eq("id", vehicle.id)
                    .eq("status", "draft")
                    .eq("verification_status", "verified")
                    .select("id,reference,status")
                    .maybeSingle();
                if (updateError || !data) failed.push(`${vehicle.reference}: ${updateError?.message || "record changed or is no longer eligible"}`);
                else published.push(data.reference || vehicle.reference);
            }
            selectedVehicleIds.clear();
            const publicationError = failed.length ? `Some records could not be published: ${failed.join("; ")}` : "";
            notice = `Published ${published.length} of ${eligible.length} eligible vehicles.${excluded.length ? ` ${excluded.length} selected record(s) were excluded and remain unchanged.` : ""}`;
            await loadData();
            error = publicationError;
            renderWorkspace();
        } catch (cause) {
            const publicationError = cause?.message || String(cause);
            notice = published.length ? `Published ${published.length} vehicle(s) before the operation stopped.` : "";
            await loadData();
            error = publicationError;
            renderWorkspace();
        } finally {
            busy = false;
            root.querySelector(".autos-admin")?.removeAttribute("aria-busy");
        }
    }

    function renderBulkImporter(escape) {
        const count = bulkPackage.imageFiles.length;
        return `<section class="autos-admin-bulk" data-autos-import-panel hidden aria-labelledby="autos-import-title">
            <h3 id="autos-import-title">Authenticated catalogue batch import</h3>
            <p>Validates configurable vehicle records and their mapped local photos, then adds new records as drafts through this signed-in Admin session, <code>autos.manage</code>, and the existing private bucket. Supplier and verification fields remain in the private vehicle table; the public view exposes only its approved public fields.</p>
            <div class="autos-admin-bulk-inputs">
                <label>Vehicle package JSON<input type="file" accept="application/json,.json" data-autos-import-json></label>
                <label>Photograph mapping CSV<input type="file" accept="text/csv,.csv" data-autos-import-csv></label>
                <label>Matching image folder<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" webkitdirectory directory multiple data-autos-import-images></label>
            </div>
            <p class="autos-admin-bulk-selected" data-autos-import-selected>${count ? `${count} image files selected.` : "No images folder selected."}</p>
            <div class="autos-admin-actions"><button type="button" class="secondary-button" data-autos-import-validate ${busy ? "disabled" : ""}>Validate package and production</button><button type="button" class="primary-button" data-autos-import-run disabled>Import validated batch</button></div>
            <progress data-autos-import-progress max="100" value="0" aria-label="Catalogue batch import progress"></progress>
            <p class="autos-admin-bulk-status" role="status" aria-live="polite" data-autos-import-status>${escape(bulkStatus)}</p>
            <ul class="autos-admin-bulk-errors" data-autos-import-errors>${bulkErrors.map(item => `<li>${escape(item)}</li>`).join("")}</ul>
        </section>`;
    }

    function renderPhotoManager(escape) {
        const supplierUrl = safeSupplierUrl(activeVehicle.supplier_listing_url);
        const source = supplierUrl ? `<a href="${escape(supplierUrl)}" target="_blank" rel="noopener noreferrer">Open the recorded supplier listing to verify the vehicle and select its photographs.</a>` : "Record an HTTPS supplier listing URL before matching supplier photographs.";
        return `<section class="autos-admin-photos"><h3>Vehicle photo gallery</h3><p>${source} Upload the selected image files below to the dedicated private LORDBLESS AUTOS bucket.</p>
            <label class="autos-admin-upload">Add multiple photographs<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" multiple data-autos-upload ${busy ? "disabled" : ""}></label>
            <div class="autos-admin-photo-grid">${photos.map((photo, index) => `<article class="autos-admin-photo">${photo.signedUrl ? `<img src="${escape(photo.signedUrl)}" alt="${escape(activeVehicle.reference)} photograph ${index + 1}">` : `<div class="autos-photo-unavailable">Preview unavailable</div>`}<p>${photo.is_cover ? "Cover photo" : `Gallery photo ${index + 1}`}</p><div><button type="button" data-photo-cover="${escape(photo.id)}" ${photo.is_cover ? "disabled" : ""}>Set cover</button><button type="button" data-photo-up="${escape(photo.id)}" ${index === 0 ? "disabled" : ""} aria-label="Move photo earlier">↑</button><button type="button" data-photo-down="${escape(photo.id)}" ${index === photos.length - 1 ? "disabled" : ""} aria-label="Move photo later">↓</button><button type="button" data-photo-delete="${escape(photo.id)}">Remove</button></div></article>`).join("")}</div>
            <div class="autos-admin-preview" data-autos-preview-panel hidden><h4>Public preview</h4><p>${escape([activeVehicle.year, activeVehicle.make, activeVehicle.model].filter(Boolean).join(" "))}</p><p>${escape(activeVehicle.reference)} · ${escape(activeVehicle.body_type || "")} · ${escape(activeVehicle.fuel_type || "")}</p><p>No public price shown. Draft/conflict records remain off the public catalogue.</p>${photos.filter(photo => photo.is_cover && photo.signedUrl).map(photo => `<img src="${escape(photo.signedUrl)}" alt="Cover preview">`).join("")}</div>
        </section>`;
    }

    function bindWorkspaceEvents() {
        root.querySelector("[data-autos-search]")?.addEventListener("input", event => {
            catalogueSearch = event.currentTarget.value;
            cataloguePage = 1;
            refreshRecordResults();
        });
        root.querySelectorAll("[data-autos-filter]").forEach(select => select.addEventListener("change", event => {
            catalogueFilters[event.currentTarget.dataset.autosFilter] = event.currentTarget.value;
            cataloguePage = 1;
            refreshRecordResults();
        }));
        bindRecordResultEvents();
        root.querySelector("[data-autos-import-toggle]")?.addEventListener("click", () => {
            const panel = root.querySelector("[data-autos-import-panel]");
            if (panel) panel.hidden = !panel.hidden;
        });
        root.querySelector("[data-autos-import-json]")?.addEventListener("change", event => { bulkPackage.vehiclesFile = event.currentTarget.files?.[0] || null; resetBulkValidation(); });
        root.querySelector("[data-autos-import-csv]")?.addEventListener("change", event => { bulkPackage.mappingFile = event.currentTarget.files?.[0] || null; resetBulkValidation(); });
        root.querySelector("[data-autos-import-images]")?.addEventListener("change", event => {
            bulkPackage.imageFiles = Array.from(event.currentTarget.files || []);
            const label = root.querySelector("[data-autos-import-selected]");
            if (label) label.textContent = `${bulkPackage.imageFiles.length} image files selected.`;
            resetBulkValidation();
        });
        root.querySelector("[data-autos-import-validate]")?.addEventListener("click", validateBulkImport);
        root.querySelector("[data-autos-import-run]")?.addEventListener("click", executeBulkImport);
        root.querySelector("[data-autos-new]")?.addEventListener("click", () => { if (busy) return; activeVehicle = null; photos = []; notice = ""; error = ""; renderWorkspace(); });
        root.querySelectorAll("[data-autos-edit]").forEach(button => button.addEventListener("click", async () => {
            if (busy) return;
            activeVehicle = vehicles.find(vehicle => vehicle.id === button.dataset.autosEdit) || null;
            notice = "";
            await loadPhotos();
            renderWorkspace();
        }));
        root.querySelector("#autos-admin-vehicle-form")?.addEventListener("submit", saveVehicle);
        root.querySelector("[data-autos-upload]")?.addEventListener("change", uploadPhotos);
        root.querySelector("[data-autos-preview]")?.addEventListener("click", () => {
            if (busy) return;
            const panel = root.querySelector("[data-autos-preview-panel]");
            if (panel) panel.hidden = !panel.hidden;
        });
        root.querySelectorAll("[data-photo-cover]").forEach(button => button.addEventListener("click", () => setCover(button.dataset.photoCover)));
        root.querySelectorAll("[data-photo-up]").forEach(button => button.addEventListener("click", () => movePhoto(button.dataset.photoUp, -1)));
        root.querySelectorAll("[data-photo-down]").forEach(button => button.addEventListener("click", () => movePhoto(button.dataset.photoDown, 1)));
        root.querySelectorAll("[data-photo-delete]").forEach(button => button.addEventListener("click", () => removePhoto(button.dataset.photoDelete)));
    }

    function resetBulkValidation() {
        bulkPackage.records = null;
        bulkPackage.mapping = null;
        bulkPackage.photoFiles = null;
        bulkPackage.preflight = null;
        bulkErrors = [];
        bulkStatus = "Inputs changed. Validate the package again before any production write.";
        const run = root?.querySelector("[data-autos-import-run]");
        if (run) run.disabled = true;
        setBulkStatus(bulkStatus);
    }

    async function validateBulkImport() {
        if (busy) return;
        bulkErrors = [];
        bulkPackage.preflight = null;
        const status = root.querySelector("[data-autos-import-status]");
        if (status) status.textContent = "Validating package files...";
        try {
            if (!bulkPackage.vehiclesFile || !bulkPackage.mappingFile || !bulkPackage.imageFiles.length) {
                throw new Error("Select the preparation JSON, photograph mapping CSV, and the V3 images folder.");
            }
            const rows = JSON.parse(await bulkPackage.vehiclesFile.text());
            const csvText = await bulkPackage.mappingFile.text();
            const mapping = parseCsv(csvText);
            const validated = validateImportFiles(rows, mapping, bulkPackage.imageFiles);
            bulkPackage.config = validated.config;
            bulkPackage.records = validated.records;
            bulkPackage.mapping = validated.mapping;
            bulkPackage.photoFiles = validated.photoFiles;
            bulkStatus = `Package valid (${validated.records.length} vehicles, ${validated.mapping.length} mapped photos). Checking authenticated user, project, permissions, references, and private Storage bucket...`;
            setBulkStatus(bulkStatus);
            const preflight = await runProductionPreflight(validated.records, validated.mapping);
            bulkPackage.preflight = preflight;
            bulkStatus = `Ready. Production has ${preflight.existingVehicles} expected vehicle records and ${preflight.existingPhotos} expected photo associations. Import can resume safely.`;
            setBulkStatus(bulkStatus);
            const run = root.querySelector("[data-autos-import-run]");
            if (run) run.disabled = false;
        } catch (cause) {
            const message = cause?.message || String(cause);
            bulkErrors = [message];
            bulkStatus = "Validation failed. No production records or files were written.";
            setBulkStatus(bulkStatus);
            const list = root.querySelector("[data-autos-import-errors]");
            if (list) list.innerHTML = `<li>${escapeHTML(message)}</li>`;
            const run = root.querySelector("[data-autos-import-run]");
            if (run) run.disabled = true;
        }
    }

    function validateImportFiles(input, mapping, files) {
        const problems = [];
        const config = Array.isArray(input)
            ? { batch_id: "legacy-v3", records: input, legacy_format: true }
            : input && typeof input === "object" ? input : null;
        if (!config || !Array.isArray(config.records) || !config.records.length) throw new Error("Vehicle package must contain a non-empty records array.");
        if (!Array.isArray(mapping) || !mapping.length) throw new Error("Photograph mapping must contain at least one mapped image.");
        if (!Array.isArray(files) || !files.length) throw new Error("Select the local image files that match the photograph mapping.");
        const batchId = String(config.batch_id || "").trim();
        if (!/^[A-Za-z0-9][A-Za-z0-9._-]{1,79}$/.test(batchId)) problems.push("Package batch_id is required and may contain only letters, numbers, dots, underscores, and hyphens.");
        const supplierDefault = String(config.supplier_name || "").trim();
        if (!config.legacy_format && config.verification_status !== "verified") problems.push("A new-format vehicle package must declare verification_status=verified after source review; unverified shortlist leads cannot be imported.");
        const referenceStart = config.reference_start == null || config.reference_start === "" ? null : Number(config.reference_start);
        if (referenceStart != null && (!Number.isInteger(referenceStart) || referenceStart < 1 || referenceStart > 9999)) problems.push("reference_start must be an integer from 1 to 9999.");

        const records = config.records.map(row => ({ ...row }));
        const suppliedRefs = records.filter(row => row.reference).map(row => Number(String(row.reference).match(/(\d{4})$/)?.[1] || 0));
        let nextReference = referenceStart || (suppliedRefs.length ? Math.max(...suppliedRefs) + 1 : null);
        const refs = new Set(), supplierKeys = new Set(), listingKeys = new Set(), offerKeys = new Set();
        for (const row of records) {
            row.supplier_name = String(row.supplier_name || supplierDefault).trim();
            row.supplier_vehicle_id = String(row.supplier_vehicle_id || "").trim();
            row.supplier_listing_url = String(row.supplier_listing_url || "").trim();
            row.make = String(row.make || "").trim();
            row.model = String(row.model || "").trim();
            if (!row.supplier_name || !row.supplier_vehicle_id || !row.supplier_listing_url || !row.make || !row.model) problems.push(`A vehicle is missing supplier, listing, make, or model identity (${row.supplier_vehicle_id || row.model || "unknown row"}).`);
            const supplierKey = getSupplierKey(row);
            if (supplierKeys.has(supplierKey)) problems.push(`Duplicate supplier vehicle identifier in package: ${row.supplier_vehicle_id || "unknown"}.`);
            supplierKeys.add(supplierKey);
            try {
                const url = new URL(row.supplier_listing_url);
                if (url.protocol !== "https:" || url.username || url.password) problems.push(`${row.reference || row.supplier_vehicle_id} must use an HTTPS supplier URL without embedded credentials.`);
                row.supplier_listing_url = url.href;
            } catch { problems.push(`${row.reference || row.supplier_vehicle_id} has an invalid supplier listing URL.`); }
            const listingKey = `${row.supplier_name.toLowerCase()}|${row.supplier_listing_url.toLowerCase()}`;
            if (listingKeys.has(listingKey)) problems.push(`Duplicate supplier listing URL in package: ${row.supplier_listing_url}.`);
            listingKeys.add(listingKey);
            if (!row.reference) {
                if (!Number.isInteger(nextReference) || nextReference > 9999) problems.push(`No safe reference can be assigned to ${row.supplier_vehicle_id}; add a reference or reference_start to the package.`);
                else row.reference = `LBC-CAR-${String(nextReference++).padStart(4, "0")}`;
            }
            if (!/^LBC-CAR-\d{4}$/.test(String(row.reference)) || refs.has(row.reference)) problems.push(`Invalid or duplicate catalogue reference: ${row.reference || "missing"}.`);
            refs.add(row.reference);
            row.year = row.year == null || row.year === "" ? null : Number(row.year);
            row.mileage_km = row.mileage_km == null || row.mileage_km === "" ? null : Number(row.mileage_km);
            if (row.year != null && (!Number.isInteger(row.year) || row.year < 2016 || row.year > 2100)) problems.push(`${row.reference} has a year outside the database constraint.`);
            if (row.mileage_km != null && (!Number.isInteger(row.mileage_km) || row.mileage_km < 0)) problems.push(`${row.reference} has invalid mileage.`);
            row.status = "draft";
            row.verification_status = config.legacy_format ? "pending" : String(row.verification_status || config.verification_status || "pending");
            if (!config.legacy_format && row.verification_status !== "verified") problems.push(`${row.reference || row.supplier_vehicle_id} is not verified for import.`);
            const offerKey = getOfferKey(row);
            if (offerKeys.has(offerKey)) problems.push(`Duplicate make/model/year and powertrain offering in package: ${row.make} ${row.model} ${row.year || "year unknown"}.`);
            offerKeys.add(offerKey);
        }
        if (supplierDefault && records.some(row => row.supplier_name.toLowerCase() !== supplierDefault.toLowerCase())) problems.push("Every record must use the package's declared supplier_name.");
        if (problems.length) throw new Error(problems.slice(0, 16).join(" ") + (problems.length > 16 ? ` Plus ${problems.length - 16} more validation errors.` : ""));

        const recordsByReference = new Map(records.map(row => [row.reference, row]));
        const recordsBySupplier = new Map(records.map(row => [getSupplierKey(row), row]));
        const normalizedFiles = new Map();
        for (const file of files) {
            if (!/^image\/(jpeg|png|webp|avif)$/i.test(file.type || "") || file.size > MAX_IMAGE_BYTES) continue;
            const path = normalizeSelectedImagePath(file.webkitRelativePath || file.name);
            if (!normalizedFiles.has(path)) normalizedFiles.set(path, []);
            normalizedFiles.get(path).push(file);
        }
        const mapKeys = new Set(), coverCounts = new Map(), orderSets = new Map(), mappedFilePaths = new Set(), photoFiles = new Map();
        const normalizedMapping = mapping.map(item => {
            const reference = String(item.Reference || item.reference || item.VehicleReference || item.vehicle_reference || "").trim();
            const supplierId = String(item.SupplierVehicleID || item.supplier_vehicle_id || item.supplier_id || "").trim();
            const listingUrl = String(item.ListingURL || item.supplier_listing_url || item.source_listing_url || "").trim();
            let row = reference ? recordsByReference.get(reference) : null;
            if (!row && supplierId) row = recordsBySupplier.get(`${supplierDefault.toLowerCase()}|${supplierId.toLowerCase()}`) || records.find(candidate => candidate.supplier_vehicle_id.toLowerCase() === supplierId.toLowerCase());
            if (!row && listingUrl) row = records.find(candidate => candidate.supplier_listing_url === listingUrl);
            if (!row || (supplierId && supplierId.toLowerCase() !== row.supplier_vehicle_id.toLowerCase()) || (listingUrl && listingUrl !== row.supplier_listing_url)) problems.push(`Photo mapping does not identify a matching package vehicle (${reference || supplierId || listingUrl || "unknown"}).`);
            const order = Number(item.ImageOrder || item.image_order || item.order || item.sort_order + 1);
            const downloadedFile = String(item.DownloadedFile || item.downloaded_file || item.filename || item.path || "").replace(/\\/g, "/");
            const expectedPath = normalizeSelectedImagePath(downloadedFile);
            if (!Number.isInteger(order) || order < 1) problems.push(`Invalid photo order for ${downloadedFile || "mapped photo"}.`);
            if (!/^images\/[^/]+\/[^/]+\.(?:jpe?g|png|webp|avif)$/i.test(expectedPath) || expectedPath.split("/").some(part => part === "." || part === "..")) problems.push(`Photo mapping contains an unsafe image path: ${expectedPath || "empty"}.`);
            if (row && expectedPath.split("/")[1] && ![row.reference.toLowerCase(), row.supplier_vehicle_id.toLowerCase()].includes(expectedPath.split("/")[1].toLowerCase())) problems.push(`Photo folder does not match ${row.reference}: ${expectedPath}.`);
            const downloadStatus = String(item.DownloadStatus || item.download_status || "").trim();
            if (downloadStatus && !/^(downloaded|ready|optimized|optimised)$/i.test(downloadStatus)) problems.push(`Mapped photograph is not locally ready: ${expectedPath}.`);
            const key = row ? `${getSupplierKey(row)}|${order}` : `unknown|${order}`;
            if (mapKeys.has(key)) problems.push(`Duplicate mapped photo order: ${key}.`);
            mapKeys.add(key);
            if (row) {
                if (!orderSets.has(row.reference)) orderSets.set(row.reference, new Set());
                orderSets.get(row.reference).add(order);
                if (String(item.IsCover ?? item.is_cover ?? item.cover ?? "").toLowerCase() === "true" || item.IsCover === true || item.is_cover === true || item.cover === true) coverCounts.set(row.reference, (coverCounts.get(row.reference) || 0) + 1);
                const mappedKey = `${row.reference}|${expectedPath}`;
                if (mappedFilePaths.has(mappedKey)) problems.push(`A photo file is mapped more than once for ${row.reference}: ${expectedPath}.`);
                mappedFilePaths.add(mappedKey);
            }
            const matches = normalizedFiles.get(expectedPath) || [];
            if (matches.length !== 1) problems.push(`${expectedPath || "Mapped photo"} matched ${matches.length} local files.`);
            else photoFiles.set(key, matches[0]);
            return { row, supplierId: row?.supplier_vehicle_id || supplierId, supplierKey: row ? getSupplierKey(row) : "", order, filename: expectedPath.split("/").pop(), isCover: (String(item.IsCover ?? item.is_cover ?? item.cover ?? "").toLowerCase() === "true" || item.IsCover === true || item.is_cover === true || item.cover === true), key, expectedPath };
        });
        for (const row of records) {
            const orders = Array.from(orderSets.get(row.reference) || []).sort((a, b) => a - b);
            if (coverCounts.get(row.reference) !== 1) problems.push(`${row.reference} must have exactly one cover photo mapping.`);
            if (!orders.length || orders.some((order, index) => order !== index + 1)) problems.push(`${row.reference} photos must be mapped in sequential order starting at 1.`);
        }
        if (problems.length) throw new Error(problems.slice(0, 16).join(" ") + (problems.length > 16 ? ` Plus ${problems.length - 16} more validation errors.` : ""));
        return { config, records, mapping: normalizedMapping.sort((a, b) => a.row.reference.localeCompare(b.row.reference) || a.order - b.order), photoFiles };
    }

    function getSupplierKey(row) {
        return `${String(row.supplier_name || "").trim().toLowerCase()}|${String(row.supplier_vehicle_id || "").trim().toLowerCase()}`;
    }

    function normalizeVehicleName(value) {
        const text = String(value || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
        const aliases = new Map([["nissan altima", "nissan altima teana"], ["nissan teana", "nissan altima teana"], ["hyundai accent", "hyundai reina accent"], ["hyundai reina", "hyundai reina accent"], ["byd tang new energy", "byd tang"]]);
        return aliases.get(text) || text;
    }

    function getOfferKey(row) {
        return [normalizeVehicleName(`${row.make} ${row.model}`), row.year || "unknown", String(row.fuel_type || "").toLowerCase().trim(), String(row.engine || "").toLowerCase().trim(), String(row.transmission || "").toLowerCase().trim(), String(row.drivetrain || "").toLowerCase().trim()].join("|");
    }

    function hasPotentialCatalogueDuplicate(candidate, existing) {
        const leftName = normalizeVehicleName(`${candidate.make} ${candidate.model}`);
        const rightName = normalizeVehicleName(`${existing.make} ${existing.model}`);
        if (!leftName || leftName !== rightName || !candidate.year || Number(candidate.year) !== Number(existing.year)) return false;
        const powertrainFields = ["fuel_type", "engine", "transmission", "drivetrain"];
        const differences = powertrainFields.filter(field => String(candidate[field] || "").trim() && String(existing[field] || "").trim() && String(candidate[field]).trim().toLowerCase() !== String(existing[field]).trim().toLowerCase());
        return differences.length === 0;
    }

    function normalizeSelectedImagePath(value) {
        return String(value || "").replace(/\\/g, "/").replace(/^.*?(?=images\/)/, "").replace(/^\/+/, "");
    }

    function parseCsv(text) {
        const rows = [];
        let row = [], field = "", quoted = false;
        for (let i = 0; i < text.length; i++) {
            const char = text[i];
            if (quoted) {
                if (char === '"' && text[i + 1] === '"') { field += '"'; i++; }
                else if (char === '"') quoted = false;
                else field += char;
            } else if (char === '"') quoted = true;
            else if (char === ",") { row.push(field); field = ""; }
            else if (char === "\n" || char === "\r") {
                if (char === "\r" && text[i + 1] === "\n") i++;
                row.push(field); field = "";
                if (row.some(value => value !== "")) rows.push(row);
                row = [];
            } else field += char;
        }
        if (quoted) throw new Error("The photograph mapping CSV has an unclosed quoted field.");
        if (field || row.length) { row.push(field); rows.push(row); }
        if (rows.length < 2) throw new Error("The photograph mapping CSV is empty.");
        const headers = rows.shift().map(value => value.replace(/^\uFEFF/, "").trim());
        return rows.map(values => Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""])));
    }

    function vehiclePayload(row) {
        return {
            reference: row.reference, make: row.make, model: row.model, year: row.year,
            mileage_km: row.mileage_km, condition: row.condition || null, body_type: row.body_type || null,
            fuel_type: row.fuel_type || null, transmission: row.transmission || null,
            drivetrain: row.drivetrain || null, engine: row.engine || null, description: row.description || null,
            supplier_name: row.supplier_name, supplier_vehicle_id: row.supplier_vehicle_id,
            supplier_listing_url: row.supplier_listing_url, verification_status: row.verification_status === "verified" ? "verified" : "pending",
            verification_notes: row.verification_notes || null, status: "draft"
        };
    }

    async function runProductionPreflight(records, mapping) {
        if (!/^https:\/\/rqlcjaaibmdfdfsemcrc\.supabase\.co\/?$/i.test(String(LORDBLESS_SUPABASE_URL || ""))) throw new Error("The configured Supabase project does not match the approved production project.");
        const { data: authData, error: authError } = await lordblessSupabase.auth.getUser();
        if (authError || !authData?.user) throw new Error(`A signed-in administrator is required: ${authError?.message || "no authenticated user"}.`);
        const adminIdentity = typeof getCurrentUser === "function" ? getCurrentUser() : null;
        if (!adminIdentity || adminIdentity.id !== authData.user.id) throw new Error("The Admin identity and authenticated Supabase session do not match. Reload the Admin Portal and sign in again.");
        if (typeof hasPermission !== "function" || !hasPermission(adminIdentity, "autos.manage")) throw new Error("The current Admin identity does not have autos.manage.");

        const [rows, bucketResult] = await Promise.all([loadAllVehicleRows(), lordblessSupabase.storage.from(BUCKET).list("", { limit: 1 })]);
        if (bucketResult.error) throw new Error(`The existing private Storage bucket could not be verified: ${bucketResult.error.message}`);
        const byReference = new Map(records.map(row => [row.reference, row]));
        const bySupplier = new Map(records.map(row => [getSupplierKey(row), row]));
        const idsBySupplier = new Map(), refSeen = new Set(), supplierSeen = new Set();

        for (const existing of rows) {
            if (refSeen.has(existing.reference)) throw new Error(`Production contains a duplicate catalogue reference (${existing.reference}); import stopped before writes.`);
            refSeen.add(existing.reference);
            const existingKey = getSupplierKey(existing);
            if (existing.supplier_vehicle_id && supplierSeen.has(existingKey)) throw new Error(`Production contains a duplicate supplier identity for reference ${existing.reference}; import stopped before writes.`);
            if (existing.supplier_vehicle_id) supplierSeen.add(existingKey);
            const expectedAtReference = byReference.get(existing.reference);
            const expectedAtSupplier = bySupplier.get(existingKey);
            if (expectedAtReference && (!expectedAtSupplier || getSupplierKey(expectedAtReference) !== existingKey || expectedAtReference.supplier_listing_url !== existing.supplier_listing_url)) throw new Error(`Catalogue reference collision: ${existing.reference} is already assigned to another vehicle. No records were changed.`);
            if (expectedAtSupplier) {
                if (expectedAtSupplier.reference !== existing.reference || expectedAtSupplier.supplier_listing_url !== existing.supplier_listing_url) throw new Error(`Supplier identity collision on ${existing.reference}; no records were changed.`);
                assertExistingVehicleMatches(expectedAtSupplier, existing);
                idsBySupplier.set(existingKey, existing.id);
            }
        }
        for (let i = 0; i < records.length; i++) {
            for (let j = i + 1; j < records.length; j++) if (hasPotentialCatalogueDuplicate(records[i], records[j])) throw new Error(`Package duplicate offering: ${records[i].reference} and ${records[j].reference} share make/model/year and powertrain.`);
            const sameSupplier = rows.find(row => getSupplierKey(row) === getSupplierKey(records[i]));
            for (const existing of rows) {
                if (sameSupplier?.id === existing.id) continue;
                if (hasPotentialCatalogueDuplicate(records[i], existing)) throw new Error(`Possible existing catalogue duplicate: ${records[i].reference} matches existing reference ${existing.reference} by make/model/year and powertrain.`);
            }
        }

        const ids = Array.from(idsBySupplier.values());
        let photoRows = [];
        for (let offset = 0; offset < ids.length; offset += 100) {
            const { data, error: photoError } = await lordblessSupabase.from("autos_vehicle_photos").select("id,vehicle_id,storage_path,sort_order,is_cover").in("vehicle_id", ids.slice(offset, offset + 100));
            if (photoError) throw new Error(`Cannot verify package photo associations: ${photoError.message}`);
            photoRows.push(...(data || []));
        }
        const expected = new Map();
        for (const item of mapping) {
            const id = idsBySupplier.get(item.supplierKey);
            if (!id) continue;
            if (!expected.has(id)) expected.set(id, new Map());
            expected.get(id).set(`${id}/${item.filename}`, item);
        }
        for (const photo of photoRows) {
            const match = expected.get(photo.vehicle_id)?.get(photo.storage_path);
            if (!match || photo.sort_order !== match.order - 1 || photo.is_cover !== match.isCover) throw new Error("An existing photo association conflicts with the package map; existing data was preserved.");
        }
        return { existingVehicles: idsBySupplier.size, existingPhotos: photoRows.length, idsBySupplier, photoRows };
    }

    async function loadAllVehicleRows() {
        const rows = [];
        const columns = "id,reference,make,model,year,mileage_km,condition,body_type,fuel_type,transmission,drivetrain,engine,description,supplier_name,supplier_vehicle_id,supplier_listing_url,verification_status,verification_notes,status";
        const pageSize = 1000;
        for (let from = 0; ; from += pageSize) {
            const { data, error: queryError } = await lordblessSupabase.from("autos_vehicles").select(columns).order("reference", { ascending: true }).range(from, from + pageSize - 1);
            if (queryError) throw new Error(`Cannot verify AUTOS vehicles or autos.manage: ${queryError.message}`);
            rows.push(...(data || []));
            if (!data || data.length < pageSize) return rows;
        }
    }

    function assertExistingVehicleMatches(expected, existing) {
        for (const field of ["make", "model", "year", "mileage_km", "condition", "body_type", "fuel_type", "transmission", "drivetrain", "engine", "description", "verification_notes"]) {
            const left = existing[field] == null || existing[field] === "" ? null : (["year", "mileage_km"].includes(field) ? Number(existing[field]) : String(existing[field]).trim());
            const right = expected[field] == null || expected[field] === "" ? null : (["year", "mileage_km"].includes(field) ? Number(expected[field]) : String(expected[field]).trim());
            if (left !== right) throw new Error(`Existing ${existing.reference} differs in ${field}; it was preserved and the import stopped.`);
        }
    }

    async function executeBulkImport() {
        if (busy || !bulkPackage.preflight || !bulkPackage.records || !bulkPackage.mapping) return;
        const count = bulkPackage.records.length, photoCount = bulkPackage.mapping.length;
        if (!window.confirm(`Import ${count} vehicle drafts and ${photoCount} mapped photographs into the authenticated AUTOS catalogue? Existing rows will be preserved and matching partial imports will resume.`)) return;
        setBusy(true);
        root.querySelector(".autos-admin")?.setAttribute("aria-busy", "true");
        bulkErrors = [];
        const runButton = root.querySelector("[data-autos-import-run]");
        if (runButton) runButton.disabled = true;
        setImportProgress(0);
        try {
            bulkStatus = "Rechecking permissions, catalogue references, duplicate offerings, and package rows...";
            setBulkStatus(bulkStatus);
            const preflight = await runProductionPreflight(bulkPackage.records, bulkPackage.mapping);
            const idsBySupplier = new Map(preflight.idsBySupplier);
            const newRecords = bulkPackage.records.filter(row => !idsBySupplier.has(getSupplierKey(row)));
            for (let offset = 0; offset < newRecords.length; offset += 5) {
                const batch = newRecords.slice(offset, offset + 5).map(vehiclePayload);
                bulkStatus = `Inserting vehicle drafts ${Math.min(offset + batch.length, newRecords.length)}/${newRecords.length}...`;
                setBulkStatus(bulkStatus);
                const { data, error: insertError } = await lordblessSupabase.from("autos_vehicles").insert(batch).select("id,reference,supplier_name,supplier_vehicle_id");
                if (insertError) throw new Error(`Vehicle batch was stopped safely: ${insertError.message}. Revalidate and rerun to resume completed rows.`);
                for (const saved of data || []) idsBySupplier.set(getSupplierKey(saved), saved.id);
                if (idsBySupplier.size < bulkPackage.records.length && offset + batch.length === newRecords.length) throw new Error("Not all vehicle UUIDs were confirmed. Photograph upload was stopped.");
                setImportProgress(15 * (preflight.existingVehicles + offset + batch.length) / count);
                await yieldToBrowser();
            }
            if (idsBySupplier.size !== count) throw new Error(`Only ${idsBySupplier.size} of ${count} package vehicle UUIDs were confirmed; photo upload stopped.`);

            const targetIds = Array.from(idsBySupplier.values());
            let currentPhotos = [];
            for (let offset = 0; offset < targetIds.length; offset += 100) {
                const { data, error: photoReadError } = await lordblessSupabase.from("autos_vehicle_photos").select("vehicle_id,storage_path,sort_order,is_cover").in("vehicle_id", targetIds.slice(offset, offset + 100));
                if (photoReadError) throw new Error(`Vehicle drafts were retained but existing mapped photos could not be read: ${photoReadError.message}`);
                currentPhotos.push(...(data || []));
            }
            const photoMap = new Map(currentPhotos.map(photo => [`${photo.vehicle_id}/${photo.storage_path.split("/").pop()}`, photo]));
            const storedPaths = await inventoryStoragePaths(idsBySupplier, bulkPackage.mapping);
            let done = currentPhotos.length, uploaded = 0, associated = 0;
            for (const item of bulkPackage.mapping) {
                const vehicleId = idsBySupplier.get(item.supplierKey);
                if (!vehicleId) throw new Error(`No imported vehicle exists for photo mapping ${item.expectedPath}.`);
                const path = `${vehicleId}/${item.filename}`;
                const existing = photoMap.get(path);
                if (existing && (existing.sort_order !== item.order - 1 || existing.is_cover !== item.isCover)) throw new Error(`Existing photo association conflicts with ${item.expectedPath}; it was preserved.`);
                if (existing) {
                    if (!storedPaths.has(path)) {
                        const file = bulkPackage.photoFiles.get(item.key);
                        const { error: repairError } = await lordblessSupabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
                        if (repairError) throw new Error(`Existing mapped file ${path} is missing and could not be restored: ${repairError.message}`);
                        uploaded++;
                        storedPaths.add(path);
                    }
                    continue;
                }
                const file = bulkPackage.photoFiles.get(item.key);
                if (!file) throw new Error(`Selected image disappeared from the import session: ${item.expectedPath}.`);
                if (storedPaths.has(path)) {
                    const { data: storedFile, error: downloadError } = await lordblessSupabase.storage.from(BUCKET).download(path);
                    if (downloadError || !storedFile || !(await filesHaveSameHash(file, storedFile))) throw new Error(`An existing unassociated Storage object conflicts with ${path}; it was preserved.`);
                } else {
                    const { error: uploadError } = await lordblessSupabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
                    if (uploadError) throw new Error(`Photo upload failed for ${item.expectedPath}: ${uploadError.message}. Revalidate and rerun to resume.`);
                    uploaded++;
                    storedPaths.add(path);
                }
                const { error: associationError } = await lordblessSupabase.from("autos_vehicle_photos").insert({ vehicle_id: vehicleId, storage_path: path, sort_order: item.order - 1, is_cover: item.isCover });
                if (associationError) throw new Error(`Photo association failed for ${item.expectedPath}: ${associationError.message}. Rerun validation to resume.`);
                photoMap.set(path, { vehicle_id: vehicleId, storage_path: path, sort_order: item.order - 1, is_cover: item.isCover });
                associated++;
                done++;
                if (done % 10 === 0 || done === photoCount) {
                    bulkStatus = `Mapped photographs: ${done}/${photoCount} (${uploaded} uploaded, ${associated} newly associated).`;
                    setBulkStatus(bulkStatus);
                    setImportProgress(15 + 85 * done / photoCount);
                    await yieldToBrowser();
                }
            }
            const finalResult = await verifyCompletedImport(idsBySupplier, bulkPackage.records, bulkPackage.mapping, storedPaths);
            bulkStatus = `Import complete: ${finalResult.vehicles} package records and ${finalResult.photos} mapped photographs verified. New vehicle rows remain draft and pending verification.`;
            setBulkStatus(bulkStatus);
            setImportProgress(100);
            notice = `Catalogue batch ${bulkPackage.config.batch_id} imported as drafts. Verify each vehicle before publication.`;
            setBusy(false);
            await loadData();
            renderWorkspace();
        } catch (cause) {
            const message = cause?.message || String(cause);
            bulkErrors = [message];
            bulkStatus = "Import stopped safely. Completed records and mapped files were retained; validate and rerun to resume.";
            setBulkStatus(bulkStatus);
            const list = root.querySelector("[data-autos-import-errors]");
            if (list) list.innerHTML = `<li>${escapeHTML(message)}</li>`;
            if (runButton) runButton.disabled = false;
        } finally {
            setBusy(false);
            root.querySelector(".autos-admin")?.removeAttribute("aria-busy");
        }
    }

    async function verifyCompletedImport(idsBySupplier, records, mapping, storedPaths) {
        const ids = Array.from(idsBySupplier.values()), expectedById = new Map(Array.from(idsBySupplier.entries()).map(([key, id]) => [id, records.find(row => getSupplierKey(row) === key)]));
        let vehicleRows = [], photoRows = [];
        for (let offset = 0; offset < ids.length; offset += 100) {
            const subset = ids.slice(offset, offset + 100);
            const [vehiclesResult, photosResult] = await Promise.all([
                // Keep this projection aligned with assertExistingVehicleMatches: post-import
                // verification must compare the persisted notes, not an omitted field.
                lordblessSupabase.from("autos_vehicles").select("id,reference,make,model,year,mileage_km,condition,body_type,fuel_type,transmission,drivetrain,engine,description,verification_notes,supplier_name,supplier_vehicle_id,supplier_listing_url,verification_status,status").in("id", subset),
                lordblessSupabase.from("autos_vehicle_photos").select("vehicle_id,storage_path,sort_order,is_cover").in("vehicle_id", subset)
            ]);
            if (vehiclesResult.error) throw new Error(`Final vehicle validation failed: ${vehiclesResult.error.message}`);
            if (photosResult.error) throw new Error(`Final photo validation failed: ${photosResult.error.message}`);
            vehicleRows.push(...(vehiclesResult.data || []));
            photoRows.push(...(photosResult.data || []));
        }
        if (vehicleRows.length !== records.length) throw new Error(`Final check found ${vehicleRows.length} of ${records.length} package records.`);
        for (const row of vehicleRows) {
            const expected = expectedById.get(row.id);
            if (!expected || row.reference !== expected.reference || getSupplierKey(row) !== getSupplierKey(expected) || row.status === "unavailable") throw new Error(`Final check failed for ${row.reference || "a package row"}.`);
            assertExistingVehicleMatches(expected, row);
        }
        const expectedPaths = new Map();
        for (const item of mapping) expectedPaths.set(`${idsBySupplier.get(item.supplierKey)}/${item.filename}`, item);
        if (photoRows.length !== mapping.length) throw new Error(`Final check found ${photoRows.length} photo associations for ${mapping.length} mappings.`);
        for (const photo of photoRows) {
            const item = expectedPaths.get(photo.storage_path);
            if (!item || photo.vehicle_id !== idsBySupplier.get(item.supplierKey) || photo.sort_order !== item.order - 1 || photo.is_cover !== item.isCover || !storedPaths.has(photo.storage_path)) throw new Error(`Final photo association validation failed for ${photo.storage_path}.`);
        }
        return { vehicles: vehicleRows.length, photos: photoRows.length };
    }

    async function inventoryStoragePaths(idsBySupplier, mapping) {
        const expected = new Set(mapping.map(item => `${idsBySupplier.get(item.supplierKey)}/${item.filename}`));
        const folders = Array.from(new Set(mapping.map(item => idsBySupplier.get(item.supplierKey))));
        const found = new Set();
        for (let offset = 0; offset < folders.length; offset += 5) {
            const results = await Promise.all(folders.slice(offset, offset + 5).map(async folder => {
                const { data, error: listError } = await lordblessSupabase.storage.from(BUCKET).list(folder, { limit: 1000 });
                if (listError) throw new Error(`Could not inspect Storage folder ${folder}: ${listError.message}`);
                return (data || []).map(item => `${folder}/${item.name}`);
            }));
            for (const paths of results) for (const path of paths) {
                if (!expected.has(path)) throw new Error("An existing target Storage folder contains an object outside this package map; it was preserved.");
                found.add(path);
            }
        }
        return found;
    }

    async function filesHaveSameHash(localFile, storedFile) {
        if (!window.crypto?.subtle) throw new Error("Secure SHA-256 validation is unavailable in this browser; existing Storage objects were not overwritten.");
        const [localBytes, storedBytes] = await Promise.all([localFile.arrayBuffer(), storedFile.arrayBuffer()]);
        const [localHash, storedHash] = await Promise.all([
            window.crypto.subtle.digest("SHA-256", localBytes),
            window.crypto.subtle.digest("SHA-256", storedBytes)
        ]);
        const left = new Uint8Array(localHash), right = new Uint8Array(storedHash);
        return left.length === right.length && left.every((value, index) => value === right[index]);
    }

    function setBulkStatus(message) {
        const element = root?.querySelector("[data-autos-import-status]");
        if (element) element.textContent = message;
    }

    function setImportProgress(value) {
        const progress = root?.querySelector("[data-autos-import-progress]");
        if (progress) progress.value = Math.max(0, Math.min(100, value));
    }

    function yieldToBrowser() { return new Promise(resolve => requestAnimationFrame(() => resolve())); }

    async function saveVehicle(event) {
        event.preventDefault();
        if (busy || !event.currentTarget.reportValidity()) return;
        const form = new FormData(event.currentTarget);
        const yearText = String(form.get("year") || "").trim();
        const mileageText = String(form.get("mileage_km") || "").trim();
        const payload = {
            reference: String(form.get("reference") || "").trim().toUpperCase(),
            make: String(form.get("make") || "").trim(),
            model: String(form.get("model") || "").trim(),
            year: yearText ? Number(yearText) : null,
            mileage_km: mileageText ? Number(mileageText) : null,
            body_type: blankToNull(form.get("body_type")), condition: blankToNull(form.get("condition")),
            fuel_type: blankToNull(form.get("fuel_type")), transmission: blankToNull(form.get("transmission")),
            drivetrain: blankToNull(form.get("drivetrain")), engine: blankToNull(form.get("engine")),
            supplier_name: String(form.get("supplier_name") || "CBBase").trim() || "CBBase",
            supplier_vehicle_id: blankToNull(form.get("supplier_vehicle_id")),
            supplier_listing_url: blankToNull(form.get("supplier_listing_url")),
            verification_status: String(form.get("verification_status") || "pending"),
            verification_notes: blankToNull(form.get("verification_notes")),
            description: blankToNull(form.get("description")),
            status: String(form.get("status") || "draft"),
            availability_status: String(form.get("availability_status") || "available_sourcing"),
            is_featured: form.get("is_featured") === "on",
            promotional_order: Math.max(0, Number(form.get("promotional_order") || 0))
        };
        const needsReverification = Boolean(activeVehicle) && REVERIFY_FIELDS.some(field =>
            normalizeReviewValue(field, activeVehicle[field]) !== normalizeReviewValue(field, payload[field])
        );
        if (needsReverification) {
            payload.status = "draft";
            payload.verification_status = "pending";
        }
        setBusy(true);
        const query = activeVehicle
            ? lordblessSupabase.from("autos_vehicles").update(payload).eq("id", activeVehicle.id).select("*").single()
            : lordblessSupabase.from("autos_vehicles").insert(payload).select("*").single();
        let { data, error: saveError } = await query;
        let availabilityMetadataUnavailable = false;
        if (saveError && /availability_status|is_featured|promotional_order/i.test(saveError.message || "")) {
            const { availability_status, is_featured, promotional_order, ...legacyPayload } = payload;
            const legacyQuery = activeVehicle
                ? lordblessSupabase.from("autos_vehicles").update(legacyPayload).eq("id", activeVehicle.id).select("*").single()
                : lordblessSupabase.from("autos_vehicles").insert(legacyPayload).select("*").single();
            ({ data, error: saveError } = await legacyQuery);
            availabilityMetadataUnavailable = !saveError;
        }
        setBusy(false);
        if (saveError) {
            error = `Vehicle was not saved: ${saveError.message}`;
            renderWorkspace();
            return;
        }
        activeVehicle = data;
        notice = availabilityMetadataUnavailable
            ? `${data.reference} saved as ${data.status}. Availability and showcase settings need the AUTOS metadata migration before they can be saved.`
            : needsReverification
            ? `${data.reference} saved as draft and marked pending verification because its details or supplier information changed.`
            : `${data.reference} saved as ${data.status}.`;
        await loadData();
        renderWorkspace();
    }

    async function uploadPhotos(event) {
        const files = Array.from(event.currentTarget.files || []);
        event.currentTarget.value = "";
        const uploadVehicle = activeVehicle;
        let nextOrder = photos.length;
        if (!uploadVehicle || !files.length || busy) return;
        if (files.some(file => !["image/jpeg", "image/png", "image/webp", "image/avif"].includes(file.type) || file.size > MAX_IMAGE_BYTES)) {
            error = "Choose JPEG, PNG, WebP or AVIF image files no larger than 15 MB each.";
            renderWorkspace();
            return;
        }
        setBusy(true);
        if (!await markDraftPendingBeforeCatalogueChange(uploadVehicle.id)) {
            setBusy(false);
            renderWorkspace();
            return;
        }
        error = "";
        for (const file of files) {
            const path = `${uploadVehicle.id}/${crypto.randomUUID()}.${file.name.split(".").pop().toLowerCase()}`;
            const { error: uploadError } = await lordblessSupabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
            if (uploadError) { error = `Photo upload failed: ${uploadError.message}`; break; }
            const { error: rowError } = await lordblessSupabase.from("autos_vehicle_photos").insert({ vehicle_id: uploadVehicle.id, storage_path: path, sort_order: nextOrder, is_cover: nextOrder === 0 });
            if (rowError) {
                await lordblessSupabase.storage.from(BUCKET).remove([path]);
                error = `Photo metadata could not be saved: ${rowError.message}`;
                break;
            }
            nextOrder += 1;
        }
        setBusy(false);
        if (!error) notice = "Photos uploaded. The vehicle is a draft pending re-verification.";
        await loadPhotos();
        renderWorkspace();
    }

    async function setCover(photoId) {
        if (busy || !activeVehicle) return;
        const vehicleId = activeVehicle.id;
        setBusy(true);
        if (!await markDraftPendingBeforeCatalogueChange(vehicleId)) {
            setBusy(false);
            renderWorkspace();
            return;
        }
        let result = await lordblessSupabase.from("autos_vehicle_photos").update({ is_cover: false }).eq("vehicle_id", vehicleId);
        if (!result.error) result = await lordblessSupabase.from("autos_vehicle_photos").update({ is_cover: true }).eq("id", photoId).eq("vehicle_id", vehicleId);
        setBusy(false);
        error = result.error ? `Cover photo could not be changed: ${result.error.message}` : "";
        notice = error ? "" : "Cover photo updated. The vehicle is a draft pending re-verification.";
        await loadPhotos(); renderWorkspace();
    }

    async function movePhoto(photoId, direction) {
        const index = photos.findIndex(photo => photo.id === photoId);
        const target = index + direction;
        if (index < 0 || target < 0 || target >= photos.length || busy) return;
        const vehicleId = activeVehicle?.id;
        const order = [...photos];
        if (!vehicleId) return;
        setBusy(true);
        if (!await markDraftPendingBeforeCatalogueChange(vehicleId)) {
            setBusy(false);
            renderWorkspace();
            return;
        }
        [order[index], order[target]] = [order[target], order[index]];
        for (let position = 0; position < order.length; position += 1) {
            const { error: orderError } = await lordblessSupabase.from("autos_vehicle_photos").update({ sort_order: position }).eq("id", order[position].id);
            if (orderError) { error = `Photo order could not be saved: ${orderError.message}`; break; }
        }
        setBusy(false);
        if (!error) notice = "Photo order changed. The vehicle is a draft pending re-verification.";
        await loadPhotos(); renderWorkspace();
    }

    async function removePhoto(photoId) {
        const photo = photos.find(item => item.id === photoId);
        if (!photo || busy || !window.confirm("Remove this vehicle photo from the catalogue?")) return;
        setBusy(true);
        if (!await markDraftPendingBeforeCatalogueChange(photo.vehicle_id)) {
            setBusy(false);
            renderWorkspace();
            return;
        }
        const { error: rowError } = await lordblessSupabase.from("autos_vehicle_photos").delete().eq("id", photoId);
        if (!rowError) {
            const { error: storageError } = await lordblessSupabase.storage.from(BUCKET).remove([photo.storage_path]);
            error = storageError ? `Photo metadata was removed, but its stored file could not be removed: ${storageError.message}` : "";
        } else error = `Photo record could not be removed: ${rowError.message}`;
        setBusy(false);
        if (!error) notice = "Photo removed. The vehicle is a draft pending re-verification.";
        await loadPhotos(); renderWorkspace();
    }

    async function markDraftPendingBeforeCatalogueChange(vehicleId) {
        const { data, error: updateError } = await lordblessSupabase
            .from("autos_vehicles")
            .update({ status: "draft", verification_status: "pending" })
            .eq("id", vehicleId)
            .select("id")
            .single();
        if (updateError || !data) {
            error = `The vehicle could not be moved to draft pending verification: ${updateError?.message || "record not found"}`;
            return false;
        }

        vehicles = vehicles.map(vehicle => vehicle.id === vehicleId
            ? { ...vehicle, status: "draft", verification_status: "pending" }
            : vehicle
        );
        if (activeVehicle?.id === vehicleId) {
            activeVehicle = { ...activeVehicle, status: "draft", verification_status: "pending" };
        }
        error = "";
        notice = `${vehicles.find(vehicle => vehicle.id === vehicleId)?.reference || "Vehicle"} moved to draft pending re-verification.`;
        return true;
    }

    function normalizeReviewValue(field, value) {
        if (field === "year" || field === "mileage_km") {
            return value === null || value === undefined || value === "" ? null : Number(value);
        }
        return String(value ?? "").trim();
    }

    function safeSupplierUrl(value) {
        try {
            const parsed = new URL(String(value || ""));
            return parsed.protocol === "https:" ? parsed.href : "";
        } catch {
            return "";
        }
    }
    function setBusy(value) { busy = value; }
    function blankToNull(value) { const text = String(value || "").trim(); return text || null; }
    function escapeHTML(value) { return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;"); }

    return { render };
})();
