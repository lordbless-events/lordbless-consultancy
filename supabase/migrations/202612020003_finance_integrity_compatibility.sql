-- Assignment 003A targeted compatibility replacements.
-- Apply only after 202612020001 and 202612020002 and their prerequisites.
-- No historical payment, receipt, category, client or journey rows are deleted.

begin;

do $$
begin
    if to_regclass('public.finance_accounts') is null
       or to_regclass('public.finance_payment_catalogue') is null
       or to_regclass('public.client_service_payment_request_items') is null
       or to_regclass('public.autos_customer_quotes') is null
       or to_regclass('public.autos_logistics_statements') is null
       or to_regclass('public.autos_payment_requests') is null
       or to_regprocedure('public.verify_client_service_payment_request(uuid,uuid,numeric,text,text,date,text)') is null
       or to_regprocedure('public.verify_client_service_payment(uuid,text,numeric,text)') is null
       or to_regprocedure('public.create_autos_customer_quote(uuid,uuid,text,numeric,numeric)') is null
       or to_regprocedure('public.create_autos_logistics_statement(uuid,uuid,text,text,jsonb)') is null
       or to_regprocedure('public.create_autos_payment_request(uuid,uuid,text,text,text,numeric,text,text,uuid,uuid)') is null
       or to_regprocedure('public.create_client_service_payment_request(uuid,uuid,text,text,text,text,text,text,text,text,uuid,numeric,numeric,numeric,numeric,text,date,text,text)') is null then
        raise exception 'Apply and verify the finance accounting, catalogue and central payment prerequisites first.';
    end if;
end;
$$;

-- CNY is an explicit transaction currency for AUTOS. Existing GHS/EUR/USD
-- values and assessment-payment currency rules remain unchanged.
alter table public.autos_customer_quotes
    drop constraint if exists autos_customer_quotes_currency_check,
    add constraint autos_customer_quotes_currency_check check (currency in ('EUR','USD','GHS','CNY'));
alter table public.autos_logistics_statements
    drop constraint if exists autos_logistics_statements_currency_check,
    add constraint autos_logistics_statements_currency_check check (currency in ('EUR','USD','GHS','CNY'));
alter table public.autos_payment_requests
    drop constraint if exists autos_payment_requests_currency_check,
    add constraint autos_payment_requests_currency_check check (currency in ('EUR','USD','GHS','CNY'));

-- The original AUTOS RPCs are retained verbatim apart from their explicit
-- currency allowlist. Fail closed if deployed source differs unexpectedly.
do $$
declare function_name text; signature text; definition text; revised text;
begin
    for function_name, signature in
        select * from (values
            ('create_autos_customer_quote','public.create_autos_customer_quote(uuid,uuid,text,numeric,numeric)'),
            ('create_autos_logistics_statement','public.create_autos_logistics_statement(uuid,uuid,text,text,jsonb)'),
            ('create_autos_payment_request','public.create_autos_payment_request(uuid,uuid,text,text,text,numeric,text,text,uuid,uuid)')
        ) as functions(function_name,signature)
    loop
        if to_regprocedure(signature) is null then
            raise exception 'Required AUTOS function is missing: %', signature;
        end if;
        select pg_get_functiondef(to_regprocedure(signature)) into definition;
        revised := replace(definition, 'p_currency not in (''EUR'',''USD'',''GHS'')', 'p_currency not in (''EUR'',''USD'',''GHS'',''CNY'')');
        if revised = definition then
            raise exception 'Expected AUTOS currency validation was not found in %.', signature;
        end if;
        execute revised;
    end loop;
end;
$$;

