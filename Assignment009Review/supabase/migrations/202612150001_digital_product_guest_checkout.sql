-- Assignment 009: idempotent public guest checkout and protected return access.
-- Apply after the existing commerce foundation and recovery safeguards:
-- 202612060001_digital_products_commerce_foundation.sql
-- 202612070001_digital_products_recovery_and_version_safety.sql
-- 202612110001_digital_product_cart_infrastructure.sql (extends the existing rate-limit endpoint constraint for status checks).
-- This migration is local only; it has not been applied.
begin;

do $$
begin
  if to_regclass('public.digital_product_orders') is null
     or to_regclass('public.digital_product_order_items') is null
     or to_regclass('public.digital_product_payment_attempts') is null
     or to_regclass('public.digital_products') is null
     or to_regclass('public.digital_product_assets') is null
     or to_regclass('public.digital_product_promotions') is null
     or to_regclass('public.digital_product_api_rate_limits') is null then
    raise exception 'Apply and verify the existing Digital Products commerce and recovery foundations first.';
  end if;
  if to_regprocedure('public.create_digital_product_order(text,text,text,jsonb,text)') is null
     or to_regprocedure('public.consume_digital_product_rate_limit(text,text,integer)') is null then
    raise exception 'The existing trusted order and rate-limit functions are required.';
  end if;
  if not exists (
    select 1 from pg_catalog.pg_constraint c
    where c.conrelid = 'public.digital_product_api_rate_limits'::regclass
      and pg_catalog.pg_get_constraintdef(c.oid) ilike '%status%'
  ) then
    raise exception 'Apply and verify 202612110001 before enabling the payment status endpoint.';
  end if;
end;
$$;

-- The browser keeps this correlation key in session storage. Only a token
-- digest is stored here; it authorizes the returning browser to retrieve the
-- already-paid order's receipt and short-lived protected download URLs.
create table public.digital_product_guest_checkouts (
  checkout_key uuid primary key,
  request_fingerprint text not null check (request_fingerprint ~ '^[0-9a-f]{64}$'),
  return_token_hash text not null check (return_token_hash ~ '^[0-9a-f]{64}$'),
  order_id uuid not null unique references public.digital_product_orders(id) on delete restrict,
  created_at timestamptz not null default now()
);
alter table public.digital_product_guest_checkouts enable row level security;
revoke all on public.digital_product_guest_checkouts from public, anon, authenticated;
grant select, insert on public.digital_product_guest_checkouts to service_role;

