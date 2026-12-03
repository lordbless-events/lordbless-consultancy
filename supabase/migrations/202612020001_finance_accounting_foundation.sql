-- Additive finance accounting foundation for Assignment 003A.
-- REVIEW ONLY: do not apply until deployed finance_adjustments and central
-- service payment structures have been confirmed. No historical transaction
-- is allocated to an account or reclassified by this migration.

begin;

do $$
begin
    if to_regclass('public.staff_profiles') is null
       or to_regclass('public.clients') is null
       or to_regclass('public.client_assessment_payments') is null
       or to_regprocedure('private.has_permission(text)') is null
       or to_regprocedure('private.has_finance_permission(text)') is null
       or to_regprocedure('public.verify_initial_assessment_payment(uuid,numeric,date,text,text)') is null then
        raise exception 'Apply and verify the identity and assessment payment migrations first.';
    end if;
    if to_regclass('public.finance_adjustments') is null then
        raise exception 'Apply the reviewed finance_management_records proposal before this migration.';
    end if;
    if to_regclass('public.client_service_payment_requests') is null
       or to_regclass('public.client_service_payment_submissions') is null
       or to_regclass('public.client_service_payment_receipts') is null
       or to_regprocedure('public.verify_client_service_payment_request(uuid,uuid,numeric,text,text,date,text)') is null then
        raise exception 'Apply and verify the central service payment proposal and direct Finance verification proposal first.';
    end if;
end;
$$;

create table if not exists public.finance_accounts (
    id uuid primary key default gen_random_uuid(),
    name text not null check (length(btrim(name)) between 1 and 120),
    account_type text not null check (account_type in ('bank','mobile_money','cash','gateway_clearing','other')),
    currency text not null check (currency in ('EUR','USD','GHS','CNY')),
    provider text not null default '',
    alias text not null default '',
    opening_balance numeric(14,2) not null default 0,
    opening_balance_date date not null default current_date,
    status text not null default 'active' check (status in ('active','archived')),
    notes text not null default '',
    created_by uuid not null default auth.uid() references public.staff_profiles(user_id) on delete restrict,
    updated_by uuid not null default auth.uid() references public.staff_profiles(user_id) on delete restrict,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (length(provider) <= 120 and length(alias) <= 120 and length(notes) <= 2000)
);

create table if not exists public.finance_account_transactions (
    id uuid primary key default gen_random_uuid(),
    account_id uuid references public.finance_accounts(id) on delete restrict,
    transaction_date date not null,
    flow text not null check (flow in ('inflow','outflow')),
    transaction_class text not null check (transaction_class in (
        'operating_income','operating_expense','owner_contribution','owner_withdrawal',
        'internal_transfer','opening_balance','refund','third_party_receipt',
        'third_party_disbursement','processing_fee','correction'
    )),
    division_code text check (division_code is null or division_code in ('EDU','CAR','BUS','TRV','GLD','AUT','DIG','ADM')),
    category text not null default '',
    description text not null check (length(btrim(description)) between 1 and 500),
    amount numeric(14,2) not null check (amount > 0),
    currency text not null check (currency in ('EUR','USD','GHS','CNY')),
    reference text not null default '',
    source_type text not null,
    source_id text not null,
    movement_role text not null default 'primary',
    transfer_group uuid,
    client_id uuid references public.clients(id) on delete set null,
    customer_name text not null default '',
    customer_email text not null default '',
    customer_reference text not null default '',
    external_order_reference text not null default '',
    payment_provider text not null default '',
    provider_environment text not null default '' check (provider_environment in ('','test','live')),
    external_transaction_reference text not null default '',
    gross_amount numeric(14,2),
    provider_fee numeric(14,2),
    expected_settlement numeric(14,2),
    exchange_rate numeric(18,8),
    settled_amount numeric(14,2),
    settlement_reference text not null default '',
    settled_at timestamptz,
    settlement_status text not null default 'not_applicable'
        check (settlement_status in ('not_applicable','pending','partially_settled','settled','failed')),
    refund_status text not null default 'not_refunded'
        check (refund_status in ('not_refunded','partial','refunded')),
    is_voided boolean not null default false,
    void_reason text not null default '',
    occurred_at timestamptz not null default now(),
    recorded_by uuid references public.staff_profiles(user_id) on delete set null,
    notes text not null default '',
    created_at timestamptz not null default now(),
    check (gross_amount is null or gross_amount >= 0),
    check (provider_fee is null or provider_fee >= 0),
    check (expected_settlement is null or expected_settlement >= 0),
    check (settled_amount is null or settled_amount >= 0),
    check (length(reference) <= 200 and length(customer_name) <= 160
        and length(customer_email) <= 254 and length(customer_reference) <= 200
        and length(external_order_reference) <= 200
        and length(external_transaction_reference) <= 200 and length(notes) <= 4000
        and length(void_reason) <= 1000),
    unique (source_type, source_id, movement_role)
);

create unique index if not exists finance_account_transactions_provider_reference_uidx
    on public.finance_account_transactions(payment_provider, provider_environment, external_transaction_reference)
    where payment_provider <> '' and external_transaction_reference <> '';
create index if not exists finance_account_transactions_account_date_idx
    on public.finance_account_transactions(account_id, transaction_date desc, created_at desc);
create index if not exists finance_account_transactions_date_currency_idx
    on public.finance_account_transactions(transaction_date desc, currency, transaction_class);
create index if not exists finance_account_transactions_division_idx
    on public.finance_account_transactions(division_code, transaction_date desc)
    where division_code is not null;

