-- Incremental Digital Products safeguards. Apply after
-- 202612060001_digital_products_commerce_foundation.sql.
-- Review against the production schema before application; this file is not
-- executed by the local development workflow.
begin;

do $$
begin
  if to_regclass('public.digital_product_orders') is null
     or to_regclass('public.digital_product_order_items') is null
     or to_regclass('public.digital_product_payment_attempts') is null
     or to_regclass('public.digital_product_entitlements') is null
     or to_regclass('public.digital_product_assets') is null
     or to_regclass('public.digital_products') is null
     or to_regclass('public.digital_product_promotions') is null
     or to_regprocedure('public.consume_digital_product_rate_limit(text,text,integer)') is null then
    raise exception 'Apply and verify the Digital Products commerce foundation first.';
  end if;
  if not exists (
    select 1 from storage.buckets b
    where b.id = 'lbc-digital-products'
      and not b.public
      and coalesce(b.file_size_limit, 0) >= 52428800
      and b.allowed_mime_types is not null
      and array[
        'application/pdf',
        'application/zip',
        'application/epub+zip',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      ]::text[] <@ b.allowed_mime_types
  ) then
    raise exception 'The existing private digital product bucket is missing or incompatible; inspect it before applying.';
  end if;
end;
$$;

-- Narrow permission assertion for trusted Edge actions that must confirm a
-- staff capability before reading order data with the service role.
create or replace function public.can_manage_digital_products()
returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
     and private.has_permission('digital_products.manage') is true;
$$;
revoke all on function public.can_manage_digital_products() from public, anon;
grant execute on function public.can_manage_digital_products() to authenticated;

-- Stable catalogue references for future products. Existing rows are not
-- rewritten; references are assigned when a new product is created.
create sequence if not exists public.digital_product_reference_seq;
alter table public.digital_products
  add column if not exists product_reference text,
  add column if not exists demo_url text,
  add column if not exists software_compatibility text,
  add column if not exists is_test_product boolean not null default false;
create unique index if not exists digital_products_product_reference_unique_idx
  on public.digital_products(product_reference) where product_reference is not null;

-- Test products remain manageable by authorised staff, but the public table,
-- asset and promotion policies must not expose them to ordinary visitors.
drop policy if exists digital_products_published_read on public.digital_products;
create policy digital_products_published_read on public.digital_products
  for select to anon, authenticated
  using (status = 'published' and published_at is not null and published_at <= now() and not is_test_product);
drop policy if exists digital_assets_public_preview_read on public.digital_product_assets;
create policy digital_assets_public_preview_read on public.digital_product_assets
  for select to anon, authenticated
  using (asset_type in ('cover','preview') and exists (
    select 1 from public.digital_products p where p.id=product_id
      and p.status='published' and p.published_at <= now() and not p.is_test_product
  ));
drop policy if exists digital_promotions_public_current_read on public.digital_product_promotions;
create policy digital_promotions_public_current_read on public.digital_product_promotions
  for select to anon, authenticated
  using (is_active and starts_at <= now() and ends_at > now() and exists (
    select 1 from public.digital_products p where p.id=product_id
      and p.status='published' and p.published_at <= now() and not p.is_test_product
  ));

-- Add the explicitly supported Excel formats to the existing private product
-- delivery bucket while preserving its privacy and all current allowed types.
update storage.buckets
set allowed_mime_types = array(
  select distinct mime_type
  from unnest(allowed_mime_types || array[
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ]::text[]) as allowed(mime_type)
  order by mime_type
)
where id = 'lbc-digital-products' and public = false;
alter table public.digital_product_assets
  add column if not exists file_size_bytes bigint,
  add column if not exists mime_type text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.digital_product_assets'::regclass
      and conname = 'digital_product_assets_file_metadata_check'
  ) then
    alter table public.digital_product_assets
      add constraint digital_product_assets_file_metadata_check
      check (
        (file_size_bytes is null or file_size_bytes >= 0)
        and (mime_type is null or length(mime_type) <= 127)
      ) not valid;
  end if;
end;
$$;
create or replace function public.assign_digital_product_reference()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.product_reference is null then
    new.product_reference := 'LBC-DP-' || lpad(nextval('public.digital_product_reference_seq')::text, 6, '0');
  end if;
  if new.demo_url is not null and new.demo_url !~ '^https://[^[:space:]]+$' then
    raise exception 'Demo links must use HTTPS.' using errcode = '22023';
  end if;
  return new;
