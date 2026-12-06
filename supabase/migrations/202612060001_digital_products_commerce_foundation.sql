-- Digital Products & Resources commerce foundation (revised, pending integration review).
-- Apply after 202612020001-202612020005 and the identity/access migrations.
-- No products, prices, credentials, or customer data are seeded here.
begin;

do $$
begin
  if to_regclass('public.finance_account_transactions') is null
     or to_regclass('public.finance_accounts') is null
     or to_regprocedure('private.has_permission(text)') is null then
    raise exception 'Apply and verify the Finance accounting and identity migrations before Digital Products.';
  end if;
end;
$$;

insert into public.permissions(permission_code, description)
values ('digital_products.manage', 'Manage Digital Products, categories, orders, requests and promotions.')
on conflict (permission_code) do nothing;
insert into public.role_permissions(role_code, permission_code)
values ('overall_admin', 'digital_products.manage')
on conflict (role_code, permission_code) do nothing;

create table if not exists public.digital_product_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  name text not null check (length(btrim(name)) between 2 and 100),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
insert into public.digital_product_categories(slug,name,sort_order) values
  ('language-learning','Language & Learning',1),
  ('education-careers','Education & Careers',2),
  ('digital-invitations-events','Digital Invitations & Events',3),
  ('ministry-leadership','Ministry & Leadership',4),
  ('digital-tools-software','Digital Tools & Software',5)
on conflict (slug) do nothing;

create table if not exists public.digital_products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  name text not null check (length(btrim(name)) between 2 and 180),
  short_description text not null default '' check (length(short_description) <= 500),
  description text not null default '' check (length(description) <= 12000),
  category_id uuid references public.digital_product_categories(id) on delete restrict,
  product_type text not null check (product_type in ('ready_made','personalised','software')),
  format text not null default '' check (length(format) <= 100),
  currency text not null default 'GHS' check (currency in ('GHS','EUR','USD')),
  price numeric(12,2) check (price is null or price >= 0),
  compare_at_price numeric(12,2) check (compare_at_price is null or compare_at_price >= 0),
  delivery_method text not null default 'protected_download' check (delivery_method in ('protected_download','custom_delivery','licence')),
  is_personalisable boolean not null default false,
  status text not null default 'draft' check (status in ('draft','published','archived')),
  is_featured boolean not null default false,
  published_at timestamptz,
  archived_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (compare_at_price is null or price is null or compare_at_price >= price)
);
create index if not exists digital_products_public_listing_idx
  on public.digital_products(status, published_at desc, created_at desc);
create index if not exists digital_products_category_idx
  on public.digital_products(category_id, status, name);

create table if not exists public.digital_product_assets (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.digital_products(id) on delete restrict,
  asset_type text not null check (asset_type in ('cover','preview','protected_file')),
  storage_path text not null unique,
  display_name text not null default '' check (length(display_name) <= 255),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);

create table if not exists public.digital_product_promotions (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.digital_products(id) on delete restrict,
  title text not null check (length(btrim(title)) between 2 and 160),
  promotional_price numeric(12,2) not null check (promotional_price >= 0),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  banner_path text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  check (ends_at > starts_at)
);
-- Reject invalid discounts when promotions are saved.
create or replace function public.validate_digital_promotion_price()
returns trigger language plpgsql set search_path = '' as $$
declare v_price numeric;
begin
  select p.price into v_price from public.digital_products p where p.id=new.product_id;
  if v_price is null or new.promotional_price>v_price then
    raise exception 'Promotion cannot exceed the product price or apply to an unpriced product.' using errcode='23514';
  end if;
  return new;
end;
$$;
create trigger digital_promotion_price_check before insert or update on public.digital_product_promotions
for each row execute function public.validate_digital_promotion_price();

create index if not exists digital_product_promotions_current_idx on public.digital_product_promotions(product_id, starts_at, ends_at) where is_active;

