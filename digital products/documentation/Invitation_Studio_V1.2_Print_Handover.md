# LORDBLESS Invitation Studio V1.2 | Print engine

## Delivered
Standalone HTML studio with shared deterministic print layout on all six original naming designs. Names are opt-in, template IDs and display order unchanged. The interactive product remains the V1.1 guest-preview experience. The printable preview uses the same layout as the exported files.

## Output specifications
- PDF: single page per invitation, 5 x 7 inch trim (360 x 504 pt); 0.125 inch bleed on every side (MediaBox/BleedBox 378 x 522 pt; TrimBox 9,9,369,513). Artwork is edge-extended outside the trim, not cropped inside it. Lettering is drawn as vector outlines from Liberation Serif, preventing font substitution; it is not editable/selectable PDF text. RGB artwork, no PDF/X or CMYK certification.
- PNG: 1500 x 2100 pixels, embedded 300 PPI metadata, trimmed 5 x 7 inches, no bleed. Artwork is the original 1060 x 1484 pixels (212 PPI native at 5 x 7 inches) resampled to the print canvas. Outlined typography is rendered at output resolution. This is not a native 300 PPI artwork upgrade.
- Automatic text wrapping and size fitting; long input that cannot fit is rejected rather than clipped. Latin letters including common Ghanaian characters and standard punctuation supported; unsupported glyphs produce an explicit message. No complex-script shaping or arbitrary Unicode support promised.
- Preview exports contain a PREVIEW mark. This is visual only, not payment security. The underlying print engine can produce unmarked files when invoked with proof=false on the future trusted fulfilment side; that path is not a customer-facing purchase flow.

## Existing interface extensions
All V1.1 draft methods remain. `window.LordblessInvitationStudio.getPrintSpec()` returns output geometry and quality metadata. `exportPrintProof('pdf'|'png')` returns a Blob after required-detail validation and is available only in printable mode. It is intentionally proof-only. The storefront must retain its authoritative order/payment flow and eventually invoke a trusted server-side renderer against a validated immutable paid-order snapshot. Do not equate browser previews or client-side code with authorisation. No storefront, cart, Paystack, Finance, database or production invitation changes have been made.

## Verification
- V1.1 regressions passed in code-level DOM/canvas harness, including template selection, editing, privacy, scratch, demo RSVP, navigation and draft validation/restore.
- All six PDF/PNG exports generated. PDF trim/bleed boxes and PNG pixel dimensions/300 PPI metadata verified. API PDF and PNG exports checked. Six-page PDF proof pack rendered and visually inspected; botanical text safe zone adjusted. Longer Ghanaian sample names and venue fitted successfully across all six designs.
- Actual Chrome/iPhone download, live preview, music playback and physical print proof remain to be tested. Printer-specific colour conversion and stock choice remain pending. The 212 PPI native artwork is adequate for evaluation but should be approved by a print provider before commercial production or replaced with genuine higher-resolution artwork if required.