create table if not exists public.finance_reconciliations (
    id uuid primary key default gen_random_uuid(),
    account_id uuid not null references public.finance_accounts(id) on delete restrict,
    reconciliation_date date not null,
    recorded_balance numeric(14,2) not null,
    confirmed_business_balance numeric(14,2) not null,
    difference numeric(14,2) generated always as (confirmed_business_balance - recorded_balance) stored,
    status text generated always as (case when confirmed_business_balance = recorded_balance then 'balanced' else 'discrepancy' end) stored,
    notes text not null default '',
    reconciled_by uuid not null default auth.uid() references public.staff_profiles(user_id) on delete restrict,
    created_at timestamptz not null default now(),
    check (length(notes) <= 4000)
);
create index if not exists finance_reconciliations_account_date_idx
    on public.finance_reconciliations(account_id, reconciliation_date desc, created_at desc);

alter table public.finance_adjustments
    add column if not exists division_code text,
    add column if not exists transaction_class text,
    add column if not exists financial_account_id uuid references public.finance_accounts(id) on delete restrict,
    add column if not exists third_party_funds boolean,
    add column if not exists source_type text not null default 'manual_adjustment',
    add column if not exists source_id text,
    add column if not exists counterparty text not null default '',
    add column if not exists related_finance_transaction_id uuid references public.finance_account_transactions(id) on delete restrict,
    add column if not exists related_source_type text,
    add column if not exists related_source_id text;
alter table public.finance_adjustments
    drop constraint if exists finance_adjustments_currency_check,
    add constraint finance_adjustments_currency_check check (currency in ('EUR','USD','GHS','CNY'));
alter table public.finance_adjustments
    drop constraint if exists finance_adjustments_division_code_check,
    drop constraint if exists finance_adjustments_transaction_class_check,
    drop constraint if exists finance_adjustments_income_category_check,
    drop constraint if exists finance_adjustments_expense_category_check;
alter table public.finance_adjustments
    add constraint finance_adjustments_division_code_check
        check (division_code is null or division_code in ('EDU','CAR','BUS','TRV','GLD','AUT','DIG','ADM')),
    add constraint finance_adjustments_transaction_class_check
        check (transaction_class in ('operating','owner_contribution','owner_withdrawal','third_party','refund','correction')),
    add constraint finance_adjustments_income_category_check check (
        entry_type <> 'income' or category in (
            'assessment_consultation_fees','professional_service_fees','product_sales',
            'commission_income','referral_income','subscription_income',
            'other_organisational_income','investment_income','refund_recovery','other_income'
        )
    ),
    add constraint finance_adjustments_expense_category_check check (
        entry_type <> 'expense' or category in (
            'internet_wifi','ai_subscriptions','software_subscriptions','electricity','office_expenses',
            'staff_remuneration','staff_allowances','marketing_advertising','transport_logistics',
            'professional_services','digital_product_costs','platform_charges','payment_processing_fee','refund_recovery',
            'equipment_maintenance','other_expenses'
        )
    );
create unique index if not exists finance_adjustments_refund_idempotency_uidx
    on public.finance_adjustments(source_type, source_id)
    where source_type='refund' and source_id is not null;

alter table public.client_assessment_payments
    add column if not exists financial_account_id uuid references public.finance_accounts(id) on delete restrict,
    add column if not exists division_code text;
alter table public.client_assessment_payments
    add constraint client_assessment_payments_division_code_check
        check (division_code is null or division_code in ('EDU','CAR','BUS','TRV','GLD','AUT','DIG','ADM'));

alter table public.client_service_payment_requests
    add column if not exists division_code text,
    add column if not exists payment_purpose text not null default 'full_payment';
alter table public.client_service_payment_requests
    add constraint client_service_payment_requests_division_code_check
        check (division_code is null or division_code in ('EDU','CAR','BUS','TRV','GLD','AUT','DIG','ADM')),
    add constraint client_service_payment_requests_payment_purpose_check
        check (payment_purpose in ('full_payment','initial_payment','deposit','instalment','balance_payment','additional_service'));

alter table public.client_service_payment_submissions
    add column if not exists financial_account_id uuid references public.finance_accounts(id) on delete restrict,
    add column if not exists division_code text,
    add column if not exists finance_verification_key uuid;
alter table public.client_service_payment_submissions
    add constraint client_service_payment_submissions_division_code_check
        check (division_code is null or division_code in ('EDU','CAR','BUS','TRV','GLD','AUT','DIG','ADM'));
create unique index if not exists client_service_payment_finance_verification_key_uidx
    on public.client_service_payment_submissions(finance_verification_key)
    where finance_verification_key is not null;

alter table public.client_service_payment_requests
    drop constraint if exists client_service_payment_requests_currency_check,
    add constraint client_service_payment_requests_currency_check check (currency in ('EUR','USD','GHS','CNY'));
alter table public.client_service_payment_submissions
    drop constraint if exists client_service_payment_submissions_currency_check,
    add constraint client_service_payment_submissions_currency_check check (currency in ('EUR','USD','GHS','CNY'));
alter table public.client_service_payment_receipts
    drop constraint if exists client_service_payment_receipts_currency_check,
    add constraint client_service_payment_receipts_currency_check check (currency in ('EUR','USD','GHS','CNY'));