create table if not exists public.digital_product_orders (
  id uuid primary key default gen_random_uuid(),
  order_reference text not null unique,
  customer_name text not null check (length(btrim(customer_name)) between 2 and 160),
  customer_email text not null check (length(btrim(customer_email)) <= 254),
  customer_phone text not null default '' check (length(customer_phone) <= 40),
  currency text not null check (currency = 'GHS'),
  subtotal numeric(12,2) not null check (subtotal >= 0),
  discount numeric(12,2) not null default 0 check (discount >= 0),
  total numeric(12,2) not null check (total >= 0),
  status text not null default 'pending' check (status in ('pending','paid','failed','refunded','partially_refunded','cancelled')),
  environment text not null default 'test' check (environment in ('test','live')),
  consent_at timestamptz not null,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  updated_at timestamptz not null default now(),
  confirmation_sent_at timestamptz,
  confirmation_last_attempt_at timestamptz,
  check (total = subtotal - discount)
);
create index if not exists digital_product_orders_email_date_idx on public.digital_product_orders(lower(customer_email), created_at desc);

create table if not exists public.digital_product_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.digital_product_orders(id) on delete restrict,
  product_id uuid references public.digital_products(id) on delete set null,
  product_slug text not null,
  product_name text not null,
  product_version timestamptz not null,
  quantity integer not null check (quantity between 1 and 20),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  discount numeric(12,2) not null default 0 check (discount >= 0),
  currency text not null check (currency = 'GHS'),
  line_total numeric(12,2) not null check (line_total = quantity * unit_price - discount)
);
create index if not exists digital_product_order_items_order_idx on public.digital_product_order_items(order_id);

create table if not exists public.digital_product_payment_attempts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.digital_product_orders(id) on delete restrict,
  provider text not null default 'paystack' check (provider = 'paystack'),
  environment text not null check (environment in ('test','live')),
  provider_reference text not null unique,
  provider_transaction_id text unique,
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency = 'GHS'),
  status text not null default 'initializing' check (status in ('initializing','pending','success','failed','reversed','refunded')),
  provider_fee_minor bigint check (provider_fee_minor is null or provider_fee_minor >= 0),
  provider_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  verified_at timestamptz,
  unique (environment, provider_transaction_id)
);
create index if not exists digital_product_payment_order_idx on public.digital_product_payment_attempts(order_id, created_at desc);

create table if not exists public.digital_product_entitlements (
  id uuid primary key default gen_random_uuid(),
  order_item_id uuid not null references public.digital_product_order_items(id) on delete restrict,
  customer_email text not null,
  status text not null default 'active' check (status in ('active','revoked','expired')),
  created_at timestamptz not null default now(),
  unique(order_item_id)
);

create table if not exists public.digital_product_receipts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.digital_product_orders(id) on delete restrict,
  receipt_number text not null unique,
  issued_at timestamptz not null default now(),
  customer_name text not null,
  customer_email text not null,
  currency text not null check (currency = 'GHS'),
  amount_paid numeric(12,2) not null check (amount_paid >= 0),
  payment_reference text not null,
  environment text not null default 'test' check (environment in ('test','live')),
  payment_method text not null default 'Paystack',
  snapshot jsonb not null default '{}'::jsonb
);