-- Preserve the existing request API and validations while allowing CNY.
create or replace function public.create_client_service_payment_request(
    p_client_id uuid,p_request_key uuid,p_request_type text,p_purpose text,p_title text,
    p_description text,p_service text,p_transaction_title text,p_destination text,
    p_transaction_id text,p_journey_id uuid,p_subtotal numeric,p_discount numeric,p_tax numeric,
    p_amount numeric,p_currency text,p_due_date date,p_payment_instructions text,p_admin_note text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare saved public.client_service_payment_requests%rowtype;
begin
    if auth.uid() is null or not private.has_finance_permission('finance.requests') then
        raise exception 'Finance request permission is required for this client.' using errcode='42501';
    end if;
    if p_request_key is null or p_client_id is null or nullif(btrim(p_title),'') is null
       or p_currency not in ('EUR','USD','GHS','CNY')
       or p_subtotal is null or p_discount is null or p_tax is null or p_amount is null
       or p_subtotal<=0 or p_discount<0 or p_tax<0 or p_amount<=0
       or p_subtotal<>round(p_subtotal,2) or p_discount<>round(p_discount,2)
       or p_tax<>round(p_tax,2) or p_amount<>round(p_amount,2)
       or p_amount<>p_subtotal-p_discount+p_tax
       or length(p_title)>240 or length(coalesce(p_description,''))>4000
       or length(coalesce(p_payment_instructions,''))>4000 or length(coalesce(p_admin_note,''))>4000 then
        raise exception 'Enter a valid payment request and supported currency.' using errcode='22023';
    end if;
    if p_journey_id is not null and not exists (
        select 1 from public.client_journeys j where j.id=p_journey_id and j.client_id=p_client_id
          and not private.is_autos_journey(j.id)
    ) then raise exception 'The selected journey does not belong to this client.' using errcode='23514'; end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(auth.uid()::text||':'||p_request_key::text,0));
    select * into saved from public.client_service_payment_requests r
        where r.created_by=auth.uid() and r.request_key=p_request_key for update;
    if found then
        if saved.client_id is distinct from p_client_id or saved.journey_id is distinct from p_journey_id
           or saved.amount is distinct from p_amount or saved.currency is distinct from p_currency
           or saved.title is distinct from btrim(p_title) or saved.service is distinct from coalesce(p_service,'')
           or saved.subtotal is distinct from p_subtotal or saved.discount is distinct from p_discount or saved.tax is distinct from p_tax
           or saved.request_type is distinct from coalesce(nullif(btrim(p_request_type),''),'Service Fee')
           or saved.purpose is distinct from nullif(btrim(p_purpose),'')
           or saved.description is distinct from coalesce(p_description,'')
           or saved.transaction_title is distinct from coalesce(p_transaction_title,'')
           or saved.destination is distinct from coalesce(p_destination,'')
           or saved.transaction_id is distinct from p_transaction_id
           or saved.due_date is distinct from p_due_date
           or saved.payment_instructions is distinct from coalesce(p_payment_instructions,'')
           or saved.admin_note is distinct from coalesce(p_admin_note,'') then
            raise exception 'This request key already belongs to a different or subsequently edited request.' using errcode='23505';
        end if;
        return to_jsonb(saved);
    end if;
    insert into public.client_service_payment_requests(
        client_id,journey_id,request_key,reference,request_type,purpose,title,description,service,
        transaction_title,destination,transaction_id,subtotal,discount,tax,amount,currency,due_date,
        payment_instructions,admin_note,created_by
    ) values (
        p_client_id,p_journey_id,p_request_key,
        'LBC-PAY-'||to_char(now(),'YY')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)),
        coalesce(nullif(btrim(p_request_type),''),'Service Fee'),nullif(btrim(p_purpose),''),btrim(p_title),
        coalesce(p_description,''),coalesce(p_service,''),coalesce(p_transaction_title,''),
        coalesce(p_destination,''),p_transaction_id,p_subtotal,p_discount,p_tax,p_amount,p_currency,
        p_due_date,coalesce(p_payment_instructions,''),coalesce(p_admin_note,''),auth.uid()
    ) on conflict (created_by,request_key) do update set request_key=excluded.request_key returning * into saved;
    insert into public.client_service_payment_history(request_id,actor_id,event,new_status,details)
    select saved.id,auth.uid(),'request_created',saved.status,
        jsonb_build_object('reference',saved.reference,'amount',saved.amount,'currency',saved.currency)
    where not exists(select 1 from public.client_service_payment_history h where h.request_id=saved.id and h.event='request_created');
    return to_jsonb(saved);
end;
$$;
revoke all on function public.create_client_service_payment_request(uuid,uuid,text,text,text,text,text,text,text,text,uuid,numeric,numeric,numeric,numeric,text,date,text,text) from public,anon,authenticated;
grant execute on function public.create_client_service_payment_request(uuid,uuid,text,text,text,text,text,text,text,text,uuid,numeric,numeric,numeric,numeric,text,date,text,text) to authenticated;

