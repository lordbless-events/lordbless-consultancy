-- Assignment 009-V: checkout safety and controlled multi-product test orders.
-- Apply after 202612150001_digital_product_guest_checkout.sql and the existing
-- commerce, recovery, and cart foundations. This migration is prepared locally only.
begin;

do $$
begin
  if to_regprocedure('public.create_digital_product_guest_order(text,text,text,jsonb,uuid,text)') is null
     or to_regclass('public.digital_product_guest_checkouts') is null
     or to_regclass('public.digital_product_orders') is null
     or to_regclass('public.digital_product_order_items') is null
     or to_regclass('public.digital_product_payment_attempts') is null then
    raise exception 'Apply and verify the guest checkout and commerce foundations first.';
  end if;
  if to_regprocedure('public.create_digital_product_guest_order_unchecked_202612150001(text,text,text,jsonb,uuid,text)') is not null then
    raise exception 'The checkout safety migration has already been installed.';
  end if;
end;
$$;

-- Keep the already-reviewed implementation intact as an internal primitive;
-- the public RPC wrapper adds strict input and persisted-order verification.
alter function public.create_digital_product_guest_order(text,text,text,jsonb,uuid,text)
  rename to create_digital_product_guest_order_unchecked_202612150001;
revoke all on function public.create_digital_product_guest_order_unchecked_202612150001(text,text,text,jsonb,uuid,text)
  from public, anon, authenticated;
grant execute on function public.create_digital_product_guest_order_unchecked_202612150001(text,text,text,jsonb,uuid,text)
  to service_role, current_user;

