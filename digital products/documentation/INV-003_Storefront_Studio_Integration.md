# Assignment INV-003: Storefront and Studio Integration

> **INV-007 superseding notice:** This is the original implementation record, not current product setup instructions. The five packages already exist in production. The storefront groups them into one collection, uses the currently deployed V1.2.3 Studio, and uses watermarked previews from `images/digital-products/naming-ceremony/templates-preview/`. Do not create another product or upload six gallery images. Upload one approved shared collection cover through the existing Admin editor; the editor makes private registered copies for the remaining package records when an authorised administrator publishes them. Unpaid exports remain locked. Retired clean source files and older Studio versions are absent from the current site tree, but their historical Git commits remain accessible unless repository history is separately rewritten.

## Local implementation

- The public catalogue remains the existing Supabase-backed Digital Products storefront (`get-digital-storefront` / `list_published_digital_storefront()`), and product records remain managed through Admin > Digital Products.
- The repository has an existing `Digital Invitations & Events` category. The Admin product editor supports personalised products, custom delivery, blank pricing, a generated product reference, one cover, and ordered preview assets.
- A local-only product fixture is available at `http://localhost/digital-products.html?localInvitationPreview=1`. It is restricted to localhost and creates no database record, request, order, or payment. It is not a production listing or a substitute for Admin registration.
- The catalogue routes the naming ceremony product to `digital products/studio/Invitation_Studio_V1.2.3.html`. V1.2.2 remains untouched. V1.2.3 only adds the storefront return link, template query selection, and local preview return routing; the existing print and interactive engines are carried forward unchanged.
- One product detail exposes the six stable templates in the approved order. The design buttons open the shared Studio with their existing template ID. The product cannot be added to cart; any stale matching cart line is omitted from the rendered cart. No prices or payable orders are created by the local fixture.
- Studio RSVP and the host dashboard remain explicitly local demonstrations. The dashboard is not private or shared between devices, and its responses are not sent to any published event. Production RSVP, authenticated host access, and cross-device registration are outside INV-003's scope.

## Supplied promotional artwork

The approved artwork archive is integrated locally under `images/digital-products/naming-ceremony/`. The source files are already optimized WebP, so they were copied without conversion, cropping, or edits. The principal cover is NC-004 Little Princess. The five gallery images follow the approved order: NC-003 Teddy Wonderland, NC-002 Little Prince, NC-001 Royal Heritage, NC-005 Botanical Elegance, and NC-006 Fairy Garden. The storefront keeps the image proportions intact.

The localhost-only fixture at `http://localhost/digital-products.html?localInvitationPreview=1` now uses these six local files. The collection remains preview-only; the fixture creates no database record, request, order, or payment.

## Admin registration and publication

Create one product through the existing Admin product editor with these values:

| Field | Value |
|---|---|
| Name | Premium Naming Ceremony Invitations |
| Slug | `premium-naming-ceremony-invitations` (confirm uniqueness; slug auto-fills from the name on creation) |
| Category | Digital Invitations & Events |
| Product type | Personalised product |
| Short description | Celebrate your little one's special day with a beautifully personalised invitation. Choose from six premium designs, available as printable cards or interactive digital invitations. |
| Full description | Create a memorable invitation for your child's naming ceremony, dedication or christening. Select your preferred design, personalise your event details and preview your invitation instantly.<br><br>Choose an elegant printable invitation or an interactive digital experience featuring animated opening, music, countdown, event navigation and optional event information. |
| Currency / price | GHS / blank. No price has been approved. |
| Format | Other: Printable PDF and PNG; interactive digital invitation |
| Delivery method | Custom delivery |
| Personalisation | Enabled |
| Internal test product | Unchecked |
| Product reference | Let the existing catalogue assign its reference automatically. |

In the existing Admin > Digital Products editor, create or edit one product using the configuration above. Upload `NC-004-little-princess.webp` as the cover, followed by the other five files as ordered previews exactly as listed above. The editor accepts WebP under 5 MB per image. Review all six assets in the existing preview, confirm the slug remains unique and unchanged, and leave price blank unless separately approved. Keep the product in Draft until management authorizes publication; then use the existing readiness and Publish controls. The slug-specific preview-only safeguard remains in effect and does not enable checkout. Do not create a duplicate product listing.

## Commercial activation boundaries

The six standalone promotional images are now available and shown in the local preview. The collection is not published or made purchasable as part of this assignment. Management approval is still required before publishing the production listing or enabling any commercial checkout or fulfilment. No price was supplied or set.

No production product record, SQL migration, payment, RSVP record, or deployment was created or changed for this integration.

## Browser evidence

Actual local browser captures are in `digital products/studio/INV-003-screenshots/`:

- Desktop: storefront, product details, Studio/template selection, personalised printable preview, interactive programme and gift sections.
- Mobile: storefront, product details, template selection, personalised printable preview, interactive programme and gift sections.
- Supplementary desktop and mobile captures show the local RSVP dashboard with its preview-only warning.