-- Explicit, permanent catalogue codes are linked transactionally with new
-- requests. The free-text service remains its historical display snapshot.
create or replace function public.create_client_service_payment_request_with_catalogue(
    p_client_id uuid,p_request_key uuid,p_request_type text,p_purpose text,p_title text,
    p_description text,p_service text,p_transaction_title text,p_destination text,
    p_transaction_id text,p_journey_id uuid,p_subtotal numeric,p_discount numeric,p_tax numeric,
    p_amount numeric,p_currency text,p_due_date date,p_payment_instructions text,p_admin_note text,
    p_catalogue_service_codes text[],
    p_division_code text default null, p_payment_purpose text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare saved jsonb; v_request_id uuid; code text; service_row public.finance_payment_catalogue%rowtype;
    v_existing_id uuid; v_existing_codes text[]; v_requested_codes text[];
    v_division text := nullif(upper(btrim(p_division_code)),'');
    v_purpose text := nullif(lower(btrim(p_payment_purpose)),'');
begin
    if auth.uid() is null or not private.has_finance_permission('finance.requests') then
        raise exception 'Finance request permission is required for this client.' using errcode='42501';
    end if;
    if v_division is not null and v_division not in ('EDU','CAR','BUS','TRV','GLD','AUT','DIG','ADM') then
        raise exception 'Choose a supported commercial division.' using errcode='22023';
    end if;
    if v_purpose is null then
        v_purpose := replace(replace(lower(btrim(p_purpose)),' ','_'),'-','_');
        if v_purpose is null or v_purpose not in ('full_payment','initial_payment','deposit','instalment','balance_payment','additional_service') then
            v_purpose := 'full_payment';
        end if;
    elsif v_purpose not in ('full_payment','initial_payment','deposit','instalment','balance_payment','additional_service') then
        raise exception 'Choose a supported payment purpose.' using errcode='22023';
    end if;
    if coalesce(cardinality(p_catalogue_service_codes),0)<>(select count(distinct code_value) from unnest(p_catalogue_service_codes) as codes(code_value)) then
        raise exception 'Catalogue service codes must be unique and non-null.' using errcode='22023';
    end if;
    select coalesce(array_agg(code_value order by code_value),array[]::text[]) into v_requested_codes
        from unnest(p_catalogue_service_codes) as codes(code_value);
    -- Serialize creation and retries of the same request key before checking existing links.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(auth.uid()::text||':'||p_request_key::text,0));
    select r.id into v_existing_id from public.client_service_payment_requests r
        where r.created_by=auth.uid() and r.request_key=p_request_key for update;
    saved:=public.create_client_service_payment_request(p_client_id,p_request_key,p_request_type,p_purpose,
        p_title,p_description,p_service,p_transaction_title,p_destination,p_transaction_id,p_journey_id,
        p_subtotal,p_discount,p_tax,p_amount,p_currency,p_due_date,p_payment_instructions,p_admin_note);
    v_request_id:=nullif(saved->>'id','')::uuid;
    if v_request_id is null then raise exception 'Payment request creation returned no request ID.' using errcode='23514'; end if;
    if v_existing_id is not null then
        select coalesce(array_agg(i.service_code order by i.service_code),array[]::text[]) into v_existing_codes
        from public.client_service_payment_request_items i where i.request_id=v_request_id and i.is_current;
        if v_existing_codes is distinct from v_requested_codes
           or (v_division is not null and saved->>'division_code' is distinct from v_division)
           or (p_payment_purpose is not null and saved->>'payment_purpose' is distinct from v_purpose) then
            raise exception 'This request key has already been used with different catalogue or classification information.' using errcode='23505';
        end if;
        return saved || jsonb_build_object('catalogue_service_codes',to_jsonb(v_existing_codes));
    end if;
    update public.client_service_payment_requests r set division_code=v_division,payment_purpose=v_purpose
      where r.id=v_request_id returning to_jsonb(r) into saved;
    if coalesce(cardinality(p_catalogue_service_codes),0)>0 then
        foreach code in array p_catalogue_service_codes loop
            select * into service_row from public.finance_payment_catalogue
              where service_code=code and status='active';
            if not found then raise exception 'Unknown or archived catalogue service code: %',code using errcode='23514'; end if;
            insert into public.client_service_payment_request_items(request_id,service_code,label_snapshot,category_snapshot)
            values(v_request_id,service_row.service_code,service_row.label,service_row.category)
            on conflict (request_id,service_code) where is_current do nothing;
        end loop;
    end if;
    return saved || jsonb_build_object('catalogue_service_codes',coalesce((
        select jsonb_agg(i.service_code order by i.service_code) from public.client_service_payment_request_items i
        where i.request_id=v_request_id and i.is_current),'[]'::jsonb));
end;
$$;
revoke all on function public.create_client_service_payment_request_with_catalogue(uuid,uuid,text,text,text,text,text,text,text,text,uuid,numeric,numeric,numeric,numeric,text,date,text,text,text[],text,text) from public,anon,authenticated;
grant execute on function public.create_client_service_payment_request_with_catalogue(uuid,uuid,text,text,text,text,text,text,text,text,uuid,numeric,numeric,numeric,numeric,text,date,text,text,text[],text,text) to authenticated;

