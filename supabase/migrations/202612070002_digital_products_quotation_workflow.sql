-- Additive quotation lifecycle for Digital Products & Resources.
-- Apply only after the commerce foundation and 202612070001 are reviewed.
-- This file is intentionally unapplied by this local implementation.
begin;

do $$
begin
  if to_regclass('public.digital_product_requests') is null
     or to_regclass('public.digital_product_quotations') is null
     or to_regclass('public.digital_product_orders') is null
     or to_regclass('public.digital_product_order_items') is null
     or to_regclass('public.digital_product_payment_attempts') is null
     or to_regclass('public.digital_product_delivery_events') is null
     or to_regprocedure('private.has_permission(text)') is null
     or to_regprocedure('public.can_manage_digital_products()') is null
     or not exists (
       select 1 from information_schema.columns
       where table_schema='public' and table_name='digital_products' and column_name='is_test_product'
     ) then
    raise exception 'Apply and verify the commerce foundation and 202612070001 safeguards before this workflow migration.';
  end if;
end;
$$;

create sequence if not exists public.digital_product_quotation_reference_seq;

alter table public.digital_product_requests
  add column if not exists is_test_request boolean not null default false;

alter table public.digital_product_quotations
  add column if not exists quotation_reference text,
  add column if not exists acceptance_token_hash text,
  add column if not exists acceptance_expires_at timestamptz,
  add column if not exists sent_at timestamptz,
  add column if not exists accepted_at timestamptz,
  add column if not exists email_delivery_status text not null default 'not_sent'
    check (email_delivery_status in ('not_sent','sending','sent','failed'));

update public.digital_product_quotations
set quotation_reference = 'LBC-DPQ-' || to_char(created_at, 'YYYY') || '-' || lpad(nextval('public.digital_product_quotation_reference_seq')::text, 6, '0')
where quotation_reference is null;

alter table public.digital_product_quotations
  alter column quotation_reference set not null;

create unique index if not exists digital_product_quotations_reference_unique_idx
  on public.digital_product_quotations(quotation_reference);
create unique index if not exists digital_product_quotations_acceptance_hash_unique_idx
  on public.digital_product_quotations(acceptance_token_hash)
  where acceptance_token_hash is not null;

-- Preserve the request-level one-order rule even when a request has several
-- alternative quotations. Stop migration if existing rows already conflict.
alter table public.digital_product_orders
  add column if not exists source_quotation_id uuid references public.digital_product_quotations(id) on delete restrict,
  add column if not exists source_request_id uuid references public.digital_product_requests(id) on delete restrict;

do $$
begin
  if exists (
    select 1
    from public.digital_product_orders o
    join public.digital_product_quotations q on q.id=o.source_quotation_id
    group by q.request_id
    having count(*)>1
  ) then
    raise exception 'Multiple quotation orders already exist for one request; reconcile those records before applying the request-level uniqueness safeguard.';
  end if;
end;
$$;

update public.digital_product_orders o
set source_request_id=q.request_id
from public.digital_product_quotations q
where q.id=o.source_quotation_id and o.source_request_id is null;

create unique index if not exists digital_product_orders_source_quotation_unique_idx
  on public.digital_product_orders(source_quotation_id) where source_quotation_id is not null;
create unique index if not exists digital_product_orders_source_request_unique_idx
  on public.digital_product_orders(source_request_id) where source_request_id is not null;

create or replace function public.assign_digital_product_quotation_reference()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.quotation_reference is null then
    new.quotation_reference := 'LBC-DPQ-' || to_char(now(),'YYYY') || '-' || lpad(nextval('public.digital_product_quotation_reference_seq')::text,6,'0');
  end if;
  return new;
end;
$$;
drop trigger if exists digital_product_quotation_reference_assign on public.digital_product_quotations;
create trigger digital_product_quotation_reference_assign
before insert on public.digital_product_quotations
for each row execute function public.assign_digital_product_quotation_reference();
revoke all on function public.assign_digital_product_quotation_reference() from public, anon, authenticated;