end;
$$;
drop trigger if exists digital_product_reference_assign on public.digital_products;
create trigger digital_product_reference_assign
before insert or update on public.digital_products
for each row execute function public.assign_digital_product_reference();
revoke all on function public.assign_digital_product_reference() from public, anon, authenticated;
update public.digital_products
set product_reference = 'LBC-DP-' || lpad(nextval('public.digital_product_reference_seq')::text, 6, '0')
where product_reference is null;

-- Keep test-only catalogue entries out of the public storefront and carry the
-- existing public response shape forward with the new optional product data.
create or replace function public.list_published_digital_storefront()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'categories', coalesce((select jsonb_agg(to_jsonb(c) order by c.sort_order,c.name) from public.digital_product_categories c where c.is_active),'[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object(
      'id',p.id,'slug',p.slug,'name',p.name,'short_description',p.short_description,'description',p.description,
      'category_id',p.category_id,'product_type',p.product_type,'format',p.format,'currency',p.currency,'price',p.price,
      'compare_at_price',case when promo.id is not null then p.price else p.compare_at_price end,
      'promotional_price',promo.promotional_price,'delivery_method',p.delivery_method,'is_personalisable',p.is_personalisable,
      'is_featured',p.is_featured,'published_at',p.published_at,'demo_url',p.demo_url,
      'software_compatibility',p.software_compatibility,'is_test_product',p.is_test_product,
      'direct_checkout_available',not p.is_test_product and p.product_type='ready_made' and p.price>0 and p.currency='GHS' and p.delivery_method='protected_download' and coalesce(promo.promotional_price,p.price)>0 and coalesce(promo.promotional_price,p.price)<=p.price and exists(select 1 from public.digital_product_assets a where a.product_id=p.id and a.asset_type='protected_file'),
      'sales_count',coalesce((select sum(i.quantity)::integer from public.digital_product_order_items i join public.digital_product_orders o on o.id=i.order_id where i.product_id=p.id and o.status='paid' and o.environment='live'),0),
      'assets',coalesce((select jsonb_agg(jsonb_build_object('asset_type',a.asset_type,'storage_path',a.storage_path,'display_name',a.display_name,'sort_order',a.sort_order) order by a.sort_order)
        from public.digital_product_assets a where a.product_id=p.id and a.asset_type in ('cover','preview')),'[]'::jsonb)
    ) order by p.is_featured desc,p.published_at desc) from public.digital_products p
      left join lateral (select pr.id,pr.promotional_price from public.digital_product_promotions pr where pr.product_id=p.id and pr.is_active and pr.starts_at <= now() and pr.ends_at>now() and pr.promotional_price<=p.price order by pr.starts_at desc limit 1) promo on true
      where p.status='published' and p.published_at <= now() and not p.is_test_product),'[]'::jsonb),
    'promotions', coalesce((select jsonb_agg(jsonb_build_object(
      'id',pr.id,'title',pr.title,'product_id',pr.product_id,'banner_path',pr.banner_path,
      'starts_at',pr.starts_at,'ends_at',pr.ends_at
    ) order by pr.starts_at desc)
      from public.digital_product_promotions pr
      join public.digital_products p on p.id=pr.product_id
      where pr.is_active and pr.starts_at <= now() and pr.ends_at > now()
        and p.status='published' and p.published_at <= now() and not p.is_test_product and pr.banner_path is not null
    ),'[]'::jsonb)
  );
$$;

-- Snapshot the exact protected file chosen at purchase time. Old asset rows
-- remain intact in Storage and the catalogue table; order items keep their
-- own path even after a product receives a replacement file.
alter table public.digital_product_order_items
  add column if not exists protected_storage_path text,
  add column if not exists protected_display_name text;

create or replace function public.snapshot_digital_product_file()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.protected_storage_path is null and new.product_id is not null then
    select a.storage_path, a.display_name
      into new.protected_storage_path, new.protected_display_name
    from public.digital_product_assets a
    where a.product_id = new.product_id and a.asset_type = 'protected_file'
    order by a.created_at desc, a.id desc
    limit 1;
  end if;
  if new.protected_storage_path is null then
    raise exception 'A protected product file must be selected before checkout.' using errcode = '23514';
  end if;
  return new;
end;
$$;
drop trigger if exists digital_product_order_item_file_snapshot on public.digital_product_order_items;
create trigger digital_product_order_item_file_snapshot
before insert on public.digital_product_order_items
for each row execute function public.snapshot_digital_product_file();
revoke all on function public.snapshot_digital_product_file() from public, anon, authenticated;