-- CNY-capable versioned edit RPC with optimistic concurrency and append-only
-- catalogue relationship history. The prior edit RPC remains for older callers.
create or replace function public.update_client_service_payment_request_with_catalogue(
    p_request_id uuid,p_expected_updated_at timestamptz,p_title text,p_description text,p_service text,
    p_transaction_title text,p_destination text,p_subtotal numeric,p_discount numeric,p_tax numeric,
    p_amount numeric,p_currency text,p_due_date date,p_payment_instructions text,p_admin_note text,
    p_catalogue_service_codes text[],
    p_division_code text default null, p_payment_purpose text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare current_request public.client_service_payment_requests%rowtype;
    updated_request public.client_service_payment_requests%rowtype; code text;
    service_row public.finance_payment_catalogue%rowtype; old_codes jsonb; new_codes jsonb;
    v_division text := nullif(upper(btrim(p_division_code)),'');
    v_purpose text := nullif(lower(btrim(p_payment_purpose)),'');
begin
    if auth.uid() is null or not private.has_finance_permission('finance.requests') then
        raise exception 'Finance request permission is required.' using errcode='42501';
    end if;
    if v_division is not null and v_division not in ('EDU','CAR','BUS','TRV','GLD','AUT','DIG','ADM') then
        raise exception 'Choose a supported commercial division.' using errcode='22023';
    end if;
    if v_purpose is not null and v_purpose not in ('full_payment','initial_payment','deposit','instalment','balance_payment','additional_service') then
        raise exception 'Choose a supported payment purpose.' using errcode='22023';
    end if;
    select * into current_request from public.client_service_payment_requests where id=p_request_id for update;
    if not found then raise exception 'Payment request not found or access denied.' using errcode='42501'; end if;
    if current_request.updated_at is distinct from p_expected_updated_at then
        raise exception 'This payment request changed while it was being edited. Reload and try again.' using errcode='40001';
    end if;
    if current_request.status not in ('requested','rejected') or exists(
        select 1 from public.client_service_payment_submissions p
        where p.request_id=current_request.id and p.status in ('submitted','verified')
    ) then raise exception 'A payment request cannot be edited after a payment has been submitted or verified.' using errcode='22023'; end if;
    if nullif(btrim(p_title),'') is null or p_currency not in ('EUR','USD','GHS','CNY')
       or p_subtotal is null or p_discount is null or p_tax is null or p_amount is null
       or p_subtotal<=0 or p_discount<0 or p_tax<0 or p_amount<=0
       or p_subtotal<>round(p_subtotal,2) or p_discount<>round(p_discount,2)
       or p_tax<>round(p_tax,2) or p_amount<>round(p_amount,2) or p_amount<>p_subtotal-p_discount+p_tax
       or length(p_title)>240 or length(coalesce(p_description,''))>4000
       or length(coalesce(p_payment_instructions,''))>4000 or length(coalesce(p_admin_note,''))>4000 then
        raise exception 'Enter a valid payment request and supported currency.' using errcode='22023';
    end if;
    select coalesce(jsonb_agg(i.service_code order by i.service_code),'[]'::jsonb) into old_codes
      from public.client_service_payment_request_items i where i.request_id=p_request_id and i.is_current;
    if p_catalogue_service_codes is null and jsonb_array_length(old_codes)>0
       and current_request.service is distinct from coalesce(p_service,'') then
        raise exception 'Provide explicit catalogue codes when changing a catalogued service.' using errcode='22023';
    end if;
    update public.client_service_payment_requests set title=btrim(p_title),description=coalesce(p_description,''),
      service=coalesce(p_service,''),transaction_title=coalesce(p_transaction_title,''),destination=coalesce(p_destination,''),
      subtotal=p_subtotal,discount=p_discount,tax=p_tax,amount=p_amount,currency=p_currency,due_date=p_due_date,
      payment_instructions=coalesce(p_payment_instructions,''),admin_note=coalesce(p_admin_note,''),
      division_code=coalesce(v_division,current_request.division_code),
      payment_purpose=coalesce(v_purpose,current_request.payment_purpose),updated_at=now()
      where id=p_request_id returning * into updated_request;
    if p_catalogue_service_codes is not null then
        update public.client_service_payment_request_items set is_current=false
          where request_id=p_request_id and is_current;
        if coalesce(cardinality(p_catalogue_service_codes),0)>0 then
            if cardinality(p_catalogue_service_codes)<>(select count(distinct code_value) from unnest(p_catalogue_service_codes) as codes(code_value)) then
                raise exception 'Catalogue service codes must be unique.' using errcode='22023';
            end if;
            foreach code in array p_catalogue_service_codes loop
                select * into service_row from public.finance_payment_catalogue where service_code=code and status='active';
                if not found then raise exception 'Unknown or archived catalogue service code: %',code using errcode='23514'; end if;
                insert into public.client_service_payment_request_items(request_id,service_code,label_snapshot,category_snapshot)
                values(p_request_id,code,service_row.label,service_row.category);
            end loop;
        end if;
    end if;
    select coalesce(jsonb_agg(i.service_code order by i.service_code),'[]'::jsonb) into new_codes
      from public.client_service_payment_request_items i where i.request_id=p_request_id and i.is_current;
    insert into public.client_service_payment_history(request_id,actor_id,event,previous_status,new_status,details)
    values(p_request_id,auth.uid(),'request_edited',current_request.status,updated_request.status,
      jsonb_build_object('previous',jsonb_build_object('title',current_request.title,'description',current_request.description,'service',current_request.service,'transaction_title',current_request.transaction_title,'due_date',current_request.due_date,'amount',current_request.amount,'currency',current_request.currency,'catalogue_service_codes',old_codes,'division_code',current_request.division_code,'payment_purpose',current_request.payment_purpose),
        'current',jsonb_build_object('title',updated_request.title,'description',updated_request.description,'service',updated_request.service,'transaction_title',updated_request.transaction_title,'due_date',updated_request.due_date,'amount',updated_request.amount,'currency',updated_request.currency,'catalogue_service_codes',new_codes,'division_code',updated_request.division_code,'payment_purpose',updated_request.payment_purpose)));
    return to_jsonb(updated_request)||jsonb_build_object('catalogue_service_codes',new_codes);
end;
$$;
revoke all on function public.update_client_service_payment_request_with_catalogue(uuid,timestamptz,text,text,text,text,text,numeric,numeric,numeric,numeric,text,date,text,text,text[],text,text) from public,anon,authenticated;
grant execute on function public.update_client_service_payment_request_with_catalogue(uuid,timestamptz,text,text,text,text,text,numeric,numeric,numeric,numeric,text,date,text,text,text[],text,text) to authenticated;

-- Keep the existing edit API for legacy callers; preserve catalogue links and metadata.
-- Changing the service of a catalogued request requires the catalogue-aware API.
create or replace function public.update_client_service_payment_request(
    p_request_id uuid,p_expected_updated_at timestamptz,p_title text,p_description text,p_service text,
    p_transaction_title text,p_destination text,p_subtotal numeric,p_discount numeric,p_tax numeric,
    p_amount numeric,p_currency text,p_due_date date,p_payment_instructions text,p_admin_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
    return public.update_client_service_payment_request_with_catalogue(
        p_request_id,p_expected_updated_at,p_title,p_description,p_service,p_transaction_title,p_destination,
        p_subtotal,p_discount,p_tax,p_amount,p_currency,p_due_date,p_payment_instructions,p_admin_note,null::text[],null::text,null::text);
end;
$$;
revoke all on function public.update_client_service_payment_request(uuid,timestamptz,text,text,text,text,text,numeric,numeric,numeric,numeric,text,date,text,text) from public,anon,authenticated;
grant execute on function public.update_client_service_payment_request(uuid,timestamptz,text,text,text,text,text,numeric,numeric,numeric,numeric,text,date,text,text) to authenticated;

-- Finance's direct verification retries are resolved before paid/cancelled
-- rejection. A same-request pending client submission is upgraded in place;
-- its original submission data is retained in payment history.
create or replace function public.verify_client_service_payment_request(
    p_request_id uuid,p_verification_key uuid,p_amount_received numeric,p_payment_method text,
    p_payment_reference text,p_payment_date date,p_finance_note text default ''
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare request_row public.client_service_payment_requests%rowtype;
    payment_row public.client_service_payment_submissions%rowtype;
    saved_receipt public.client_service_payment_receipts%rowtype;
    total_received numeric(14,2); previous_status text; reviewer_name text; saved_reference text;
    reused_pending boolean:=false; prior_details jsonb; payment_previous_status text:='new';
begin
    if auth.uid() is null or not private.has_finance_permission('finance.verify') then
        raise exception 'Finance verification permission is required.' using errcode='42501';
    end if;
    if p_request_id is null or p_verification_key is null or p_amount_received is null or p_amount_received<=0
       or p_amount_received<>round(p_amount_received,2)
       or p_payment_method not in ('Bank Transfer','Mobile Money','Card','Cash','Other')
       or p_payment_date is null or p_payment_date>current_date or length(coalesce(p_payment_reference,''))>200
       or length(coalesce(p_finance_note,''))>4000 then
        raise exception 'Enter a valid received amount, payment method, reference, date and note.' using errcode='22023';
    end if;
    saved_reference:=coalesce(nullif(btrim(p_payment_reference),''),'FINANCE-'||p_verification_key::text);
    select * into request_row from public.client_service_payment_requests where id=p_request_id for update;
    if not found then raise exception 'Payment request not found.' using errcode='P0002'; end if;

    select * into payment_row from public.client_service_payment_submissions
      where request_id=request_row.id and (finance_verification_key=p_verification_key or submission_key=p_verification_key)
      for update;
    if found and payment_row.status='verified' then
        if payment_row.amount_received<>p_amount_received or payment_row.payment_method<>p_payment_method
           or payment_row.payment_date<>p_payment_date or payment_row.transaction_reference<>saved_reference then
            raise exception 'This verification key was already used for a different payment.' using errcode='23505';
        end if;
        select * into saved_receipt from public.client_service_payment_receipts where payment_id=payment_row.id;
        if saved_receipt.id is null then raise exception 'Verified payment receipt is missing; use the authorised receipt repair process.' using errcode='23514'; end if;
        return jsonb_build_object('payment',to_jsonb(payment_row),'receipt',to_jsonb(saved_receipt),'already_verified',true);
    end if;
    if request_row.status in ('paid','cancelled') then
        raise exception 'Payment request is settled or cancelled and cannot accept a new payment.' using errcode='22023';
    end if;
    select coalesce(sum(p.amount_received),0) into total_received from public.client_service_payment_submissions p
      where p.request_id=request_row.id and p.status='verified';
    if p_amount_received>request_row.amount-total_received then
        raise exception 'Received amount exceeds the outstanding request balance.' using errcode='22023';
    end if;
    select nullif(btrim(sp.display_name),'') into reviewer_name from public.staff_profiles sp where sp.user_id=auth.uid();
    previous_status:=request_row.status;
    if payment_row.id is null then
        select * into payment_row from public.client_service_payment_submissions p
          where p.client_id=request_row.client_id and lower(p.transaction_reference)=lower(saved_reference)
            and p.status='submitted' for update;
        if found then
            if payment_row.request_id<>request_row.id then
                raise exception 'This payment reference is pending against a different request.' using errcode='23505';
            end if;
            reused_pending:=true;
            prior_details:=jsonb_build_object('existing_submission_id',payment_row.id,'amount_submitted',payment_row.amount_submitted,
                'payment_method',payment_row.payment_method,'transaction_reference',payment_row.transaction_reference,
                'payment_date',payment_row.payment_date,'status',payment_row.status);
        else
            if exists(select 1 from public.client_service_payment_submissions p where p.client_id=request_row.client_id
              and lower(p.transaction_reference)=lower(saved_reference) and p.status='verified') then
                raise exception 'This payment reference has already been verified.' using errcode='23505';
            end if;
            insert into public.client_service_payment_submissions(request_id,client_id,submission_key,finance_verification_key,
                amount_submitted,amount_received,currency,payment_method,transaction_reference,payment_date,status,
                verified_by,verified_by_name,verified_at,verification_note)
            values(request_row.id,request_row.client_id,p_verification_key,p_verification_key,p_amount_received,
                p_amount_received,request_row.currency,p_payment_method,saved_reference,p_payment_date,'verified',auth.uid(),
                coalesce(reviewer_name,'Finance'),now(),coalesce(btrim(p_finance_note),'')) returning * into payment_row;
        end if;
    elsif payment_row.status<>'submitted' then
        raise exception 'This verification key is already associated with a non-pending payment.' using errcode='23505';
    else
        payment_previous_status:=payment_row.status;
        reused_pending:=true;
        prior_details:=jsonb_build_object('existing_submission_id',payment_row.id,'amount_submitted',payment_row.amount_submitted,
            'payment_method',payment_row.payment_method,'transaction_reference',payment_row.transaction_reference,
            'payment_date',payment_row.payment_date,'status',payment_row.status);
    end if;
    if reused_pending then payment_previous_status:='submitted'; end if;
    if reused_pending or payment_row.id is not null and payment_row.status='submitted' then
        update public.client_service_payment_submissions set finance_verification_key=p_verification_key,
            amount_received=p_amount_received,payment_method=p_payment_method,transaction_reference=saved_reference,
            payment_date=p_payment_date,status='verified',verified_by=auth.uid(),verified_by_name=coalesce(reviewer_name,'Finance'),
            verified_at=now(),verification_note=coalesce(btrim(p_finance_note),'')
        where id=payment_row.id returning * into payment_row;
        if exists(select 1 from public.client_service_payment_submissions where finance_verification_key=p_verification_key and id<>payment_row.id) then
            raise exception 'This verification key has already been used.' using errcode='23505';
        end if;
    end if;
    insert into public.client_service_payment_receipts(payment_id,request_id,client_id,receipt_number,amount_paid,currency,
        payment_method,payment_reference,payment_date,issued_by,issued_by_name,notes)
    values(payment_row.id,request_row.id,request_row.client_id,
        'LBC-RCP-'||to_char(now(),'YYYY')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)),
        p_amount_received,request_row.currency,p_payment_method,saved_reference,p_payment_date,auth.uid(),coalesce(reviewer_name,'Finance'),
        coalesce(btrim(p_finance_note),'')) on conflict(payment_id) do nothing returning * into saved_receipt;
    if saved_receipt.id is null then select * into saved_receipt from public.client_service_payment_receipts where payment_id=payment_row.id; end if;
    insert into public.client_service_payment_history(request_id,payment_id,actor_id,event,previous_status,new_status,details)
    values(request_row.id,payment_row.id,auth.uid(),'payment_verified',payment_previous_status,'verified',
      jsonb_build_object('amount_received',p_amount_received,'currency',request_row.currency,'receipt_number',saved_receipt.receipt_number,
        'finance_note',coalesce(btrim(p_finance_note),''),'reused_pending_submission',reused_pending,'prior_submission',prior_details));
    select coalesce(sum(p.amount_received),0) into total_received from public.client_service_payment_submissions p
      where p.request_id=request_row.id and p.status='verified';
    update public.client_service_payment_requests set status=case when total_received>=amount then 'paid' else 'partially_paid' end,
      updated_at=now() where id=request_row.id returning * into request_row;
    if request_row.status is distinct from previous_status then
        insert into public.client_service_payment_history(request_id,payment_id,actor_id,event,previous_status,new_status)
        values(request_row.id,payment_row.id,auth.uid(),'request_status_changed',previous_status,request_row.status);
    end if;
    return jsonb_build_object('payment',to_jsonb(payment_row),'request',to_jsonb(request_row),'receipt',to_jsonb(saved_receipt),'already_verified',false);
end;
$$;
revoke all on function public.verify_client_service_payment_request(uuid,uuid,numeric,text,text,date,text) from public,anon,authenticated;
grant execute on function public.verify_client_service_payment_request(uuid,uuid,numeric,text,text,date,text) to authenticated;

-- Legacy submission review remains usable for historical records but cannot
-- over-verify or reopen settled/cancelled requests.
create or replace function public.verify_client_service_payment(
    p_payment_id uuid,p_action text,p_amount_received numeric,p_finance_note text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare payment_row public.client_service_payment_submissions%rowtype;
    request_row public.client_service_payment_requests%rowtype; saved_receipt public.client_service_payment_receipts%rowtype;
    reviewer_name text; received_total numeric(14,2); balance numeric(14,2); previous_status text;
begin
    if auth.uid() is null or not private.has_finance_permission('finance.verify') then
        raise exception 'Finance verification permission is required.' using errcode='42501';
    end if;
    if p_action not in ('verified','rejected') or (p_action='rejected' and nullif(btrim(p_finance_note),'') is null)
       or length(coalesce(p_finance_note,''))>4000 then raise exception 'Choose verification or provide a rejection reason.' using errcode='22023'; end if;
    select * into payment_row from public.client_service_payment_submissions where id=p_payment_id;
    if not found then raise exception 'Payment submission was not found.' using errcode='P0002'; end if;
    select * into request_row from public.client_service_payment_requests where id=payment_row.request_id for update;
    select * into payment_row from public.client_service_payment_submissions where id=p_payment_id for update;
    if not found or payment_row.request_id is distinct from request_row.id then
        raise exception 'Payment submission changed during verification.' using errcode='40001';
    end if;
    if payment_row.status='verified' then
        select * into saved_receipt from public.client_service_payment_receipts where payment_id=payment_row.id;
        if saved_receipt.id is null then raise exception 'Verified payment receipt is missing; use the authorised receipt repair process.' using errcode='23514'; end if;
        return jsonb_build_object('payment',to_jsonb(payment_row),'receipt',to_jsonb(saved_receipt),'already_verified',true);
    end if;
    if payment_row.status<>'submitted' then raise exception 'Only a submitted payment can be reviewed.' using errcode='22023'; end if;
    select nullif(btrim(sp.display_name),'') into reviewer_name from public.staff_profiles sp where sp.user_id=auth.uid();
    previous_status:=request_row.status;
    if p_action='verified' then
        if request_row.status in ('paid','cancelled') then raise exception 'Settled or cancelled requests cannot accept another submission.' using errcode='22023'; end if;
        if p_amount_received is null or p_amount_received<=0 or p_amount_received<>round(p_amount_received,2)
           or p_amount_received>payment_row.amount_submitted then
            raise exception 'Verified amount must be positive, have two-decimal precision and not exceed the submitted amount.' using errcode='22023';
        end if;
        select coalesce(sum(p.amount_received),0) into received_total from public.client_service_payment_submissions p
          where p.request_id=request_row.id and p.status='verified';
        balance:=request_row.amount-received_total;
        if p_amount_received>balance then raise exception 'Verified amount exceeds the remaining request balance.' using errcode='22023'; end if;
        update public.client_service_payment_submissions set status='verified',amount_received=p_amount_received,
          verified_by=auth.uid(),verified_by_name=coalesce(reviewer_name,'Finance'),verified_at=now(),
          verification_note=coalesce(nullif(btrim(p_finance_note),''),'') where id=payment_row.id returning * into payment_row;
        insert into public.client_service_payment_receipts(payment_id,request_id,client_id,receipt_number,amount_paid,currency,
          payment_method,payment_reference,payment_date,issued_by,issued_by_name,notes)
        values(payment_row.id,request_row.id,request_row.client_id,'LBC-RCP-'||to_char(now(),'YYYY')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)),
          p_amount_received,request_row.currency,payment_row.payment_method,payment_row.transaction_reference,payment_row.payment_date,
          auth.uid(),coalesce(reviewer_name,'Finance'),coalesce(nullif(btrim(p_finance_note),''),''))
        on conflict(payment_id) do nothing returning * into saved_receipt;
        if saved_receipt.id is null then select * into saved_receipt from public.client_service_payment_receipts where payment_id=payment_row.id; end if;
        insert into public.client_service_payment_history(request_id,payment_id,actor_id,event,previous_status,new_status,details)
        values(request_row.id,payment_row.id,auth.uid(),'payment_verified','submitted','verified',jsonb_build_object('amount_received',p_amount_received,'receipt_number',saved_receipt.receipt_number));
        select coalesce(sum(p.amount_received),0) into received_total from public.client_service_payment_submissions p
          where p.request_id=request_row.id and p.status='verified';
        update public.client_service_payment_requests set status=case when received_total>=amount then 'paid' else 'partially_paid' end,
          updated_at=now() where id=request_row.id returning * into request_row;
    else
        update public.client_service_payment_submissions set status='rejected',rejection_reason=btrim(p_finance_note),
          verified_by=auth.uid(),verified_by_name=coalesce(reviewer_name,'Finance'),verified_at=now()
          where id=payment_row.id returning * into payment_row;
        insert into public.client_service_payment_history(request_id,payment_id,actor_id,event,previous_status,new_status,details)
        values(request_row.id,payment_row.id,auth.uid(),'payment_rejected','submitted','rejected',jsonb_build_object('rejection_reason',btrim(p_finance_note)));
        if request_row.status not in ('paid','cancelled') then
            select coalesce(sum(p.amount_received),0) into received_total from public.client_service_payment_submissions p
              where p.request_id=request_row.id and p.status='verified';
            update public.client_service_payment_requests set status=case when received_total>0 then 'partially_paid' else 'rejected' end,
              updated_at=now() where id=request_row.id returning * into request_row;
        end if;
    end if;
    if request_row.status is distinct from previous_status then
        insert into public.client_service_payment_history(request_id,payment_id,actor_id,event,previous_status,new_status)
        values(request_row.id,payment_row.id,auth.uid(),'request_status_changed',previous_status,request_row.status);
    end if;
    return jsonb_build_object('payment',to_jsonb(payment_row),'request',to_jsonb(request_row),
      'receipt',case when saved_receipt.id is null then null else to_jsonb(saved_receipt) end,'already_verified',false);
