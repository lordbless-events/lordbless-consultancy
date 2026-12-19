-- AUTOS commercial workflow integration with the established central Finance
-- service-payment pipeline. V2.3B.1 corrected edition.
-- Existing central Finance and shared journey RPC definitions are NOT replaced.
-- Entire migration is atomic. Stop on any error; never bypass a preflight failure.
-- No historical payments are automatically moved or rewritten.
begin;

do $$
begin
  if to_regclass('public.autos_payment_requests') is null
     or to_regclass('public.autos_customer_receipts') is null
     or to_regclass('public.autos_customer_quotes') is null
     or to_regclass('public.autos_customer_agreements') is null
     or to_regclass('public.client_service_payment_requests') is null
     or to_regclass('public.client_service_payment_submissions') is null
     or to_regclass('public.client_service_payment_receipts') is null
     or to_regclass('public.finance_accounts') is null
     or to_regclass('public.finance_adjustments') is null
     or to_regclass('public.client_service_payment_history') is null
     or to_regclass('public.client_documents') is null
     or to_regclass('public.client_journeys') is null
     or to_regprocedure('private.sync_finance_source_transaction()') is null
     or to_regprocedure('public.update_client_journey_progress(uuid,text,text,text)') is null
     or to_regprocedure('private.is_autos_enquiry_for_client(uuid,uuid)') is null
     or to_regprocedure('private.is_autos_journey(uuid)') is null
     or to_regclass('public.finance_account_transactions') is null
     or to_regprocedure('public.submit_client_service_payment(uuid,uuid,numeric,text,text,date)') is null
     or to_regprocedure('public.list_my_client_service_payments()') is null
     or to_regprocedure('private.can_manage_autos()') is null
     or to_regprocedure('private.has_finance_permission(text)') is null
     or to_regprocedure('private.current_client_id()') is null
     or to_regprocedure('public.verify_client_service_payment_request_to_account(uuid,uuid,numeric,text,text,date,text,uuid)') is null
     or to_regprocedure('private.finance_account_movement(uuid,date,text,text,text,text,text,numeric,text,text,text,text,text,uuid,uuid,text,text,text,text,numeric,numeric,numeric,text)') is null then
    raise exception 'Required AUTOS and central Finance structures are missing; apply the established AUTOS and Finance migrations first.';
  end if;
end $$;

-- Check the exact shared schema elements on which this migration depends.
-- All these checks run before changing any persistent table/function.
do $$
declare missing text;
begin
  select string_agg(v.table_name||'.'||v.column_name,', ' order by v.table_name,v.column_name) into missing
  from (values
    ('client_service_payment_requests','request_key'),('client_service_payment_requests','division_code'),
    ('client_service_payment_requests','payment_purpose'),('client_service_payment_requests','journey_id'),
    ('client_service_payment_requests','transaction_id'),('client_service_payment_requests','status'),
    ('client_service_payment_submissions','amount_received'),('client_service_payment_submissions','amount_submitted'),
    ('client_service_payment_submissions','submission_key'),('client_service_payment_submissions','transaction_reference'),
    ('client_service_payment_submissions','financial_account_id'),('client_service_payment_submissions','verified_by'),
    ('client_service_payment_submissions','verified_by_name'),('client_service_payment_submissions','verified_at'),
    ('client_service_payment_submissions','rejection_reason'),('client_service_payment_receipts','payment_id'),
    ('client_service_payment_receipts','request_id'),('client_service_payment_receipts','client_id'),
    ('client_service_payment_receipts','issued_by'),('client_service_payment_receipts','issued_at'),
    ('client_service_payment_history','details'),('finance_account_transactions','source_type'),
    ('finance_account_transactions','source_id'),('finance_account_transactions','movement_role'),
    ('finance_account_transactions','transaction_class'),('finance_account_transactions','division_code'),
    ('finance_account_transactions','category'),('finance_account_transactions','account_id'),
    ('finance_account_transactions','is_voided'),('finance_account_transactions','flow'),
    ('finance_adjustments','transaction_class'),('finance_adjustments','related_source_type'),
    ('finance_adjustments','related_source_id'),('finance_adjustments','amount'),
    ('client_journeys','stage'),('client_journeys','operational_status'),('client_journeys','journey_type'),
    ('client_journeys','service'),('client_journeys','title'),('client_journeys','enquiry_id'),
    ('client_documents','storage_path'),('client_documents','status')
  ) v(table_name,column_name)
  where not exists(select 1 from information_schema.columns c where c.table_schema='public'
    and c.table_name=v.table_name and c.column_name=v.column_name);
  if missing is not null then raise exception 'AUTOS migration needs the current shared schema. Missing: %',missing; end if;
  if pg_get_function_result('public.submit_client_service_payment(uuid,uuid,numeric,text,text,date)'::regprocedure) <> 'jsonb'
    or pg_get_function_result('public.verify_client_service_payment_request_to_account(uuid,uuid,numeric,text,text,date,text,uuid)'::regprocedure) <> 'jsonb' then
    raise exception 'Existing Finance RPC return contract differs from the expected JSONB interface.';
  end if;
  if exists(select 1 from public.autos_payment_requests p where p.status<>'cancelled' and p.quote_id is not null
     and p.payment_type in ('vehicle_purchase','service_fee') group by p.quote_id,p.payment_type having count(*)>1)
    or exists(select 1 from public.autos_payment_requests p where p.status<>'cancelled' and p.logistics_statement_id is not null
      and p.payment_type='logistics' group by p.logistics_statement_id having count(*)>1) then
    raise exception 'Historical duplicate AUTOS obligations exist. Review them without deleting financial history before applying this migration.';
  end if;
end $$;

do $$
begin
  if exists(select 1 from storage.buckets where id='lordbless-autos-internal') then
    raise exception 'The AUTOS internal bucket already exists. This migration is intended for its first application; check deployment state before continuing.';
  end if;
  if not exists(select 1 from pg_trigger where tgrelid='public.client_service_payment_submissions'::regclass
      and tgfoid='private.sync_finance_source_transaction()'::regprocedure and not tgisinternal and tgenabled in ('O','A')) then
    raise exception 'The established Finance source synchronization trigger is missing or disabled.';
  end if;
  if not exists(select 1 from pg_trigger where tgrelid='public.autos_customer_quotes'::regclass and tgname='autos_quotes_immutable_sent' and tgenabled in ('O','A'))
      or not exists(select 1 from pg_trigger where tgrelid='public.autos_customer_agreements'::regclass and tgname='autos_agreements_immutable_sent' and tgenabled in ('O','A'))
      or not exists(select 1 from pg_trigger where tgrelid='public.autos_payment_requests'::regclass and tgname='autos_payment_guard_update' and tgenabled in ('O','A')) then
    raise exception 'Established AUTOS commercial guards are missing or disabled.';
  end if;
end $$;

-- Finance receives only the transaction-level AUTOS identifiers it needs.
alter table public.client_service_payment_requests
  add column if not exists autos_payment_request_id uuid references public.autos_payment_requests(id) on delete restrict,
  add column if not exists autos_payment_type text,
  add column if not exists autos_enquiry_reference text,
  add column if not exists autos_vehicle_reference text;
create unique index if not exists client_service_payment_requests_autos_link_uidx
  on public.client_service_payment_requests(autos_payment_request_id) where autos_payment_request_id is not null;
alter table public.autos_payment_requests
  add column if not exists finance_request_id uuid references public.client_service_payment_requests(id) on delete restrict,
  add column if not exists finance_reference text;
grant select (finance_request_id,finance_reference) on public.autos_payment_requests to authenticated;
create unique index if not exists autos_payment_requests_finance_link_uidx
  on public.autos_payment_requests(finance_request_id) where finance_request_id is not null;
alter table public.client_service_payment_requests
  add constraint client_service_payment_requests_autos_type_check
  check (autos_payment_type is null or autos_payment_type in ('vehicle_purchase','service_fee','logistics'));
alter table public.client_service_payment_requests
  add constraint client_service_autos_link_consistency_check
  check ((autos_payment_request_id is null and autos_payment_type is null)
      or (autos_payment_request_id is not null and autos_payment_type is not null and division_code='AUT'));
-- A legacy conflict is not silently discarded. These indexes also serialize
-- concurrent attempts to bill the same obligation (reference text is irrelevant).
create unique index autos_one_live_quote_obligation_uidx
  on public.autos_payment_requests(quote_id,payment_type)
  where quote_id is not null and payment_type in ('vehicle_purchase','service_fee') and status<>'cancelled';
create unique index autos_one_live_logistics_obligation_uidx
  on public.autos_payment_requests(logistics_statement_id)
  where logistics_statement_id is not null and payment_type='logistics' and status<>'cancelled';

-- Enrich quotation snapshots while preserving every existing version.
alter table public.autos_customer_quotes
  add column if not exists quote_type text not null default 'vehicle_purchase',
  add column if not exists vehicle_details jsonb not null default '{}'::jsonb,
  add column if not exists valid_until date;
alter table public.autos_customer_quotes
  drop constraint if exists autos_customer_quotes_vehicle_purchase_price_check,
  add constraint autos_customer_quotes_commercial_price_check
    check ((quote_type='vehicle_purchase' and vehicle_purchase_price>0)
        or (quote_type='shipping_only' and vehicle_purchase_price=0 and lordbless_service_fee>0)),
  add constraint autos_customer_quotes_type_check check (quote_type in ('vehicle_purchase','shipping_only')),
  add constraint autos_customer_quotes_vehicle_details_check check (jsonb_typeof(vehicle_details)='object');
grant select (quote_type,vehicle_details,valid_until) on public.autos_customer_quotes to authenticated;
alter table public.autos_customer_agreements
  add column if not exists document_snapshot jsonb not null default '{}'::jsonb,
  add column if not exists accepted_document_snapshot jsonb,
  add column if not exists quote_id uuid references public.autos_customer_quotes(id) on delete restrict;