-- Test payments may produce clearly labelled receipts, but never a usable
-- commercial entitlement. This is enforced in the database even if a future
-- caller accidentally attempts to insert one.
create or replace function public.allow_live_digital_entitlement_only()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1
    from public.digital_product_order_items i
    join public.digital_product_orders o on o.id = i.order_id
    join public.digital_products p on p.id = i.product_id
    where i.id = new.order_item_id
      and o.status = 'paid'
      and ((o.environment = 'live' and not p.is_test_product)
        or (o.environment = 'test' and p.is_test_product))
  ) then
    return null;
  end if;
  return new;
end;
$$;
drop trigger if exists digital_entitlement_live_order_only on public.digital_product_entitlements;
create trigger digital_entitlement_live_order_only
before insert or update on public.digital_product_entitlements
for each row execute function public.allow_live_digital_entitlement_only();
revoke all on function public.allow_live_digital_entitlement_only() from public, anon, authenticated;

-- Promotions for one product cannot overlap. Serialize changes by product so
-- simultaneous staff saves cannot create ambiguous checkout pricing windows.
create or replace function public.validate_digital_promotion_price()
returns trigger language plpgsql security definer set search_path = '' as $$
declare current_price numeric;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.product_id::text, 0));
  select p.price into current_price
  from public.digital_products p
  where p.id = new.product_id and p.status = 'published';
  if current_price is null or new.promotional_price > current_price then
    raise exception 'Promotion cannot exceed the published product price or apply to an unpriced product.' using errcode = '23514';
  end if;
  if new.ends_at <= new.starts_at then
    raise exception 'Promotion end must be after its start.' using errcode = '22023';
  end if;
  if new.is_active and exists (
    select 1 from public.digital_product_promotions p
    where p.product_id = new.product_id and p.is_active
      and p.id is distinct from new.id
      and tstzrange(p.starts_at, p.ends_at, '[)') && tstzrange(new.starts_at, new.ends_at, '[)')
  ) then
    raise exception 'This product already has an active promotion during that time.' using errcode = '23505';
  end if;
  return new;
end;
$$;
revoke all on function public.validate_digital_promotion_price() from public, anon, authenticated;

-- One-time recovery codes are bound to a verified payment attempt and buyer.
create table if not exists public.digital_product_recovery_codes (
  id uuid primary key default gen_random_uuid(),
  payment_attempt_id uuid not null unique references public.digital_product_payment_attempts(id) on delete restrict,
  order_id uuid not null references public.digital_product_orders(id) on delete restrict,
  provider_reference text not null,
  customer_email text not null,
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  attempts integer not null default 0 check (attempts between 0 and 5),
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists digital_product_recovery_lookup_idx
  on public.digital_product_recovery_codes(provider_reference, lower(customer_email), expires_at desc);
alter table public.digital_product_recovery_codes enable row level security;
revoke all on public.digital_product_recovery_codes from public, anon, authenticated;
grant select, insert, update on public.digital_product_recovery_codes to service_role;

-- Record delivery events that the system can prove. A signed-link issue is
-- deliberately not represented as a successful download.
create table if not exists public.digital_product_delivery_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.digital_product_orders(id) on delete restrict,
  order_item_id uuid references public.digital_product_order_items(id) on delete restrict,
  event_type text not null check (event_type in ('purchase_confirmation_sent','download_link_issued','purchase_access_recovered')),
  source text not null check (source in ('payment_confirmation','recovery')),
  created_at timestamptz not null default now(),
  details jsonb not null default '{}'::jsonb
);
create index if not exists digital_product_delivery_events_order_idx
  on public.digital_product_delivery_events(order_id,created_at desc);
alter table public.digital_product_delivery_events enable row level security;
revoke all on public.digital_product_delivery_events from public,anon;
grant select on public.digital_product_delivery_events to authenticated;
grant insert on public.digital_product_delivery_events to service_role;
create policy digital_product_delivery_events_staff_read
on public.digital_product_delivery_events for select to authenticated
using (private.has_permission('digital_products.manage'));