end;
$$;
revoke all on function public.verify_client_service_payment(uuid,text,numeric,text) from public,anon,authenticated;
grant execute on function public.verify_client_service_payment(uuid,text,numeric,text) to authenticated;

-- Keep new client self-report submissions disabled; Finance verifies received funds.
do $$
begin
    if to_regprocedure('public.submit_client_service_payment(uuid,uuid,numeric,text,text,date)') is not null then
        execute 'revoke all on function public.submit_client_service_payment(uuid,uuid,numeric,text,text,date) from public,anon,authenticated';
    end if;
end;
$$;

-- Client RPC projections contain only payable amounts/instructions, their
-- own submission state and issued receipt fields. Direct table reads are
-- revoked so clients cannot bypass the projection via RLS.
create or replace function public.list_my_client_service_payments()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare cid uuid:=private.current_client_id();
begin
    if auth.uid() is null or cid is null then raise exception 'An active linked client account is required.' using errcode='42501'; end if;
    return jsonb_build_object(
      'requests',coalesce((select jsonb_agg(jsonb_build_object('record',jsonb_build_object(
          'id',r.id,'client_id',r.client_id,'journey_id',r.journey_id,'reference',r.reference,'request_type',r.request_type,'purpose',r.purpose,
          'title',r.title,'description',r.description,'service',r.service,'transaction_title',r.transaction_title,
          'destination',r.destination,'transaction_id',r.transaction_id,'subtotal',r.amount,'discount',0,'tax',0,
          'amount',r.amount,'currency',r.currency,'due_date',r.due_date,'payment_instructions',r.payment_instructions,
          'division_code',r.division_code,'payment_purpose',r.payment_purpose,
          'status',r.status,'created_at',r.created_at,'updated_at',r.updated_at,'catalogue_service_codes',coalesce((
            select jsonb_agg(i.service_code order by i.service_code) from public.client_service_payment_request_items i
            where i.request_id=r.id and i.is_current),'[]'::jsonb)),
        'client_name',c.full_name,'client_code',to_jsonb(c)->>'client_code') order by r.created_at desc)
        from public.client_service_payment_requests r join public.clients c on c.id=r.client_id where r.client_id=cid),'[]'::jsonb),
      'payments',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'client_id',p.client_id,'request_id',p.request_id,
        'amount_submitted',p.amount_submitted,'amount_received',p.amount_received,'currency',p.currency,'payment_method',p.payment_method,
        'transaction_reference',p.transaction_reference,'payment_date',p.payment_date,'status',p.status,'submitted_at',p.submitted_at,
        'verified_at',p.verified_at,'rejection_reason',p.rejection_reason) order by p.submitted_at desc)
        from public.client_service_payment_submissions p where p.client_id=cid),'[]'::jsonb),
      'history',coalesce((select jsonb_agg(jsonb_build_object('id',h.id,'request_id',h.request_id,'payment_id',h.payment_id,
        'event',h.event,'previous_status',h.previous_status,'new_status',h.new_status,'created_at',h.created_at)
        order by h.created_at desc) from public.client_service_payment_history h
        where exists(select 1 from public.client_service_payment_requests r where r.id=h.request_id and r.client_id=cid)
          or exists(select 1 from public.client_service_payment_submissions p where p.id=h.payment_id and p.client_id=cid)),'[]'::jsonb),
      'receipts',coalesce((select jsonb_agg(jsonb_build_object('id',rc.id,'client_id',rc.client_id,'payment_id',rc.payment_id,'request_id',rc.request_id,
        'receipt_number',rc.receipt_number,'amount_paid',rc.amount_paid,'currency',rc.currency,
        'payment_method',rc.payment_method,'payment_reference',rc.payment_reference,'payment_date',rc.payment_date,'issued_at',rc.issued_at)
        order by rc.issued_at desc) from public.client_service_payment_receipts rc where rc.client_id=cid),'[]'::jsonb)
    );