grant select (quote_id) on public.autos_customer_agreements to authenticated;

-- A private internal supplier repository is separate from customer documents.
create table if not exists public.autos_internal_documents (
  id uuid primary key default gen_random_uuid(),
  enquiry_id uuid not null references public.enquiries(id) on delete restrict,
  category text not null check (category in ('supplier_invoice','supplier_quote','purchase_confirmation','inspection_report','commercial_correspondence','other')),
  file_name text not null check (length(btrim(file_name)) between 1 and 255),
  storage_path text not null unique,
  content_type text not null default 'application/octet-stream',
  byte_size bigint not null check (byte_size between 1 and 26214400),
  finance_visible boolean not null default false,
  uploaded_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  check (length(storage_path)<=600 and length(content_type)<=160)
);
alter table public.autos_internal_documents enable row level security;
revoke all on public.autos_internal_documents from public,anon,authenticated;
grant select on public.autos_internal_documents to authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('lordbless-autos-internal','lordbless-autos-internal',false,26214400,
        array['application/pdf','image/jpeg','image/png','image/webp','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','text/plain'])
;
create policy autos_internal_documents_staff_read on public.autos_internal_documents for select to authenticated
  using (private.can_manage_autos() or (finance_visible and private.has_finance_permission('finance.read')));
create policy autos_internal_objects_read on storage.objects for select to authenticated
  using (bucket_id='lordbless-autos-internal' and exists (
    select 1 from public.autos_internal_documents d where d.storage_path=name
      and (private.can_manage_autos() or (d.finance_visible and private.has_finance_permission('finance.read')))
  ));
create policy autos_internal_objects_insert on storage.objects for insert to authenticated
  with check (bucket_id='lordbless-autos-internal' and private.can_manage_autos()
    and split_part(name,'/',1) ~* '^[0-9a-f-]{36}$');
create or replace function private.can_access_autos_internal_object(p_path text,p_operation text)
returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and case p_operation
    when 'read' then exists(select 1 from public.autos_internal_documents d where d.storage_path=p_path
      and (private.can_manage_autos() or (d.finance_visible and private.has_finance_permission('finance.read'))))
    when 'insert' then private.can_manage_autos() and split_part(p_path,'/',1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    when 'delete' then private.can_manage_autos() and not exists(select 1 from public.autos_internal_documents d where d.storage_path=p_path)
    else false end
$$;
revoke all on function private.can_access_autos_internal_object(text,text) from public;
grant execute on function private.can_access_autos_internal_object(text,text) to anon,authenticated;
create policy autos_internal_objects_delete on storage.objects for delete to authenticated
  using (bucket_id='lordbless-autos-internal' and private.can_access_autos_internal_object(name,'delete'));
-- Restrictive guards return true for every other bucket. They protect the
-- AUTOS bucket even if another existing permissive Storage policy is broad.
create policy autos_internal_objects_read_boundary on storage.objects as restrictive for select to anon,authenticated
  using (case when bucket_id='lordbless-autos-internal' then private.can_access_autos_internal_object(name,'read') else true end);
create policy autos_internal_objects_insert_boundary on storage.objects as restrictive for insert to anon,authenticated
  with check (case when bucket_id='lordbless-autos-internal' then private.can_access_autos_internal_object(name,'insert') else true end);
create policy autos_internal_objects_update_boundary on storage.objects as restrictive for update to anon,authenticated
  using (bucket_id is distinct from 'lordbless-autos-internal')
  with check (bucket_id is distinct from 'lordbless-autos-internal');
create policy autos_internal_objects_delete_boundary on storage.objects as restrictive for delete to anon,authenticated
  using (case when bucket_id='lordbless-autos-internal' then private.can_access_autos_internal_object(name,'delete') else true end);

create or replace function public.register_autos_internal_document(
  p_enquiry_id uuid,p_category text,p_file_name text,p_storage_path text,p_content_type text,p_byte_size bigint,p_finance_visible boolean default false
) returns uuid language plpgsql security definer set search_path = '' as $$
declare saved_id uuid;
begin
  if auth.uid() is null or not private.can_manage_autos() or not private.is_autos_enquiry(p_enquiry_id)
     or p_category not in ('supplier_invoice','supplier_quote','purchase_confirmation','inspection_report','commercial_correspondence','other')
     or nullif(btrim(p_file_name),'') is null or p_byte_size not between 1 and 26214400
     or p_storage_path not like p_enquiry_id::text||'/%'
     or not exists(select 1 from storage.objects o where o.bucket_id='lordbless-autos-internal' and o.name=p_storage_path) then
    raise exception 'An authorised AUTOS enquiry and uploaded private document are required.' using errcode='42501';
  end if;
  insert into public.autos_internal_documents(enquiry_id,category,file_name,storage_path,content_type,byte_size,finance_visible,uploaded_by)
  values(p_enquiry_id,p_category,btrim(p_file_name),p_storage_path,coalesce(p_content_type,'application/octet-stream'),p_byte_size,coalesce(p_finance_visible,false),auth.uid())
  returning id into saved_id;
  return saved_id;
end $$;
revoke all on function public.register_autos_internal_document(uuid,text,text,text,text,bigint,boolean) from public,anon;
grant execute on function public.register_autos_internal_document(uuid,text,text,text,text,bigint,boolean) to authenticated;

create or replace function public.list_autos_internal_documents(p_enquiry_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.can_manage_autos() or not private.is_autos_enquiry(p_enquiry_id) then
    raise exception 'AUTOS internal access is required.' using errcode='42501';
  end if;
  return coalesce((select jsonb_agg(to_jsonb(d)-'uploaded_by' order by d.created_at desc)
    from public.autos_internal_documents d where d.enquiry_id=p_enquiry_id),'[]'::jsonb);
end $$;
revoke all on function public.list_autos_internal_documents(uuid) from public,anon;
grant execute on function public.list_autos_internal_documents(uuid) to authenticated;

create or replace function public.list_autos_finance_documents(p_enquiry_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.has_finance_permission('finance.read') or not private.is_autos_enquiry(p_enquiry_id) then
    raise exception 'Finance read permission and a valid AUTOS transaction are required.' using errcode='42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'category',d.category,'file_name',d.file_name,
    'storage_path',d.storage_path,'content_type',d.content_type,'byte_size',d.byte_size,'created_at',d.created_at)
    order by d.created_at desc) from public.autos_internal_documents d
    where d.enquiry_id=p_enquiry_id and d.finance_visible),'[]'::jsonb);
end $$;
revoke all on function public.list_autos_finance_documents(uuid) from public,anon;
grant execute on function public.list_autos_finance_documents(uuid) to authenticated;