create table if not exists public.finance_account_operation_keys (
    idempotency_key uuid primary key,
    operation_type text not null check (operation_type in ('internal_transfer','owner_movement')),
    payload jsonb not null,
    result_id uuid not null,
    recorded_by uuid references public.staff_profiles(user_id) on delete set null,
    created_at timestamptz not null default now()
);
alter table public.finance_account_operation_keys enable row level security;
revoke all on public.finance_account_operation_keys from public,anon,authenticated;
grant select on public.finance_account_operation_keys to authenticated;
create policy finance_account_operation_keys_read on public.finance_account_operation_keys
    for select to authenticated using (private.has_finance_permission('finance.read'));

alter table public.finance_accounts enable row level security;
alter table public.finance_account_transactions enable row level security;
alter table public.finance_reconciliations enable row level security;

revoke all on public.finance_accounts, public.finance_account_transactions, public.finance_reconciliations
    from public, anon, authenticated;
grant select, insert, update on public.finance_accounts to authenticated;
grant select on public.finance_account_transactions, public.finance_reconciliations to authenticated;

drop policy if exists finance_accounts_read_authorized on public.finance_accounts;
create policy finance_accounts_read_authorized on public.finance_accounts
    for select to authenticated using (private.has_finance_permission('finance.read'));
drop policy if exists finance_accounts_create_authorized on public.finance_accounts;
create policy finance_accounts_create_authorized on public.finance_accounts
    for insert to authenticated with check (
        private.has_finance_permission('finance.requests') and created_by = (select auth.uid()) and updated_by = (select auth.uid())
    );
drop policy if exists finance_accounts_update_authorized on public.finance_accounts;
create policy finance_accounts_update_authorized on public.finance_accounts
    for update to authenticated using (private.has_finance_permission('finance.requests'))
    with check (private.has_finance_permission('finance.requests') and updated_by = (select auth.uid()));
drop policy if exists finance_account_transactions_read_authorized on public.finance_account_transactions;
create policy finance_account_transactions_read_authorized on public.finance_account_transactions
    for select to authenticated using (private.has_finance_permission('finance.read'));
drop policy if exists finance_reconciliations_read_authorized on public.finance_reconciliations;
create policy finance_reconciliations_read_authorized on public.finance_reconciliations
    for select to authenticated using (private.has_finance_permission('finance.read'));

create or replace function private.prepare_finance_account()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
    if tg_op = 'UPDATE' then
        new.id := old.id; new.created_by := old.created_by; new.created_at := old.created_at;
        if (new.currency,new.opening_balance,new.opening_balance_date)
           is distinct from (old.currency,old.opening_balance,old.opening_balance_date)
           and (exists (select 1 from public.finance_account_transactions t where t.account_id=old.id)
                or exists (select 1 from public.finance_reconciliations r where r.account_id=old.id)) then
            raise exception 'Currency and opening balance baseline cannot change after account activity; record a traceable correction.' using errcode='23514';
        end if;
    else
        new.created_by := auth.uid();
    end if;
    new.updated_by := auth.uid(); new.updated_at := now();
    return new;
end;
$$;
revoke all on function private.prepare_finance_account() from public, anon, authenticated;
drop trigger if exists finance_accounts_prepare on public.finance_accounts;
create trigger finance_accounts_prepare before insert or update on public.finance_accounts
    for each row execute function private.prepare_finance_account();

