# Naming Ceremony Studio V1.2.2 — backend readiness

## Local Studio demonstration

The V1.2.2 standalone Studio provides an optional editable programme, optional Mobile Money gift details and copy-number action, guest RSVP fields, and a local RSVP dashboard with counts, wishes, and CSV export. Demo responses are stored in the browser's local storage under a Studio-generated event key. The interface labels these records as local demonstrations and warns that they are neither private nor shared across devices. No checkout, gift processing, production RSVP, or host credential is included.

The six invitation designs, existing print proof engine, and published invitation pages are unchanged. Studio print proofs omit the interactive-only programme and gift sections.

## Production work still required

Repository review found existing Supabase Auth identity/authorization foundations and Digital Products order, item, payment, receipt, and entitlement infrastructure. It did not find an invitation event/host association, invitation RSVP tables or RPCs, public RSVP write endpoint, or host dashboard authorization path. The current commerce records do not by themselves establish which purchased invitation belongs to which event or host. The live reference page could not be retrieved through the available browser access in this session, and no production database introspection was available.

Before enabling public invitations, the production implementation needs an additive, event-scoped backend that:

1. Provisions an event only from an eligible, verified invitation order item, with a unique event identifier and explicit owner association; it must not reuse Clinette event records.
2. Accepts validated RSVP submissions for a published event through a narrowly scoped public operation, with rate/abuse controls and no general table write access.
3. Authenticates hosts through verified identity (for example, existing Supabase Auth email confirmation) and checks event ownership in every read/export operation using RLS or equivalent server-side authorization.
4. Returns only that event's guest names, attendance, contact details, wishes, and totals to its authorized host.
5. Keeps Studio preview isolated from production writes and never embeds host credentials in public invitation code.

These requirements need a migration and server-side integration proposal after confirming the deployed schema and selecting the approved invitation product identifiers and fulfillment handoff. No SQL was applied or prepared in this change, and no production endpoint or credentials were changed.