-- A quotation may be replaced after an old obligation was cancelled without
-- funds, or fully refunded through central Finance. Never transfer historical
-- credit to a new quotation automatically. The source receipts remain intact.
create or replace function private.autos_obligation_resolved(p_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select coalesce((select case
      when p.finance_request_id is null then p.status='cancelled'
        and not exists(select 1 from public.autos_customer_receipts rc where rc.payment_request_id=p.id)
      else exists(select 1 from public.client_service_payment_requests r
        where r.id=p.finance_request_id and r.autos_payment_request_id=p.id and r.client_id=p.client_id
          and r.status in ('paid','cancelled')
          and not exists(select 1 from public.client_service_payment_submissions x
            where x.request_id=r.id and (
              x.status='submitted' or (x.status='verified' and (
                x.amount_received is null or x.amount_received>coalesce((select sum(a.amount) from public.finance_adjustments a
                  where a.transaction_class='refund' and a.related_source_type='service_payment'
                    and a.related_source_id=x.id::text),0)
              ))
            ))
          and (r.status='cancelled' or exists(select 1 from public.client_service_payment_submissions x
            where x.request_id=r.id and x.status='verified')))
    end from public.autos_payment_requests p where p.id=p_id),false)
$$;
revoke all on function private.autos_obligation_resolved(uuid) from public,anon,authenticated;

-- Quote versions contain only the customer-facing vehicle snapshot, purchase
-- price and AUTOS fee. Shipping/logistics remain separate line items/statements.
create or replace function public.create_autos_customer_quote_v2(
  p_client_id uuid,p_enquiry_id uuid,p_currency text,p_quote_type text,p_vehicle_price numeric,
  p_service_fee numeric,p_vehicle_details jsonb,p_valid_days integer default 14
) returns uuid language plpgsql security definer set search_path = '' as $$
declare next_version integer; new_id uuid; details jsonb:=coalesce(p_vehicle_details,'{}'::jsonb); vehicle_row public.autos_vehicles%rowtype;
begin
  if auth.uid() is null or not private.can_manage_autos() or not private.is_autos_enquiry_for_client(p_enquiry_id,p_client_id)
     or p_currency not in ('EUR','USD','GHS') or p_quote_type not in ('vehicle_purchase','shipping_only')
     or p_vehicle_price is null or p_service_fee is null or p_vehicle_price<0 or p_service_fee<0
     or p_vehicle_price::text in ('NaN','Infinity','-Infinity') or p_service_fee::text in ('NaN','Infinity','-Infinity')
     or p_vehicle_price<>round(p_vehicle_price,2) or p_service_fee<>round(p_service_fee,2)
     or p_valid_days is null or p_valid_days not between 1 and 90 or jsonb_typeof(details)<>'object'
     or details - array['make','model','year','vehicle_reference'] <> '{}'::jsonb then
    raise exception 'Enter a valid AUTOS quotation and customer-safe vehicle details.' using errcode='22023';
  end if;
  if (p_quote_type='vehicle_purchase' and (p_vehicle_price<=0 or p_service_fee<0
      or nullif(btrim(details->>'make'),'') is null or nullif(btrim(details->>'model'),'') is null))
     or (p_quote_type='shipping_only' and (p_vehicle_price<>0 or p_service_fee<=0)) then
    raise exception 'Vehicle purchases require a priced vehicle and details; shipping-only quotations require zero vehicle price and a positive AUTOS fee.' using errcode='22023';
  end if;
  if nullif(btrim(details->>'vehicle_reference'),'') is not null then
    select * into vehicle_row from public.autos_vehicles v where v.reference=btrim(details->>'vehicle_reference')
      and v.status='published' and v.verification_status='verified';
    if not found or lower(btrim(vehicle_row.make))<>lower(btrim(details->>'make'))
      or lower(btrim(vehicle_row.model))<>lower(btrim(details->>'model'))
      or coalesce(vehicle_row.year::text,'')<>coalesce(nullif(btrim(details->>'year'),''),'') then
      raise exception 'The selected vehicle reference is unavailable or its verified catalogue details do not match.' using errcode='23514';
    end if;
    details:=details||jsonb_build_object('make',vehicle_row.make,'model',vehicle_row.model,'year',vehicle_row.year,'vehicle_reference',vehicle_row.reference);
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_enquiry_id::text||':autos_commercial',0));
  -- Do not issue competing commercial terms while a prior quote has a
  -- live obligation. A paid/pending request is never silently reassigned.
  if exists(select 1 from public.autos_payment_requests p
    where p.enquiry_id=p_enquiry_id
      and not private.autos_obligation_resolved(p.id)
      and p.payment_type in ('vehicle_purchase','service_fee')) then
    raise exception 'Existing vehicle/service payment obligations must be resolved through Finance before a replacement quotation is issued.' using errcode='23514';
  end if;
  select coalesce(max(version),0)+1 into next_version from public.autos_customer_quotes where enquiry_id=p_enquiry_id;
  update public.autos_customer_quotes set status='superseded' where enquiry_id=p_enquiry_id and status='sent';
  insert into public.autos_customer_quotes(client_id,enquiry_id,quote_reference,version,currency,vehicle_purchase_price,
    lordbless_service_fee,status,created_by,sent_at,quote_type,vehicle_details,valid_until)
  values(p_client_id,p_enquiry_id,'LBC-AQ-'||to_char(now(),'YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,8)),
    next_version,p_currency,p_vehicle_price,p_service_fee,'sent',auth.uid(),now(),p_quote_type,details,current_date+p_valid_days)
  returning id into new_id;
  return new_id;
end $$;
revoke all on function public.create_autos_customer_quote_v2(uuid,uuid,text,text,numeric,numeric,jsonb,integer) from public,anon;
grant execute on function public.create_autos_customer_quote_v2(uuid,uuid,text,text,numeric,numeric,jsonb,integer) to authenticated;

create or replace function private.guard_autos_commercial_version()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status<>'draft' and (
    new.client_id is distinct from old.client_id or new.enquiry_id is distinct from old.enquiry_id
    or new.quote_reference is distinct from old.quote_reference or new.version is distinct from old.version
    or new.currency is distinct from old.currency or new.vehicle_purchase_price is distinct from old.vehicle_purchase_price
    or new.lordbless_service_fee is distinct from old.lordbless_service_fee or new.quote_type is distinct from old.quote_type
    or new.vehicle_details is distinct from old.vehicle_details or new.valid_until is distinct from old.valid_until
    or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at
    or (old.accepted_at is not null and (new.accepted_at is distinct from old.accepted_at or new.accepted_by is distinct from old.accepted_by))
  ) then raise exception 'A sent AUTOS quotation is immutable; issue a new version.' using errcode='42501'; end if;
  return new;
end $$;
revoke all on function private.guard_autos_commercial_version() from public,anon,authenticated;

create or replace function public.accept_autos_quote(p_quote_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid; q public.autos_customer_quotes%rowtype;
begin
  select ca.client_id into cid from public.client_accounts ca where ca.auth_user_id=auth.uid() and ca.access_status='active';
  if cid is null then raise exception 'Active client account required.' using errcode='42501'; end if;
  select * into q from public.autos_customer_quotes where id=p_quote_id and client_id=cid;
  if not found then raise exception 'This quotation is unavailable.' using errcode='42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(q.enquiry_id::text||':autos_commercial',0));
  select * into q from public.autos_customer_quotes where id=p_quote_id and client_id=cid for update;
  if not found or not private.is_autos_enquiry_for_client(q.enquiry_id,cid) or q.status<>'sent'
    or (q.valid_until is not null and q.valid_until<current_date) then
    raise exception 'This quotation has expired or is unavailable for acceptance.' using errcode='42501';
  end if;
  if exists(select 1 from public.autos_payment_requests p
    where p.enquiry_id=q.enquiry_id
      and not private.autos_obligation_resolved(p.id)
      and p.payment_type in ('vehicle_purchase','service_fee') and p.quote_id is distinct from q.id) then
    raise exception 'Resolve prior quotation payment obligations through Finance before accepting a new quotation.' using errcode='23514';
  end if;
  update public.autos_customer_quotes set status='accepted',accepted_by=auth.uid(),accepted_at=now() where id=q.id;
  update public.autos_customer_quotes set status='superseded' where enquiry_id=q.enquiry_id and id<>q.id and status in ('sent','accepted');
  return q.id;
end $$;
revoke all on function public.accept_autos_quote(uuid) from public,anon;
grant execute on function public.accept_autos_quote(uuid) to authenticated;

-- Keep the existing RPC signature for compatibility but make customer-safe
-- details and validity mandatory through the same authoritative creator.
create or replace function public.create_autos_customer_quote(
  p_client_id uuid,p_enquiry_id uuid,p_currency text,p_vehicle_price numeric,p_service_fee numeric
) returns uuid language plpgsql security definer set search_path = '' as $$
declare e jsonb; details jsonb;
begin
  select to_jsonb(x) into e from public.enquiries x where x.id=p_enquiry_id and x.client_id=p_client_id;
  details:=jsonb_build_object('make',coalesce(e->>'vehicle_make',e->>'make',''),'model',coalesce(e->>'vehicle_model',e->>'model',''),
    'year',coalesce(e->>'vehicle_year',e->>'year',''));
  return public.create_autos_customer_quote_v2(p_client_id,p_enquiry_id,p_currency,'vehicle_purchase',p_vehicle_price,p_service_fee,details,14);
end $$;
revoke all on function public.create_autos_customer_quote(uuid,uuid,text,numeric,numeric) from public,anon;
grant execute on function public.create_autos_customer_quote(uuid,uuid,text,numeric,numeric) to authenticated;

-- An agreement binds to an accepted quotation and an exact private Storage
-- object version (ETag plus row snapshot); acceptance records that snapshot.
create or replace function public.create_autos_customer_agreement(
  p_client_id uuid,p_enquiry_id uuid,p_document_id uuid,p_reference text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare new_id uuid; next_version integer; snap jsonb; doc_row jsonb; path_value text; etag_value text; accepted_quote uuid;
begin
  if auth.uid() is null or not private.can_manage_autos() or not private.is_autos_enquiry_for_client(p_enquiry_id,p_client_id)
     or nullif(btrim(p_reference),'') is null
     or not exists(select 1 from public.autos_customer_quotes q where q.enquiry_id=p_enquiry_id and q.client_id=p_client_id and q.status='accepted')
     or not exists(select 1 from public.client_documents d where d.id=p_document_id and d.client_id=p_client_id and d.status='approved'
       and private.is_autos_document(d.id) and (to_jsonb(d)->>'enquiry_id'=p_enquiry_id::text or exists(
         select 1 from public.document_requests r where r.id=(to_jsonb(d)->>'document_request_id')::uuid and r.enquiry_id=p_enquiry_id and r.client_id=p_client_id))) then
    raise exception 'Accept a current AUTOS quotation and select its approved customer agreement before publishing.' using errcode='42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_enquiry_id::text||':autos_commercial',0));
  select q.id into accepted_quote from public.autos_customer_quotes q where q.enquiry_id=p_enquiry_id and q.client_id=p_client_id
    and q.status='accepted' order by q.version desc limit 1 for update;
  if accepted_quote is null then raise exception 'The accepted quotation changed; reload and publish the agreement against the current version.' using errcode='40001'; end if;
  select to_jsonb(d) into doc_row from public.client_documents d where d.id=p_document_id and d.client_id=p_client_id and d.status='approved' for share;
  if not found then raise exception 'The approved customer document changed.' using errcode='23514'; end if;
  path_value:=doc_row->>'storage_path';
  select coalesce(o.metadata->>'eTag',o.metadata->>'etag') into etag_value from storage.objects o where o.bucket_id='lordbless-client-documents' and o.name=path_value for share;
  if nullif(etag_value,'') is null then raise exception 'The approved agreement has no versioned Storage ETag and cannot be safely published.' using errcode='23514'; end if;
  snap:=jsonb_build_object('document_id',p_document_id,'file_name',coalesce(doc_row->>'file_name',doc_row->>'document_name'),
    'document_name',doc_row->>'document_name','storage_path',path_value,'etag',etag_value,'byte_size',
    (select o.metadata->>'size' from storage.objects o where o.bucket_id='lordbless-client-documents' and o.name=path_value),'captured_at',now());
  select coalesce(max(version),0)+1 into next_version from public.autos_customer_agreements where enquiry_id=p_enquiry_id and agreement_reference=btrim(p_reference);
  update public.autos_customer_agreements set status='superseded'
    where enquiry_id=p_enquiry_id and quote_id=accepted_quote and status in ('sent','accepted');
  insert into public.autos_customer_agreements(client_id,enquiry_id,document_id,agreement_reference,version,status,created_by,sent_at,document_snapshot,quote_id)
  values(p_client_id,p_enquiry_id,p_document_id,btrim(p_reference),next_version,'sent',auth.uid(),now(),snap,accepted_quote) returning id into new_id;
  return new_id;
end $$;
revoke all on function public.create_autos_customer_agreement(uuid,uuid,uuid,text) from public,anon;
grant execute on function public.create_autos_customer_agreement(uuid,uuid,uuid,text) to authenticated;

create or replace function public.accept_autos_agreement(p_agreement_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid; a public.autos_customer_agreements%rowtype;
begin
  select ca.client_id into cid from public.client_accounts ca where ca.auth_user_id=auth.uid() and ca.access_status='active';
  if cid is null then raise exception 'Active client account required.' using errcode='42501'; end if;
  select * into a from public.autos_customer_agreements where id=p_agreement_id and client_id=cid;
  if not found then raise exception 'This agreement is unavailable.' using errcode='42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(a.enquiry_id::text||':autos_commercial',0));
  select * into a from public.autos_customer_agreements where id=p_agreement_id and client_id=cid for update;
  if not found or not private.is_autos_enquiry_for_client(a.enquiry_id,cid) or a.status<>'sent'
     or not exists(select 1 from public.autos_customer_quotes q where q.id=a.quote_id and q.enquiry_id=a.enquiry_id and q.client_id=cid and q.status='accepted')
     or not exists(select 1 from storage.objects o where o.bucket_id='lordbless-client-documents'
       and o.name=a.document_snapshot->>'storage_path'
       and coalesce(o.metadata->>'eTag',o.metadata->>'etag')=a.document_snapshot->>'etag') then
    raise exception 'This agreement or its accepted quotation version is unavailable or has changed.' using errcode='42501';
  end if;
  perform 1 from public.client_documents d where d.id=a.document_id and d.client_id=cid and d.status='approved'
    and to_jsonb(d)->>'storage_path'=a.document_snapshot->>'storage_path' for share;
  if not found then raise exception 'The approved agreement document has changed.' using errcode='23514'; end if;
  perform 1 from storage.objects o where o.bucket_id='lordbless-client-documents'
    and o.name=a.document_snapshot->>'storage_path' and coalesce(o.metadata->>'eTag',o.metadata->>'etag')=a.document_snapshot->>'etag' for share;
  if not found then raise exception 'The agreement file has changed.' using errcode='23514'; end if;
  update public.autos_customer_agreements set status='accepted',accepted_by=auth.uid(),accepted_at=now(),accepted_document_snapshot=document_snapshot where id=a.id;
  update public.autos_customer_agreements set status='superseded' where enquiry_id=a.enquiry_id and agreement_reference=a.agreement_reference and id<>a.id and status in ('sent','accepted');
  return a.id;
end $$;
revoke all on function public.accept_autos_agreement(uuid) from public,anon;
grant execute on function public.accept_autos_agreement(uuid) to authenticated;

create or replace function private.guard_autos_agreement_version()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status<>'draft' and (
    new.client_id is distinct from old.client_id or new.enquiry_id is distinct from old.enquiry_id
    or new.document_id is distinct from old.document_id or new.agreement_reference is distinct from old.agreement_reference
    or new.version is distinct from old.version or new.quote_id is distinct from old.quote_id
    or new.document_snapshot is distinct from old.document_snapshot or new.created_by is distinct from old.created_by
    or new.created_at is distinct from old.created_at or (old.accepted_at is not null
       and (new.accepted_document_snapshot is distinct from old.accepted_document_snapshot
         or new.accepted_at is distinct from old.accepted_at or new.accepted_by is distinct from old.accepted_by))
  ) then raise exception 'A sent or accepted AUTOS agreement is immutable; publish a revised version.' using errcode='42501'; end if;
  return new;
end $$;
revoke all on function private.guard_autos_agreement_version() from public,anon,authenticated;

-- Protect documents already issued for acceptance and every accepted version,
-- including historical accepted agreements without snapshots. The same document
-- cannot be silently replaced when an accepted agreement is superseded.
create or replace function private.guard_autos_accepted_agreement_object()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.bucket_id='lordbless-client-documents' and exists(
    select 1 from public.autos_customer_agreements a
    join public.client_documents d on d.id=a.document_id
    where (a.status in ('sent','accepted') or a.accepted_at is not null)
      and coalesce(a.document_snapshot->>'storage_path',to_jsonb(d)->>'storage_path')=old.name
  ) then
    if tg_op='DELETE' then
      raise exception 'An issued or previously accepted AUTOS agreement file cannot be deleted.' using errcode='42501';
    elsif new.name is distinct from old.name or new.bucket_id is distinct from old.bucket_id
      or new.metadata is distinct from old.metadata
      or (to_jsonb(new)->'version') is distinct from (to_jsonb(old)->'version') then
      raise exception 'An issued or previously accepted AUTOS agreement file cannot be replaced.' using errcode='42501';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
create trigger autos_accepted_agreement_object_guard before update or delete on storage.objects
for each row execute function private.guard_autos_accepted_agreement_object();
revoke all on function private.guard_autos_accepted_agreement_object() from public,anon,authenticated;

create or replace function private.guard_autos_accepted_agreement_document_link()
returns trigger language plpgsql security definer set search_path = '' as $$
declare field_name text;
begin
  if exists(select 1 from public.autos_customer_agreements a where a.document_id=old.id
       and (a.status in ('sent','accepted') or a.accepted_at is not null)) then
    if tg_op='DELETE' then
      raise exception 'This document belongs to an issued or accepted AUTOS agreement.' using errcode='42501';
    end if;
    foreach field_name in array array['id','client_id','enquiry_id','document_request_id','storage_path','file_name','document_name','document_type','status','mime_type','content_type','file_size','byte_size'] loop
      if (to_jsonb(new)->field_name) is distinct from (to_jsonb(old)->field_name) then
        raise exception 'An issued or previously accepted AUTOS agreement document cannot be altered; publish a new file.' using errcode='42501';
      end if;
    end loop;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
create trigger autos_accepted_agreement_document_link_guard before update or delete on public.client_documents
for each row execute function private.guard_autos_accepted_agreement_document_link();
revoke all on function private.guard_autos_accepted_agreement_document_link() from public,anon,authenticated;

-- Create a central Finance request atomically for each new AUTOS request.
create or replace function public.create_autos_payment_request(
  p_client_id uuid,p_enquiry_id uuid,p_reference text,p_type text,p_currency text,p_amount numeric,
  p_description text,p_instructions text,p_quote_id uuid default null,p_logistics_statement_id uuid default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare new_id uuid; expected_amount numeric; expected_currency text; central_id uuid; quote_type_value text; enq_ref text; vehicle_ref text; journey_value uuid; key_value uuid;
begin
  if auth.uid() is null or not private.can_manage_autos() or not private.is_autos_enquiry_for_client(p_enquiry_id,p_client_id)
     or p_currency not in ('EUR','USD','GHS') or p_amount is null or p_amount<=0 or p_amount::text in ('NaN','Infinity','-Infinity') or p_amount<>round(p_amount,2) or nullif(btrim(p_reference),'') is null
     or length(p_reference)>100 or length(coalesce(p_description,'')) not between 1 and 500 then
    raise exception 'AUTOS permission and valid transaction payment details are required.' using errcode='42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_enquiry_id::text||':autos_commercial',0));
  if not exists(select 1 from public.autos_customer_agreements a where a.client_id=p_client_id and a.enquiry_id=p_enquiry_id
      and a.status='accepted' and a.quote_id=coalesce(p_quote_id,(select q.id from public.autos_customer_quotes q where q.enquiry_id=p_enquiry_id and q.client_id=p_client_id and q.status='accepted' order by q.version desc limit 1))
      and exists(select 1 from public.autos_customer_quotes q where q.id=a.quote_id and q.client_id=p_client_id and q.enquiry_id=p_enquiry_id and q.status='accepted')) then
    raise exception 'A customer-accepted agreement is required before requesting payment.' using errcode='23514';
  end if;
  if p_type in ('vehicle_purchase','service_fee') then
    select case when p_type='vehicle_purchase' then vehicle_purchase_price else lordbless_service_fee end,currency,quote_type
      into expected_amount,expected_currency,quote_type_value from public.autos_customer_quotes
      where id=p_quote_id and client_id=p_client_id and enquiry_id=p_enquiry_id and status='accepted';
    if not found or expected_amount is distinct from p_amount or expected_currency is distinct from p_currency or p_logistics_statement_id is not null
       or (quote_type_value='shipping_only' and p_type='vehicle_purchase') then
      raise exception 'Vehicle and service fee requests must match an active accepted quotation exactly.' using errcode='23514';
    end if;
  elsif p_type='logistics' then
    select total_amount,currency into expected_amount,expected_currency from public.autos_logistics_statements
      where id=p_logistics_statement_id and client_id=p_client_id and enquiry_id=p_enquiry_id and status='issued';
    if not found or expected_amount is distinct from p_amount or expected_currency is distinct from p_currency or p_quote_id is not null then
      raise exception 'Logistics requests must match a separately issued statement exactly.' using errcode='23514';
    end if;
  else raise exception 'Unsupported AUTOS payment type.' using errcode='22023'; end if;
  if exists(select 1 from public.autos_payment_requests p where p.enquiry_id=p_enquiry_id and p.status<>'cancelled'
       and ((p_type in ('vehicle_purchase','service_fee') and p.quote_id=p_quote_id and p.payment_type=p_type)
         or (p_type='logistics' and p.logistics_statement_id=p_logistics_statement_id))) then
    raise exception 'A payment request already exists for this commercial obligation; use the existing request for instalments.' using errcode='23505';
  end if;
  if exists(select 1 from public.autos_payment_requests where reference=btrim(p_reference)) then
    raise exception 'This AUTOS payment reference is already in use.' using errcode='23505';
  end if;
  insert into public.autos_payment_requests(client_id,enquiry_id,quote_id,logistics_statement_id,reference,payment_type,currency,amount,description,payment_instructions,created_by)
  values(p_client_id,p_enquiry_id,p_quote_id,p_logistics_statement_id,btrim(p_reference),p_type,p_currency,p_amount,
    'AUTOS '||replace(p_type,'_',' ')||' payment',coalesce(p_instructions,''),auth.uid()) returning id into new_id;
  select coalesce(nullif(to_jsonb(e)->>'reference',''),to_jsonb(e)->>'enquiry_reference','') into enq_ref from public.enquiries e where e.id=p_enquiry_id;
  select v.reference into vehicle_ref from public.autos_vehicles v where v.reference=(select q.vehicle_details->>'vehicle_reference' from public.autos_customer_quotes q where q.id=p_quote_id);
  select j.id into journey_value from public.client_journeys j where j.enquiry_id=p_enquiry_id and j.client_id=p_client_id and private.is_autos_journey(j.id) order by j.created_at desc limit 1;
  key_value:=new_id;
  insert into public.client_service_payment_requests(client_id,journey_id,request_key,reference,request_type,purpose,title,description,service,
    transaction_title,destination,transaction_id,subtotal,discount,tax,amount,currency,payment_instructions,admin_note,created_by,division_code,payment_purpose,
    autos_payment_request_id,autos_payment_type,autos_enquiry_reference,autos_vehicle_reference)
  values(p_client_id,journey_value,key_value,'LBC-PAY-'||to_char(now(),'YY')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)),
    'AUTOS '||replace(p_type,'_',' '),p_type,'AUTOS '||replace(p_type,'_',' ')||' payment · '||btrim(p_reference),
    'AUTOS '||replace(p_type,'_',' ')||' payment linked to enquiry '||enq_ref,'LORDBLESS AUTOS','AUTOS '||replace(p_type,'_',' ')||' payment',
     '',enq_ref,p_amount,0,0,p_amount,p_currency,
    coalesce(p_instructions,''),'AUTOS transaction; customer service revenue and third-party funds are classified separately.',auth.uid(),'AUT',
    case when p_type='vehicle_purchase' then 'full_payment' else 'additional_service' end,new_id,p_type,enq_ref,vehicle_ref)
  returning id into central_id;
  update public.autos_payment_requests set finance_request_id=central_id,finance_reference=(select reference from public.client_service_payment_requests where id=central_id) where id=new_id;
  insert into public.client_service_payment_history(request_id,actor_id,event,new_status,details)
  values(central_id,auth.uid(),'request_created','requested',jsonb_build_object('autos_payment_request_id',new_id,'payment_type',p_type,'enquiry_reference',enq_ref));
  return new_id;
end $$;
revoke all on function public.create_autos_payment_request(uuid,uuid,text,text,text,numeric,text,text,uuid,uuid) from public,anon;
grant execute on function public.create_autos_payment_request(uuid,uuid,text,text,text,numeric,text,text,uuid,uuid) to authenticated;

-- Central request linkage and amounts are immutable for AUTOS only.
-- Finance can still verify or cancel an unpaid linked request; the existing
-- central API remains responsible for authorization and reporting.
create or replace function private.guard_autos_finance_request_terms()
returns trigger language plpgsql security definer set search_path='' as $$
declare p public.autos_payment_requests%rowtype;
begin
  if tg_op='UPDATE' then
    if old.autos_payment_request_id is null and new.autos_payment_request_id is null then return new; end if;
    if new.autos_payment_request_id is distinct from old.autos_payment_request_id
       or new.autos_payment_type is distinct from old.autos_payment_type
       or new.autos_enquiry_reference is distinct from old.autos_enquiry_reference
       or new.autos_vehicle_reference is distinct from old.autos_vehicle_reference
       or new.client_id is distinct from old.client_id or new.currency is distinct from old.currency
       or new.amount is distinct from old.amount or new.subtotal is distinct from old.subtotal
       or new.discount is distinct from old.discount or new.tax is distinct from old.tax
       or new.division_code is distinct from old.division_code or new.request_key is distinct from old.request_key
       or new.reference is distinct from old.reference or new.payment_purpose is distinct from old.payment_purpose
       or new.purpose is distinct from old.purpose or new.transaction_id is distinct from old.transaction_id
       or new.service is distinct from old.service then
      raise exception 'The linked AUTOS financial obligation is immutable.' using errcode='42501';
    end if;
    if new.status='cancelled' and old.status is distinct from new.status and exists(
      select 1 from public.client_service_payment_submissions x where x.request_id=old.id and
        (x.status='submitted' or (x.status='verified' and (x.amount_received is null or x.amount_received>
          coalesce((select sum(a.amount) from public.finance_adjustments a where a.transaction_class='refund'
            and a.related_source_type='service_payment' and a.related_source_id=x.id::text),0))))
    ) then raise exception 'Resolve pending or received AUTOS payments before cancelling the obligation.' using errcode='23514'; end if;
    return new;
  end if;
  if new.autos_payment_request_id is null then return new; end if;
  select * into p from public.autos_payment_requests where id=new.autos_payment_request_id;
  if not found or p.client_id is distinct from new.client_id or p.amount is distinct from new.amount
     or p.currency is distinct from new.currency or p.payment_type is distinct from new.autos_payment_type
     or new.division_code is distinct from 'AUT' or new.request_key is distinct from p.id
     or new.subtotal is distinct from p.amount or new.discount<>0 or new.tax<>0 then
    raise exception 'Invalid AUTOS/Finance request linkage.' using errcode='23514';
  end if;
  return new;
end $$;
create trigger autos_finance_request_terms_guard before insert or update on public.client_service_payment_requests
for each row execute function private.guard_autos_finance_request_terms();
revoke all on function private.guard_autos_finance_request_terms() from public,anon,authenticated;

-- Preserve the existing AUTOS payment guard and add only the linked central
-- identity boundary. Verify both sides on first link.
create or replace function private.guard_autos_finance_link()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.finance_request_id is not null and (new.finance_request_id is distinct from old.finance_request_id
      or new.finance_reference is distinct from old.finance_reference) then
    raise exception 'The authoritative AUTOS Finance link cannot be replaced.' using errcode='42501';
  end if;
  if new.finance_request_id is distinct from old.finance_request_id and not exists(
    select 1 from public.client_service_payment_requests r where r.id=new.finance_request_id
      and r.autos_payment_request_id=new.id and r.client_id=new.client_id and r.amount=new.amount
      and r.currency=new.currency and r.autos_payment_type=new.payment_type and r.reference=new.finance_reference
  ) then raise exception 'The linked Finance request does not match the AUTOS obligation.' using errcode='23514'; end if;
  return new;
end $$;
create trigger autos_finance_link_guard before update of finance_request_id,finance_reference on public.autos_payment_requests
for each row execute function private.guard_autos_finance_link();
revoke all on function private.guard_autos_finance_link() from public,anon,authenticated;

-- AUTOS clients submit their instalment into the existing central queue.
alter table public.autos_payment_requests drop constraint if exists autos_payment_requests_status_check;
alter table public.autos_payment_requests add constraint autos_payment_requests_status_check
  check(status in ('requested','submitted','partially_paid','verified','rejected','cancelled'));
alter table public.autos_payment_requests add column if not exists client_payment_rejection text not null default '';
grant select (client_payment_rejection) on public.autos_payment_requests to authenticated;
alter table public.autos_customer_receipts add column if not exists finance_receipt_id uuid references public.client_service_payment_receipts(id) on delete restrict;
alter table public.autos_customer_receipts drop constraint if exists autos_customer_receipts_payment_request_id_key;
create unique index if not exists autos_customer_receipts_finance_receipt_uidx on public.autos_customer_receipts(finance_receipt_id) where finance_receipt_id is not null;

create or replace function public.submit_autos_payment_installment(
 p_payment_id uuid,p_submission_key uuid,p_amount numeric,p_payment_method text,p_reference text,p_payment_date date
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare cid uuid; p public.autos_payment_requests%rowtype; r public.client_service_payment_requests%rowtype; saved public.client_service_payment_submissions%rowtype;
begin
  select ca.client_id into cid from public.client_accounts ca where ca.auth_user_id=auth.uid() and ca.access_status='active';
  if cid is null or p_submission_key is null or p_amount is null or p_amount<=0 or p_amount::text in ('NaN','Infinity','-Infinity') or p_amount<>round(p_amount,2)
     or p_payment_method is null or p_payment_method not in ('Bank Transfer','Mobile Money','Card','Cash','Other')
     or nullif(btrim(p_reference),'') is null or length(p_reference)>200 or p_payment_date is null or p_payment_date>current_date then
    raise exception 'Enter a valid AUTOS payment amount, method, reference and date.' using errcode='22023';
  end if;
  select * into p from public.autos_payment_requests where id=p_payment_id and client_id=cid;
  if not found or not private.is_autos_enquiry_for_client(p.enquiry_id,cid) or p.finance_request_id is null then
    raise exception 'This AUTOS payment request is unavailable.' using errcode='42501';
  end if;
  -- Finance locks the central request first. Use the same order to avoid a
  -- lock inversion with the receipt/submission mirror.
  select * into r from public.client_service_payment_requests where id=p.finance_request_id
    and autos_payment_request_id=p.id and client_id=cid for update;
  if not found then raise exception 'Missing linked Finance obligation.' using errcode='23514'; end if;
  select * into saved from public.client_service_payment_submissions where client_id=cid and submission_key=p_submission_key;
  if found then
    if saved.request_id is distinct from r.id or saved.amount_submitted is distinct from p_amount
       or saved.payment_method is distinct from p_payment_method or saved.transaction_reference is distinct from btrim(p_reference)
       or saved.payment_date is distinct from p_payment_date then
      raise exception 'This submission key already belongs to a different transfer.' using errcode='23505';
    end if;
    return to_jsonb(saved);
  end if;
  if r.status in ('paid','cancelled') or p.status='cancelled' then
    raise exception 'This payment request is settled or cancelled.' using errcode='42501';
  end if;
  -- The ordinary client self-report RPC remains inaccessible directly to
  -- authenticated users. Only this verified AUTOS linkage invokes it.
  return public.submit_client_service_payment(r.id,p_submission_key,p_amount,p_payment_method,btrim(p_reference),p_payment_date);
end $$;
revoke all on function public.submit_autos_payment_installment(uuid,uuid,numeric,text,text,date) from public,anon;
grant execute on function public.submit_autos_payment_installment(uuid,uuid,numeric,text,text,date) to authenticated;

-- Finance is authoritative. Map central submissions into the AUTOS summary
-- in one update including required verification attribution. Never manufacture
-- a verifier or a verification timestamp from the request creator.
create or replace function private.refresh_autos_payment_summary(p_central_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare r public.client_service_payment_requests%rowtype; p public.autos_payment_requests%rowtype;
  v public.client_service_payment_submissions%rowtype; last_item public.client_service_payment_submissions%rowtype;
  total_received numeric; mapped_status text; saved_setting text; legacy_reconciliation boolean;
begin
  select * into r from public.client_service_payment_requests where id=p_central_id and autos_payment_request_id is not null;
  if not found then return; end if;
  select * into p from public.autos_payment_requests where id=r.autos_payment_request_id for update;
  if not found or p.finance_request_id is distinct from r.id or p.client_id is distinct from r.client_id then
    raise exception 'Invalid AUTOS payment synchronization link.' using errcode='23514';
  end if;
  select coalesce(sum(x.amount_received),0) into total_received
    from public.client_service_payment_submissions x where x.request_id=r.id and x.status='verified';
  if total_received>p.amount then raise exception 'AUTOS verified receipts exceed the linked obligation.' using errcode='23514'; end if;
  select * into v from public.client_service_payment_submissions x where x.request_id=r.id and x.status='verified'
    order by x.verified_at desc nulls last,x.id desc limit 1;
  select * into last_item from public.client_service_payment_submissions x where x.request_id=r.id
    order by x.submitted_at desc,x.id desc limit 1;
  mapped_status:=case when r.status='cancelled' then 'cancelled'
    when total_received>=p.amount then 'verified'
    when exists(select 1 from public.client_service_payment_submissions x where x.request_id=r.id and x.status='submitted') then 'submitted'
    when total_received>0 then 'partially_paid'
    when last_item.status='rejected' then 'rejected' else 'requested' end;
  if mapped_status='verified' and (v.verified_by is null or v.verified_at is null
      or not exists(select 1 from public.staff_profiles sp where sp.user_id=v.verified_by)) then
    raise exception 'The verified AUTOS payment lacks a valid Finance verifier or timestamp.' using errcode='23514';
  end if;
  legacy_reconciliation:=p.status='verified' and p.verified_by is not null and p.verified_at is not null and exists(
    select 1 from public.client_service_payment_history h where h.request_id=r.id and h.event='request_created'
      and h.details->>'reconciliation'='true' and h.details->>'autos_payment_request_id'=p.id::text);
  saved_setting:=current_setting('app.autos_payment_update',true);
  perform pg_catalog.set_config('app.autos_payment_update',mapped_status,true);
  update public.autos_payment_requests set status=mapped_status,
    client_payment_reference=coalesce(last_item.transaction_reference,client_payment_reference),
    client_payment_date=coalesce(last_item.payment_date,client_payment_date),
    submitted_at=coalesce(last_item.submitted_at,submitted_at),
    client_payment_rejection=case when last_item.status='rejected' then left(coalesce(last_item.rejection_reason,''),1000) else '' end,
    verified_by=case when mapped_status='verified' and legacy_reconciliation then p.verified_by when mapped_status='verified' then v.verified_by else null end,
    verified_by_name=case when mapped_status='verified' and legacy_reconciliation then p.verified_by_name when mapped_status='verified' then v.verified_by_name else null end,
    verified_at=case when mapped_status='verified' and legacy_reconciliation then p.verified_at when mapped_status='verified' then v.verified_at else null end
    where id=p.id;
  perform pg_catalog.set_config('app.autos_payment_update',coalesce(saved_setting,''),true);
end $$;
revoke all on function private.refresh_autos_payment_summary(uuid) from public,anon,authenticated;

create or replace function private.sync_autos_central_submission_status()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op='DELETE' then
    perform private.refresh_autos_payment_summary(old.request_id);
    return old;
  end if;
  perform private.refresh_autos_payment_summary(new.request_id);
  return new;
end $$;
create trigger autos_sync_central_submission_status after insert or update or delete on public.client_service_payment_submissions
for each row execute function private.sync_autos_central_submission_status();
revoke all on function private.sync_autos_central_submission_status() from public,anon,authenticated;

create or replace function private.sync_autos_central_request_status()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.autos_payment_request_id is not null then perform private.refresh_autos_payment_summary(new.id); end if;
  return new;
end $$;
create trigger autos_sync_central_request_status after update of status on public.client_service_payment_requests
for each row when (new.autos_payment_request_id is not null and old.status is distinct from new.status)
execute function private.sync_autos_central_request_status();
revoke all on function private.sync_autos_central_request_status() from public,anon,authenticated;

create or replace function public.reconcile_autos_pending_payment_request(p_payment_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.autos_payment_requests%rowtype; central_id uuid; central_ref text; enq_ref text; journey_value uuid; existing_id uuid;
begin
  if auth.uid() is null or not private.can_manage_autos() then raise exception 'AUTOS management permission is required.' using errcode='42501'; end if;
  select * into p from public.autos_payment_requests where id=p_payment_id for update;
  if not found or p.status not in ('requested','submitted','partially_paid') then raise exception 'Only an unsettled legacy AUTOS payment request can be linked.' using errcode='22023'; end if;
  if p.finance_request_id is not null then return jsonb_build_object('finance_request_id',p.finance_request_id,'finance_reference',p.finance_reference,'already_linked',true); end if;
  select r.id,r.reference into existing_id,central_ref from public.client_service_payment_requests r where r.autos_payment_request_id=p.id;
  if existing_id is not null then
    update public.autos_payment_requests set finance_request_id=existing_id,finance_reference=central_ref where id=p.id;
    return jsonb_build_object('finance_request_id',existing_id,'finance_reference',central_ref,'already_linked',true);
  end if;
  if exists(select 1 from public.client_service_payment_requests r where r.client_id=p.client_id and r.currency=p.currency
    and (r.amount=p.amount or lower(btrim(r.reference))=lower(btrim(p.reference))
      or lower(btrim(coalesce(r.transaction_id,'')))=lower(btrim(coalesce(p.reference,''))))) then
    raise exception 'A similar existing Finance request may already represent this payment. Review it before linking to avoid duplication.' using errcode='23505';
  end if;
  select coalesce(nullif(to_jsonb(e)->>'reference',''),to_jsonb(e)->>'enquiry_reference','') into enq_ref from public.enquiries e where e.id=p.enquiry_id;
  select j.id into journey_value from public.client_journeys j where j.enquiry_id=p.enquiry_id and j.client_id=p.client_id and private.is_autos_journey(j.id) order by j.created_at desc limit 1;
  insert into public.client_service_payment_requests(client_id,journey_id,request_key,reference,request_type,purpose,title,description,service,
    transaction_title,transaction_id,subtotal,discount,tax,amount,currency,payment_instructions,admin_note,created_by,division_code,payment_purpose,
    autos_payment_request_id,autos_payment_type,autos_enquiry_reference)
  values(p.client_id,journey_value,p.id,'LBC-PAY-'||to_char(now(),'YY')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)),
    'AUTOS '||replace(p.payment_type,'_',' '),p.payment_type,'AUTOS '||replace(p.payment_type,'_',' ')||' payment · '||p.reference,
    'AUTOS '||replace(p.payment_type,'_',' ')||' payment linked to enquiry '||enq_ref,'LORDBLESS AUTOS','AUTOS '||replace(p.payment_type,'_',' ')||' payment',enq_ref,
    p.amount,0,0,p.amount,p.currency,p.payment_instructions,
    'Linked from a pre-integration AUTOS request. Legacy state: '||p.status||case when nullif(p.client_payment_reference,'') is null then '' else '; client transfer reference: '||p.client_payment_reference end,
     auth.uid(),'AUT',case when p.payment_type='vehicle_purchase' then 'full_payment' else 'additional_service' end,
     p.id,p.payment_type,enq_ref) returning id,reference into central_id,central_ref;
  insert into public.client_service_payment_history(request_id,actor_id,event,new_status,details)
  values(central_id,auth.uid(),'request_created','requested',jsonb_build_object('autos_payment_request_id',p.id,'legacy_reconciliation',true,'legacy_status',p.status));
  update public.autos_payment_requests set finance_request_id=central_id,finance_reference=central_ref where id=p.id;
  return jsonb_build_object('finance_request_id',central_id,'finance_reference',central_ref,'already_linked',false,'finance_review_required',true);
end $$;
revoke all on function public.reconcile_autos_pending_payment_request(uuid) from public,anon;
grant execute on function public.reconcile_autos_pending_payment_request(uuid) to authenticated;

-- Old full-request submit entrypoint remains compatible but records through Finance.
create or replace function public.submit_autos_payment_reference(p_payment_id uuid,p_reference text,p_payment_date date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid; p public.autos_payment_requests%rowtype; received numeric;
begin
  select ca.client_id into cid from public.client_accounts ca where ca.auth_user_id=auth.uid() and ca.access_status='active';
  select * into p from public.autos_payment_requests where id=p_payment_id and client_id=cid;
  if not found or p.finance_request_id is null then raise exception 'AUTOS payment request is unavailable.' using errcode='42501'; end if;
  select p.amount-coalesce(sum(s.amount_received),0) into received from public.client_service_payment_submissions s where s.request_id=p.finance_request_id and s.status='verified';
  perform public.submit_autos_payment_installment(p_payment_id,gen_random_uuid(),received,'Bank Transfer',p_reference,p_payment_date);
  return p_payment_id;
end $$;
revoke all on function public.submit_autos_payment_reference(uuid,text,date) from public,anon;
grant execute on function public.submit_autos_payment_reference(uuid,text,date) to authenticated;

-- Finance is the sole verification authority. The old AUTOS-only verifier is
-- deliberately retired; central Finance owns allocation, receipt and ledger.
create or replace function public.verify_autos_payment(p_payment_id uuid,p_receipt_number text)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.has_finance_permission('finance.verify') then
    raise exception 'Finance verification permission is required.' using errcode='42501';
  end if;
  raise exception 'Verify this AUTOS payment in Finance using its linked central payment request. The central workflow issues the official receipt.' using errcode='22023';
end $$;
revoke all on function public.verify_autos_payment(uuid,text) from public,anon;
grant execute on function public.verify_autos_payment(uuid,text) to authenticated;

-- Historical AUTOS verification is reconciled explicitly, one row at a time.
-- A likely existing Finance transaction causes a hard stop for human review.
create or replace function public.reconcile_autos_verified_payment(p_payment_id uuid,p_financial_account_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.autos_payment_requests%rowtype; central_id uuid; central_ref text; enq_ref text; key_value uuid; result jsonb;
begin
  if auth.uid() is null or not private.has_finance_permission('finance.verify') then raise exception 'Finance verification permission is required.' using errcode='42501'; end if;
  select * into p from public.autos_payment_requests where id=p_payment_id for update;
  if not found or p.status<>'verified' then raise exception 'Only an existing AUTOS verified payment can be reconciled.' using errcode='22023'; end if;
  if p.finance_request_id is not null then return jsonb_build_object('finance_request_id',p.finance_request_id,'already_linked',true); end if;
  if not private.is_autos_enquiry_for_client(p.enquiry_id,p.client_id)
     or not exists(select 1 from public.autos_customer_receipts rc where rc.payment_request_id=p.id and rc.amount_paid=p.amount and rc.currency=p.currency and rc.finance_receipt_id is null) then
    raise exception 'Historical verification and its original receipt must be reviewed before reconciliation.' using errcode='23514';
  end if;
  if exists(select 1 from public.client_service_payment_requests r where r.client_id=p.client_id and r.currency=p.currency
      and (r.amount=p.amount or lower(btrim(r.reference))=lower(btrim(p.reference))))
     or exists(select 1 from public.finance_account_transactions t where t.client_id=p.client_id and t.currency=p.currency and not t.is_voided
       and (lower(btrim(t.reference))=lower(btrim(coalesce(nullif(btrim(p.client_payment_reference),''),p.reference))) or t.amount=p.amount)) then
    raise exception 'A matching Finance transaction already exists. Review and link it manually; no duplicate was created.' using errcode='23505';
  end if;
  select coalesce(nullif(to_jsonb(e)->>'reference',''),to_jsonb(e)->>'enquiry_reference','') into enq_ref from public.enquiries e where e.id=p.enquiry_id;
  key_value:=p.id;
  insert into public.client_service_payment_requests(client_id,journey_id,request_key,reference,request_type,purpose,title,description,service,
    transaction_title,transaction_id,subtotal,discount,tax,amount,currency,payment_instructions,admin_note,created_by,division_code,payment_purpose,
    autos_payment_request_id,autos_payment_type,autos_enquiry_reference)
  values(p.client_id,(select j.id from public.client_journeys j where j.enquiry_id=p.enquiry_id and j.client_id=p.client_id and private.is_autos_journey(j.id) order by j.created_at desc limit 1),key_value,
    'LBC-PAY-'||to_char(now(),'YY')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)),'AUTOS '||replace(p.payment_type,'_',' '),p.payment_type,
    p.description,p.description,'LORDBLESS AUTOS',p.description,enq_ref,p.amount,0,0,p.amount,p.currency,p.payment_instructions,
     'One-time reconciliation of a pre-integration AUTOS payment.',auth.uid(),'AUT',
     case when p.payment_type='vehicle_purchase' then 'full_payment' else 'additional_service' end,
     p.id,p.payment_type,enq_ref) returning id,reference into central_id,central_ref;
  update public.autos_payment_requests set finance_request_id=central_id,finance_reference=central_ref where id=p.id;
  insert into public.client_service_payment_history(request_id,actor_id,event,new_status,details)
  values(central_id,auth.uid(),'request_created','requested',jsonb_build_object('autos_payment_request_id',p.id,'reconciliation',true));
  result:=public.verify_client_service_payment_request_to_account(central_id,p.id,p.amount,'Other',
    coalesce(nullif(btrim(p.client_payment_reference),''),p.reference),coalesce(p.client_payment_date,p.verified_at::date),
    'Reconciled pre-integration AUTOS payment; source record and existing customer receipt retained.',p_financial_account_id);
  return jsonb_build_object('finance_request_id',central_id,'finance_reference',central_ref,'already_linked',false)||result;
end $$;
revoke all on function public.reconcile_autos_verified_payment(uuid,uuid) from public,anon;
grant execute on function public.reconcile_autos_verified_payment(uuid,uuid) to authenticated;

-- Central receipts remain authoritative. AUTOS mirrors only the exact
-- central receipt ID. Legacy receipt linking is allowed only for a controlled
-- reconciliation of the historical full receipt.
create or replace function private.mirror_autos_finance_receipt()
returns trigger language plpgsql security definer set search_path = '' as $$
declare local_id uuid; auto_id uuid; req public.autos_payment_requests%rowtype;
begin
  select r.autos_payment_request_id into auto_id from public.client_service_payment_requests r where r.id=new.request_id;
  if auto_id is null then return new; end if;
  select * into req from public.autos_payment_requests where id=auto_id for update;
  if not found or req.finance_request_id is distinct from new.request_id or req.client_id is distinct from new.client_id
     or req.currency is distinct from new.currency or not exists(select 1 from public.staff_profiles sp where sp.user_id=new.issued_by)
     or not exists(select 1 from public.client_service_payment_submissions x where x.id=new.payment_id
       and x.request_id=new.request_id and x.status='verified' and x.amount_received=new.amount_paid and x.currency=new.currency) then
    raise exception 'The official Finance receipt does not match its AUTOS payment.' using errcode='23514';
  end if;
  if exists(select 1 from public.autos_customer_receipts where finance_receipt_id=new.id) then return new; end if;
  if exists(select 1 from public.client_service_payment_history h where h.request_id=new.request_id and h.event='request_created'
      and h.details->>'reconciliation'='true' and h.details->>'autos_payment_request_id'=auto_id::text)
     and new.amount_paid=req.amount then
    select id into local_id from public.autos_customer_receipts where payment_request_id=auto_id
       and finance_receipt_id is null and amount_paid=new.amount_paid and currency=new.currency limit 1 for update;
  end if;
  if local_id is not null then
    update public.autos_customer_receipts set finance_receipt_id=new.id where id=local_id;
  else
    insert into public.autos_customer_receipts(payment_request_id,receipt_number,amount_paid,currency,issued_at,issued_by,finance_receipt_id)
    values(auto_id,new.receipt_number,new.amount_paid,new.currency,new.issued_at,new.issued_by,new.id);
  end if;
  return new;
end $$;
create trigger autos_mirror_finance_receipt after insert on public.client_service_payment_receipts
for each row execute function private.mirror_autos_finance_receipt();
revoke all on function private.mirror_autos_finance_receipt() from public,anon,authenticated;
grant select (finance_receipt_id) on public.autos_customer_receipts to authenticated;

-- Do not redefine private.sync_finance_source_transaction() or
-- private.finance_account_movement(). The established central ledger still
-- writes and upserts exactly one source movement. This BEFORE hook classifies
-- only a linked AUTOS service-payment primary movement, not other services.
create or replace function private.classify_autos_ledger_movement()
returns trigger language plpgsql security definer set search_path='' as $$
declare p_type text; p_client uuid; p_currency text;
begin
  if new.source_type is distinct from 'service_payment' or new.movement_role is distinct from 'primary'
     or new.flow is distinct from 'inflow' or new.source_id is null
     or new.source_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return new; end if;
  select r.autos_payment_type,r.client_id,r.currency into p_type,p_client,p_currency
    from public.client_service_payment_submissions x
    join public.client_service_payment_requests r on r.id=x.request_id
    join public.autos_payment_requests p on p.id=r.autos_payment_request_id and p.finance_request_id=r.id
    where x.id=new.source_id::uuid and r.division_code='AUT' and x.client_id=r.client_id;
  if not found then return new; end if;
  if new.client_id is distinct from p_client or new.currency is distinct from p_currency then
    raise exception 'AUTOS ledger movement does not match its linked payment.' using errcode='23514';
  end if;
  new.transaction_class:=case when p_type='service_fee' then 'operating_income' else 'third_party_receipt' end;
  new.category:='autos_'||p_type;
  new.division_code:='AUT';
  return new;
end $$;
create trigger autos_classify_linked_ledger_movement before insert or update on public.finance_account_transactions
for each row when (new.source_type='service_payment' and new.movement_role='primary' and new.flow='inflow')
execute function private.classify_autos_ledger_movement();
revoke all on function private.classify_autos_ledger_movement() from public,anon,authenticated;

-- Calculate fulfilment entitlement using verified, non-void central ledger
-- payments with an official receipt. Finance refund entries reduce entitlement;
-- the original verified payment and receipt remain historical facts, exactly
-- as in central Finance. Unallocated payments do not authorize fulfilment.
create or replace function private.autos_net_paid(p_id uuid)
returns numeric language sql stable security definer set search_path='' as $$
  select coalesce(sum(greatest(0,x.amount_received-coalesce((
    select sum(a.amount) from public.finance_adjustments a
    where a.transaction_class='refund' and a.related_source_type='service_payment' and a.related_source_id=x.id::text
  ),0))),0)
  from public.autos_payment_requests p
  join public.client_service_payment_requests r on r.id=p.finance_request_id and r.autos_payment_request_id=p.id and r.client_id=p.client_id
  join public.client_service_payment_submissions x on x.request_id=r.id and x.client_id=p.client_id and x.currency=p.currency
  where p.id=p_id and p.status<>'cancelled' and r.status<>'cancelled' and x.status='verified'
    and x.financial_account_id is not null
    and exists(select 1 from public.client_service_payment_receipts rc where rc.payment_id=x.id and rc.request_id=r.id
      and rc.client_id=p.client_id and rc.amount_paid=x.amount_received and rc.currency=p.currency)
    and exists(select 1 from public.finance_account_transactions t where t.source_type='service_payment'
      and t.source_id=x.id::text and t.movement_role='primary' and not t.is_voided and t.account_id=x.financial_account_id
      and t.amount=x.amount_received and t.currency=p.currency)
$$;
revoke all on function private.autos_net_paid(uuid) from public,anon,authenticated;

-- Keep the existing shared public.update_client_journey_progress() unchanged.
-- The AUTOS-only guard also covers other direct writes to the journey table.
-- Historical journeys are not rewritten; unchanged stages can still receive
-- ordinary notes/status updates. Commercial obligations must be linked before
-- any new fulfilment stage is entered.
create or replace function private.guard_autos_fulfilment()
returns trigger language plpgsql security definer set search_path='' as $$
declare q public.autos_customer_quotes%rowtype; is_auto boolean; identity_changed boolean:=false;
begin
  is_auto:=coalesce(private.is_autos_enquiry(new.enquiry_id),false)
    or lower(coalesce(new.journey_type,'')||' '||coalesce(new.service,'')||' '||coalesce(new.title,'')) like '%autos%'
    or lower(coalesce(new.journey_type,'')||' '||coalesce(new.service,'')||' '||coalesce(new.title,'')) like '%vehicle sourcing%';
  if tg_op='UPDATE' then
    is_auto:=is_auto or coalesce(private.is_autos_journey(old.id),false);
    identity_changed:=new.enquiry_id is distinct from old.enquiry_id or new.client_id is distinct from old.client_id;
    if not is_auto then return new; end if;
    if (old.enquiry_id is not null and new.enquiry_id is distinct from old.enquiry_id)
      or new.client_id is distinct from old.client_id then
      raise exception 'An existing AUTOS journey cannot be reassigned to another transaction or client.' using errcode='42501';
    end if;
    if new.stage is not distinct from old.stage and not identity_changed
      and (new.operational_status is not distinct from old.operational_status or new.operational_status<>'completed') then return new; end if;
  elsif not is_auto then return new; end if;
  if auth.uid() is not null and not private.can_manage_autos() then
    raise exception 'AUTOS management permission required for journey progression.' using errcode='42501';
  end if;
  if new.enquiry_id is null or not private.is_autos_enquiry_for_client(new.enquiry_id,new.client_id) then
    raise exception 'A valid linked AUTOS enquiry is required to progress this journey.' using errcode='23514';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.enquiry_id::text||':autos_commercial',0));
  if new.stage not in ('enquiry','enquiry_received','enquiry_reviewed','availability_confirmation','quotation_preparation',
      'quotation_sent','awaiting_customer_decision','order_confirmed','payment_processing','vehicle_sourcing','inspection_documentation',
      'shipping_preparation','in_transit','arrived_in_ghana','customs_clearing','delivery_arrangements','delivered','autos_completed') then
    raise exception 'Select an AUTOS journey stage.' using errcode='23514';
  end if;
  if new.operational_status='completed' and new.stage not in ('delivered','autos_completed') then
    raise exception 'An AUTOS transaction may only be completed at delivery.' using errcode='23514';
  end if;
  if new.stage in ('quotation_sent','awaiting_customer_decision') and not exists(
      select 1 from public.autos_customer_quotes v where v.enquiry_id=new.enquiry_id and v.client_id=new.client_id
        and (v.status='accepted' or (v.status='sent' and (v.valid_until is null or v.valid_until>=current_date)))) then
    raise exception 'Issue a current quotation before progressing to customer decision.' using errcode='23514';
  end if;
  if new.stage not in ('order_confirmed','payment_processing','vehicle_sourcing','inspection_documentation',
       'shipping_preparation','in_transit','arrived_in_ghana','customs_clearing','delivery_arrangements','delivered','autos_completed') then return new; end if;
  select * into q from public.autos_customer_quotes v where v.enquiry_id=new.enquiry_id and v.client_id=new.client_id
    and v.status='accepted' order by v.version desc limit 1;
  if q.id is null or not exists(select 1 from public.autos_customer_agreements a
    where a.enquiry_id=new.enquiry_id and a.client_id=new.client_id and a.status='accepted' and a.quote_id=q.id) then
    raise exception 'Accept the applicable quotation and its exact agreement version before progressing. Legacy unlinked agreements require a new confirmed version.' using errcode='23514';
  end if;
  if new.stage in ('order_confirmed','payment_processing') then return new; end if;
  if q.quote_type='shipping_only' and new.stage in ('vehicle_sourcing','inspection_documentation') then
    raise exception 'Shipping-only transactions skip vehicle sourcing and inspection.' using errcode='23514';
  end if;
  -- No invented deposits or fictitious zero-value payment requests.
  if q.vehicle_purchase_price>0 and not exists(select 1 from public.autos_payment_requests p
      where p.quote_id=q.id and p.enquiry_id=q.enquiry_id and p.client_id=q.client_id and p.payment_type='vehicle_purchase'
        and p.currency=q.currency and p.amount=q.vehicle_purchase_price and private.autos_net_paid(p.id)>=p.amount) then
    raise exception 'Fully verified vehicle payment is required for this accepted quotation.' using errcode='23514';
  end if;
  if q.lordbless_service_fee>0 and not exists(select 1 from public.autos_payment_requests p
      where p.quote_id=q.id and p.enquiry_id=q.enquiry_id and p.client_id=q.client_id and p.payment_type='service_fee'
        and p.currency=q.currency and p.amount=q.lordbless_service_fee and private.autos_net_paid(p.id)>=p.amount) then
    raise exception 'Fully verified service fee is required for this accepted quotation.' using errcode='23514';
  end if;
  -- All applicable issued statements must be paid; a transaction with no
  -- applicable logistics costs does not need a dummy payment.
  if new.stage in ('shipping_preparation','in_transit','arrived_in_ghana','customs_clearing','delivery_arrangements','delivered','autos_completed') and exists(
    select 1 from public.autos_logistics_statements l
    where l.enquiry_id=new.enquiry_id and l.client_id=new.client_id and l.status='issued' and l.total_amount>0
      and not exists(select 1 from public.autos_payment_requests p where p.logistics_statement_id=l.id
        and p.client_id=l.client_id and p.enquiry_id=l.enquiry_id and p.payment_type='logistics'
        and p.currency=l.currency and p.amount=l.total_amount and private.autos_net_paid(p.id)>=p.amount)
  ) then raise exception 'All applicable issued logistics costs must be fully verified before fulfilment.' using errcode='23514'; end if;
  if new.stage in ('delivered','autos_completed') then
    if tg_op='INSERT' then raise exception 'Record the delivery arrangements before delivery or completion.' using errcode='23514'; end if;
    if new.stage='delivered' and old.stage not in ('delivery_arrangements','delivered','autos_completed') then
      raise exception 'Record the delivery arrangements before marking the vehicle delivered.' using errcode='23514';
    end if;
    if new.stage='autos_completed' and old.stage not in ('delivered','autos_completed') then
      raise exception 'Record delivery before completing the transaction.' using errcode='23514';
    end if;
  end if;
  return new;
end $$;
create trigger autos_fulfilment_guard before insert or update of stage,operational_status,enquiry_id,client_id,journey_type,service,title
on public.client_journeys for each row execute function private.guard_autos_fulfilment();
revoke all on function private.guard_autos_fulfilment() from public,anon,authenticated;

-- Customer-visible snapshot adds operational status while continuing to omit
-- internal notes and staff identities.
create or replace function public.autos_customer_portal_snapshot()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare cid uuid; result jsonb;
begin
 select ca.client_id into cid from public.client_accounts ca where ca.auth_user_id=auth.uid() and ca.access_status='active';
 if auth.uid() is null or cid is null or not private.is_autos_client(cid) then raise exception 'Active AUTOS client portal access is required.' using errcode='42501'; end if;
 select jsonb_build_object('client',jsonb_build_object('id',c.id,'name',coalesce(to_jsonb(c)->>'full_name',to_jsonb(c)->>'name','Client'),
  'client_code',coalesce(to_jsonb(c)->>'client_code',to_jsonb(c)->>'client_number'),'email',to_jsonb(c)->>'email','phone',coalesce(to_jsonb(c)->>'whatsapp',to_jsonb(c)->>'phone')),
  'transactions',coalesce((select jsonb_agg(jsonb_build_object('enquiry_id',e.id,'reference',coalesce(to_jsonb(e)->>'reference',to_jsonb(e)->>'enquiry_reference'),
   'title',coalesce(to_jsonb(e)->>'vehicle_title',to_jsonb(e)->>'title','Vehicle transaction'),'service',coalesce(to_jsonb(e)->>'service','LORDBLESS AUTOS'),'created_at',e.created_at,
   'journeys',coalesce((select jsonb_agg(jsonb_build_object('id',j.id,'title',j.title,'stage',j.stage,'operational_status',j.operational_status,'updated_at',j.updated_at,
    'history',coalesce((select jsonb_agg(jsonb_build_object('previous_stage',h.previous_stage,'stage',h.new_stage,'created_at',h.created_at) order by h.created_at)
      from public.client_journey_stage_history h where h.journey_id=j.id),'[]'::jsonb))) from public.client_journeys j where j.enquiry_id=e.id and j.client_id=cid and private.is_autos_journey(j.id)),'[]'::jsonb)))
   from public.enquiries e where e.client_id=cid and private.is_autos_enquiry(e.id)),'[]'::jsonb)) into result from public.clients c where c.id=cid;
 return coalesce(result,'{}'::jsonb);
end $$;
revoke all on function public.autos_customer_portal_snapshot() from public,anon;
grant execute on function public.autos_customer_portal_snapshot() to authenticated;

commit;
