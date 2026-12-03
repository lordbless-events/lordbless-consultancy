-- Assignment 003A completion: shared payable-service catalogue and audited
-- non-destructive corrections for verified payment allocation/reference.
-- REVIEW ONLY. Apply only after 202612020001 and its prerequisites are verified.
-- No approved price is inserted and no issued receipt is changed.

begin;

do $$
begin
    if to_regclass('public.finance_accounts') is null
       or to_regclass('public.finance_account_transactions') is null
       or to_regclass('public.finance_adjustments') is null
       or to_regclass('public.client_service_payment_requests') is null
       or to_regclass('public.client_service_payment_submissions') is null
       or to_regclass('public.client_assessment_payments') is null
       or to_regprocedure('private.has_finance_permission(text)') is null
       or to_regprocedure('private.sync_finance_source_transaction()') is null then
        raise exception 'Apply and verify the finance accounting foundation before this migration.';
    end if;
end;
$$;

-- Stable codes and labels are copied from admin/payment/paymentRequest.js.
-- Codes are unchanged; all prices remain unconfigured until authorised.
create table if not exists public.finance_payment_catalogue (
    service_code text primary key check (length(btrim(service_code)) between 1 and 100),
    label text not null check (length(btrim(label)) between 1 and 160),
    category text not null default '' check (length(category) <= 100),
    status text not null default 'active' check (status in ('active','archived')),
    created_by uuid references public.staff_profiles(user_id) on delete set null,
    updated_by uuid references public.staff_profiles(user_id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

insert into public.finance_payment_catalogue(service_code,label,category) values
    ('consultation','Consultation','Professional Support'),
    ('application-admission','Application / Admission Support','Application Support'),
    ('visa-documentation','Visa Documentation Support','Visa Support'),
    ('visa-application','Visa Application Support','Visa Support'),
    ('accommodation','Accommodation Assistance','Travel Support'),
    ('airport-pickup','Airport Pickup','Travel Support'),
    ('translation-documentation','Translation / Documentation','Documentation'),
    ('travel-relocation','Travel & Relocation Support','Relocation'),
    ('business-travel','Business Travel Support','Business Travel'),
    ('additional-support','Additional Service / Support','Other')
on conflict (service_code) do nothing;

-- A service may be assigned to any combination of the seven commercial
-- divisions and General Administration without duplicating its definition.
create table if not exists public.finance_payment_catalogue_divisions (
    service_code text not null references public.finance_payment_catalogue(service_code) on delete restrict,
    division_code text not null check (division_code in ('EDU','CAR','BUS','TRV','GLD','AUT','DIG','ADM')),
    is_active boolean not null default true,
    created_by uuid references public.staff_profiles(user_id) on delete set null,
    updated_by uuid references public.staff_profiles(user_id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    primary key (service_code,division_code)
);

-- Prices are versionable by currency and effective date. Empty catalogue
-- entries are intentional; this migration authorises no price points.
create table if not exists public.finance_payment_catalogue_prices (
    id uuid primary key default gen_random_uuid(),
    service_code text not null references public.finance_payment_catalogue(service_code) on delete restrict,
    currency text not null check (currency in ('EUR','USD','GHS','CNY')),
    amount numeric(14,2) not null check (amount > 0),
    effective_from date not null default current_date,
    effective_to date,
    created_by uuid references public.staff_profiles(user_id) on delete set null,
    updated_by uuid references public.staff_profiles(user_id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (effective_to is null or effective_to >= effective_from),
    unique (service_code,currency,effective_from)
);
create unique index if not exists finance_payment_catalogue_one_current_price_uidx
    on public.finance_payment_catalogue_prices(service_code,currency)
    where effective_to is null;

create table if not exists public.finance_payment_catalogue_history (
    id bigint generated always as identity primary key,
    entity text not null check (entity in ('service','division','price')),
    entity_key text not null,
    action text not null check (action in ('created','updated')),
    before_record jsonb,
    after_record jsonb not null,
    changed_by uuid references public.staff_profiles(user_id) on delete set null,
    changed_at timestamptz not null default now()
);
create index if not exists finance_payment_catalogue_history_key_date_idx
    on public.finance_payment_catalogue_history(entity,entity_key,changed_at desc);

-- Link service IDs to requests while retaining the original request.service
-- snapshot and allowing custom, uncatalogued service descriptions.
create table if not exists public.client_service_payment_request_items (
    id uuid primary key default gen_random_uuid(),
    request_id uuid not null references public.client_service_payment_requests(id) on delete restrict,
    service_code text not null references public.finance_payment_catalogue(service_code) on delete restrict,
    label_snapshot text not null,
    category_snapshot text not null default '',
    is_current boolean not null default true,
    created_at timestamptz not null default now()
);
create unique index if not exists client_service_payment_request_items_current_uidx
    on public.client_service_payment_request_items(request_id,service_code) where is_current;

alter table public.finance_payment_catalogue enable row level security;
alter table public.finance_payment_catalogue_divisions enable row level security;
alter table public.finance_payment_catalogue_prices enable row level security;
alter table public.finance_payment_catalogue_history enable row level security;
alter table public.client_service_payment_request_items enable row level security;

revoke all on public.finance_payment_catalogue,public.finance_payment_catalogue_divisions,
    public.finance_payment_catalogue_prices,public.finance_payment_catalogue_history,
    public.client_service_payment_request_items from public,anon,authenticated;
grant select,insert,update on public.finance_payment_catalogue,
    public.finance_payment_catalogue_divisions,public.finance_payment_catalogue_prices to authenticated;
grant select on public.finance_payment_catalogue_history,public.client_service_payment_request_items to authenticated;

create policy finance_payment_catalogue_read on public.finance_payment_catalogue
    for select to authenticated using (private.has_finance_permission('finance.read'));
create policy finance_payment_catalogue_create on public.finance_payment_catalogue
    for insert to authenticated with check (private.has_finance_permission('finance.requests'));
create policy finance_payment_catalogue_update on public.finance_payment_catalogue
    for update to authenticated using (private.has_finance_permission('finance.requests'))
    with check (private.has_finance_permission('finance.requests'));
create policy finance_payment_catalogue_divisions_read on public.finance_payment_catalogue_divisions
    for select to authenticated using (private.has_finance_permission('finance.read'));
create policy finance_payment_catalogue_divisions_create on public.finance_payment_catalogue_divisions
    for insert to authenticated with check (private.has_finance_permission('finance.requests'));
create policy finance_payment_catalogue_divisions_update on public.finance_payment_catalogue_divisions
    for update to authenticated using (private.has_finance_permission('finance.requests'))
    with check (private.has_finance_permission('finance.requests'));
create policy finance_payment_catalogue_prices_read on public.finance_payment_catalogue_prices
    for select to authenticated using (private.has_finance_permission('finance.read'));
create policy finance_payment_catalogue_prices_create on public.finance_payment_catalogue_prices
    for insert to authenticated with check (private.has_finance_permission('finance.requests'));
create policy finance_payment_catalogue_prices_update on public.finance_payment_catalogue_prices
    for update to authenticated using (private.has_finance_permission('finance.requests'))
    with check (private.has_finance_permission('finance.requests'));
create policy finance_payment_catalogue_history_read on public.finance_payment_catalogue_history
    for select to authenticated using (private.has_finance_permission('finance.read'));
create policy client_service_payment_request_items_read on public.client_service_payment_request_items
    for select to authenticated using (private.has_finance_permission('finance.read'));
-- Client access is provided by the restricted central payment RPC in 003.


create or replace function private.prepare_finance_catalogue_record()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
    if tg_op='UPDATE' then
        new.created_by := old.created_by;
        new.created_at := old.created_at;
        if tg_table_name='finance_payment_catalogue' then
            if new.service_code is distinct from old.service_code then
                raise exception 'Catalogue service codes are permanent identifiers.' using errcode='22023';
            end if;
        elsif tg_table_name='finance_payment_catalogue_divisions' then
            if new.service_code is distinct from old.service_code or new.division_code is distinct from old.division_code then
                raise exception 'Catalogue division assignment keys are permanent; deactivate an assignment instead.' using errcode='22023';
            end if;
        elsif tg_table_name='finance_payment_catalogue_prices' then
            if new.id is distinct from old.id or new.service_code is distinct from old.service_code
               or new.currency is distinct from old.currency or new.effective_from is distinct from old.effective_from then
                raise exception 'Price version identifiers are permanent; close the price and add a new version.' using errcode='22023';
            end if;
            if old.effective_from <= current_date and new.amount is distinct from old.amount then
                raise exception 'An effective price amount cannot be overwritten; close it and create a new price version.' using errcode='22023';
            end if;
            if old.effective_to < current_date and new.effective_to is distinct from old.effective_to then
                raise exception 'A completed historical price period cannot be changed.' using errcode='22023';
            end if;
            if old.effective_from <= current_date and new.effective_to is distinct from old.effective_to
               and new.effective_to < current_date - 1 then
                raise exception 'A price period cannot be closed retroactively before yesterday.' using errcode='22023';
            end if;
        end if;
    else
        new.created_by := auth.uid();
    end if;
    new.updated_by := auth.uid();
    new.updated_at := now();
    return new;
end;
$$;
revoke all on function private.prepare_finance_catalogue_record() from public,anon,authenticated;

create or replace function private.record_finance_catalogue_history()
returns trigger language plpgsql security definer set search_path = '' as $$
declare old_data jsonb; new_data jsonb; entity_value text; key_value text;
begin
    if tg_op='UPDATE' then old_data := to_jsonb(old); end if;
    new_data := to_jsonb(new);
    entity_value := case tg_table_name
        when 'finance_payment_catalogue' then 'service'
        when 'finance_payment_catalogue_divisions' then 'division'
        else 'price' end;
    key_value := coalesce(new_data->>'id',new_data->>'service_code');
    if entity_value='division' then key_value := key_value||':'||(new_data->>'division_code'); end if;
    insert into public.finance_payment_catalogue_history(entity,entity_key,action,before_record,after_record,changed_by)
    values(entity_value,key_value,case when tg_op='UPDATE' then 'updated' else 'created' end,
        old_data,new_data,auth.uid());
    return new;
end;
$$;
revoke all on function private.record_finance_catalogue_history() from public,anon,authenticated;

create or replace function private.prevent_finance_catalogue_history_mutation()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
    raise exception 'Catalogue audit history is append-only.' using errcode='42501';
end;
$$;
revoke all on function private.prevent_finance_catalogue_history_mutation() from public,anon,authenticated;
create trigger finance_payment_catalogue_history_immutable before update or delete
    on public.finance_payment_catalogue_history for each row execute function private.prevent_finance_catalogue_history_mutation();

create or replace function private.validate_finance_catalogue_price_period()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
    perform pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(new.service_code||':'||new.currency,0)
    );
    if exists (
        select 1 from public.finance_payment_catalogue_prices p
        where p.service_code=new.service_code and p.currency=new.currency
          and p.id is distinct from new.id
          and coalesce(p.effective_to,'infinity'::date)>=new.effective_from
          and coalesce(new.effective_to,'infinity'::date)>=p.effective_from
    ) then
        raise exception 'Price effective periods for one service and currency cannot overlap.' using errcode='23P01';
    end if;
    return new;
end;
$$;
revoke all on function private.validate_finance_catalogue_price_period() from public,anon,authenticated;
create trigger finance_payment_catalogue_price_period
    before insert or update on public.finance_payment_catalogue_prices
    for each row execute function private.validate_finance_catalogue_price_period();

do $$
declare table_name text;
begin
    foreach table_name in array array['finance_payment_catalogue','finance_payment_catalogue_divisions','finance_payment_catalogue_prices'] loop
        execute format('drop trigger if exists %I on public.%I',table_name||'_prepare',table_name);
        execute format('create trigger %I before insert or update on public.%I for each row execute function private.prepare_finance_catalogue_record()',table_name||'_prepare',table_name);
        execute format('drop trigger if exists %I on public.%I',table_name||'_history',table_name);
        execute format('create trigger %I after insert or update on public.%I for each row execute function private.record_finance_catalogue_history()',table_name||'_history',table_name);
    end loop;
end;
$$;

-- Service links are created only from explicit permanent codes passed to the
-- authorized request RPC. Historical descriptions are never guessed into IDs.

-- Append-only correction record for verified external payment account and
-- reference changes. Amount and issued receipts are intentionally excluded.
create table if not exists public.finance_verified_payment_corrections (
    id uuid primary key default gen_random_uuid(),
    source_type text not null check (source_type in ('assessment_payment','service_payment')),
    source_payment_id uuid not null,
    idempotency_key uuid not null unique,
    before_record jsonb not null,
    after_record jsonb not null,
    reason text not null check (length(btrim(reason)) between 1 and 1000),
    changed_by uuid references public.staff_profiles(user_id) on delete set null,
    changed_at timestamptz not null default now()
);
create index if not exists finance_verified_payment_corrections_source_idx
    on public.finance_verified_payment_corrections(source_type,source_payment_id,changed_at desc);
alter table public.finance_verified_payment_corrections enable row level security;
revoke all on public.finance_verified_payment_corrections from public,anon,authenticated;
grant select on public.finance_verified_payment_corrections to authenticated;
create policy finance_verified_payment_corrections_read on public.finance_verified_payment_corrections
    for select to authenticated using (private.has_finance_permission('finance.read'));

create or replace function private.prevent_finance_verified_correction_mutation()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
    raise exception 'Verified payment correction history is append-only.' using errcode='42501';
end;
$$;
revoke all on function private.prevent_finance_verified_correction_mutation() from public,anon,authenticated;
create trigger finance_verified_payment_corrections_immutable before update or delete
    on public.finance_verified_payment_corrections for each row execute function private.prevent_finance_verified_correction_mutation();

create or replace function public.correct_verified_payment_allocation(
    p_source_type text,p_source_payment_id uuid,p_financial_account_id uuid,
    p_transaction_reference text,p_idempotency_key uuid,p_reason text)
returns public.finance_verified_payment_corrections
language plpgsql security definer set search_path = '' as $$
declare
    result public.finance_verified_payment_corrections%rowtype;
    existing public.finance_verified_payment_corrections%rowtype;
    account_row public.finance_accounts%rowtype;
    client_value uuid; currency_value text; old_reference text; old_account uuid;
    payment_amount numeric; payment_status text; old_division text; assessment_verification text;
    new_snapshot jsonb; old_snapshot jsonb;
begin
    if auth.uid() is null or not private.has_finance_permission('finance.verify') then
        raise exception 'Finance verification permission is required.' using errcode='42501';
    end if;
    if p_source_type is null or p_source_type not in ('assessment_payment','service_payment') or p_source_payment_id is null
       or p_idempotency_key is null or nullif(pg_catalog.btrim(p_transaction_reference),'') is null
       or pg_catalog.length(p_transaction_reference)>200
       or nullif(pg_catalog.btrim(p_reason),'') is null or pg_catalog.length(p_reason)>1000 then
        raise exception 'Enter a verified payment, active account, corrected reference and reason.' using errcode='22023';
    end if;

    if p_source_type='assessment_payment' and length(btrim(p_transaction_reference))>160 then
        raise exception 'Assessment payment references may not exceed 160 characters.' using errcode='22023';
    end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_idempotency_key::text,0));
    select * into existing from public.finance_verified_payment_corrections where idempotency_key=p_idempotency_key;
    if found then
        if existing.source_type<>p_source_type or existing.source_payment_id<>p_source_payment_id
           or existing.after_record->>'financial_account_id' is distinct from p_financial_account_id::text
           or existing.after_record->>'transaction_reference' is distinct from pg_catalog.btrim(p_transaction_reference)
           or existing.reason is distinct from pg_catalog.btrim(p_reason) then
            raise exception 'This correction key was already used for a different correction.' using errcode='23505';
        end if;
        return existing;
    end if;

    if p_source_type='assessment_payment' then
        select p.client_id,p.currency,p.transaction_reference,p.financial_account_id,p.amount_received,p.status,p.division_code,p.verification_status
        into client_value,currency_value,old_reference,old_account,payment_amount,payment_status,old_division,assessment_verification
        from public.client_assessment_payments p where p.id=p_source_payment_id for update;
        if payment_status is distinct from 'paid' or assessment_verification is distinct from 'verified' then
            raise exception 'Only verified assessment payments can be corrected.' using errcode='22023';
        end if;
    else
        select p.client_id,p.currency,p.transaction_reference,p.financial_account_id,p.amount_received,p.status,p.division_code
        into client_value,currency_value,old_reference,old_account,payment_amount,payment_status,old_division
        from public.client_service_payment_submissions p where p.id=p_source_payment_id for update;
        if payment_status is distinct from 'verified' then
            raise exception 'Only verified service payments can be corrected.' using errcode='22023';
        end if;
    end if;
    if client_value is null or payment_amount is null then raise exception 'Verified payment not found.' using errcode='P0002'; end if;
    select * into account_row from public.finance_accounts where id=p_financial_account_id and status='active' for update;
    if account_row.id is null or account_row.currency<>currency_value then
        raise exception 'Select an active account with the same currency as the payment.' using errcode='22023';
    end if;
    if old_account is not distinct from account_row.id and old_reference is not distinct from pg_catalog.btrim(p_transaction_reference) then
        raise exception 'The account and reference already match; no correction is needed.' using errcode='22023';
    end if;

    old_snapshot := pg_catalog.jsonb_build_object('financial_account_id',old_account,
        'transaction_reference',old_reference,'amount_received',payment_amount,'currency',currency_value,
        'division_code',old_division,'receipt_unchanged',true);
    new_snapshot := pg_catalog.jsonb_build_object('financial_account_id',account_row.id,
        'transaction_reference',pg_catalog.btrim(p_transaction_reference),'amount_received',payment_amount,
        'currency',currency_value,'division_code',old_division,'receipt_unchanged',true);
    insert into public.finance_verified_payment_corrections(source_type,source_payment_id,idempotency_key,
        before_record,after_record,reason,changed_by)
    values(p_source_type,p_source_payment_id,p_idempotency_key,old_snapshot,new_snapshot,
        pg_catalog.btrim(p_reason),auth.uid()) returning * into result;

    if p_source_type='assessment_payment' then
        update public.client_assessment_payments set financial_account_id=account_row.id,
            transaction_reference=pg_catalog.btrim(p_transaction_reference),updated_at=now()
        where id=p_source_payment_id;
    else
        update public.client_service_payment_submissions set financial_account_id=account_row.id,
            transaction_reference=pg_catalog.btrim(p_transaction_reference)
        where id=p_source_payment_id;
        insert into public.client_service_payment_history(request_id,payment_id,actor_id,event,details)
        select p.request_id,p.id,auth.uid(),'finance_correction',pg_catalog.jsonb_build_object(
            'correction_id',result.id,'before',old_snapshot,'after',new_snapshot,'reason',pg_catalog.btrim(p_reason))
        from public.client_service_payment_submissions p where p.id=p_source_payment_id;
    end if;
    return result;
end;
$$;
revoke all on function public.correct_verified_payment_allocation(text,uuid,uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function public.correct_verified_payment_allocation(text,uuid,uuid,text,uuid,text) to authenticated;

commit;
