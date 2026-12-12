-- READ ONLY. Run in the production SQL editor after the approved migration
-- has been applied. Every statement below is a SELECT; this script changes
-- no data or schema.

-- 1. Confirm the existing paid test order, provider attempt, receipt,
--    entitlements, and trusted confirmation-email state.
select
    o.order_reference,
    o.status as order_status,
    o.environment,
    o.currency,
    o.total,
    (lower(o.customer_email) = lower('admin@lordblessconsultancy.com')) as purchaser_email_matches,
    o.paid_at,
    o.confirmation_sent_at,
    o.confirmation_last_attempt_at,
    a.provider_reference,
    a.status as payment_status,
    a.environment as payment_environment,
    r.receipt_number,
    r.environment as receipt_environment,
    (select count(*)
       from public.digital_product_order_items i
      where i.order_id = o.id) as item_count,
    (select count(*)
       from public.digital_product_order_items i
       join public.digital_product_entitlements e on e.order_item_id = i.id
      where i.order_id = o.id and e.status = 'active') as active_entitlement_count,
    (select count(*)
       from public.digital_product_delivery_events d
      where d.order_id = o.id
        and d.event_type = 'purchase_confirmation_sent') as confirmation_event_count
from public.digital_product_orders o
left join public.digital_product_payment_attempts a
       on a.order_id = o.id
      and a.provider_reference = 'LBCPAY-ace073cb85f34ba09ce0c43e2e65e381'
left join public.digital_product_receipts r on r.order_id = o.id
where o.order_reference = 'LBC-DP-TEST-20261210-CC9298E19C3C';

-- 1a. Check whether a recovery-code row exists for the existing payment and
--     whether it remains usable. The hash and email address are not returned.
select
    o.order_reference,
    rc.provider_reference,
    (lower(rc.customer_email) = lower('admin@lordblessconsultancy.com')) as recovery_email_matches,
    rc.attempts,
    rc.expires_at,
    (rc.expires_at > now() and rc.consumed_at is null and rc.attempts < 5) as code_row_is_usable,
    rc.consumed_at is not null as code_was_consumed
from public.digital_product_recovery_codes rc
join public.digital_product_orders o on o.id = rc.order_id
where o.order_reference = 'LBC-DP-TEST-20261210-CC9298E19C3C';

-- 1b. Verify production RPC presence and the service-role execution grants
--     needed by the recovery and confirmation paths.
select
    p.oid::regprocedure as rpc_signature,
    p.prosecdef as security_definer,
    has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role_can_execute
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.oid in (
      to_regprocedure('public.consume_digital_order_recovery_code(text,text,text)'),
      to_regprocedure('public.consume_digital_product_rate_limit(text,text,integer)'),
      to_regprocedure('public.claim_digital_order_confirmation(uuid)'),
      to_regprocedure('public.record_digital_order_confirmation_sent(uuid,boolean)')
  )
 order by p.proname, pg_get_function_identity_arguments(p.oid);

-- 2. Verify the expected receipt number is attached to the same test order.
select
    o.order_reference,
    r.receipt_number,
    r.payment_reference,
    r.amount_paid,
    r.currency,
    r.environment,
    r.issued_at
from public.digital_product_receipts r
join public.digital_product_orders o on o.id = r.order_id
where r.receipt_number = 'LBC-TEST-DPR-2026-8D157B167C87'
  and o.order_reference = 'LBC-DP-TEST-20261210-CC9298E19C3C';

-- 3. Inspect only the operational event types for this test order.
select
    o.order_reference,
    d.event_type,
    d.source,
    d.created_at,
    d.details
from public.digital_product_delivery_events d
join public.digital_product_orders o on o.id = d.order_id
where o.order_reference = 'LBC-DP-TEST-20261210-CC9298E19C3C'
order by d.created_at, d.id;

-- 4. Confirm test commerce is excluded from the Finance ledger. Expected
--    matching row count is zero because finalization posts to Finance only
--    for live orders.
select
    o.order_reference,
    count(t.id) as matching_finance_transaction_count,
    coalesce(bool_or(t.provider_environment = 'live'), false) as any_live_finance_entry
from public.digital_product_orders o
left join public.finance_account_transactions t
       on t.source_type = 'digital_product_order'
      and t.source_id = o.id::text
where o.order_reference = 'LBC-DP-TEST-20261210-CC9298E19C3C'
group by o.order_reference;

-- 5. Show recent pending test orders for an existing non-payment regression
--    check; no purchaser personal information is selected.
select order_reference, status, environment, currency, total, created_at
from public.digital_product_orders
where environment = 'test' and status = 'pending'
order by created_at desc
limit 20;

-- 6. Check whether any pending test order has a receipt or active entitlement.
--    A pending order should have neither.
select
    o.order_reference,
    o.status,
    (select count(*) from public.digital_product_receipts r where r.order_id = o.id) as receipt_count,
    (select count(*)
       from public.digital_product_order_items i
       join public.digital_product_entitlements e on e.order_item_id = i.id
      where i.order_id = o.id and e.status = 'active') as active_entitlement_count
from public.digital_product_orders o
where o.environment = 'test' and o.status = 'pending'
order by o.created_at desc
limit 20;