create table if not exists public.digital_product_requests (
  id uuid primary key default gen_random_uuid(),
  request_reference text not null unique,
  customer_name text not null check (length(btrim(customer_name)) between 2 and 160),
  customer_email text not null check (length(btrim(customer_email)) <= 254),
  customer_phone text not null default '' check (length(customer_phone) <= 40),
  product_id uuid references public.digital_products(id) on delete set null,
  request_type text not null check (request_type in ('personalised','software','other')),
  specifications text not null check (length(btrim(specifications)) between 10 and 6000),
  status text not null default 'new' check (status in ('new','quoted','accepted','declined','paid','in_progress','delivered','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.digital_product_quotations (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.digital_product_requests(id) on delete restrict,
  currency text not null check (currency in ('GHS','EUR','USD')),
  amount numeric(12,2) not null check (amount >= 0),
  details text not null check (length(btrim(details)) between 2 and 4000),
  status text not null default 'draft' check (status in ('draft','sent','accepted','declined','expired')),
  valid_until timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.digital_product_settings (
  id boolean primary key default true check(id),
  gateway_environment text not null default 'test' check(gateway_environment in ('test','live')),
  checkout_currency text not null default 'GHS' check(checkout_currency='GHS'),
  finance_clearing_account_id uuid references public.finance_accounts(id) on delete restrict,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.digital_product_settings(id) values(true) on conflict(id) do nothing;

create table if not exists public.digital_product_api_rate_limits (
  client_hash text not null check(length(client_hash)=64),
  endpoint text not null check(endpoint in ('request','checkout','recovery')),
  window_started_at timestamptz not null default now(),
  request_count integer not null default 0 check(request_count>=0),
  primary key(client_hash,endpoint)
);
alter table public.digital_product_api_rate_limits enable row level security;
revoke all on public.digital_product_api_rate_limits from public,anon,authenticated;

create or replace function public.consume_digital_product_rate_limit(p_client_hash text,p_endpoint text,p_limit integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare count_value integer;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Trusted rate-limit processing is required.' using errcode='42501'; end if;
  if p_client_hash !~ '^[0-9a-f]{64}$' or p_endpoint not in ('request','checkout','recovery') or p_limit<1 or p_limit>30 then raise exception 'Invalid rate-limit input.' using errcode='22023'; end if;
  insert into public.digital_product_api_rate_limits(client_hash,endpoint,window_started_at,request_count)
  values(p_client_hash,p_endpoint,pg_catalog.now(),1)
  on conflict(client_hash,endpoint) do update set
    window_started_at=case when public.digital_product_api_rate_limits.window_started_at<pg_catalog.now()-interval '1 minute' then pg_catalog.now() else public.digital_product_api_rate_limits.window_started_at end,
    request_count=case when public.digital_product_api_rate_limits.window_started_at<pg_catalog.now()-interval '1 minute' then 1 else public.digital_product_api_rate_limits.request_count+1 end
  returning request_count into count_value;
  return count_value<=p_limit;
end;
$$;
revoke all on function public.consume_digital_product_rate_limit(text,text,integer) from public,anon,authenticated;
grant execute on function public.consume_digital_product_rate_limit(text,text,integer) to service_role;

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
  if env_value is null or env_value is distinct from p_environment then raise exception 'Payment environment configuration mismatch.' using errcode='23514'; end if;
  order_ref:='LBC-DP-'||to_char(pg_catalog.now(),'YYYYMMDD')||'-'||upper(substr(replace(v_order_id::text,'-',''),1,12));
  pay_ref:='LBCPAY-'||replace(gen_random_uuid()::text,'-','');
  insert into public.digital_product_orders(id,order_reference,customer_name,customer_email,customer_phone,currency,subtotal,discount,total,environment,consent_at)
  values(v_order_id,order_ref,btrim(p_name),lower(btrim(p_email)),coalesce(btrim(p_phone),''),'GHS',0,0,0,env_value,pg_catalog.now());
  for line in select value from jsonb_array_elements(p_lines) loop
    qty:=nullif(line->>'quantity','')::integer;
    if qty is null or qty<1 or qty>20 then raise exception 'Product quantity must be between one and twenty.' using errcode='22023'; end if;
    select * into product_row from public.digital_products where slug=line->>'slug' and status='published' and published_at<=pg_catalog.now() for share;
    if not found or product_row.product_type<>'ready_made' or product_row.delivery_method<>'protected_download' or product_row.price is null or product_row.price<=0 or not exists(select 1 from public.digital_product_assets a where a.product_id=product_row.id and a.asset_type='protected_file') or product_row.currency<>'GHS' then raise exception 'A selected product is not available for direct checkout.' using errcode='22023'; end if;
    select pr.promotional_price into promo_price from public.digital_product_promotions pr where pr.product_id=product_row.id and pr.is_active and pr.starts_at<=pg_catalog.now() and pr.ends_at>pg_catalog.now() and pr.promotional_price<=product_row.price order by pr.starts_at desc limit 1;
    if promo_price is not null and (promo_price > product_row.price or promo_price<=0) then raise exception 'An active promotion cannot exceed the published catalogue price.' using errcode='23514'; end if;
    unit:=coalesce(promo_price,product_row.price);
    if exists(select 1 from public.digital_product_order_items oi join public.digital_product_orders o on o.id=oi.order_id where o.id=v_order_id and oi.product_id=product_row.id) then raise exception 'Duplicate product lines are not accepted; combine quantity.' using errcode='22023'; end if;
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

create or replace function public.finalize_digital_product_payment(p_reference text,p_transaction_id text,p_amount_minor bigint,p_currency text,p_environment text,p_fee_minor bigint,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare attempt_row public.digital_product_payment_attempts%rowtype; order_row public.digital_product_orders%rowtype; settings_row public.digital_product_settings%rowtype; receipt_row public.digital_product_receipts%rowtype; gross numeric; fee numeric;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Trusted provider verification is required.' using errcode='42501'; end if;
  select * into attempt_row from public.digital_product_payment_attempts where provider_reference=p_reference for update;
  if not found or attempt_row.environment is distinct from p_environment or attempt_row.currency is distinct from p_currency or attempt_row.amount_minor is distinct from p_amount_minor then raise exception 'Provider transaction does not match the recorded order.' using errcode='23514'; end if;
  select * into order_row from public.digital_product_orders where id=attempt_row.order_id for update;
  if not found or order_row.environment is distinct from p_environment or order_row.total*100 is distinct from p_amount_minor::numeric then raise exception 'Order does not match verified payment.' using errcode='23514'; end if;
  if attempt_row.status='success' then
    if attempt_row.provider_transaction_id is distinct from p_transaction_id then raise exception 'Transaction identity mismatch.' using errcode='23514'; end if;
    select * into receipt_row from public.digital_product_receipts where order_id=order_row.id;
    return jsonb_build_object('order_reference',order_row.order_reference,'status',order_row.status,'receipt_number',receipt_row.receipt_number,'already_finalized',true);
  end if;
  if order_row.status <> 'pending' then raise exception 'Order already finalized or no longer payable; reconcile this payment manually.' using errcode='23514'; end if;
  select * into settings_row from public.digital_product_settings where id=true;
  if p_environment='live' and (settings_row.finance_clearing_account_id is null or not exists(select 1 from public.finance_accounts a where a.id=settings_row.finance_clearing_account_id and a.status='active' and a.account_type='gateway_clearing' and a.currency=p_currency)) then
    raise exception 'Configure an active GHS gateway-clearing account before completing commerce transactions.' using errcode='23514';
  end if;
  gross:=p_amount_minor::numeric/100; fee:=coalesce(p_fee_minor,0)::numeric/100;
  if nullif(btrim(p_transaction_id),'') is null or length(p_transaction_id)>200 or fee<0 or fee>gross then raise exception 'Verified provider transaction metadata is invalid.' using errcode='22023'; end if;
  update public.digital_product_payment_attempts set status='success',provider_transaction_id=p_transaction_id,provider_fee_minor=p_fee_minor,provider_payload=jsonb_build_object('reference',p_reference,'transaction_id',p_transaction_id,'amount_minor',p_amount_minor,'currency',p_currency,'environment',p_environment,'fee_minor',p_fee_minor),verified_at=pg_catalog.now() where id=attempt_row.id;
  update public.digital_product_orders set status='paid',paid_at=pg_catalog.now(),updated_at=pg_catalog.now() where id=order_row.id;
  insert into public.digital_product_receipts(order_id,receipt_number,customer_name,customer_email,currency,amount_paid,payment_reference,environment,snapshot)
  values(order_row.id,(case when p_environment='test' then 'LBC-TEST-DPR-' else 'LBC-DPR-' end)||to_char(pg_catalog.now(),'YYYY')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)),order_row.customer_name,order_row.customer_email,p_currency,gross,p_reference,p_environment,
    jsonb_build_object('environment',p_environment,'items',(select coalesce(jsonb_agg(jsonb_build_object('name',i.product_name,'slug',i.product_slug,'quantity',i.quantity,'unit_price',i.unit_price,'discount',i.discount,'line_total',i.line_total,'currency',i.currency) order by i.product_name),'[]'::jsonb) from public.digital_product_order_items i where i.order_id=order_row.id),'subtotal',order_row.subtotal,'discount',order_row.discount,'total',order_row.total)) returning * into receipt_row;
  insert into public.digital_product_entitlements(order_item_id,customer_email)
  select i.id,order_row.customer_email from public.digital_product_order_items i where i.order_id=order_row.id on conflict(order_item_id) do nothing;
  if p_environment='live' then
  insert into public.finance_account_transactions(account_id,transaction_date,flow,transaction_class,division_code,category,description,amount,currency,reference,source_type,source_id,movement_role,customer_name,customer_email,customer_reference,external_order_reference,payment_provider,provider_environment,external_transaction_reference,gross_amount,provider_fee,expected_settlement,settlement_status,occurred_at,notes)
  values(settings_row.finance_clearing_account_id,CURRENT_DATE,'inflow','operating_income','DIG','product_sales','Digital product order '||order_row.order_reference,gross,p_currency,p_reference,'digital_product_order',order_row.id::text,'gross',order_row.customer_name,order_row.customer_email,order_row.order_reference,order_row.order_reference,'paystack',p_environment,p_transaction_id,gross,fee,gross-fee,'pending',pg_catalog.now(),'Verified Paystack commerce sale. Settlement remains pending reconciliation.')
  on conflict(source_type,source_id,movement_role) do nothing;
  if fee>0 then
    insert into public.finance_account_transactions(account_id,transaction_date,flow,transaction_class,division_code,category,description,amount,currency,reference,source_type,source_id,movement_role,customer_name,customer_email,external_order_reference,settlement_status,occurred_at,notes)
    values(settings_row.finance_clearing_account_id,CURRENT_DATE,'outflow','processing_fee','DIG','payment_processing_fee','Paystack fee for '||order_row.order_reference,fee,p_currency,p_reference||':fee','digital_product_order',order_row.id::text,'processor_fee',order_row.customer_name,order_row.customer_email,order_row.order_reference,'pending',pg_catalog.now(),'Provider fee captured on verified transaction.')
    on conflict(source_type,source_id,movement_role) do nothing;
  end if;
  end if; -- live Finance posting only
  return jsonb_build_object('order_reference',order_row.order_reference,'status','paid','receipt_number',receipt_row.receipt_number,'already_finalized',false);
end;
$$;
revoke all on function public.finalize_digital_product_payment(text,text,bigint,text,text,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.finalize_digital_product_payment(text,text,bigint,text,text,bigint,jsonb) to service_role;

create or replace function public.create_digital_product_quotation(p_request_id uuid,p_currency text,p_amount numeric,p_details text,p_valid_until timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare quotation_id uuid;
begin
  if auth.uid() is null or not private.has_permission('digital_products.manage') then raise exception 'Digital product management permission is required.' using errcode='42501'; end if;
  if p_currency not in ('GHS','EUR','USD') or p_amount<0 or nullif(btrim(p_details),'') is null then raise exception 'Valid quote details are required.' using errcode='22023'; end if;
  perform 1 from public.digital_product_requests where id=p_request_id for update;
  if not found then raise exception 'Product request was not found.' using errcode='P0002'; end if;
  insert into public.digital_product_quotations(request_id,currency,amount,details,status,valid_until,created_by)
  values(p_request_id,p_currency,p_amount,btrim(p_details),'draft',p_valid_until,auth.uid()) returning id into quotation_id;
  -- Saving a draft does not mark the request as quoted or sent.
  return quotation_id;
end;
$$;
revoke all on function public.create_digital_product_quotation(uuid,text,numeric,text,timestamptz) from public,anon;
grant execute on function public.create_digital_product_quotation(uuid,text,numeric,text,timestamptz) to authenticated;

create or replace function public.claim_digital_order_confirmation(p_order_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare claimed uuid;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Trusted notification processing is required.' using errcode='42501'; end if;
  update public.digital_product_orders set confirmation_last_attempt_at=pg_catalog.now()
  where id=p_order_id and status='paid' and confirmation_sent_at is null
    and (confirmation_last_attempt_at is null or confirmation_last_attempt_at < pg_catalog.now()-interval '2 minutes')
  returning id into claimed;
  return claimed is not null;
end;
$$;
revoke all on function public.claim_digital_order_confirmation(uuid) from public,anon,authenticated;
grant execute on function public.claim_digital_order_confirmation(uuid) to service_role;

create or replace function public.list_digital_gateway_accounts()
returns table(id uuid,name text,currency text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.has_permission('digital_products.manage') then raise exception 'Digital product management permission is required.' using errcode='42501'; end if;
  return query select a.id,a.name,a.currency from public.finance_accounts a where a.status='active' and a.account_type='gateway_clearing' and a.currency='GHS' order by a.name;
end;
$$;
revoke all on function public.list_digital_gateway_accounts() from public,anon;
grant execute on function public.list_digital_gateway_accounts() to authenticated;

create or replace function public.configure_digital_gateway_account(p_finance_account_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.has_permission('digital_products.manage') then raise exception 'Digital product management permission is required.' using errcode='42501'; end if;
  if not exists(select 1 from public.finance_accounts a where a.id=p_finance_account_id and a.status='active' and a.account_type='gateway_clearing' and a.currency='GHS') then raise exception 'Select an active GHS gateway-clearing account.' using errcode='22023'; end if;
  update public.digital_product_settings set finance_clearing_account_id=p_finance_account_id,updated_by=auth.uid(),updated_at=pg_catalog.now() where id=true;
end;
$$;
revoke all on function public.configure_digital_gateway_account(uuid) from public,anon;
grant execute on function public.configure_digital_gateway_account(uuid) to authenticated;

do $$ declare t text; begin
  foreach t in array array['digital_product_categories','digital_products','digital_product_assets','digital_product_promotions','digital_product_orders','digital_product_order_items','digital_product_payment_attempts','digital_product_entitlements','digital_product_receipts','digital_product_requests','digital_product_quotations','digital_product_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;

grant select on public.digital_product_categories, public.digital_products, public.digital_product_assets, public.digital_product_promotions to anon, authenticated;
grant select, insert, update on public.digital_product_categories, public.digital_products, public.digital_product_assets, public.digital_product_promotions to authenticated;
grant select on public.digital_product_orders, public.digital_product_order_items, public.digital_product_payment_attempts, public.digital_product_entitlements, public.digital_product_receipts, public.digital_product_requests, public.digital_product_quotations to authenticated;
grant select on public.digital_product_settings to authenticated;
grant all on public.digital_product_categories, public.digital_products, public.digital_product_assets,
  public.digital_product_promotions, public.digital_product_orders, public.digital_product_order_items,
  public.digital_product_payment_attempts, public.digital_product_entitlements, public.digital_product_receipts,
  public.digital_product_requests, public.digital_product_quotations, public.digital_product_settings,
  public.digital_product_api_rate_limits to service_role;

create policy digital_categories_published_read on public.digital_product_categories for select to anon, authenticated using (is_active);
create policy digital_products_published_read on public.digital_products for select to anon, authenticated using (status = 'published' and published_at is not null and published_at <= now());
create policy digital_assets_public_preview_read on public.digital_product_assets for select to anon, authenticated using (asset_type in ('cover','preview') and exists (select 1 from public.digital_products p where p.id=product_id and p.status='published' and p.published_at <= now()));
create policy digital_promotions_public_current_read on public.digital_product_promotions for select to anon, authenticated using (is_active and starts_at <= now() and ends_at > now() and exists(select 1 from public.digital_products p where p.id=product_id and p.status='published' and p.published_at <= now()));

create policy digital_categories_staff_read on public.digital_product_categories for select to authenticated using (private.has_permission('digital_products.manage'));
create policy digital_categories_staff_insert on public.digital_product_categories for insert to authenticated with check (private.has_permission('digital_products.manage'));
create policy digital_categories_staff_update on public.digital_product_categories for update to authenticated using (private.has_permission('digital_products.manage')) with check (private.has_permission('digital_products.manage'));
create policy digital_products_staff_read on public.digital_products for select to authenticated using (private.has_permission('digital_products.manage'));
create policy digital_products_staff_insert on public.digital_products for insert to authenticated with check (private.has_permission('digital_products.manage') and created_by=auth.uid() and updated_by=auth.uid());
create policy digital_products_staff_update on public.digital_products for update to authenticated using (private.has_permission('digital_products.manage')) with check (private.has_permission('digital_products.manage') and updated_by=auth.uid());
create policy digital_assets_staff_read on public.digital_product_assets for select to authenticated using (private.has_permission('digital_products.manage'));
create policy digital_assets_staff_insert on public.digital_product_assets for insert to authenticated with check (private.has_permission('digital_products.manage') and created_by=auth.uid());
-- Asset deletion deliberately not granted until purchased-file retention is implemented.
create policy digital_promotions_staff_read on public.digital_product_promotions for select to authenticated using (private.has_permission('digital_products.manage'));
create policy digital_promotions_staff_insert on public.digital_product_promotions for insert to authenticated with check (private.has_permission('digital_products.manage') and created_by=auth.uid());
create policy digital_promotions_staff_update on public.digital_product_promotions for update to authenticated using (private.has_permission('digital_products.manage')) with check (private.has_permission('digital_products.manage'));
create policy digital_orders_staff_read on public.digital_product_orders for select to authenticated using (private.has_permission('digital_products.manage'));
create policy digital_items_staff_read on public.digital_product_order_items for select to authenticated using (private.has_permission('digital_products.manage'));
create policy digital_attempts_staff_read on public.digital_product_payment_attempts for select to authenticated using (private.has_permission('digital_products.manage'));
create policy digital_entitlements_staff_read on public.digital_product_entitlements for select to authenticated using (private.has_permission('digital_products.manage'));
create policy digital_receipts_staff_read on public.digital_product_receipts for select to authenticated using (private.has_permission('digital_products.manage'));
create policy digital_requests_staff_read on public.digital_product_requests for select to authenticated using (private.has_permission('digital_products.manage'));
create policy digital_quotations_staff_read on public.digital_product_quotations for select to authenticated using (private.has_permission('digital_products.manage'));
-- Quotation creation remains RPC-only; sent/accepted lifecycle requires a dedicated workflow.
create policy digital_settings_staff_read on public.digital_product_settings for select to authenticated using (private.has_permission('digital_products.manage'));
create policy digital_settings_staff_update on public.digital_product_settings for update to authenticated using (private.has_permission('digital_products.manage')) with check (private.has_permission('digital_products.manage') and updated_by=auth.uid());

do $$
begin
  if exists (
    select 1 from storage.buckets b
    where b.id='lbc-digital-previews'
      and (b.public or coalesce(b.file_size_limit,0)<5242880
        or b.allowed_mime_types is null
        or not array['image/jpeg','image/png','image/webp','application/pdf']::text[] <@ b.allowed_mime_types)
  ) or exists (
    select 1 from storage.buckets b
    where b.id='lbc-digital-products'
      and (b.public or coalesce(b.file_size_limit,0)<52428800
        or b.allowed_mime_types is null
        or not array['application/pdf','application/zip','application/epub+zip','application/vnd.openxmlformats-officedocument.wordprocessingml.document']::text[] <@ b.allowed_mime_types)
  ) then
    raise exception 'An existing digital product Storage bucket has incompatible privacy, size or MIME settings; inspect it before applying.';
  end if;
end;
$$;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('lbc-digital-previews','lbc-digital-previews',false,5242880,array['image/jpeg','image/png','image/webp','application/pdf']),
       ('lbc-digital-products','lbc-digital-products',false,52428800,array['application/pdf','application/zip','application/epub+zip','application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do nothing;

create policy lbc_digital_assets_staff_upload on storage.objects for insert to authenticated with check (
  bucket_id in ('lbc-digital-previews','lbc-digital-products') and private.has_permission('digital_products.manage')
);
create policy lbc_digital_assets_staff_update on storage.objects for update to authenticated using (
  bucket_id='lbc-digital-previews' and private.has_permission('digital_products.manage')
) with check (bucket_id='lbc-digital-previews' and private.has_permission('digital_products.manage'));
create policy lbc_digital_assets_staff_delete on storage.objects for delete to authenticated using (
  bucket_id='lbc-digital-previews' and private.has_permission('digital_products.manage')
);
create policy lbc_digital_preview_staff_read on storage.objects for select to authenticated using (bucket_id='lbc-digital-previews' and private.has_permission('digital_products.manage'));

create or replace function public.list_published_digital_storefront()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'categories', coalesce((select jsonb_agg(to_jsonb(c) order by c.sort_order,c.name) from public.digital_product_categories c where c.is_active),'[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object(
      'id',p.id,'slug',p.slug,'name',p.name,'short_description',p.short_description,'description',p.description,
      'category_id',p.category_id,'product_type',p.product_type,'format',p.format,'currency',p.currency,'price',p.price,
      'compare_at_price',case when promo.id is not null then p.price else p.compare_at_price end,
      'promotional_price',promo.promotional_price,'delivery_method',p.delivery_method,'is_personalisable',p.is_personalisable,
      'is_featured',p.is_featured,'published_at',p.published_at,
      'direct_checkout_available',p.product_type='ready_made' and p.price>0 and p.currency='GHS' and p.delivery_method='protected_download' and coalesce(promo.promotional_price,p.price)>0 and coalesce(promo.promotional_price,p.price)<=p.price and exists(select 1 from public.digital_product_assets a where a.product_id=p.id and a.asset_type='protected_file'),
      'sales_count',coalesce((select sum(i.quantity)::integer from public.digital_product_order_items i join public.digital_product_orders o on o.id=i.order_id where i.product_id=p.id and o.status='paid' and o.environment='live'),0),
      'assets',coalesce((select jsonb_agg(jsonb_build_object('asset_type',a.asset_type,'storage_path',a.storage_path,'display_name',a.display_name,'sort_order',a.sort_order) order by a.sort_order)
        from public.digital_product_assets a where a.product_id=p.id and a.asset_type in ('cover','preview')),'[]'::jsonb)
    ) order by p.is_featured desc,p.published_at desc) from public.digital_products p
      left join lateral (select pr.id,pr.promotional_price from public.digital_product_promotions pr where pr.product_id=p.id and pr.is_active and pr.starts_at <= now() and pr.ends_at>now() and pr.promotional_price<=p.price order by pr.starts_at desc limit 1) promo on true
      where p.status='published' and p.published_at <= now()),'[]'::jsonb),
    'promotions', coalesce((select jsonb_agg(jsonb_build_object(
      'id',pr.id,'title',pr.title,'product_id',pr.product_id,'banner_path',pr.banner_path,
      'starts_at',pr.starts_at,'ends_at',pr.ends_at
    ) order by pr.starts_at desc)
      from public.digital_product_promotions pr
      join public.digital_products p on p.id=pr.product_id
      where pr.is_active and pr.starts_at <= now() and pr.ends_at > now()
        and p.status='published' and p.published_at <= now() and pr.banner_path is not null
    ),'[]'::jsonb)
  );
$$;
revoke all on function public.list_published_digital_storefront() from public;
grant execute on function public.list_published_digital_storefront() to anon, authenticated, service_role;

commit;