create or replace function private.finance_account_movement(p_account_id uuid, p_date date, p_flow text,
    p_class text, p_division text, p_category text, p_description text, p_amount numeric,
    p_currency text, p_reference text, p_source_type text, p_source_id text, p_role text,
    p_transfer_group uuid default null, p_client_id uuid default null, p_customer_reference text default '',
    p_provider text default '', p_environment text default '', p_external_reference text default '',
    p_gross numeric default null, p_fee numeric default null, p_expected_settlement numeric default null,
    p_notes text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare saved_id uuid; account_currency text; account_opening_date date;
begin
    if p_amount is null or p_amount<=0 or p_amount<>round(p_amount,2)
       or (p_gross is not null and p_gross<>round(p_gross,2))
       or (p_fee is not null and p_fee<>round(p_fee,2))
       or (p_expected_settlement is not null and p_expected_settlement<>round(p_expected_settlement,2) ) then
        raise exception 'Ledger monetary values must use two-decimal currency precision.' using errcode='22023';
    end if;
    if p_account_id is not null then
        select currency,opening_balance_date into account_currency,account_opening_date
          from public.finance_accounts where id=p_account_id for share;
        if not found or account_currency<>p_currency then
            raise exception 'Transaction currency must match the selected financial account.' using errcode='22023';
        end if;
        if p_date<account_opening_date then
            raise exception 'Transaction date cannot be before the selected account opening balance date.' using errcode='22023';
        end if;
    end if;
    insert into public.finance_account_transactions(account_id, transaction_date, flow, transaction_class,
        division_code, category, description, amount, currency, reference, source_type, source_id, movement_role,
        transfer_group, client_id, customer_reference, payment_provider, provider_environment,
        external_transaction_reference, gross_amount, provider_fee, expected_settlement, recorded_by, notes)
    values (p_account_id, p_date, p_flow, p_class, p_division, coalesce(p_category,''), btrim(p_description),
        p_amount, p_currency, coalesce(p_reference,''), p_source_type, p_source_id, p_role,
        p_transfer_group, p_client_id, coalesce(p_customer_reference,''), coalesce(p_provider,''),
        coalesce(p_environment,''), coalesce(p_external_reference,''), p_gross, p_fee, p_expected_settlement,
        auth.uid(), coalesce(p_notes,''))
    on conflict (source_type, source_id, movement_role) do update set
        account_id = excluded.account_id, transaction_date = excluded.transaction_date,
        flow = excluded.flow, transaction_class = excluded.transaction_class,
        division_code = excluded.division_code, category = excluded.category,
        description = excluded.description, amount = excluded.amount, currency = excluded.currency,
        reference = excluded.reference, client_id = excluded.client_id,
        customer_reference = excluded.customer_reference, notes = excluded.notes,
        is_voided = false, void_reason = ''
    returning id into saved_id;
    return saved_id;
end;
$$;
revoke all on function private.finance_account_movement(uuid,date,text,text,text,text,text,numeric,text,text,text,text,text,uuid,uuid,text,text,text,text,numeric,numeric,numeric,text)
    from public, anon, authenticated;

create or replace function public.record_finance_internal_transfer(
    p_source_account_id uuid, p_destination_account_id uuid, p_amount_sent numeric,
    p_amount_received numeric, p_transfer_date date, p_reference text,
    p_exchange_rate numeric default null, p_fee_amount numeric default 0, p_fee_currency text default null,
    p_notes text default '', p_idempotency_key uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare source_account public.finance_accounts%rowtype; destination_account public.finance_accounts%rowtype;
    group_id uuid := gen_random_uuid(); fee_currency text; prior public.finance_account_operation_keys%rowtype; payload jsonb;
begin
    if auth.uid() is null or not private.has_finance_permission('finance.requests') then
        raise exception 'Finance record permission is required.' using errcode = '42501';
    end if;
    if p_idempotency_key is null then raise exception 'A transfer idempotency key is required.' using errcode='22023'; end if;
    payload := jsonb_build_object('source_account_id',p_source_account_id,'destination_account_id',p_destination_account_id,
        'amount_sent',p_amount_sent,'amount_received',p_amount_received,'transfer_date',p_transfer_date,'reference',coalesce(p_reference,''),
        'exchange_rate',p_exchange_rate,'fee_amount',p_fee_amount,'fee_currency',p_fee_currency,'notes',coalesce(p_notes,''));
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_idempotency_key::text,0));
    select * into prior from public.finance_account_operation_keys where idempotency_key=p_idempotency_key;
    if found then
        if prior.operation_type<>'internal_transfer' or prior.payload is distinct from payload then
            raise exception 'This idempotency key was already used for a different financial operation.' using errcode='23505';
        end if;
        return prior.result_id;
    end if;
    if p_amount_sent is null or p_amount_received is null or p_amount_sent <= 0 or p_amount_received <= 0
       or p_amount_sent<>round(p_amount_sent,2) or p_amount_received<>round(p_amount_received,2)
       or coalesce(p_fee_amount,0)<>round(coalesce(p_fee_amount,0),2)
       or p_fee_amount < 0 or p_transfer_date is null or p_transfer_date > current_date
       or length(coalesce(p_reference,'')) > 200 or length(coalesce(p_notes,'')) > 4000 then
        raise exception 'Enter valid transfer amounts, date and reference.' using errcode = '22023';
    end if;
    select * into source_account from public.finance_accounts where id=p_source_account_id and status='active' for update;
    select * into destination_account from public.finance_accounts where id=p_destination_account_id and status='active' for update;
    if source_account.id is null or destination_account.id is null or source_account.id=destination_account.id then
        raise exception 'Choose two different active financial accounts.' using errcode = '22023';
    end if;
    if source_account.currency=destination_account.currency then
        if p_amount_sent<>p_amount_received or p_exchange_rate is not null then
            raise exception 'Same-currency transfers must use the same sent and received amount.' using errcode = '22023';
        end if;
    elsif p_exchange_rate is null or p_exchange_rate<=0
       or abs((p_amount_received / p_amount_sent)-p_exchange_rate)>0.0001 then
        raise exception 'Enter the actual positive exchange rate consistent with the sent and received amounts.' using errcode = '22023';
    end if;
    perform private.finance_account_movement(source_account.id,p_transfer_date,'outflow','internal_transfer',null,'internal_transfer',
        'Transfer to '||destination_account.name,p_amount_sent,source_account.currency,p_reference,'internal_transfer',group_id::text,'sent',group_id,null,'','','','',null,null,null,p_notes);
    perform private.finance_account_movement(destination_account.id,p_transfer_date,'inflow','internal_transfer',null,'internal_transfer',
        'Transfer from '||source_account.name,p_amount_received,destination_account.currency,p_reference,'internal_transfer',group_id::text,'received',group_id,null,'','','','',null,null,null,p_notes);
    if p_fee_amount>0 then
        fee_currency := coalesce(p_fee_currency,source_account.currency);
        if fee_currency not in ('EUR','USD','GHS','CNY') or fee_currency<>source_account.currency then
            raise exception 'Transfer fee currency must match the source account currency.' using errcode = '22023';
        end if;
        perform private.finance_account_movement(source_account.id,p_transfer_date,'outflow','operating_expense','ADM','payment_processing_fee',
            'Transfer fee',p_fee_amount,fee_currency,p_reference,'internal_transfer',group_id::text,'fee',group_id,null,'','','','',null,p_fee_amount,null,p_notes);
    end if;
    if source_account.currency<>destination_account.currency then
        update public.finance_account_transactions set exchange_rate=p_exchange_rate
        where transfer_group=group_id;
    end if;
    insert into public.finance_account_operation_keys(idempotency_key,operation_type,payload,result_id,recorded_by)
      values(p_idempotency_key,'internal_transfer',payload,group_id,auth.uid());
    return group_id;
end;
$$;