create or replace function public.consume_digital_order_recovery_code(
  p_reference text, p_email text, p_code_hash text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare recovery public.digital_product_recovery_codes%rowtype;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Trusted purchase recovery is required.' using errcode = '42501';
  end if;
  select * into recovery
  from public.digital_product_recovery_codes r
  where r.provider_reference = p_reference
    and lower(r.customer_email) = lower(p_email)
    and r.consumed_at is null and r.expires_at > pg_catalog.now() and r.attempts < 5
  for update;
  if not found then return null; end if;
  update public.digital_product_recovery_codes
  set attempts = attempts + 1,
      consumed_at = case when recovery.code_hash = p_code_hash then pg_catalog.now() else null end
  where id = recovery.id;
  if recovery.code_hash <> p_code_hash then return null; end if;
  return recovery.order_id;
end;
$$;
revoke all on function public.consume_digital_order_recovery_code(text, text, text) from public, anon, authenticated;
grant execute on function public.consume_digital_order_recovery_code(text, text, text) to service_role;

-- Defense in depth: a caller cannot buy a test-only product by guessing its
-- otherwise-hidden slug and invoking the public checkout Edge Function.
create or replace function public.create_digital_product_order(
  p_name text, p_email text, p_phone text, p_lines jsonb, p_environment text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare line jsonb; product_row public.digital_products%rowtype; promo_price numeric; unit numeric; line_sum numeric:=0; base_sum numeric:=0; qty integer; v_order_id uuid:=gen_random_uuid(); order_ref text; pay_ref text; item_id uuid; total_discount numeric; order_total numeric; env_value text;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Trusted order initialization is required.' using errcode='42501'; end if;
  if nullif(btrim(p_name),'') is null or length(p_name)>160 or nullif(btrim(p_email),'') is null or length(p_email)>254
     or p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)<1 or jsonb_array_length(p_lines)>20 then
    raise exception 'Customer details and one to twenty product lines are required.' using errcode='22023';
  end if;
  select gateway_environment into env_value from public.digital_product_settings where id=true;
  if env_value is distinct from 'live' or p_environment is distinct from 'live' then
    raise exception 'Public commercial checkout is disabled until live payments are separately activated; test orders use the staff-only test workflow.' using errcode='23514';
  end if;
  order_ref:='LBC-DP-'||to_char(pg_catalog.now(),'YYYYMMDD')||'-'||upper(substr(replace(v_order_id::text,'-',''),1,12));
  pay_ref:='LBCPAY-'||replace(gen_random_uuid()::text,'-','');
  insert into public.digital_product_orders(id,order_reference,customer_name,customer_email,customer_phone,currency,subtotal,discount,total,environment,consent_at)
  values(v_order_id,order_ref,btrim(p_name),lower(btrim(p_email)),coalesce(btrim(p_phone),''),'GHS',0,0,0,env_value,pg_catalog.now());
  for line in select value from jsonb_array_elements(p_lines) loop
    qty:=nullif(line->>'quantity','')::integer;
    if qty is null or qty<1 or qty>20 then raise exception 'Product quantity must be between one and twenty.' using errcode='22023'; end if;
    select * into product_row from public.digital_products where slug=line->>'slug' and status='published' and published_at<=pg_catalog.now() and not is_test_product for share;
    if not found or product_row.product_type<>'ready_made' or product_row.delivery_method<>'protected_download' or product_row.price is null or product_row.price<=0 or not exists(select 1 from public.digital_product_assets a where a.product_id=product_row.id and a.asset_type='protected_file') or product_row.currency<>'GHS' then raise exception 'A selected product is not available for direct checkout.' using errcode='22023'; end if;
    select pr.promotional_price into promo_price from public.digital_product_promotions pr where pr.product_id=product_row.id and pr.is_active and pr.starts_at<=pg_catalog.now() and pr.ends_at>pg_catalog.now() and pr.promotional_price<=product_row.price order by pr.starts_at desc limit 1;
    if promo_price is not null and (promo_price>product_row.price or promo_price<=0) then raise exception 'An active promotion cannot exceed the published catalogue price.' using errcode='23514'; end if;
    unit:=coalesce(promo_price,product_row.price);
    if exists(select 1 from public.digital_product_order_items oi where oi.order_id=v_order_id and oi.product_id=product_row.id) then raise exception 'Duplicate product lines are not accepted; combine quantity.' using errcode='22023'; end if;
    item_id:=gen_random_uuid();
    insert into public.digital_product_order_items(id,order_id,product_id,product_slug,product_name,product_version,quantity,unit_price,discount,currency,line_total)
    values(item_id,v_order_id,product_row.id,product_row.slug,product_row.name,product_row.updated_at,qty,product_row.price,(product_row.price-unit)*qty,'GHS',unit*qty);
    base_sum:=base_sum+product_row.price*qty; line_sum:=line_sum+unit*qty;
  end loop;
  if line_sum<=0 or line_sum>500000 then raise exception 'Order total is outside the permitted range.' using errcode='22023'; end if;
  total_discount:=base_sum-line_sum; order_total:=line_sum;
  update public.digital_product_orders set subtotal=base_sum,discount=total_discount,total=order_total where id=v_order_id;
  insert into public.digital_product_payment_attempts(order_id,environment,provider_reference,amount_minor,currency,status)
  values(v_order_id,env_value,pay_ref,round(order_total*100)::bigint,'GHS','initializing');
  return jsonb_build_object('order_id',v_order_id,'order_reference',order_ref,'payment_reference',pay_ref,'amount_minor',round(order_total*100)::bigint,'currency','GHS');
end;
$$;
revoke all on function public.create_digital_product_order(text,text,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.create_digital_product_order(text,text,text,jsonb,text) to service_role;

-- Staff-only checkout for explicitly designated harmless test products. Test
-- products are excluded from public listing by the policies and RPC above.
create or replace function public.create_digital_product_test_order(
  p_product_id uuid,
  p_customer_name text,
  p_customer_email text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  product_row public.digital_products%rowtype;
  settings_row public.digital_product_settings%rowtype;
  v_order_id uuid := gen_random_uuid();
  v_order_reference text;
  v_payment_reference text;
  v_amount_minor bigint;
  v_item_id uuid := gen_random_uuid();
begin
  if auth.uid() is null or private.has_permission('digital_products.manage') is distinct from true then
    raise exception 'Digital product management permission is required.' using errcode='42501';
  end if;
  if p_product_id is null or nullif(btrim(p_customer_name),'') is null
     or length(p_customer_name)>160 or p_customer_email is null
     or length(p_customer_email)>254
     or lower(btrim(p_customer_email)) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Valid test customer and designated product details are required.' using errcode='22023';
  end if;
  select * into settings_row from public.digital_product_settings where id=true;
  if not found or settings_row.gateway_environment is distinct from 'test' then
    raise exception 'The Digital Products gateway must be configured for test mode.' using errcode='55000';
  end if;
  select * into product_row from public.digital_products p
  where p.id=p_product_id and p.is_test_product
    and p.status='published' and p.published_at is not null and p.published_at<=now()
    and p.product_type='ready_made' and p.delivery_method='protected_download'
    and p.currency='GHS' and p.price>0
    and exists(select 1 from public.digital_product_assets a where a.product_id=p.id and a.asset_type='protected_file')
  for share;
  if not found then
    raise exception 'Only published, priced, GHS test products with a protected test file can be purchased in test mode.' using errcode='22023';
  end if;
  v_order_reference:='LBC-DP-TEST-'||to_char(now(),'YYYYMMDD')||'-'||upper(substr(replace(v_order_id::text,'-',''),1,12));
  v_payment_reference:='LBCPAY-'||replace(gen_random_uuid()::text,'-','');
  v_amount_minor:=round(product_row.price*100)::bigint;
  insert into public.digital_product_orders(
    id,order_reference,customer_name,customer_email,currency,subtotal,discount,total,environment,consent_at
  ) values (
    v_order_id,v_order_reference,btrim(p_customer_name),lower(btrim(p_customer_email)),
    'GHS',product_row.price,0,product_row.price,'test',now()
  );
  insert into public.digital_product_order_items(
    id,order_id,product_id,product_slug,product_name,product_version,quantity,unit_price,discount,currency,line_total
  ) values (
    v_item_id,v_order_id,product_row.id,product_row.slug,product_row.name,product_row.updated_at,
    1,product_row.price,0,'GHS',product_row.price
  );
  insert into public.digital_product_payment_attempts(order_id,environment,provider_reference,amount_minor,currency,status)
  values(v_order_id,'test',v_payment_reference,v_amount_minor,'GHS','initializing');
  return jsonb_build_object('order_id',v_order_id,'order_reference',v_order_reference,
    'payment_reference',v_payment_reference,'amount_minor',v_amount_minor,'currency','GHS');
end;
$$;
revoke all on function public.create_digital_product_test_order(uuid,text,text) from public,anon;
grant execute on function public.create_digital_product_test_order(uuid,text,text) to authenticated;

create or replace function public.record_digital_order_confirmation_sent(
  p_order_id uuid,
  p_resent boolean default false
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Trusted email delivery confirmation is required.' using errcode='42501';
  end if;
  if p_order_id is null or p_resent is null then
    raise exception 'A valid order and delivery result are required.' using errcode='22023';
  end if;
  update public.digital_product_orders
  set confirmation_sent_at=now(), confirmation_last_attempt_at=now()
  where id=p_order_id and status='paid';
  if not found then raise exception 'Only a paid order can record a sent confirmation.' using errcode='23514'; end if;
  insert into public.digital_product_delivery_events(order_id,event_type,source,details)
  values(p_order_id,'purchase_confirmation_sent','payment_confirmation',jsonb_build_object('resent',p_resent));
end;
$$;
revoke all on function public.record_digital_order_confirmation_sent(uuid,boolean) from public,anon,authenticated;
grant execute on function public.record_digital_order_confirmation_sent(uuid,boolean) to service_role;

commit;