create or replace function public.create_digital_product_guest_order(
  p_name text,
  p_email text,
  p_phone text,
  p_lines jsonb,
  p_checkout_key uuid,
  p_return_token_hash text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_line jsonb;
  v_product public.digital_products%rowtype;
  v_promo numeric;
  v_unit numeric;
  v_expected numeric;
  v_qty integer;
  v_seen_slugs text[] := array[]::text[];
  v_clean_lines jsonb := '[]'::jsonb;
  v_current_items jsonb := '[]'::jsonb;
  v_current_total numeric := 0;
  v_price_changed boolean := false;
  v_environment text;
  v_fingerprint text;
  v_existing public.digital_product_guest_checkouts%rowtype;
  v_result jsonb;
  v_created jsonb;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Trusted guest checkout initialization is required.' using errcode = '42501';
  end if;
  if p_checkout_key is null or p_return_token_hash is null
     or p_return_token_hash !~ '^[0-9a-f]{64}$'
     or p_name is null or length(btrim(p_name)) not between 2 and 160
     or p_email is null or length(btrim(p_email)) > 254
     or lower(btrim(p_email)) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     or length(coalesce(p_phone,'')) > 40
     or p_lines is null or jsonb_typeof(p_lines) <> 'array'
     or jsonb_array_length(p_lines) < 1 or jsonb_array_length(p_lines) > 20 then
    raise exception 'Enter valid checkout details and select one to twenty products.' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('digital-guest-checkout:' || p_checkout_key::text, 0));
  v_fingerprint := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    pg_catalog.jsonb_build_object(
      'name', btrim(p_name), 'email', lower(btrim(p_email)),
      'phone', coalesce(btrim(p_phone), ''), 'lines', p_lines
    )::text, 'UTF8')), 'hex');

  select * into v_existing from public.digital_product_guest_checkouts g
    where g.checkout_key = p_checkout_key for update;
  if found then
    if v_existing.request_fingerprint is distinct from v_fingerprint
       or v_existing.return_token_hash is distinct from p_return_token_hash then
      raise exception 'This checkout key is already associated with different checkout details. Start checkout again.' using errcode = '23505';
    end if;
    select pg_catalog.jsonb_build_object(
      'order_id', o.id, 'order_reference', o.order_reference,
      'payment_reference', a.provider_reference, 'amount_minor', a.amount_minor,
      'currency', a.currency, 'status', o.status, 'environment', o.environment,
      'authorization_url', a.provider_payload ->> 'authorization_url', 'already_exists', true
    ) into v_result
      from public.digital_product_orders o
      join public.digital_product_payment_attempts a on a.order_id = o.id
      where o.id = v_existing.order_id
      order by a.created_at desc limit 1;
    if v_result is null then raise exception 'The existing checkout is missing its payment attempt.' using errcode = '23514'; end if;
    return v_result;
  end if;

  select s.gateway_environment into v_environment
    from public.digital_product_settings s where s.id = true;
  if v_environment is distinct from 'live' then
    raise exception 'Public commercial checkout is disabled until separately activated.' using errcode = '55000';
  end if;

  for v_line in select value from pg_catalog.jsonb_array_elements(p_lines) loop
    if jsonb_typeof(v_line) <> 'object'
       or coalesce(v_line ->> 'slug','') !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
       or coalesce(v_line ->> 'quantity','') !~ '^[1-9][0-9]*$'
       or (v_line ->> 'quantity')::integer <> 1
       or jsonb_typeof(v_line -> 'expected_unit_price') <> 'number' then
      raise exception 'Each cart line must contain one eligible product and its displayed price.' using errcode = '22023';
    end if;
    if (v_line ->> 'slug') = any(v_seen_slugs) then
      raise exception 'Duplicate product lines are not accepted.' using errcode = '22023';
    end if;
    v_seen_slugs := pg_catalog.array_append(v_seen_slugs, v_line ->> 'slug');
    v_qty := (v_line ->> 'quantity')::integer;
    v_expected := (v_line ->> 'expected_unit_price')::numeric;
    if v_expected <= 0 then raise exception 'The displayed product price is invalid.' using errcode = '22023'; end if;

    select * into v_product from public.digital_products p
      where p.slug = v_line ->> 'slug' and p.status = 'published'
        and p.published_at is not null and p.published_at <= pg_catalog.now()
        and not p.is_test_product
      for share;
    if not found or v_product.product_type <> 'ready_made'
       or v_product.delivery_method <> 'protected_download'
       or v_product.currency <> 'GHS' or v_product.price is null or v_product.price <= 0
       or not exists(select 1 from public.digital_product_assets a
         where a.product_id = v_product.id and a.asset_type = 'protected_file') then
      return pg_catalog.jsonb_build_object('unavailable_slugs', pg_catalog.jsonb_build_array(v_line ->> 'slug'));
    end if;

    v_promo := null;
    select pr.promotional_price into v_promo from public.digital_product_promotions pr
      where pr.product_id = v_product.id and pr.is_active
        and pr.starts_at <= pg_catalog.now() and pr.ends_at > pg_catalog.now()
        and pr.promotional_price > 0 and pr.promotional_price <= v_product.price
      order by pr.starts_at desc limit 1 for share;
    v_unit := coalesce(v_promo, v_product.price);
    if v_unit is distinct from v_expected then v_price_changed := true; end if;
    v_current_total := v_current_total + v_unit;
    v_current_items := v_current_items || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'slug', v_product.slug, 'name', v_product.name, 'quantity', v_qty,
      'unit_price', v_unit, 'currency', v_product.currency
    ));
    v_clean_lines := v_clean_lines || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'slug', v_product.slug, 'quantity', v_qty
    ));
  end loop;

  if v_price_changed then
    return pg_catalog.jsonb_build_object(
      'price_confirmation_required', true, 'currency', 'GHS',
      'items', v_current_items, 'total', v_current_total
    );
  end if;

  v_created := public.create_digital_product_order(
    btrim(p_name), lower(btrim(p_email)), coalesce(btrim(p_phone), ''), v_clean_lines, 'live'
  );
  insert into public.digital_product_guest_checkouts(checkout_key,request_fingerprint,return_token_hash,order_id)
    values(p_checkout_key,v_fingerprint,p_return_token_hash,(v_created ->> 'order_id')::uuid);
  return v_created || pg_catalog.jsonb_build_object('status','pending','environment','live','already_exists',false);
end;
$$;
revoke all on function public.create_digital_product_guest_order(text,text,text,jsonb,uuid,text) from public, anon, authenticated;
grant execute on function public.create_digital_product_guest_order(text,text,text,jsonb,uuid,text) to service_role;

commit;