create or replace function public.record_finance_owner_movement(
    p_account_id uuid, p_movement text, p_amount numeric, p_transaction_date date,
    p_reference text default '', p_notes text default '', p_idempotency_key uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare account_row public.finance_accounts%rowtype; movement_id uuid := gen_random_uuid();
    prior public.finance_account_operation_keys%rowtype; payload jsonb;
begin
    if auth.uid() is null or not private.has_finance_permission('finance.requests') then
        raise exception 'Finance record permission is required.' using errcode = '42501';
    end if;
    if p_idempotency_key is null then raise exception 'An owner movement idempotency key is required.' using errcode='22023'; end if;
    payload := jsonb_build_object('account_id',p_account_id,'movement',p_movement,'amount',p_amount,
        'transaction_date',p_transaction_date,'reference',coalesce(p_reference,''),'notes',coalesce(p_notes,''));
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_idempotency_key::text,0));
    select * into prior from public.finance_account_operation_keys where idempotency_key=p_idempotency_key;
    if found then
        if prior.operation_type<>'owner_movement' or prior.payload is distinct from payload then
            raise exception 'This idempotency key was already used for a different financial operation.' using errcode='23505';
        end if;
        return prior.result_id;
    end if;
    if p_movement not in ('owner_contribution','owner_withdrawal') or p_amount is null or p_amount<=0 or p_amount<>round(p_amount,2)
       or p_transaction_date is null or p_transaction_date>current_date then
        raise exception 'Enter a valid contribution or withdrawal.' using errcode = '22023';
    end if;
    select * into account_row from public.finance_accounts where id=p_account_id and status='active' for update;
    if account_row.id is null then raise exception 'An active financial account is required.' using errcode = '22023'; end if;
    perform private.finance_account_movement(account_row.id,p_transaction_date,
        case when p_movement='owner_contribution' then 'inflow' else 'outflow' end,p_movement,'ADM',p_movement,
        case when p_movement='owner_contribution' then 'Owner contribution' else 'Owner withdrawal' end,
        p_amount,account_row.currency,p_reference,'owner_movement',movement_id::text,'primary',null,null,'','','','',null,null,null,p_notes);
    insert into public.finance_account_operation_keys(idempotency_key,operation_type,payload,result_id,recorded_by)
      values(p_idempotency_key,'owner_movement',payload,movement_id,auth.uid());
    return movement_id;
end;
$$;

create or replace function public.record_finance_reconciliation(
    p_account_id uuid, p_reconciliation_date date, p_confirmed_business_balance numeric, p_notes text default '')
returns public.finance_reconciliations language plpgsql security definer set search_path = '' as $$
declare account_row public.finance_accounts%rowtype; recorded numeric(14,2); result public.finance_reconciliations%rowtype;
begin
    if auth.uid() is null or not private.has_finance_permission('finance.requests') then
        raise exception 'Finance record permission is required.' using errcode = '42501';
    end if;
    if p_reconciliation_date is null or p_reconciliation_date>current_date or p_confirmed_business_balance is null
       or p_confirmed_business_balance<>round(p_confirmed_business_balance,2) then
        raise exception 'Enter a valid reconciliation date and confirmed business balance.' using errcode = '22023';
    end if;
    select * into account_row from public.finance_accounts where id=p_account_id for update;
    if account_row.id is null then raise exception 'Financial account not found.' using errcode = '22023'; end if;
    if p_reconciliation_date<account_row.opening_balance_date then
        raise exception 'Reconciliation date cannot be before the account opening balance date.' using errcode = '22023';
    end if;
    select account_row.opening_balance + coalesce(sum(case when t.flow='inflow' then t.amount else -t.amount end),0)
      into recorded from public.finance_account_transactions t
      where t.account_id=p_account_id and not t.is_voided and t.transaction_date>=account_row.opening_balance_date
        and t.transaction_date<=p_reconciliation_date;
    insert into public.finance_reconciliations(account_id,reconciliation_date,recorded_balance,confirmed_business_balance,notes,reconciled_by)
      values(p_account_id,p_reconciliation_date,recorded,p_confirmed_business_balance,coalesce(p_notes,''),auth.uid())
      returning * into result;
    return result;
end;
$$;

revoke all on function public.record_finance_internal_transfer(uuid,uuid,numeric,numeric,date,text,numeric,numeric,text,text,uuid) from public,anon,authenticated;
grant execute on function public.record_finance_internal_transfer(uuid,uuid,numeric,numeric,date,text,numeric,numeric,text,text,uuid) to authenticated;
revoke all on function public.record_finance_owner_movement(uuid,text,numeric,date,text,text,uuid) from public,anon,authenticated;
grant execute on function public.record_finance_owner_movement(uuid,text,numeric,date,text,text,uuid) to authenticated;
revoke all on function public.record_finance_reconciliation(uuid,date,numeric,text) from public,anon,authenticated;
grant execute on function public.record_finance_reconciliation(uuid,date,numeric,text) to authenticated;