create table if not exists public.digital_product_request_activity (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.digital_product_requests(id) on delete restrict,
  activity_type text not null check (activity_type in ('status_changed','quotation_created','quotation_sent','quotation_send_failed','quotation_accepted','payment_verified','production_updated','delivery_recorded')),
  previous_status text,
  new_status text,
  details jsonb not null default '{}'::jsonb,
  actor_id uuid references auth.users(id) on delete set null,
  occurred_at timestamptz not null default now()
);
create index if not exists digital_product_request_activity_timeline_idx
  on public.digital_product_request_activity(request_id, occurred_at desc);
alter table public.digital_product_request_activity enable row level security;
revoke all on public.digital_product_request_activity from public, anon, authenticated;
grant select on public.digital_product_request_activity to authenticated;
create policy digital_product_request_activity_staff_read
on public.digital_product_request_activity for select to authenticated
using (private.has_permission('digital_products.manage'));

create or replace function public.record_digital_product_quotation_send_started(
  p_quotation_id uuid,
  p_token_hash text,
  p_expires_at timestamptz
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q public.digital_product_quotations%rowtype; r public.digital_product_requests%rowtype;
begin
  if auth.uid() is null or private.has_permission('digital_products.manage') is distinct from true then
    raise exception 'Digital product management permission is required.' using errcode = '42501';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' or p_expires_at is null or p_expires_at <= now() or p_expires_at > now() + interval '31 days' then
    raise exception 'Quotation acceptance token or expiry is invalid.' using errcode = '22023';
  end if;
  select * into q from public.digital_product_quotations where id=p_quotation_id for update;
  if not found or q.status not in ('draft','sent') or q.email_delivery_status='sending' or (q.valid_until is not null and q.valid_until::date < current_date) then
    raise exception 'Only a draft or sent quotation can be sent.' using errcode = '22023';
  end if;
  select * into r from public.digital_product_requests where id=q.request_id for update;
  if not found or r.status in ('declined','closed','delivered','paid','in_progress','ready_for_delivery') then
    raise exception 'This request is not accepting a quotation.' using errcode = '22023';
  end if;
  update public.digital_product_quotations
  set acceptance_token_hash=p_token_hash, acceptance_expires_at=p_expires_at,
      email_delivery_status='sending'
  where id=q.id;
  return jsonb_build_object(
    'quotation_id', q.id,
    'quotation_reference', q.quotation_reference,
    'request_reference', r.request_reference,
    'customer_name', r.customer_name,
    'customer_email', r.customer_email,
    'customer_phone', r.customer_phone,
    'product_name', coalesce((select p.name from public.digital_products p where p.id=r.product_id), 'Personalised digital product'),
    'request_specifications', r.specifications,
    'currency', q.currency, 'amount', q.amount, 'details', q.details,
    'valid_until', q.valid_until, 'acceptance_expires_at', p_expires_at
  );
end;
$$;
revoke all on function public.record_digital_product_quotation_send_started(uuid,text,timestamptz) from public, anon;
grant execute on function public.record_digital_product_quotation_send_started(uuid,text,timestamptz) to authenticated;

create or replace function public.complete_digital_product_quotation_send(
  p_quotation_id uuid,
  p_sent boolean,
  p_error_code text default null,
  p_actor_id uuid default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare q public.digital_product_quotations%rowtype; old_status text;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Trusted quotation email completion is required.' using errcode = '42501';
  end if;
  if p_sent is null or p_quotation_id is null then raise exception 'Quotation email result is invalid.' using errcode='22023'; end if;
  select * into q from public.digital_product_quotations where id=p_quotation_id for update;
  if not found or q.email_delivery_status <> 'sending' then
    raise exception 'Quotation email is not in a sendable state.' using errcode = '22023';
  end if;
  select status into old_status from public.digital_product_requests where id=q.request_id for update;
  if p_sent then
    update public.digital_product_quotations set status='sent', sent_at=now(), email_delivery_status='sent' where id=q.id;
    update public.digital_product_requests set status='quoted', updated_at=now() where id=q.request_id and status='new';
    insert into public.digital_product_request_activity(request_id,activity_type,previous_status,new_status,details,actor_id)
    values(q.request_id,'quotation_sent',old_status,case when old_status='new' then 'quoted' else old_status end,jsonb_build_object('quotation_reference',q.quotation_reference),p_actor_id);
  else
    update public.digital_product_quotations set acceptance_token_hash=null, acceptance_expires_at=null, email_delivery_status='failed' where id=q.id;
    insert into public.digital_product_request_activity(request_id,activity_type,details,actor_id)
    values(q.request_id,'quotation_send_failed',jsonb_build_object('quotation_reference',q.quotation_reference,'error_code',left(coalesce(p_error_code,'email_delivery_failed'),80)),p_actor_id);
  end if;
end;
$$;
revoke all on function public.complete_digital_product_quotation_send(uuid,boolean,text,uuid) from public, anon, authenticated;
grant execute on function public.complete_digital_product_quotation_send(uuid,boolean,text,uuid) to service_role;

create or replace function public.accept_digital_product_quotation(
  p_quotation_reference text,
  p_customer_email text,
  p_token_hash text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q public.digital_product_quotations%rowtype; r public.digital_product_requests%rowtype;
begin
  if p_quotation_reference is null or nullif(btrim(p_quotation_reference),'') is null
     or p_customer_email is null or lower(btrim(p_customer_email)) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     or p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Quotation acceptance details are invalid.' using errcode = '22023';
  end if;
  select * into q from public.digital_product_quotations
  where quotation_reference=p_quotation_reference
    and status in ('sent','accepted')
    and email_delivery_status='sent'
    and acceptance_token_hash=p_token_hash
    and acceptance_expires_at>now()
    and (valid_until is null or valid_until::date>=current_date)
  for update;
  if not found then raise exception 'This quotation link is invalid or expired.' using errcode = '42501'; end if;
  select * into r from public.digital_product_requests where id=q.request_id for update;
  if not found or lower(r.customer_email)<>lower(btrim(p_customer_email)) then
    raise exception 'Purchaser email does not match the quotation.' using errcode = '42501';
  end if;
  if q.status='sent' then
    if r.status not in ('new','quoted') or exists(
      select 1 from public.digital_product_quotations other_quote
      where other_quote.request_id=r.id and other_quote.id<>q.id and other_quote.status='accepted'
    ) or exists(
      select 1 from public.digital_product_orders other_order
      where other_order.source_request_id=r.id and other_order.status<>'cancelled'
    ) then
      raise exception 'Another quotation has already been accepted or paid for this request.' using errcode='23505';
    end if;
    update public.digital_product_quotations set status='accepted',accepted_at=now() where id=q.id;
    update public.digital_product_requests set status='accepted',updated_at=now() where id=r.id and status in ('new','quoted');
    insert into public.digital_product_request_activity(request_id,activity_type,previous_status,new_status,details)
    values(r.id,'quotation_accepted',r.status,'accepted',jsonb_build_object('quotation_reference',q.quotation_reference));
    r.status := 'accepted';
  elsif r.status not in ('accepted','paid') then
    raise exception 'This accepted quotation is no longer available for payment.' using errcode='23514';
  end if;
  return jsonb_build_object('quotation_reference',q.quotation_reference,'request_reference',r.request_reference,
    'customer_name',r.customer_name,'customer_email',r.customer_email,
    'product_name',coalesce((select p.name from public.digital_products p where p.id=r.product_id),'Personalised digital product'),
    'currency',q.currency,'amount',q.amount,'details',q.details,'valid_until',q.valid_until,
    'payment_available',q.currency='GHS' and r.status<>'paid','request_status',r.status);
end;
$$;
revoke all on function public.accept_digital_product_quotation(text,text,text) from public, anon, authenticated;
grant execute on function public.accept_digital_product_quotation(text,text,text) to service_role;

create or replace function public.transition_digital_product_request(
  p_request_id uuid, p_status text, p_note text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare r public.digital_product_requests%rowtype;
begin
  if auth.uid() is null or private.has_permission('digital_products.manage') is distinct from true then
    raise exception 'Digital product management permission is required.' using errcode='42501';
  end if;
  if p_status is null or p_status not in ('new','quoted','declined','in_progress','ready_for_delivery','closed') then
    raise exception 'Customer acceptance, payment and delivered statuses are controlled by their verified workflows.' using errcode='22023';
  end if;
  select * into r from public.digital_product_requests where id=p_request_id for update;
  if not found then raise exception 'Digital product request not found.' using errcode='P0002'; end if;
  if p_status=r.status then return; end if;
  if p_status='new' and r.status<>'new' then raise exception 'A request cannot be reset to New.' using errcode='23514'; end if;
  if p_status='quoted' and (r.status not in ('new','quoted') or not exists(select 1 from public.digital_product_quotations q where q.request_id=r.id and q.status='sent' and q.email_delivery_status='sent')) then
    raise exception 'A delivered quotation is required before this request can be marked quoted.' using errcode='23514';
  end if;
  if p_status='declined' and r.status not in ('new','quoted') then
    raise exception 'Only a new or quoted request can be declined.' using errcode='23514';
  end if;
  if p_status='in_progress' and r.status not in ('paid','in_progress') then
    raise exception 'Preparation may start only after verified payment.' using errcode='23514';
  end if;
  if p_status='ready_for_delivery' and r.status not in ('paid','in_progress','ready_for_delivery') then
    raise exception 'The request must be paid before it can be prepared for delivery.' using errcode='23514';
  end if;
  if p_status='closed' and r.status in ('paid','in_progress','ready_for_delivery') then
    raise exception 'A paid request must be completed through the delivery workflow before it can be closed.' using errcode='23514';
  end if;
  update public.digital_product_requests set status=p_status,updated_at=now() where id=r.id;
  insert into public.digital_product_request_activity(request_id,activity_type,previous_status,new_status,details,actor_id)
  values(r.id,case when p_status in ('in_progress','ready_for_delivery','closed') then 'production_updated' else 'status_changed' end,r.status,p_status,jsonb_build_object('note',nullif(btrim(p_note),'')),auth.uid());
end;
$$;
revoke all on function public.transition_digital_product_request(uuid,text,text) from public, anon;
grant execute on function public.transition_digital_product_request(uuid,text,text) to authenticated;

-- Quote-funded orders still use the existing order, payment, receipt and Finance
-- pipeline. A quote can create only one order, preventing duplicate revenue.
create or replace function public.snapshot_digital_product_file()
returns trigger language plpgsql security definer set search_path = '' as $$
declare item_product public.digital_products%rowtype;
begin
  if new.product_id is not null then
    select * into item_product from public.digital_products where id=new.product_id;
    if found and item_product.product_type='ready_made' and item_product.delivery_method='protected_download' then
      if new.protected_storage_path is null then
        select a.storage_path,a.display_name into new.protected_storage_path,new.protected_display_name
        from public.digital_product_assets a
        where a.product_id=new.product_id and a.asset_type='protected_file'
        order by a.created_at desc,a.id desc limit 1;
      end if;
      if new.protected_storage_path is null then
        raise exception 'A protected product file must be selected before checkout.' using errcode='23514';
      end if;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.snapshot_digital_product_file() from public, anon, authenticated;

create or replace function public.create_digital_quotation_payment_attempt(
  p_quotation_reference text,
  p_customer_email text,
  p_token_hash text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q public.digital_product_quotations%rowtype; r public.digital_product_requests%rowtype;
  existing_order public.digital_product_orders%rowtype; attempt public.digital_product_payment_attempts%rowtype;
  settings public.digital_product_settings%rowtype; v_order_id uuid:=gen_random_uuid(); order_ref text; pay_ref text;
  item_id uuid:=gen_random_uuid(); product_row public.digital_products%rowtype;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Trusted quotation checkout is required.' using errcode='42501'; end if;
  if p_quotation_reference is null or nullif(btrim(p_quotation_reference),'') is null
     or p_customer_email is null or lower(btrim(p_customer_email)) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     or p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Quotation payment details are invalid.' using errcode='22023';
  end if;
  select * into q from public.digital_product_quotations where quotation_reference=p_quotation_reference for update;
  if not found or q.status<>'accepted' or q.email_delivery_status<>'sent' or q.acceptance_token_hash<>p_token_hash
     or q.acceptance_expires_at<=now() or (q.valid_until is not null and q.valid_until::date<current_date)
     or q.currency<>'GHS' or q.amount<=0 then
    raise exception 'This accepted quotation is not available for secure GHS checkout.' using errcode='22023';
  end if;
  select * into r from public.digital_product_requests where id=q.request_id for update;
  if not found or lower(r.customer_email)<>lower(btrim(p_customer_email))
     or r.is_test_request is distinct from true or r.status not in ('accepted','paid') then
    raise exception 'A valid accepted test request and matching purchaser email are required.' using errcode='42501';
  end if;
  select * into product_row from public.digital_products p
  where p.id=r.product_id and p.is_test_product and p.status='published'
    and p.published_at is not null and p.published_at<=now()
    and p.product_type='personalised'
    and exists(select 1 from public.digital_product_assets a where a.product_id=p.id and a.asset_type='protected_file')
  for share;
  if not found then raise exception 'This test quotation is not attached to an approved test product with a protected test file.' using errcode='23514'; end if;
  select * into settings from public.digital_product_settings where id=true;
  if not found or settings.gateway_environment<>'test' then
    raise exception 'Test checkout is not configured for quotation payments.' using errcode='55000';
  end if;
  select * into existing_order from public.digital_product_orders where source_request_id=r.id for update;
  if found then
    if existing_order.source_quotation_id is distinct from q.id or existing_order.status<>'pending' then raise exception 'A payment order already exists for this request or quotation.' using errcode='23505'; end if;
    select * into attempt from public.digital_product_payment_attempts where order_id=existing_order.id order by created_at desc limit 1;
    if not found or attempt.status not in ('initializing','pending') then raise exception 'A prior quotation payment attempt requires reconciliation before another attempt can be started.' using errcode='23505'; end if;
    return jsonb_build_object('order_id',existing_order.id,'order_reference',existing_order.order_reference,'payment_reference',attempt.provider_reference,'amount_minor',attempt.amount_minor,'currency',attempt.currency);
  else
    order_ref:='LBC-DP-TEST-'||to_char(now(),'YYYYMMDD')||'-'||upper(substr(replace(v_order_id::text,'-',''),1,12));
    insert into public.digital_product_orders(id,order_reference,source_quotation_id,source_request_id,customer_name,customer_email,customer_phone,currency,subtotal,discount,total,environment,consent_at)
    values(v_order_id,order_ref,q.id,r.id,r.customer_name,lower(r.customer_email),coalesce(r.customer_phone,''),'GHS',q.amount,0,q.amount,'test',now());
    insert into public.digital_product_order_items(id,order_id,product_id,product_slug,product_name,product_version,quantity,unit_price,discount,currency,line_total)
    values(item_id,v_order_id,r.product_id,coalesce(product_row.slug,r.request_reference),coalesce(product_row.name,'Personalised digital product'),now(),1,q.amount,0,'GHS',q.amount);
  end if;
  pay_ref:='LBCPAY-'||replace(gen_random_uuid()::text,'-','');
  insert into public.digital_product_payment_attempts(order_id,environment,provider_reference,amount_minor,currency,status)
  values(v_order_id,'test',pay_ref,round(q.amount*100)::bigint,'GHS','initializing') returning * into attempt;
  return jsonb_build_object('order_id',v_order_id,'order_reference',order_ref,'payment_reference',pay_ref,'amount_minor',attempt.amount_minor,'currency','GHS');
end;
$$;
revoke all on function public.create_digital_quotation_payment_attempt(text,text,text) from public, anon, authenticated;
grant execute on function public.create_digital_quotation_payment_attempt(text,text,text) to service_role;

-- Status history also records quotations created by the original foundation RPC.
create or replace function public.log_digital_product_quotation_created()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.digital_product_request_activity(request_id,activity_type,details,actor_id)
  values(new.request_id,'quotation_created',jsonb_build_object('quotation_id',new.id,'quotation_reference',new.quotation_reference,'currency',new.currency,'amount',new.amount),new.created_by);
  return new;
end;
$$;
drop trigger if exists digital_product_quotation_activity on public.digital_product_quotations;
create trigger digital_product_quotation_activity after insert on public.digital_product_quotations
for each row execute function public.log_digital_product_quotation_created();
revoke all on function public.log_digital_product_quotation_created() from public,anon,authenticated;

-- A Paystack-verified quote order advances the associated request inside the
-- same database transaction. Browser-side status changes cannot mark it paid.
create or replace function public.log_digital_quotation_payment_verified()
returns trigger language plpgsql security definer set search_path = '' as $$
declare request_row public.digital_product_requests%rowtype; product_is_test boolean;
begin
  if old.status is distinct from 'paid' and new.status='paid' and new.source_quotation_id is not null then
    select r.* into request_row
    from public.digital_product_quotations q
    join public.digital_product_requests r on r.id=q.request_id
    where q.id=new.source_quotation_id
    for update of r;
    if not found then raise exception 'Quotation request association is missing.' using errcode='23503'; end if;
    select p.is_test_product into product_is_test
    from public.digital_product_quotations q join public.digital_product_requests r on r.id=q.request_id
    join public.digital_products p on p.id=r.product_id where q.id=new.source_quotation_id;
    if new.source_request_id is distinct from request_row.id
       or request_row.status is distinct from 'accepted'
       or (new.environment='test' and (request_row.is_test_request is distinct from true or product_is_test is distinct from true))
       or (new.environment='live' and (request_row.is_test_request is distinct from false or product_is_test is distinct from false)) then
      raise exception 'The payment environment and request must have the same explicit test or commercial designation.' using errcode='23514';
    end if;
    update public.digital_product_requests set status='paid',updated_at=now() where id=request_row.id and status='accepted';
    insert into public.digital_product_request_activity(request_id,activity_type,previous_status,new_status,details)
    values(request_row.id,'payment_verified',request_row.status,'paid',jsonb_build_object('order_reference',new.order_reference,'quotation_id',new.source_quotation_id));
  end if;
  return new;
end;
$$;
drop trigger if exists digital_product_quotation_payment_activity on public.digital_product_orders;
create trigger digital_product_quotation_payment_activity after update of status on public.digital_product_orders
for each row execute function public.log_digital_quotation_payment_verified();
revoke all on function public.log_digital_quotation_payment_verified() from public,anon,authenticated;

-- Minimal private delivery register; delivery history is append-only.
create table if not exists public.digital_product_request_deliveries (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.digital_product_requests(id) on delete restrict,
  delivery_type text not null check (delivery_type in ('protected_file','website','software_access')),
  display_name text not null check (length(btrim(display_name)) between 1 and 255),
  storage_path text,
  delivery_url text,
  access_instructions text not null default '' check (length(access_instructions)<=4000),
  status text not null default 'prepared' check (status in ('prepared','sending','sent','failed')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  sending_at timestamptz,
  sent_at timestamptz,
  check ((delivery_type='protected_file' and storage_path is not null and delivery_url is null)
      or (delivery_type in ('website','software_access') and storage_path is null and delivery_url ~ '^https://[^[:space:]]+$'))
);
create index if not exists digital_product_request_deliveries_request_idx
  on public.digital_product_request_deliveries(request_id,created_at desc);

-- Internal test requests can only deliver private files uploaded into their
-- own request folder; arbitrary website/software links are never test outputs.
create or replace function public.enforce_digital_test_delivery_scope()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from public.digital_product_requests r
    where r.id=new.request_id and r.is_test_request
  ) and (new.delivery_type is distinct from 'protected_file'
    or new.storage_path not like 'custom-deliveries/'||new.request_id::text||'/%'
    or new.delivery_url is not null) then
    raise exception 'Test requests may deliver only a private test file stored in their own request folder.' using errcode='23514';
  end if;
  return new;
end;
$$;
drop trigger if exists digital_test_delivery_scope on public.digital_product_request_deliveries;
create trigger digital_test_delivery_scope
before insert or update on public.digital_product_request_deliveries
for each row execute function public.enforce_digital_test_delivery_scope();
revoke all on function public.enforce_digital_test_delivery_scope() from public,anon,authenticated;

alter table public.digital_product_request_deliveries enable row level security;
revoke all on public.digital_product_request_deliveries from public,anon;
grant select,insert on public.digital_product_request_deliveries to authenticated;
create policy digital_product_request_deliveries_staff_read
on public.digital_product_request_deliveries for select to authenticated
using (private.has_permission('digital_products.manage'));
create policy digital_product_request_deliveries_staff_insert
on public.digital_product_request_deliveries for insert to authenticated
with check (private.has_permission('digital_products.manage') and created_by=auth.uid() and status='prepared' and sent_at is null);

alter table public.digital_product_request_activity drop constraint if exists digital_product_request_activity_activity_type_check;
alter table public.digital_product_request_activity add constraint digital_product_request_activity_activity_type_check
  check (activity_type in ('status_changed','quotation_created','quotation_sent','quotation_send_failed','quotation_accepted','payment_verified','production_updated','delivery_prepared','delivery_recorded'));

create or replace function public.log_digital_product_delivery_prepared()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.digital_product_request_activity(request_id,activity_type,details,actor_id)
  values(new.request_id,'delivery_prepared',jsonb_build_object('delivery_id',new.id,'delivery_type',new.delivery_type,'display_name',new.display_name),new.created_by);
  return new;
end;
$$;
create trigger digital_product_delivery_prepared_activity after insert on public.digital_product_request_deliveries
for each row execute function public.log_digital_product_delivery_prepared();
revoke all on function public.log_digital_product_delivery_prepared() from public,anon,authenticated;

do $$
begin
  alter table public.digital_product_requests drop constraint if exists digital_product_requests_status_check;
  alter table public.digital_product_requests add constraint digital_product_requests_status_check
    check (status in ('new','quoted','accepted','declined','paid','in_progress','ready_for_delivery','delivered','closed'));
end;
$$;

create or replace function public.create_digital_product_test_request(
  p_product_id uuid,
  p_customer_name text,
  p_customer_email text,
  p_customer_phone text,
  p_specifications text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare product_row public.digital_products%rowtype; request_id uuid:=gen_random_uuid(); request_ref text;
begin
  if auth.uid() is null or private.has_permission('digital_products.manage') is distinct from true then
    raise exception 'Digital product management permission is required.' using errcode='42501';
  end if;
  if p_product_id is null or nullif(btrim(p_customer_name),'') is null or length(p_customer_name)>160
     or p_customer_email is null or lower(btrim(p_customer_email)) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     or length(p_customer_email)>254 or length(coalesce(p_customer_phone,''))>40
     or length(btrim(coalesce(p_specifications,'')))<10 or length(p_specifications)>6000 then
    raise exception 'Valid test customer details and at least ten characters of test specifications are required.' using errcode='22023';
  end if;
  select * into product_row from public.digital_products p
  where p.id=p_product_id and p.is_test_product and p.status='published'
    and p.published_at is not null and p.published_at<=now()
    and p.product_type='personalised' and p.is_personalisable
    and p.currency='GHS' and p.price is not null and p.price>0
    and exists(select 1 from public.digital_product_assets a where a.product_id=p.id and a.asset_type='protected_file')
  for share;
  if not found then
    raise exception 'Select a published GHS personalised test product with a protected harmless test file.' using errcode='22023';
  end if;
  request_ref:='LBC-DREQ-TEST-'||to_char(now(),'YYYYMMDD')||'-'||upper(substr(replace(request_id::text,'-',''),1,10));
  insert into public.digital_product_requests(
    id,request_reference,customer_name,customer_email,customer_phone,product_id,request_type,specifications,status,is_test_request
  ) values (
    request_id,request_ref,btrim(p_customer_name),lower(btrim(p_customer_email)),coalesce(btrim(p_customer_phone),''),
    product_row.id,'personalised',btrim(p_specifications),'new',true
  );
  insert into public.digital_product_request_activity(request_id,activity_type,previous_status,new_status,details,actor_id)
  values(request_id,'status_changed',null,'new',jsonb_build_object('test_request',true,'product_reference',product_row.product_reference),auth.uid());
  return request_id;
end;
$$;
revoke all on function public.create_digital_product_test_request(uuid,text,text,text,text) from public,anon;
grant execute on function public.create_digital_product_test_request(uuid,text,text,text,text) to authenticated;

create or replace function public.begin_digital_product_delivery_send(p_delivery_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.digital_product_request_deliveries%rowtype; r public.digital_product_requests%rowtype;
begin
  if auth.uid() is null or private.has_permission('digital_products.manage') is distinct from true then
    raise exception 'Digital product management permission is required.' using errcode='42501';
  end if;
  select * into d from public.digital_product_request_deliveries where id=p_delivery_id for update;
  if not found or not (d.status in ('prepared','failed') or (d.status='sending' and d.sending_at<now()-interval '15 minutes')) then raise exception 'Delivery is already being sent or is not ready.' using errcode='22023'; end if;
  select * into r from public.digital_product_requests where id=d.request_id for update;
  if not found or r.status not in ('paid','in_progress','ready_for_delivery') then raise exception 'Verified payment and active preparation are required before delivery.' using errcode='23514'; end if;
  if r.status<>'ready_for_delivery' then raise exception 'Set the request to Ready for delivery before sending.' using errcode='23514'; end if;
  if r.is_test_request and d.delivery_type is distinct from 'protected_file' then
    raise exception 'Test requests can send only a protected harmless test file.' using errcode='23514';
  end if;
  if d.delivery_type='protected_file' and (d.storage_path not like 'custom-deliveries/'||r.id::text||'/%' or not exists(select 1 from storage.objects o where o.bucket_id='lbc-digital-products' and o.name=d.storage_path)) then
    raise exception 'The protected delivery file is missing from private storage.' using errcode='23503';
  end if;
  update public.digital_product_request_deliveries set status='sending',sending_at=now() where id=d.id;
  return jsonb_build_object('delivery_id',d.id,'request_id',r.id,'request_reference',r.request_reference,'customer_name',r.customer_name,'customer_email',r.customer_email,'delivery_type',d.delivery_type,'display_name',d.display_name,'storage_path',d.storage_path,'delivery_url',d.delivery_url,'access_instructions',d.access_instructions);
end;
$$;
revoke all on function public.begin_digital_product_delivery_send(uuid) from public,anon;
grant execute on function public.begin_digital_product_delivery_send(uuid) to authenticated;

create or replace function public.complete_digital_product_delivery_send(p_delivery_id uuid,p_sent boolean,p_actor_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.digital_product_request_deliveries%rowtype; r public.digital_product_requests%rowtype;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Trusted delivery email completion is required.' using errcode='42501';
  end if;
  if p_delivery_id is null or p_sent is null then raise exception 'Delivery email result is invalid.' using errcode='22023'; end if;
  select * into d from public.digital_product_request_deliveries where id=p_delivery_id for update;
  if not found then raise exception 'Delivery record not found.' using errcode='P0002'; end if;
  if p_sent is null or d.status<>'sending' then raise exception 'A delivery send must be in progress before it can be completed.' using errcode='23514'; end if;
  select * into r from public.digital_product_requests where id=d.request_id for update;
  if not found then raise exception 'The related product request was not found.' using errcode='23503'; end if;
  if p_sent then
    if r.status<>'ready_for_delivery' then raise exception 'The request is no longer ready for delivery.' using errcode='23514'; end if;
    update public.digital_product_request_deliveries set status='sent',sent_at=now(),sending_at=null where id=d.id and status='sending';
    update public.digital_product_requests set status='delivered',updated_at=now() where id=r.id;
    insert into public.digital_product_request_activity(request_id,activity_type,previous_status,new_status,details,actor_id)
    values(r.id,'delivery_recorded','ready_for_delivery','delivered',jsonb_build_object('delivery_id',d.id,'delivery_type',d.delivery_type,'display_name',d.display_name),p_actor_id);
  else
    update public.digital_product_request_deliveries set status='failed',sending_at=null where id=d.id and status='sending';
    insert into public.digital_product_request_activity(request_id,activity_type,details,actor_id)
    values(r.id,'delivery_recorded',jsonb_build_object('delivery_id',d.id,'result','send_failed'),p_actor_id);
  end if;
end;
$$;
revoke all on function public.complete_digital_product_delivery_send(uuid,boolean,uuid) from public,anon,authenticated;
grant execute on function public.complete_digital_product_delivery_send(uuid,boolean,uuid) to service_role;

commit;