end;
$$;
revoke all on function public.list_my_client_service_payments() from public,anon,authenticated;
grant execute on function public.list_my_client_service_payments() to authenticated;
revoke select on public.client_service_payment_requests,public.client_service_payment_submissions,
    public.client_service_payment_receipts,public.client_service_payment_history from public,anon,authenticated;

-- The admin RPC includes current permanent catalogue codes, without
-- changing historical service text or receipt snapshots.
create or replace function public.list_admin_client_service_payments()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
    if auth.uid() is null or not private.has_finance_permission('finance.read') then raise exception 'Finance read permission is required.' using errcode='42501'; end if;
    return jsonb_build_object(
      'requests',coalesce((select jsonb_agg(jsonb_build_object('record',to_jsonb(r)||jsonb_build_object('catalogue_service_codes',coalesce((
        select jsonb_agg(i.service_code order by i.service_code) from public.client_service_payment_request_items i where i.request_id=r.id and i.is_current),'[]'::jsonb)),
        'client_name',c.full_name,'client_code',to_jsonb(c)->>'client_code') order by r.created_at desc)
        from public.client_service_payment_requests r join public.clients c on c.id=r.client_id),'[]'::jsonb),
      'payments',coalesce((select jsonb_agg(to_jsonb(p) order by p.submitted_at desc) from public.client_service_payment_submissions p),'[]'::jsonb),
      'receipts',coalesce((select jsonb_agg(to_jsonb(rc) order by rc.issued_at desc) from public.client_service_payment_receipts rc),'[]'::jsonb));
end;
$$;
revoke all on function public.list_admin_client_service_payments() from public,anon,authenticated;
grant execute on function public.list_admin_client_service_payments() to authenticated;

-- Refund rows are created/updated only by the dedicated SECURITY DEFINER
-- refund/correction operations; ordinary finance entry policies cannot edit them.
drop policy if exists finance_adjustments_create_authorized on public.finance_adjustments;
create policy finance_adjustments_create_authorized on public.finance_adjustments for insert to authenticated
with check (private.has_finance_permission('finance.requests') and created_by=(select auth.uid())
  and updated_by=(select auth.uid()) and source_type is distinct from 'refund' and transaction_class is distinct from 'refund');
drop policy if exists finance_adjustments_update_authorized on public.finance_adjustments;
create policy finance_adjustments_update_authorized on public.finance_adjustments for update to authenticated
using (private.has_finance_permission('finance.requests') and source_type is distinct from 'refund' and transaction_class is distinct from 'refund')
with check (private.has_finance_permission('finance.requests') and updated_by=(select auth.uid())
  and source_type is distinct from 'refund' and transaction_class is distinct from 'refund');

commit;