-- These wrappers reuse the established verification and receipt RPCs. Account
-- attribution occurs in the same PostgreSQL transaction, after successful
-- verification, and the original RPCs remain available for compatibility.
create or replace function public.verify_initial_assessment_payment_to_account(
    p_payment_id uuid,p_amount_received numeric,p_payment_date date,p_transaction_reference text,
    p_finance_note text,p_financial_account_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare account_row public.finance_accounts%rowtype; result jsonb; payment_id uuid; payment_currency text;
    payment_row public.client_assessment_payments%rowtype; previous_account uuid;
begin
    if auth.uid() is null or not private.has_finance_permission('finance.verify') then
        raise exception 'Finance verification permission is required.' using errcode='42501';
    end if;
    select * into account_row from public.finance_accounts where id=p_financial_account_id and status='active' for update;
    if account_row.id is null or account_row.currency<>'GHS' then raise exception 'Select an active GHS receiving account.' using errcode='22023'; end if;
    select * into payment_row from public.client_assessment_payments where id=p_payment_id for update;
    if not found then raise exception 'Assessment payment was not found.' using errcode='P0002'; end if;
    previous_account := payment_row.financial_account_id;
    if payment_row.status='paid' and payment_row.verification_status='verified' then
        if payment_row.amount_received is distinct from p_amount_received
           or payment_row.payment_date is distinct from p_payment_date
           or payment_row.transaction_reference is distinct from btrim(p_transaction_reference) then
            raise exception 'Retry details do not match the verified assessment payment; use the authorised correction process.' using errcode='23514';
        end if;
    end if;
    if payment_row.status='paid' and payment_row.verification_status='verified' and previous_account is not null
       and previous_account<>account_row.id then
        raise exception 'This verified payment is already allocated to a different account; record a correction instead.' using errcode='23514';
    end if;
    result := public.verify_initial_assessment_payment(p_payment_id,p_amount_received,p_payment_date,p_transaction_reference,p_finance_note);
    payment_id := nullif(result->'payment'->>'id','')::uuid;
    if payment_id is null or payment_id<>p_payment_id or coalesce(result->'payment'->>'status','')<>'paid'
       or coalesce(result->'payment'->>'verification_status','')<>'verified' then
        raise exception 'Assessment verification did not return a verified payment.' using errcode='23514';
    end if;
    select currency,financial_account_id into payment_currency,previous_account from public.client_assessment_payments where id=payment_id for update;
    if payment_currency<>account_row.currency then raise exception 'Receiving account currency does not match the payment.' using errcode='22023'; end if;
    if previous_account is not null and previous_account<>account_row.id then
        raise exception 'This verified payment is already allocated to a different account; record a correction instead.' using errcode='23514';
    end if;
    update public.client_assessment_payments set financial_account_id=account_row.id where id=payment_id and verification_status='verified' and (financial_account_id is null or financial_account_id=account_row.id);
    if not exists (select 1 from public.client_assessment_payments where id=payment_id and financial_account_id=account_row.id) then
        raise exception 'Verified assessment payment could not be allocated.' using errcode='23514';
    end if;
    select * into strict payment_row from public.client_assessment_payments where id=payment_id;
    return result || jsonb_build_object('payment',to_jsonb(payment_row));
end;
$$;
revoke all on function public.verify_initial_assessment_payment_to_account(uuid,numeric,date,text,text,uuid) from public,anon,authenticated;
grant execute on function public.verify_initial_assessment_payment_to_account(uuid,numeric,date,text,text,uuid) to authenticated;

create or replace function public.verify_client_service_payment_request_to_account(
    p_request_id uuid,p_verification_key uuid,p_amount_received numeric,p_payment_method text,
    p_payment_reference text,p_payment_date date,p_finance_note text,p_financial_account_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare account_row public.finance_accounts%rowtype; result jsonb; payment_id uuid; payment_row public.client_service_payment_submissions%rowtype;
    previous_account uuid;
begin
    if auth.uid() is null or not private.has_finance_permission('finance.verify') then
        raise exception 'Finance verification permission is required.' using errcode='42501';
    end if;
    select * into account_row from public.finance_accounts where id=p_financial_account_id and status='active' for update;
    if account_row.id is null then raise exception 'Select an active receiving account.' using errcode='22023'; end if;
    perform 1 from public.client_service_payment_requests where id=p_request_id for update;
    if not found then raise exception 'Payment request not found.' using errcode='P0002'; end if;
    select * into payment_row from public.client_service_payment_submissions
      where request_id=p_request_id and (finance_verification_key=p_verification_key or submission_key=p_verification_key)
      for update;
    if found and payment_row.status='verified' and payment_row.financial_account_id is not null
       and payment_row.financial_account_id<>account_row.id then
        raise exception 'This verified payment is already allocated to a different account; record a correction instead.' using errcode='23514';
    end if;
    result := public.verify_client_service_payment_request(p_request_id,p_verification_key,p_amount_received,
        p_payment_method,p_payment_reference,p_payment_date,p_finance_note);
    payment_id := nullif(result->'payment'->>'id','')::uuid;
    if payment_id is null or coalesce(result->'payment'->>'status','')<>'verified'
       or result->'receipt' is null or result->'receipt'='null'::jsonb then
        raise exception 'Service payment verification did not return a verified payment and receipt.' using errcode='23514';
    end if;
    select * into payment_row from public.client_service_payment_submissions where id=payment_id for update;
    if payment_row.id is null or payment_row.status<>'verified' or payment_row.request_id is distinct from p_request_id then raise exception 'Verified service payment not found.' using errcode='23514'; end if;
    if payment_row.currency<>account_row.currency then raise exception 'Receiving account currency does not match the payment.' using errcode='22023'; end if;
    previous_account:=payment_row.financial_account_id;
    if previous_account is not null and previous_account<>account_row.id then
        raise exception 'This verified payment is already allocated to a different account; record a correction instead.' using errcode='23514';
    end if;
    update public.client_service_payment_submissions set financial_account_id=account_row.id where id=payment_id and status='verified' and (financial_account_id is null or financial_account_id=account_row.id);
    if not exists(select 1 from public.client_service_payment_submissions where id=payment_id and financial_account_id=account_row.id) then
        raise exception 'Verified service payment could not be allocated.' using errcode='23514';
    end if;
    select * into strict payment_row from public.client_service_payment_submissions where id=payment_id;
    return result || jsonb_build_object('payment',to_jsonb(payment_row));
end;
$$;
revoke all on function public.verify_client_service_payment_request_to_account(uuid,uuid,numeric,text,text,date,text,uuid) from public,anon,authenticated;
grant execute on function public.verify_client_service_payment_request_to_account(uuid,uuid,numeric,text,text,date,text,uuid) to authenticated;

-- Refunds are separate audited outflows linked to the verified source payment.
-- The original payment, request status, client access and issued receipt stay intact.
create or replace function public.record_finance_refund(
    p_source_type text, p_source_id uuid, p_financial_account_id uuid,
    p_amount numeric, p_refund_date date, p_payment_method text,
    p_external_reference text, p_reason text, p_notes text, p_idempotency_key uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare source_amount numeric; source_currency text; source_client_id uuid;
    source_division text; source_reference text; account_row public.finance_accounts%rowtype;
    already_refunded numeric; saved_id uuid; prior public.finance_adjustments%rowtype;
begin
    if auth.uid() is null or not private.has_finance_permission('finance.verify') then
        raise exception 'Finance verification permission is required.' using errcode='42501';
    end if;
    if p_source_type is null or p_source_type not in ('assessment_payment','service_payment') or p_source_id is null
       or p_amount is null or p_amount<=0 or p_amount<>round(p_amount,2)
       or p_refund_date is null or p_refund_date>current_date
       or p_payment_method is null or p_payment_method not in ('Bank Transfer','Mobile Money','Card','Cash','Other')
       or nullif(btrim(p_external_reference),'') is null
       or length(coalesce(p_external_reference,''))>200
       or nullif(btrim(p_reason),'') is null or length(coalesce(p_reason,''))>1000
       or length(coalesce(p_notes,''))>1000 or p_idempotency_key is null then
        raise exception 'Enter a valid source payment, amount, refund date, method, reference and reason.' using errcode='22023';
    end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_idempotency_key::text,0));
    select * into prior from public.finance_adjustments
      where source_type='refund' and source_id=p_idempotency_key::text;
    if found then
        if prior.related_source_type<>p_source_type or prior.related_source_id<>p_source_id::text
           or prior.amount<>p_amount or prior.entry_date<>p_refund_date
           or prior.financial_account_id<>p_financial_account_id
           or prior.payment_reference<>btrim(p_external_reference)
           or prior.payment_method is distinct from p_payment_method
           or prior.description is distinct from left('Refund: '||btrim(p_reason),240)
           or prior.remarks is distinct from (btrim(coalesce(p_notes,''))||case when nullif(btrim(coalesce(p_notes,'')),'') is null then '' else ' | ' end||'Reason: '||btrim(p_reason)) then
            raise exception 'This refund key was already used for a different transaction.' using errcode='23505';
        end if;
        return prior.id;
    end if;

    select * into account_row from public.finance_accounts
      where id=p_financial_account_id and status='active' for update;
    if account_row.id is null then raise exception 'Select an active refund account.' using errcode='22023'; end if;

    if p_source_type='assessment_payment' then
        select p.amount_received,p.currency,p.client_id,p.division_code,p.transaction_reference
          into source_amount,source_currency,source_client_id,source_division,source_reference
          from public.client_assessment_payments p
          where p.id=p_source_id and p.status='paid' and p.verification_status='verified' for update;
    else
        select p.amount_received,p.currency,p.client_id,r.division_code,p.transaction_reference
          into source_amount,source_currency,source_client_id,source_division,source_reference
          from public.client_service_payment_submissions p
          join public.client_service_payment_requests r on r.id=p.request_id
          where p.id=p_source_id and p.status='verified' for update of p,r;
    end if;
    if source_amount is null then raise exception 'The selected source payment is not verified or does not exist.' using errcode='22023'; end if;
    if account_row.currency<>source_currency then raise exception 'Refund account currency must match the source payment.' using errcode='22023'; end if;

    select coalesce(sum(a.amount),0) into already_refunded from public.finance_adjustments a
      where a.transaction_class='refund' and a.related_source_type=p_source_type
        and a.related_source_id=p_source_id::text;
    if p_amount>source_amount-already_refunded then
        raise exception 'Refund amount exceeds the remaining refundable amount.' using errcode='22023';
    end if;

    select c.full_name into source_reference from public.clients c where c.id=source_client_id;
    insert into public.finance_adjustments(
        entry_type,entry_date,category,description,amount,additional_amount,currency,
        payment_method,payment_reference,remarks,created_by,updated_by,division_code,
        transaction_class,financial_account_id,third_party_funds,source_type,source_id,
        counterparty,related_source_type,related_source_id
    ) values (
        'expense',p_refund_date,'refund_recovery',left('Refund: '||btrim(p_reason),240),p_amount,0,source_currency,
        p_payment_method,btrim(p_external_reference),btrim(coalesce(p_notes,''))||case when nullif(btrim(coalesce(p_notes,'')),'') is null then '' else ' | ' end||'Reason: '||btrim(p_reason),
        auth.uid(),auth.uid(),source_division,'refund',p_financial_account_id,false,'refund',p_idempotency_key::text,
        coalesce(source_reference,''),p_source_type,p_source_id::text
    ) returning id into saved_id;
    return saved_id;
end;
$$;
revoke all on function public.record_finance_refund(text,uuid,uuid,numeric,date,text,text,text,text,uuid) from public,anon,authenticated;
grant execute on function public.record_finance_refund(text,uuid,uuid,numeric,date,text,text,text,text,uuid) to authenticated;

-- Keep the finance ledger in sync with its authoritative source records.
create or replace function private.sync_finance_source_transaction()
returns trigger language plpgsql security definer set search_path = '' as $$
declare row_data jsonb := to_jsonb(new); source_name text := tg_table_name;
    request_data jsonb;
    paid boolean; amount_value numeric; currency_value text; date_value date; account_value uuid;
    client_value uuid; reference_value text; description_value text; class_value text := 'operating_income';
    division_value text; category_value text; source_type_value text;
begin
    if source_name='client_assessment_payments' then
        paid := row_data->>'status'='paid' and row_data->>'verification_status'='verified';
        amount_value := nullif(row_data->>'amount_received','')::numeric;
        currency_value := row_data->>'currency'; date_value := coalesce(nullif(row_data->>'payment_date','')::date, (row_data->>'verified_at')::timestamptz::date);
        account_value := nullif(row_data->>'financial_account_id','')::uuid; client_value := nullif(row_data->>'client_id','')::uuid;
        reference_value := coalesce(row_data->>'transaction_reference',row_data->>'reference','');
        description_value := coalesce(row_data->>'purpose','Initial assessment payment');
        division_value := nullif(row_data->>'division_code',''); source_type_value := 'assessment_payment';
    elsif source_name='finance_adjustments' then
        amount_value := coalesce(nullif(row_data->>'amount','')::numeric,0)+coalesce(nullif(row_data->>'additional_amount','')::numeric,0);
        currency_value := row_data->>'currency'; date_value := (row_data->>'entry_date')::date;
        account_value := nullif(row_data->>'financial_account_id','')::uuid;
        reference_value := coalesce(row_data->>'payment_reference',''); description_value := row_data->>'description';
        class_value := case row_data->>'transaction_class' when 'owner_contribution' then 'owner_contribution'
            when 'owner_withdrawal' then 'owner_withdrawal' when 'third_party' then
                case row_data->>'entry_type' when 'income' then 'third_party_receipt' else 'third_party_disbursement' end
            when 'refund' then 'refund' when 'correction' then 'correction'
            else case row_data->>'entry_type' when 'income' then 'operating_income' else 'operating_expense' end end;
        division_value := nullif(row_data->>'division_code',''); category_value := row_data->>'category';
        source_type_value := 'finance_adjustment'; paid := true;
    else
        paid := row_data->>'status'='verified'; amount_value := nullif(row_data->>'amount_received','')::numeric;
        currency_value := row_data->>'currency'; date_value := coalesce(nullif(row_data->>'payment_date','')::date,(row_data->>'verified_at')::timestamptz::date);
        account_value := nullif(row_data->>'financial_account_id','')::uuid; client_value := nullif(row_data->>'client_id','')::uuid;
        reference_value := coalesce(row_data->>'transaction_reference','');
        select to_jsonb(r) into request_data from public.client_service_payment_requests r
            where r.id=(row_data->>'request_id')::uuid;
        description_value := coalesce(request_data->>'title','Verified service payment');
        division_value := coalesce(nullif(row_data->>'division_code',''),nullif(request_data->>'division_code',''));
        category_value := coalesce(request_data->>'payment_purpose',request_data->>'purpose','service_payment');
        source_type_value := 'service_payment';
    end if;
    if not coalesce(paid,false) or amount_value is null or amount_value<=0 or currency_value is null or date_value is null then
        update public.finance_account_transactions
        set is_voided=true,void_reason='Source payment is no longer verified or financially eligible.'
        where source_type=source_type_value and source_id=row_data->>'id' and movement_role='primary'
          and not is_voided;
        return new;
    end if;
    if source_name='finance_adjustments' then
        perform private.finance_account_movement(account_value,date_value,
            case when class_value in ('operating_income','owner_contribution','third_party_receipt')
                      or (class_value='correction' and row_data->>'entry_type'='income')
                 then 'inflow' else 'outflow' end,
            class_value,division_value,coalesce(category_value,''),description_value,amount_value,currency_value,reference_value,
            source_type_value,row_data->>'id','primary',null,client_value,'','','','',null,null,null,coalesce(row_data->>'remarks',''));
    else
        perform private.finance_account_movement(account_value,date_value,'inflow',class_value,division_value,coalesce(category_value,''),
            description_value,amount_value,currency_value,reference_value,source_type_value,row_data->>'id','primary',null,
            client_value,'','','','',null,null,null,coalesce(row_data->>'finance_note',row_data->>'verification_note',''));
    end if;
    return new;
end;
$$;
revoke all on function private.sync_finance_source_transaction() from public,anon,authenticated;

drop trigger if exists finance_sync_assessment_payment on public.client_assessment_payments;
create trigger finance_sync_assessment_payment after insert or update on public.client_assessment_payments
    for each row execute function private.sync_finance_source_transaction();
drop trigger if exists finance_sync_adjustment on public.finance_adjustments;
create trigger finance_sync_adjustment after insert or update on public.finance_adjustments
    for each row execute function private.sync_finance_source_transaction();
drop trigger if exists finance_sync_service_payment on public.client_service_payment_submissions;
create trigger finance_sync_service_payment after insert or update on public.client_service_payment_submissions
    for each row execute function private.sync_finance_source_transaction();

commit;
