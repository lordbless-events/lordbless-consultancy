# INV-001 - Invitation Studio V1.2 validation

> **Security and version note (INV-007):** The validation statements below describe historical V1.2-era work. Those V1.2, V1.2.1, and V1.2.2 HTML files and the unwatermarked PDF proof pack have been removed from the current website tree. V1.2.3 remains the supported public Studio, and its embedded art is watermarked for preview; unpaid exports remain locked. Old Git commits were not rewritten and may still expose the previous source/artwork to repository-history readers. The original masters are retained in a separately controlled local backup for future authorised fulfilment.

## Repository placement and preserved baseline

The existing `digital products/studio`, `digital products/templates`, `digital products/assets` and `digital products/documentation` locations are the appropriate home for this work. The supplied V1.2 standalone Studio and handover materials are now stored under `studio` and `documentation`. All six invitation artworks and the print engine remain embedded in the standalone HTML; no separate asset extraction was needed.

`Invitation_Studio_V1.2.html` is the supplied baseline. The only implementation correction is in `Invitation_Studio_V1.2.1.html`: at the existing mobile breakpoint (650px), the template selector changes to a two-column grid. Before this correction, the grid inherited three columns from the 900px rule and the cards caused right-edge clipping. V1.2 remains unchanged.

## Validation performed

- Inspected all six templates and confirmed their identifiers and order: NC-004 Little Princess, NC-003 Teddy Wonderland, NC-002 Little Prince, NC-001 Royal Heritage, NC-005 Botanical Elegance, NC-006 Fairy Garden.
- Chrome device emulation at 320, 360, 393 and 430 CSS pixels: all six cards fit in two columns, headings and cards remain within the viewport, and document `scrollWidth` equals viewport width. Desktop Chrome render also inspected; the editor and preview remain side by side without overlap.
- Exercised template switching, preserving host and venue fields; default-hidden baby name and explicit opt-in; Ghanaian Unicode characters U+0186, U+0190, U+0254; valid and missing-required input; draft API save/restore; and extended host and venue text. The long-text sample generated successfully.
- Exercised the envelope opening, scratch reveal, delayed event-detail disclosure, Maps/Uber link generation, and demonstration RSVP. No host or venue details appeared before reveal. RSVP remains explicitly a local demo and does not submit records.
- Selected a local test audio file in Chromium and confirmed the play control and media playback state in the guest preview. This verifies browser playback state, not audible output through a physical device.
- Generated PDF and PNG proofs for all six templates. Each PDF contained the 5 x 7 inch trim box (360 x 504 pt) and 0.125 inch bleed (378 x 522 pt media/bleed box). Each PNG was 1500 x 2100 pixels with 300 PPI metadata. The PDF/PNG download handlers were invoked in headless Chrome; the browser displayed its prepared status, but persistence of the downloaded files was not independently confirmed.
- The 212 PPI source artwork is resampled into the 300 PPI PNG canvas; metadata does not add image detail. The output is suitable for design evaluation and may be acceptable for standard 5 x 7 printing, but a print provider should approve a physical proof before commercial production. Output is RGB, not certified CMYK or PDF/X.
- Printable exports are watermarked proofs. Browser-side previews or controls are not payment authorization. Unwatermarked fulfilment must run only from a trusted backend after the existing commerce system verifies payment.

## Architecture and storefront integration

The Studio uses one shared field builder, preview renderer and print engine, with a `COLLECTIONS` configuration and stable template IDs. It currently activates `COLLECTIONS.naming` directly; a later collection can reuse the engine, but adding an occasion chooser and collection-aware selection requires a small Studio integration change. Do not copy the core engine or make 100 storefront products. Before adding wedding or corporate designs, make active-collection selection registry-driven and define each collection's fields, copy rules, artwork, supported formats and features in its configuration.

Keep three commercial offers in the existing Digital Products catalogue: personalised printable invitations, interactive invitations, and bespoke invitations. The first two should open this Studio with the selected offer and occasion context. Bespoke work should continue through the existing personalised request and quotation flow. The current storefront already has a personalised invitation request path; no storefront, cart, Paystack, Finance, database or production invitation code was changed.

For paid fulfilment, the existing commerce backend should pass an immutable order snapshot to a trusted renderer. Only its verified-payment result should authorize the unwatermarked files or publication of a unique interactive event URL. Guest-facing RSVP storage, host dashboards and event-specific access controls remain later production work; this Studio's RSVP is demonstrative only. The draft interface currently consists of the validated `getDraft()` / `loadDraft()` JavaScript API; it does not provide a standalone customer download/upload control.

## Files and boundaries

- `studio/Invitation_Studio_V1.2.html` - supplied baseline, unchanged.
- `studio/Invitation_Studio_V1.2.1.html` - mobile selector correction.
- `documentation/Invitation_Studio_V1.2_Print_Handover.md` - supplied print handover, unchanged.
- `documentation/Invitation_Studio_V1.2_Print_Proofs.pdf` - supplied proof pack, unchanged.
- `documentation/INV-001_Validation_and_Integration.md` - this validation and integration record.

No existing invitation deployments, storefront functionality, checkout/payment infrastructure, Finance, Admin Portal, Client Portal, or other website pages were modified. No production data was changed; no commit, push or deployment was performed.

## Recommended next assignment

Implement the registry-driven occasion selector and collection configuration needed to onboard the first wedding collection, then deliver production-grade print fulfilment only through the existing verified-payment flow. Physical printing, iOS device testing, trusted interactive publication, production RSVP/host management and live storefront linkage remain unverified and out of scope here.
