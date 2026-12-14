-- Assignment 007C: prevent duplicate open quotation drafts and invalid late quotes.
-- Apply after 202612070002_digital_products_quotation_workflow.sql and
-- 202612140002_digital_product_request_email_status.sql.
begin;

create or replace function public.create_digital_product_quotation(
  p_request_id uuid, p_currency text, p_amount numeric, p_details text, p_valid_until timestamptz
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_request public.digital_product_requests%rowtype;
  v_draft public.digital_product_quotations%rowtype;
  v_quotation_id uuid;
begin
  if auth.uid() is null or private.has_permission('digital_products.manage') is distinct from true then
    raise exception 'Digital product management permission is required.' using errcode='42501';
  end if;
  if p_request_id is null or p_currency is null or p_currency not in ('GHS','EUR','USD')
     or p_amount is null or p_amount < 0 or nullif(btrim(p_details),'') is null
     or length(btrim(p_details)) > 4000
     or (p_valid_until is not null and p_valid_until::date < current_date) then
    raise exception 'Provide valid quotation details, amount, currency and expiry.' using errcode='22023';
  end if;
  select * into v_request from public.digital_product_requests where id=p_request_id for update;
  if not found then raise exception 'Product request was not found.' using errcode='P0002'; end if;
  if v_request.status not in ('new','quoted') then
    raise exception 'This request is not accepting a new quotation.' using errcode='23514';
  end if;
  select * into v_draft from public.digital_product_quotations q
   where q.request_id=v_request.id and q.status='draft' order by q.created_at desc limit 1;
  if found then
    if v_draft.created_by=auth.uid() and v_draft.currency=p_currency and v_draft.amount=p_amount
       and v_draft.details=btrim(p_details) and v_draft.valid_until is not distinct from p_valid_until then
      return v_draft.id;
    end if;
    raise exception 'A quotation draft already exists for this request. Send it or resolve it before preparing another.' using errcode='23505';
  end if;
  insert into public.digital_product_quotations(request_id,currency,amount,details,status,valid_until,created_by)
  values(v_request.id,p_currency,p_amount,btrim(p_details),'draft',p_valid_until,auth.uid()) returning id into v_quotation_id;
  return v_quotation_id;
end;
$$;
revoke all on function public.create_digital_product_quotation(uuid,text,numeric,text,timestamptz) from public,anon;
grant execute on function public.create_digital_product_quotation(uuid,text,numeric,text,timestamptz) to authenticated;

commit;