create function public.create_digital_product_guest_order(
  p_name text, p_email text, p_phone text, p_lines jsonb, p_checkout_key uuid, p_return_token_hash text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_line jsonb;
  v_result jsonb;
  v_order_id uuid;
  v_order public.digital_product_orders%rowtype;
  v_attempt public.digital_product_payment_attempts%rowtype;
  v_item_count integer;
  v_input_count integer;
  v_expected_total numeric(12,2) := 0;
  v_items_match boolean;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Trusted guest checkout initialization is required.' using errcode='42501';
  end if;
  if p_lines is null or pg_catalog.jsonb_typeof(p_lines) is distinct from 'array'
     or pg_catalog.jsonb_array_length(p_lines) not between 1 and 20 then
    raise exception 'One to twenty explicitly priced products are required.' using errcode='22023';
  end if;
  for v_line in select value from pg_catalog.jsonb_array_elements(p_lines) loop
    if pg_catalog.jsonb_typeof(v_line) is distinct from 'object'
       or pg_catalog.jsonb_typeof(v_line -> 'expected_unit_price') is distinct from 'number'
       or coalesce(v_line ->> 'quantity','') !~ '^[1-9][0-9]*$'
       or (v_line ->> 'quantity')::integer <> 1
       or coalesce(v_line ->> 'slug','') !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
      raise exception 'Each cart item must include a valid slug, quantity and expected price.' using errcode='22023';
    end if;
    if (v_line ->> 'expected_unit_price')::numeric <= 0 then
      raise exception 'Each expected product price must be greater than zero.' using errcode='22023';
    end if;
    v_expected_total := v_expected_total + (v_line ->> 'expected_unit_price')::numeric * (v_line ->> 'quantity')::integer;
  end loop;
  -- The established order constructor rejects a current active zero-price
  -- promotion. Match that rule before its delegated creation call, because
  -- the guest RPC's 009 implementation excludes such promotions while quoting.
  if exists (
    select 1
    from pg_catalog.jsonb_array_elements(p_lines) line(value)
    join public.digital_products p on p.slug=line.value ->> 'slug'
    join public.digital_product_promotions pr on pr.product_id=p.id
    where pr.is_active and pr.starts_at<=pg_catalog.now() and pr.ends_at>pg_catalog.now()
      and pr.promotional_price<=p.price and pr.promotional_price<=0
  ) then
    return pg_catalog.jsonb_build_object('unavailable_slugs',
      (select pg_catalog.jsonb_agg(distinct line.value ->> 'slug')
       from pg_catalog.jsonb_array_elements(p_lines) line(value)
       join public.digital_products p on p.slug=line.value ->> 'slug'
       join public.digital_product_promotions pr on pr.product_id=p.id
       where pr.is_active and pr.starts_at<=pg_catalog.now() and pr.ends_at>pg_catalog.now()
         and pr.promotional_price<=p.price and pr.promotional_price<=0));
  end if;

  v_result := public.create_digital_product_guest_order_unchecked_202612150001(
    p_name,p_email,p_phone,p_lines,p_checkout_key,p_return_token_hash
  );
  if v_result ? 'price_confirmation_required' or v_result ? 'unavailable_slugs' then
    return v_result;
  end if;
  v_order_id := nullif(v_result ->> 'order_id','')::uuid;
  if v_order_id is null then raise exception 'The trusted order function returned no order.' using errcode='23514'; end if;

  select * into v_order from public.digital_product_orders o where o.id=v_order_id for update;
  select a.* into v_attempt from public.digital_product_payment_attempts a
    where a.order_id=v_order_id order by a.created_at desc limit 1 for update;
  select pg_catalog.count(*)::integer,
         coalesce(pg_catalog.bool_and(
           i.currency='GHS' and i.quantity=(line.value ->> 'quantity')::integer
           and i.line_total=(line.value ->> 'expected_unit_price')::numeric * i.quantity
         ),false)
    into v_item_count,v_items_match
    from public.digital_product_order_items i
    join pg_catalog.jsonb_array_elements(p_lines) line(value) on line.value ->> 'slug'=i.product_slug
    where i.order_id=v_order_id;
  select pg_catalog.jsonb_array_length(p_lines)::integer into v_input_count;
  if v_order.id is null or v_order.environment is distinct from 'live'
     or v_order.status not in ('pending','paid')
     or v_item_count <> v_input_count or v_items_match is distinct from true
     or v_order.currency is distinct from 'GHS'
     or v_order.total is distinct from v_expected_total
     or v_attempt.id is null or v_attempt.environment is distinct from 'live'
     or v_attempt.currency is distinct from 'GHS'
     or v_attempt.amount_minor is distinct from round(v_expected_total*100)::bigint
     or v_attempt.status not in ('initializing','pending','success') then
    raise exception 'Persisted order items, currency or payment amount do not match the confirmed checkout.' using errcode='23514';
  end if;
  return v_result;
end;
$$;
revoke all on function public.create_digital_product_guest_order(text,text,text,jsonb,uuid,text) from public,anon,authenticated;
grant execute on function public.create_digital_product_guest_order(text,text,text,jsonb,uuid,text) to service_role;

create or replace function public.create_digital_product_test_order_multi(
  p_product_ids uuid[], p_customer_name text, p_customer_email text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_product public.digital_products%rowtype;
  v_order jsonb;
  v_order_id uuid;
  v_item_id uuid;
  v_total numeric(12,2) := 0;
  v_count integer := 0;
  v_first_id uuid;
  v_attempt public.digital_product_payment_attempts%rowtype;
begin
  if auth.uid() is null or private.has_permission('digital_products.manage') is distinct from true then
    raise exception 'Digital product management permission is required.' using errcode='42501';
  end if;
  if p_product_ids is null or pg_catalog.cardinality(p_product_ids) not between 2 and 20
     or (select pg_catalog.count(distinct product_id)::integer from pg_catalog.unnest(p_product_ids) as ids(product_id)) <> pg_catalog.cardinality(p_product_ids)
     or nullif(pg_catalog.btrim(p_customer_name),'') is null or pg_catalog.length(p_customer_name)>160
     or p_customer_email is null or pg_catalog.length(p_customer_email)>254
     or pg_catalog.lower(pg_catalog.btrim(p_customer_email)) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Select two to twenty unique designated test products and valid customer details.' using errcode='22023';
  end if;
  if not exists(select 1 from public.digital_product_settings s where s.id=true and s.gateway_environment='test') then
    raise exception 'The Digital Products gateway must be configured for test mode.' using errcode='55000';
  end if;
  foreach v_id in array p_product_ids loop
    select * into v_product from public.digital_products p
      where p.id=v_id and p.is_test_product and p.status='published'
        and p.published_at is not null and p.published_at<=pg_catalog.now()
        and p.product_type='ready_made' and p.delivery_method='protected_download'
        and p.currency='GHS' and p.price>0
        and exists(select 1 from public.digital_product_assets a where a.product_id=p.id and a.asset_type='protected_file')
      for share;
    if not found then
      raise exception 'Every selected item must be a published, priced test product with a protected test file.' using errcode='22023';
    end if;
    v_count := v_count+1;
    v_total := v_total+v_product.price;
    if v_count=1 then v_first_id:=v_product.id; end if;
  end loop;
  if v_total<=0 or v_total>500000 then raise exception 'The combined test order is outside the permitted amount.' using errcode='22023'; end if;

  -- Reuse the established single-test order constructor for the one order,
  -- payment attempt and first item; this RPC runs in the same transaction.
  v_order := public.create_digital_product_test_order(v_first_id,p_customer_name,p_customer_email);
  v_order_id := (v_order ->> 'order_id')::uuid;
  foreach v_id in array p_product_ids loop
    if v_id=v_first_id then continue; end if;
    select * into v_product from public.digital_products p
      where p.id=v_id and p.is_test_product and p.status='published'
        and p.published_at is not null and p.published_at<=pg_catalog.now()
        and p.product_type='ready_made' and p.delivery_method='protected_download'
        and p.currency='GHS' and p.price>0
        and exists(select 1 from public.digital_product_assets a where a.product_id=p.id and a.asset_type='protected_file')
      for share;
    if not found then raise exception 'A selected designated test product changed during checkout.' using errcode='23514'; end if;
    v_item_id:=pg_catalog.gen_random_uuid();
    insert into public.digital_product_order_items(
      id,order_id,product_id,product_slug,product_name,product_version,quantity,unit_price,discount,currency,line_total
    ) values(v_item_id,v_order_id,v_product.id,v_product.slug,v_product.name,v_product.updated_at,1,v_product.price,0,'GHS',v_product.price);
  end loop;
  update public.digital_product_orders set subtotal=v_total,discount=0,total=v_total,updated_at=pg_catalog.now() where id=v_order_id;
  update public.digital_product_payment_attempts set amount_minor=round(v_total*100)::bigint
    where order_id=v_order_id and status='initializing' and environment='test';
  if not found then raise exception 'The test payment attempt could not be updated.' using errcode='23514'; end if;
  select * into v_attempt from public.digital_product_payment_attempts a where a.order_id=v_order_id order by a.created_at desc limit 1;
  return v_order || pg_catalog.jsonb_build_object('amount_minor',v_attempt.amount_minor,'currency',v_attempt.currency,'environment','test','item_count',v_count);
end;
$$;
revoke all on function public.create_digital_product_test_order_multi(uuid[],text,text) from public,anon;
grant execute on function public.create_digital_product_test_order_multi(uuid[],text,text) to authenticated;

commit;
