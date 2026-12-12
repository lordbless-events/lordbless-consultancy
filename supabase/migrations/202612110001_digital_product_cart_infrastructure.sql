begin;

-- Assignment 006A-05B: corrected candidate; first execute the ROLLBACK validation copy.
-- No live checkout, production reminder sending or scheduler activation is authorised.
-- Payment-side cart/campaign triggers are installed DISABLED pending integration tests.
set local lock_timeout = '5s';
set local statement_timeout = '120s';
do $$
declare v_name text;
begin
  foreach v_name in array array['digital_products','digital_product_assets','digital_product_orders',
    'digital_product_order_items','digital_product_payment_attempts','digital_product_api_rate_limits',
    'digital_product_settings','digital_product_delivery_events','digital_product_receipts',
    'digital_product_entitlements'] loop
    if pg_catalog.to_regclass('public.'||v_name) is null then
      raise exception 'Missing prerequisite table: %',v_name;
    end if;
  end loop;
  if pg_catalog.to_regclass('storage.objects') is null or
     pg_catalog.to_regprocedure('private.has_permission(text)') is null or
     pg_catalog.to_regprocedure('public.reorder_digital_product_previews(uuid,uuid[])') is null then
    raise exception 'Missing storage, permission or preview-reordering prerequisite.';
  end if;
  if not exists(select 1 from information_schema.columns where table_schema='public'
    and table_name='digital_product_order_items' and column_name='protected_storage_path') then
    raise exception 'Missing protected file snapshot column; verify recovery migration first.';
  end if;
  if pg_catalog.to_regclass('public.digital_product_carts') is not null then
    raise exception 'Cart migration appears already installed or partially installed; stop and inspect.';
  end if;
end;
$$;

alter table public.digital_product_api_rate_limits
  drop constraint if exists digital_product_api_rate_limits_endpoint_check;
alter table public.digital_product_api_rate_limits
  add constraint digital_product_api_rate_limits_endpoint_check
  check(endpoint in ('request','checkout','recovery','status','cart','campaign'));

-- Keep the existing service-role rate limiter compatible with the new cart endpoint.
create or replace function public.consume_digital_product_rate_limit(p_client_hash text,p_endpoint text,p_limit integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare count_value integer;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Trusted rate-limit processing is required.' using errcode='42501'; end if;
  if p_client_hash is null or p_client_hash !~ '^[0-9a-f]{64}$' or p_endpoint is null or p_endpoint not in ('request','checkout','recovery','status','cart','campaign') or p_limit is null or p_limit<1 or p_limit>30 then
    raise exception 'Invalid rate-limit input.' using errcode='22023';
  end if;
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

-- Persistent digital-customer carts are separate from consultancy clients.
create table if not exists public.digital_product_customers (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(btrim(email)) and length(email) between 3 and 254),
  email_verified_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.digital_product_cart_challenges (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(btrim(email)) and length(email) between 3 and 254),
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  pending_items jsonb not null default '[]'::jsonb check (jsonb_typeof(pending_items)='array'),
  pending_reminder_consent boolean not null default false,
  expires_at timestamptz not null,
  attempts smallint not null default 0 check (attempts between 0 and 5),
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists digital_product_cart_challenges_lookup_idx
  on public.digital_product_cart_challenges(email, created_at desc);

create table if not exists public.digital_product_customer_sessions (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.digital_product_customers(id) on delete restrict,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists digital_product_customer_sessions_customer_idx
  on public.digital_product_customer_sessions(customer_id, expires_at desc);

create table if not exists public.digital_product_carts (
  id uuid primary key default gen_random_uuid(),
  cart_reference text not null unique default ('LBC-CART-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,12))),
  customer_id uuid not null references public.digital_product_customers(id) on delete restrict,
  status text not null default 'saved' check (status in ('active','saved','abandoned','checkout_initiated','converted','archived')),
  environment text not null default 'live' check (environment='live'),
  revision bigint not null default 1 check (revision>0),
  currency text not null default 'GHS' check (currency='GHS'),
  reminder_consent boolean not null default false,
  reminder_consent_at timestamptz,
  reminder_consent_source text,
  last_meaningful_activity_at timestamptz not null default now(),
  converted_order_id uuid references public.digital_product_orders(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((reminder_consent and reminder_consent_at is not null) or (not reminder_consent and reminder_consent_at is null))
);
create unique index if not exists digital_product_carts_one_open_per_customer_idx
  on public.digital_product_carts(customer_id) where status in ('active','saved','abandoned','checkout_initiated');
create index if not exists digital_product_carts_activity_idx
  on public.digital_product_carts(status,last_meaningful_activity_at);

create table if not exists public.digital_product_cart_items (
  id uuid primary key default gen_random_uuid(),
  cart_id uuid not null references public.digital_product_carts(id) on delete restrict,
  product_id uuid references public.digital_products(id) on delete set null,
  product_slug text not null,
  product_name_snapshot text not null,
  item_state text not null default 'active' check (item_state in ('active','saved','converted')),
  quantity smallint not null default 1 check (quantity between 1 and 20),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(cart_id,product_slug)
);
create index if not exists digital_product_cart_items_cart_idx
  on public.digital_product_cart_items(cart_id,item_state);

create or replace function public.is_valid_digital_cart_reminder_stages(p_stages jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare v_stage jsonb; v_day integer; v_seen integer[]:=array[]::integer[];
begin
  if p_stages is null or jsonb_typeof(p_stages)<>'array' or jsonb_array_length(p_stages)<1 or jsonb_array_length(p_stages)>3 then return false; end if;
  for v_stage in select value from jsonb_array_elements(p_stages) loop
    if jsonb_typeof(v_stage)<>'object' or coalesce(v_stage->>'day','') !~ '^[1-9][0-9]{0,2}$'
      or coalesce(v_stage->>'enabled','') not in ('true','false') then return false; end if;
    v_day:=(v_stage->>'day')::integer;
    if v_day<1 or v_day>365 or v_day=any(v_seen) then return false; end if;
    v_seen:=array_append(v_seen,v_day);
  end loop;
  return true;
exception when others then return false;
end $$;
revoke all on function public.is_valid_digital_cart_reminder_stages(jsonb) from public,anon;
grant execute on function public.is_valid_digital_cart_reminder_stages(jsonb) to authenticated,service_role;

create table if not exists public.digital_product_cart_settings (
  id boolean primary key default true check(id),
  reminders_enabled boolean not null default false,
  reminder_stages jsonb not null default '[{"day":3,"enabled":false},{"day":14,"enabled":true},{"day":30,"enabled":false}]'::jsonb,
  maximum_reminders integer not null default 3 check (maximum_reminders between 0 and 10),
  maximum_retries_per_stage integer not null default 2 check (maximum_retries_per_stage between 0 and 5),
  minimum_interval_hours integer not null default 24 check (minimum_interval_hours between 1 and 168),
  retry_delay_minutes integer not null default 30 check (retry_delay_minutes between 5 and 360),
  retention_review_days integer not null default 90 check (retention_review_days between 30 and 730),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (public.is_valid_digital_cart_reminder_stages(reminder_stages))
);
insert into public.digital_product_cart_settings(id) values(true) on conflict(id) do nothing;

create table if not exists public.digital_product_cart_reminder_events (
  id uuid primary key default gen_random_uuid(),
  cart_id uuid not null references public.digital_product_carts(id) on delete restrict,
  stage_day integer not null check (stage_day between 1 and 365),
  status text not null default 'sending' check (status in ('sending','provider_accepted','failed','suppressed')),
  attempt_count integer not null default 1 check (attempt_count between 1 and 10),
  provider_message_id text,
  error_code text,
  next_attempt_at timestamptz,
  claimed_at timestamptz not null default now(),
  lease_expires_at timestamptz,
  claimed_cart_revision bigint check (claimed_cart_revision>0),
  provider_accepted_at timestamptz,
  encrypted_message_snapshot text,
  attributed_order_id uuid references public.digital_product_orders(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(cart_id,stage_day)
);
-- One in-flight reminder per cart, even if scheduler settings change.
create unique index if not exists digital_product_cart_one_sending_reminder_idx
  on public.digital_product_cart_reminder_events(cart_id) where status='sending';
-- Reminder stages and send caps apply for the lifetime of a cart; returning does not
-- reset accepted reminders. A new cart is created after conversion/archive.
create index if not exists digital_product_cart_reminders_due_idx
  on public.digital_product_cart_reminder_events(status,next_attempt_at);
alter table public.digital_product_carts add column if not exists reminder_attribution_event_id uuid references public.digital_product_cart_reminder_events(id) on delete set null;
create unique index if not exists digital_product_cart_reminder_attributed_order_idx on public.digital_product_cart_reminder_events(attributed_order_id) where attributed_order_id is not null;

create table if not exists public.digital_product_cart_orders (
  cart_id uuid not null references public.digital_product_carts(id) on delete restrict,
  order_id uuid not null references public.digital_product_orders(id) on delete restrict,
  converted_at timestamptz not null default now(),
  primary key(cart_id,order_id)
);

-- Checkout associations are explicit, immutable snapshots. A paid order must never be
-- matched to a cart by email or product-name coincidence.
create table if not exists public.digital_product_cart_checkout_associations (
  id uuid primary key default gen_random_uuid(),
  cart_id uuid not null references public.digital_product_carts(id) on delete restrict,
  order_id uuid not null unique references public.digital_product_orders(id) on delete restrict,
  environment text not null check (environment in ('test','live')),
  checkout_snapshot jsonb not null check (jsonb_typeof(checkout_snapshot)='array'),
  checkout_cart_revision bigint not null check (checkout_cart_revision>0),
  reminder_event_id uuid references public.digital_product_cart_reminder_events(id) on delete restrict,
  status text not null default 'pending' check (status in ('pending','paid','cancelled','failed','expired','needs_reconciliation')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create or replace function public.prevent_digital_cart_checkout_snapshot_change()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.cart_id is distinct from old.cart_id or new.order_id is distinct from old.order_id
    or new.environment is distinct from old.environment or new.checkout_snapshot is distinct from old.checkout_snapshot
    or new.checkout_cart_revision is distinct from old.checkout_cart_revision
    or new.reminder_event_id is distinct from old.reminder_event_id then
    raise exception 'Checkout association identity and snapshot are immutable.' using errcode='23514';
  end if;
  return new;
end $$;
revoke all on function public.prevent_digital_cart_checkout_snapshot_change() from public,anon,authenticated;
drop trigger if exists digital_product_cart_checkout_snapshot_immutable on public.digital_product_cart_checkout_associations;
create trigger digital_product_cart_checkout_snapshot_immutable before update on public.digital_product_cart_checkout_associations
for each row execute function public.prevent_digital_cart_checkout_snapshot_change();
create unique index if not exists digital_product_cart_one_pending_checkout_idx
  on public.digital_product_cart_checkout_associations(cart_id) where status='pending';
create index if not exists digital_product_cart_checkout_status_idx
  on public.digital_product_cart_checkout_associations(status,expires_at);

create table if not exists public.digital_product_cart_reconciliation (
  id bigint generated always as identity primary key,
  order_id uuid not null unique references public.digital_product_orders(id) on delete restrict,
  cart_id uuid references public.digital_product_carts(id) on delete restrict,
  reason_code text not null,
  details jsonb not null default '{}'::jsonb,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.digital_product_cart_tokens (
  id uuid primary key default gen_random_uuid(),
  cart_id uuid not null references public.digital_product_carts(id) on delete restrict,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  token_type text not null check (token_type in ('restore','unsubscribe')),
  reminder_event_id uuid references public.digital_product_cart_reminder_events(id) on delete restrict,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.digital_product_campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 160),
  campaign_type text not null check (campaign_type in ('announcement','featured_product','collection','banner','service')),
  title text not null check (length(btrim(title)) between 2 and 160),
  body text not null default '' check (length(body) <= 1000),
  product_id uuid references public.digital_products(id) on delete restrict,
  banner_path text,
  destination_url text,
  placements text[] not null default array['storefront']::text[],
  priority integer not null default 100 check (priority between 0 and 10000),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  is_active boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (destination_url is null or (
    position(chr(92) in destination_url)=0 and lower(destination_url) !~ '%5c|%2f%2f' and destination_url !~ '[[:space:][:cntrl:]]'
    and ((destination_url ~* '^https://[a-z0-9.-]+(:[0-9]{1,5})?(/[^[:space:][:cntrl:]]*)?$')
      or (left(destination_url,1)='/' and left(destination_url,2)<>'//')))),
  check (placements <@ array['storefront','product_detail','cart','recovery','delivery','footer']::text[]),
  check (product_id is null or campaign_type in ('featured_product','collection','banner'))
);
create index if not exists digital_product_campaigns_public_idx
  on public.digital_product_campaigns(is_active,starts_at,ends_at,priority);

create table if not exists public.digital_product_campaign_events (
  id bigint generated always as identity primary key,
  campaign_id uuid not null references public.digital_product_campaigns(id) on delete restrict,
  event_type text not null check (event_type in ('impression','click','verified_conversion')),
  environment text not null default 'live' check (environment in ('test','live')),
  order_id uuid references public.digital_product_orders(id) on delete restrict,
  anonymous_session_hash text check (anonymous_session_hash is null or anonymous_session_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  check ((event_type='verified_conversion' and order_id is not null) or (event_type<>'verified_conversion' and order_id is null))
);
create unique index if not exists digital_product_campaign_conversion_once_idx
  on public.digital_product_campaign_events(campaign_id,order_id) where event_type='verified_conversion';
create table if not exists public.digital_product_campaign_checkout_associations (
  order_id uuid primary key references public.digital_product_orders(id) on delete restrict,
  campaign_id uuid not null references public.digital_product_campaigns(id) on delete restrict,
  anonymous_session_hash text not null check (anonymous_session_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
create index if not exists digital_product_campaign_events_campaign_idx
  on public.digital_product_campaign_events(campaign_id,event_type,created_at desc);

alter table public.digital_product_customers enable row level security;
alter table public.digital_product_cart_challenges enable row level security;
alter table public.digital_product_customer_sessions enable row level security;
alter table public.digital_product_carts enable row level security;
alter table public.digital_product_cart_items enable row level security;
alter table public.digital_product_cart_settings enable row level security;
alter table public.digital_product_cart_reminder_events enable row level security;
alter table public.digital_product_cart_tokens enable row level security;
alter table public.digital_product_cart_orders enable row level security;
alter table public.digital_product_campaigns enable row level security;
alter table public.digital_product_campaign_events enable row level security;
alter table public.digital_product_campaign_checkout_associations enable row level security;
alter table public.digital_product_cart_checkout_associations enable row level security;
alter table public.digital_product_cart_reconciliation enable row level security;

revoke all on public.digital_product_customers,public.digital_product_cart_challenges,public.digital_product_customer_sessions,
  public.digital_product_carts,public.digital_product_cart_items,public.digital_product_cart_reminder_events,
  public.digital_product_cart_tokens,public.digital_product_cart_orders,public.digital_product_campaign_events,
  public.digital_product_cart_checkout_associations,public.digital_product_cart_reconciliation,public.digital_product_campaign_checkout_associations from public,anon,authenticated;
revoke all on public.digital_product_cart_settings,public.digital_product_campaigns from public,anon;
grant select on public.digital_product_carts,public.digital_product_cart_items,public.digital_product_cart_orders,
  public.digital_product_cart_checkout_associations,public.digital_product_cart_reconciliation,
  public.digital_product_campaigns,public.digital_product_campaign_events,public.digital_product_cart_settings to authenticated;
-- Staff must use an explicit field list; encrypted message snapshots are service-only.
revoke select on public.digital_product_cart_reminder_events from authenticated;
grant select (id,cart_id,stage_day,status,attempt_count,provider_message_id,error_code,next_attempt_at,
  claimed_at,lease_expires_at,provider_accepted_at,attributed_order_id,created_at,updated_at)
  on public.digital_product_cart_reminder_events to authenticated;
grant insert,update,delete on public.digital_product_campaigns to authenticated;
grant update on public.digital_product_cart_settings to authenticated;
grant select,insert,update,delete on public.digital_product_customers,public.digital_product_cart_challenges,
  public.digital_product_customer_sessions,public.digital_product_carts,public.digital_product_cart_items,
  public.digital_product_cart_reminder_events,public.digital_product_cart_tokens,public.digital_product_cart_orders,public.digital_product_campaign_events,
  public.digital_product_cart_checkout_associations,public.digital_product_cart_reconciliation to service_role;
grant select,insert,update,delete on public.digital_product_campaign_checkout_associations to service_role;
grant select on public.digital_product_cart_settings to service_role;
grant usage,select on sequence public.digital_product_campaign_events_id_seq to service_role;
grant usage,select on sequence public.digital_product_cart_reconciliation_id_seq to service_role;

drop policy if exists digital_product_carts_staff_read on public.digital_product_carts;
create policy digital_product_carts_staff_read on public.digital_product_carts for select to authenticated
  using (private.has_permission('digital_products.manage') is true);
drop policy if exists digital_product_cart_items_staff_read on public.digital_product_cart_items;
create policy digital_product_cart_items_staff_read on public.digital_product_cart_items for select to authenticated
  using (private.has_permission('digital_products.manage') is true);
drop policy if exists digital_product_cart_orders_staff_read on public.digital_product_cart_orders;
create policy digital_product_cart_orders_staff_read on public.digital_product_cart_orders for select to authenticated
  using (private.has_permission('digital_products.manage') is true);
drop policy if exists digital_product_cart_checkout_staff_read on public.digital_product_cart_checkout_associations;
create policy digital_product_cart_checkout_staff_read on public.digital_product_cart_checkout_associations for select to authenticated
  using (private.has_permission('digital_products.manage') is true);
drop policy if exists digital_product_cart_reconciliation_staff_read on public.digital_product_cart_reconciliation;
create policy digital_product_cart_reconciliation_staff_read on public.digital_product_cart_reconciliation for select to authenticated
  using (private.has_permission('digital_products.manage') is true);

drop policy if exists digital_product_cart_reminders_staff_read on public.digital_product_cart_reminder_events;
create policy digital_product_cart_reminders_staff_read on public.digital_product_cart_reminder_events for select to authenticated
  using (private.has_permission('digital_products.manage') is true);
drop policy if exists digital_product_cart_settings_staff_read on public.digital_product_cart_settings;
create policy digital_product_cart_settings_staff_read on public.digital_product_cart_settings for select to authenticated
  using (private.has_permission('digital_products.manage') is true);
drop policy if exists digital_product_cart_settings_staff_update on public.digital_product_cart_settings;
create policy digital_product_cart_settings_staff_update on public.digital_product_cart_settings for update to authenticated
  using (private.has_permission('digital_products.manage') is true)
  with check (private.has_permission('digital_products.manage') is true and updated_by=auth.uid());
drop policy if exists digital_product_campaigns_staff_read on public.digital_product_campaigns;
create policy digital_product_campaigns_staff_read on public.digital_product_campaigns for select to authenticated
  using (private.has_permission('digital_products.manage') is true);
drop policy if exists digital_product_campaigns_staff_insert on public.digital_product_campaigns;
create policy digital_product_campaigns_staff_insert on public.digital_product_campaigns for insert to authenticated
  with check (private.has_permission('digital_products.manage') is true and created_by=auth.uid());
drop policy if exists digital_product_campaigns_staff_update on public.digital_product_campaigns;
create policy digital_product_campaigns_staff_update on public.digital_product_campaigns for update to authenticated
  using (private.has_permission('digital_products.manage') is true)
  with check (private.has_permission('digital_products.manage') is true and updated_by=auth.uid());
drop policy if exists digital_product_campaign_events_staff_read on public.digital_product_campaign_events;
create policy digital_product_campaign_events_staff_read on public.digital_product_campaign_events for select to authenticated
  using (private.has_permission('digital_products.manage') is true);

create or replace function public.consume_digital_product_cart_challenge(p_email text,p_code_hash text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_result jsonb;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Trusted cart verification required.' using errcode='42501'; end if;
  if p_email is null or p_code_hash is null or p_code_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid verification input.' using errcode='22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(pg_catalog.lower(pg_catalog.btrim(p_email)),7331));
  with selected as (
    select c.id from public.digital_product_cart_challenges c where c.email=pg_catalog.lower(pg_catalog.btrim(p_email))
    and c.consumed_at is null and c.expires_at>pg_catalog.now() and c.attempts<5 order by c.created_at desc limit 1 for update)
  update public.digital_product_cart_challenges c set attempts=c.attempts+1,
    consumed_at=case when c.code_hash=p_code_hash then pg_catalog.now() else c.consumed_at end
  from selected s where c.id=s.id
  returning case when c.code_hash=p_code_hash then
    jsonb_build_object('id',c.id,'email',c.email,'items',c.pending_items,'reminder_consent',c.pending_reminder_consent)
    else null end into v_result;
  return v_result;
end $$;
revoke all on function public.consume_digital_product_cart_challenge(text,text) from public,anon,authenticated;
grant execute on function public.consume_digital_product_cart_challenge(text,text) to service_role;

create or replace function public.issue_digital_product_cart_challenge(p_email text,p_code_hash text,p_expires_at timestamptz,p_pending_items jsonb,p_reminder_consent boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid; v_email text;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Trusted cart verification required.' using errcode='42501'; end if;
  v_email:=pg_catalog.lower(pg_catalog.btrim(p_email));
  if v_email is null or length(v_email) not between 3 and 254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    or p_code_hash is null or p_code_hash !~ '^[0-9a-f]{64}$' or p_expires_at is null or p_expires_at<=pg_catalog.now()
    or p_expires_at>pg_catalog.now()+interval '20 minutes' or p_pending_items is null
    or jsonb_typeof(p_pending_items) is distinct from 'array' or jsonb_array_length(p_pending_items)>40 then
    raise exception 'Invalid cart verification challenge.' using errcode='22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_email,7331));
  update public.digital_product_cart_challenges set consumed_at=pg_catalog.now() where email=v_email and consumed_at is null;
  insert into public.digital_product_cart_challenges(email,code_hash,pending_items,pending_reminder_consent,expires_at)
    values(v_email,p_code_hash,p_pending_items,coalesce(p_reminder_consent,false),p_expires_at) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.issue_digital_product_cart_challenge(text,text,timestamptz,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.issue_digital_product_cart_challenge(text,text,timestamptz,jsonb,boolean) to service_role;

create or replace function public.resolve_digital_product_cart_session(p_token_hash text)
returns uuid language plpgsql stable security definer set search_path='' as $$
declare v_customer uuid;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Trusted cart session required.' using errcode='42501'; end if;
  select s.customer_id into v_customer from public.digital_product_customer_sessions s
  where s.token_hash=p_token_hash and s.revoked_at is null and s.expires_at>pg_catalog.now();
  return v_customer;
end $$;
revoke all on function public.resolve_digital_product_cart_session(text) from public,anon,authenticated;
grant execute on function public.resolve_digital_product_cart_session(text) to service_role;

create or replace function public.save_digital_product_cart(p_customer_id uuid,p_items jsonb,p_reminder_consent boolean,p_consent_source text,p_expected_revision bigint default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_cart uuid; v_item jsonb; v_product public.digital_products%rowtype; v_slug text; v_qty integer; v_state text; v_revision bigint;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Trusted cart service required.' using errcode='42501'; end if;
  if p_customer_id is null or p_items is null or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)>40 then
    raise exception 'Cart item list is invalid.' using errcode='22023'; end if;
  if not exists(select 1 from public.digital_product_customers c where c.id=p_customer_id and c.email_verified_at is not null) then
    raise exception 'A verified digital customer is required.' using errcode='42501';
  end if;
  -- Validate every row and catalogue record before the destructive replacement below.
  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) is distinct from 'object' then raise exception 'Cart item is invalid.' using errcode='22023'; end if;
    v_slug:=v_item->>'slug';
    if coalesce(v_slug,'') !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' or length(v_slug)>120
      or coalesce(v_item->>'quantity','1') !~ '^[0-9]{1,2}$'
      or coalesce((v_item->>'quantity')::integer,1) not between 1 and 20
      or coalesce(v_item->>'state','active') not in ('active','saved') then
      raise exception 'Cart item is invalid.' using errcode='22023';
    end if;
    if (select count(*) from jsonb_array_elements(p_items) as elem(value) where elem.value->>'slug'=v_slug)>1 then
      raise exception 'Duplicate products must be consolidated before saving.' using errcode='22023';
    end if;
    if not exists(select 1 from public.digital_products p where p.slug=v_slug and p.status='published'
      and p.published_at<=pg_catalog.now() and not p.is_test_product) then
      raise exception 'A selected catalogue item is unavailable.' using errcode='22023';
    end if;
  end loop;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_customer_id::text,0));
  select c.id,c.revision into v_cart,v_revision from public.digital_product_carts c where c.customer_id=p_customer_id
    and c.status in ('active','saved','abandoned','checkout_initiated') for update;
  if v_cart is not null and p_expected_revision is distinct from v_revision then
    raise exception 'Cart changed in another session. Refresh before saving.' using errcode='40001';
  elsif v_cart is null and p_expected_revision is not null and p_expected_revision<>0 then
    raise exception 'Cart changed in another session. Refresh before saving.' using errcode='40001';
  end if;
  if v_cart is not null and exists(select 1 from public.digital_product_cart_checkout_associations a join public.digital_product_orders o on o.id=a.order_id
    where a.cart_id=v_cart and a.status='pending' and a.expires_at>pg_catalog.now() and o.status='pending') then
    raise exception 'Cart cannot be changed while checkout is pending.' using errcode='55000'; end if;
  if v_cart is null then
    insert into public.digital_product_carts(customer_id,status) values(p_customer_id,'saved') returning id into v_cart;
  else
    delete from public.digital_product_cart_items where cart_id=v_cart and item_state<>'converted';
  end if;
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_slug:=v_item->>'slug';
    v_qty:=coalesce((v_item->>'quantity')::integer,1);
    v_state:=case when v_item->>'state'='saved' then 'saved' else 'active' end;
    select * into v_product from public.digital_products p where p.slug=v_slug and p.status='published'
      and p.published_at<=pg_catalog.now() and not p.is_test_product;
    if not found then raise exception 'A selected catalogue item is unavailable.' using errcode='22023'; end if;
    insert into public.digital_product_cart_items(cart_id,product_id,product_slug,product_name_snapshot,item_state,quantity)
      values(v_cart,v_product.id,v_product.slug,v_product.name,v_state,v_qty)
      on conflict(cart_id,product_slug) do update set product_id=excluded.product_id,product_name_snapshot=excluded.product_name_snapshot,
        item_state=excluded.item_state,quantity=excluded.quantity,updated_at=pg_catalog.now();
  end loop;
  update public.digital_product_carts set
    revision=revision+1,
    status=case when exists(select 1 from public.digital_product_cart_items i where i.cart_id=v_cart and i.item_state='active') then 'active' else 'saved' end,
    reminder_consent=coalesce(p_reminder_consent,false),
    reminder_consent_at=case when coalesce(p_reminder_consent,false) then coalesce(reminder_consent_at,pg_catalog.now()) else null end,
    reminder_consent_source=case when coalesce(p_reminder_consent,false) then coalesce(p_consent_source,'storefront_save') else null end,
    last_meaningful_activity_at=pg_catalog.now(),updated_at=pg_catalog.now()
  where id=v_cart;
  return v_cart;
end $$;
revoke all on function public.save_digital_product_cart(uuid,jsonb,boolean,text,bigint) from public,anon,authenticated;
grant execute on function public.save_digital_product_cart(uuid,jsonb,boolean,text,bigint) to service_role;

create or replace function public.consume_digital_product_cart_token(p_token_hash text,p_type text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_cart uuid; v_reminder_event uuid;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Trusted cart token required.' using errcode='42501'; end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' or p_type is null or p_type not in ('restore','unsubscribe') then
    raise exception 'Invalid cart token.' using errcode='22023'; end if;
  if p_type='unsubscribe' then
    -- Withdrawal is idempotent and remains available through the signed preference link.
    select t.cart_id into v_cart from public.digital_product_cart_tokens t
      where t.token_hash=p_token_hash and t.token_type='unsubscribe';
  else
    update public.digital_product_cart_tokens set consumed_at=pg_catalog.now()
      where id=(select t.id from public.digital_product_cart_tokens t join public.digital_product_carts c on c.id=t.cart_id
        where t.token_hash=p_token_hash and t.token_type='restore' and t.consumed_at is null and t.expires_at>pg_catalog.now()
          and c.status not in ('converted','archived') for update of t)
      returning cart_id,reminder_event_id into v_cart,v_reminder_event;
  end if;
  if p_type='unsubscribe' and v_cart is not null then
    update public.digital_product_carts set reminder_consent=false,reminder_consent_at=null,reminder_consent_source=null,
      revision=revision+1,updated_at=pg_catalog.now() where id=v_cart and reminder_consent;
  elsif p_type='restore' and v_cart is not null and v_reminder_event is not null then
    update public.digital_product_carts set reminder_attribution_event_id=v_reminder_event,updated_at=pg_catalog.now() where id=v_cart;
  end if;
  return v_cart;
end $$;
revoke all on function public.consume_digital_product_cart_token(text,text) from public,anon,authenticated;
grant execute on function public.consume_digital_product_cart_token(text,text) to service_role;

create or replace function public.claim_digital_product_cart_reminders(p_limit integer default 50)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_result jsonb; v_limit integer; v_maximum integer;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Trusted reminder processor required.' using errcode='42501'; end if;
  if p_limit is null or p_limit<0 or p_limit>100 then raise exception 'Invalid reminder batch size.' using errcode='22023'; end if;
  if p_limit=0 then return '[]'::jsonb; end if;
  select s.maximum_reminders into v_maximum from public.digital_product_cart_settings s where s.id and s.reminders_enabled;
  if v_maximum is null or v_maximum=0 then return '[]'::jsonb; end if;
  -- Only one claim transaction may choose stages at a time.
  perform pg_catalog.pg_advisory_xact_lock(73310021::bigint);
  v_limit:=p_limit;
  -- Close exhausted/uncertain stale claims instead of repeatedly resending them.
  update public.digital_product_cart_reminder_events e set status='suppressed',lease_expires_at=null,
    error_code='stale_claim_requires_review',updated_at=pg_catalog.now()
  from public.digital_product_cart_settings cfg
  where cfg.id and e.status='sending' and e.lease_expires_at<=pg_catalog.now()
    and (e.attempt_count>=1+cfg.maximum_retries_per_stage or e.created_at<=pg_catalog.now()-interval '23 hours');
  update public.digital_product_carts set status='abandoned',updated_at=pg_catalog.now()
  where status in ('active','saved') and last_meaningful_activity_at<=pg_catalog.now()-interval '3 days';
  with cfg as (
    select s.maximum_reminders,s.maximum_retries_per_stage,s.minimum_interval_hours,s.retry_delay_minutes,s.reminder_stages from public.digital_product_cart_settings s where s.id and s.reminders_enabled
  ), candidates_raw as (
    select c.id cart_id,(stage.value->>'day')::integer stage_day,c.last_meaningful_activity_at
    from public.digital_product_carts c join public.digital_product_customers d on d.id=c.customer_id
    cross join cfg
    cross join lateral jsonb_array_elements(cfg.reminder_stages) stage(value)
    where c.environment='live' and c.status in ('active','saved','abandoned') and c.reminder_consent and d.email_verified_at is not null
      and c.last_meaningful_activity_at<=pg_catalog.now()-((stage.value->>'day')::integer * interval '1 day')
      and coalesce((stage.value->>'enabled')::boolean,false)
      and exists(select 1 from public.digital_product_cart_items i join public.digital_products p on p.id=i.product_id
        where i.cart_id=c.id and i.item_state in ('active','saved') and p.status='published' and p.published_at<=pg_catalog.now()
          and not p.is_test_product and p.product_type='ready_made' and p.delivery_method='protected_download' and p.price>0 and p.currency='GHS'
          and exists(select 1 from public.digital_product_assets a join storage.objects o on o.bucket_id='lbc-digital-products' and o.name=a.storage_path where a.product_id=p.id and a.asset_type='protected_file'))
      and not exists(select 1 from public.digital_product_cart_checkout_associations a join public.digital_product_orders o on o.id=a.order_id
        where a.cart_id=c.id and a.status='pending' and a.expires_at>pg_catalog.now() and o.status='pending')
      and not exists(select 1 from public.digital_product_cart_reminder_events busy
        where busy.cart_id=c.id and busy.status='sending' and busy.stage_day<>(stage.value->>'day')::integer)
      and not exists(select 1 from public.digital_product_cart_reminder_events prev where prev.cart_id=c.id
        and prev.stage_day<(stage.value->>'day')::integer
        and ((prev.status='sending' and prev.lease_expires_at>pg_catalog.now()
            and prev.attempt_count<1+cfg.maximum_retries_per_stage and prev.created_at>pg_catalog.now()-interval '23 hours')
          or (prev.status='failed' and prev.attempt_count<1+cfg.maximum_retries_per_stage
            and prev.created_at>pg_catalog.now()-interval '23 hours')))
      and not exists(select 1 from public.digital_product_cart_reminder_events sent where sent.cart_id=c.id
        and sent.provider_accepted_at>pg_catalog.now()-make_interval(hours=>cfg.minimum_interval_hours))
      and (select count(*) from public.digital_product_cart_reminder_events sent where sent.cart_id=c.id and sent.status='provider_accepted')<cfg.maximum_reminders
      and (not exists(select 1 from public.digital_product_cart_reminder_events ev where ev.cart_id=c.id and ev.stage_day=(stage.value->>'day')::integer)
        or exists(select 1 from public.digital_product_cart_reminder_events ev where ev.cart_id=c.id and ev.stage_day=(stage.value->>'day')::integer
          and ((ev.status='failed' and ev.attempt_count<1+cfg.maximum_retries_per_stage and ev.next_attempt_at<=pg_catalog.now() and ev.created_at>pg_catalog.now()-interval '23 hours')
            or (ev.status='sending' and ev.lease_expires_at<=pg_catalog.now() and ev.attempt_count<1+cfg.maximum_retries_per_stage and ev.created_at>pg_catalog.now()-interval '23 hours'))))
  ), candidates as (
    select distinct on (cart_id) cart_id,stage_day from candidates_raw order by cart_id,stage_day
    limit v_limit
  ), claims as (
    insert into public.digital_product_cart_reminder_events(cart_id,stage_day,status,attempt_count,claimed_at,lease_expires_at,claimed_cart_revision,updated_at)
    select c.cart_id,c.stage_day,'sending',1,pg_catalog.now(),pg_catalog.now()+interval '10 minutes',cart.revision,pg_catalog.now()
    from candidates c join public.digital_product_carts cart on cart.id=c.cart_id
    on conflict(cart_id,stage_day) do update set status='sending',attempt_count=public.digital_product_cart_reminder_events.attempt_count+1,
      claimed_at=pg_catalog.now(),lease_expires_at=pg_catalog.now()+interval '10 minutes',claimed_cart_revision=excluded.claimed_cart_revision,updated_at=pg_catalog.now(),error_code=null,next_attempt_at=null
    where public.digital_product_cart_reminder_events.attempt_count<(select 1+maximum_retries_per_stage from cfg)
      and ((public.digital_product_cart_reminder_events.status='failed' and public.digital_product_cart_reminder_events.next_attempt_at<=pg_catalog.now())
        or (public.digital_product_cart_reminder_events.status='sending' and public.digital_product_cart_reminder_events.lease_expires_at<=pg_catalog.now()))
      and public.digital_product_cart_reminder_events.created_at>pg_catalog.now()-interval '23 hours'
    returning id,cart_id,stage_day,attempt_count,lease_expires_at
  )
  select coalesce(jsonb_agg(jsonb_build_object('event_id',cl.id,'cart_id',c.id,'stage_day',cl.stage_day,'attempt_count',cl.attempt_count,'lease_expires_at',cl.lease_expires_at,'cart_reference',c.cart_reference,
      'customer_email',d.email,'last_activity_at',c.last_meaningful_activity_at,
      'encrypted_message_snapshot',(select e.encrypted_message_snapshot from public.digital_product_cart_reminder_events e where e.id=cl.id),
      'items',(select coalesce(jsonb_agg(jsonb_build_object('name',i.product_name_snapshot,'quantity',i.quantity,'slug',i.product_slug,
        'price',p.price,'currency',p.currency) order by i.product_name_snapshot),'[]'::jsonb)
        from public.digital_product_cart_items i join public.digital_products p on p.id=i.product_id
        where i.cart_id=c.id and i.item_state in ('active','saved') and p.status='published' and p.published_at<=pg_catalog.now()
          and not p.is_test_product and p.product_type='ready_made' and p.delivery_method='protected_download' and p.price>0
          and exists(select 1 from public.digital_product_assets a join storage.objects o on o.bucket_id='lbc-digital-products' and o.name=a.storage_path where a.product_id=p.id and a.asset_type='protected_file')))
      order by c.last_meaningful_activity_at),'[]'::jsonb) into v_result
  from claims cl join public.digital_product_carts c on c.id=cl.cart_id
  join public.digital_product_customers d on d.id=c.customer_id;
  return v_result;
end $$;
revoke all on function public.claim_digital_product_cart_reminders(integer) from public,anon,authenticated;
grant execute on function public.claim_digital_product_cart_reminders(integer) to service_role;

create or replace function public.validate_digital_product_cart_reminder(p_event_id uuid,p_attempt_count integer)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_event public.digital_product_cart_reminder_events%rowtype; v_cart public.digital_product_carts%rowtype; v_cfg public.digital_product_cart_settings%rowtype;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Trusted reminder validation required.' using errcode='42501'; end if;
  if p_event_id is null or p_attempt_count is null then raise exception 'Invalid reminder validation input.' using errcode='22023'; end if;
  select * into v_event from public.digital_product_cart_reminder_events where id=p_event_id;
  if not found then return false; end if;
  -- Cart before event, matching checkout and claim lock order.
  select * into v_cart from public.digital_product_carts where id=v_event.cart_id for update;
  select * into v_event from public.digital_product_cart_reminder_events where id=p_event_id for update;
  if not found or v_event.status<>'sending' or v_event.attempt_count<>p_attempt_count
    or v_event.lease_expires_at is null or v_event.lease_expires_at<=pg_catalog.now() then return false; end if;
  select * into v_cfg from public.digital_product_cart_settings where id;
  return v_cfg.reminders_enabled and v_cart.environment='live' and v_cart.status in ('active','saved','abandoned')
    and v_cart.reminder_consent and v_cart.revision=v_event.claimed_cart_revision and v_cart.last_meaningful_activity_at<=pg_catalog.now()-make_interval(days=>v_event.stage_day)
    and v_event.attempt_count<=1+v_cfg.maximum_retries_per_stage and v_event.created_at>pg_catalog.now()-interval '23 hours'
    and exists(select 1 from jsonb_array_elements(v_cfg.reminder_stages) stage(value)
      where (stage.value->>'day')::integer=v_event.stage_day and (stage.value->>'enabled')::boolean)
    and (select count(*) from public.digital_product_cart_reminder_events e where e.cart_id=v_cart.id and e.status='provider_accepted')<v_cfg.maximum_reminders
    and not exists(select 1 from public.digital_product_cart_reminder_events e where e.cart_id=v_cart.id and e.provider_accepted_at>pg_catalog.now()-make_interval(hours=>v_cfg.minimum_interval_hours))
    and not exists(select 1 from public.digital_product_cart_checkout_associations a join public.digital_product_orders o on o.id=a.order_id where a.cart_id=v_cart.id and a.status='pending' and a.expires_at>pg_catalog.now() and o.status='pending')
    and exists(select 1 from public.digital_product_customers d where d.id=v_cart.customer_id and d.email_verified_at is not null)
    and exists(select 1 from public.digital_product_cart_items i join public.digital_products p on p.id=i.product_id
      where i.cart_id=v_cart.id and i.item_state in ('active','saved') and p.status='published' and p.published_at<=pg_catalog.now()
        and not p.is_test_product and p.product_type='ready_made' and p.delivery_method='protected_download' and p.price>0 and p.currency='GHS'
        and exists(select 1 from public.digital_product_assets a join storage.objects o on o.bucket_id='lbc-digital-products' and o.name=a.storage_path where a.product_id=p.id and a.asset_type='protected_file'));
end $$;
revoke all on function public.validate_digital_product_cart_reminder(uuid,integer) from public,anon,authenticated;
grant execute on function public.validate_digital_product_cart_reminder(uuid,integer) to service_role;

create or replace function public.complete_digital_product_cart_reminder(p_event_id uuid,p_attempt_count integer,p_accepted boolean,p_provider_message_id text,p_error_code text default null)
returns void language plpgsql security definer set search_path='' as $$
declare v_delay integer;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Trusted reminder processor required.' using errcode='42501'; end if;
  if p_event_id is null or p_attempt_count is null or p_attempt_count<1 or p_accepted is null then raise exception 'Invalid reminder completion input.' using errcode='22023'; end if;
  if p_accepted and nullif(btrim(p_provider_message_id),'') is null then raise exception 'Provider acceptance requires a message reference.' using errcode='22023'; end if;
  select retry_delay_minutes into v_delay from public.digital_product_cart_settings where id;
  update public.digital_product_cart_reminder_events set
    status=case when p_accepted then 'provider_accepted' else 'failed' end,
    provider_message_id=case when p_accepted then p_provider_message_id else null end,
    provider_accepted_at=case when p_accepted then pg_catalog.now() else null end,
    lease_expires_at=null,
    error_code=case when p_accepted then null else left(coalesce(p_error_code,'delivery_failed'),80) end,
    next_attempt_at=case when p_accepted then null else pg_catalog.now()+make_interval(mins=>coalesce(v_delay,30)) end,
    updated_at=pg_catalog.now()
  where id=p_event_id and status='sending' and attempt_count=p_attempt_count and lease_expires_at>pg_catalog.now();
end $$;
revoke all on function public.complete_digital_product_cart_reminder(uuid,integer,boolean,text,text) from public,anon,authenticated;
grant execute on function public.complete_digital_product_cart_reminder(uuid,integer,boolean,text,text) to service_role;

-- Called only by the trusted checkout service after order creation and before provider handoff.
create or replace function public.associate_digital_product_cart_checkout(p_cart_id uuid,p_order_id uuid,p_customer_id uuid,p_expires_at timestamptz)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_association uuid; v_cart public.digital_product_carts%rowtype; v_order public.digital_product_orders%rowtype; v_snapshot jsonb; v_reminder_event uuid;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Trusted checkout association required.' using errcode='42501'; end if;
  if p_cart_id is null or p_order_id is null or p_customer_id is null or p_expires_at is null
    or p_expires_at<=pg_catalog.now() or p_expires_at>pg_catalog.now()+interval '2 hours' then raise exception 'Checkout association input is invalid.' using errcode='22023'; end if;
  if not exists(select 1 from pg_catalog.pg_trigger where tgrelid='public.digital_product_orders'::regclass
    and tgname='digital_product_order_cart_conversion' and tgenabled in ('O','A')) then
    raise exception 'Cart payment integration has not been activated.' using errcode='55000';
  end if;
  -- Consistent lock order: order, then cart.
  select * into v_order from public.digital_product_orders where id=p_order_id and status='pending' and environment='live' for update;
  select * into v_cart from public.digital_product_carts where id=p_cart_id and customer_id=p_customer_id and environment='live' for update;
  if v_order.id is null or v_cart.id is null or lower(v_order.customer_email)<>lower((select email from public.digital_product_customers where id=p_customer_id)) then
    raise exception 'Cart and pending order ownership do not match.' using errcode='42501'; end if;
  if v_cart.status not in ('active','saved','abandoned','checkout_initiated') then raise exception 'Cart is not available for checkout.' using errcode='23514'; end if;
  if exists(select 1 from public.digital_product_cart_reminder_events e where e.cart_id=p_cart_id
    and e.status='sending' and e.lease_expires_at>pg_catalog.now()) then
    raise exception 'A cart reminder is being delivered. Retry checkout shortly.' using errcode='55000'; end if;
  if v_order.currency<>'GHS' or v_order.total<=0 or
    (select coalesce(sum(oi.line_total),0) from public.digital_product_order_items oi where oi.order_id=p_order_id)<>v_order.total then
    raise exception 'Checkout order total or currency is inconsistent.' using errcode='23514'; end if;
  update public.digital_product_cart_checkout_associations set status='expired',updated_at=pg_catalog.now()
    where cart_id=p_cart_id and status='pending' and expires_at<=pg_catalog.now();
  if exists(select 1 from public.digital_product_cart_checkout_associations a join public.digital_product_orders o on o.id=a.order_id where a.cart_id=p_cart_id and a.status='pending' and a.expires_at>pg_catalog.now() and o.status='pending') then
    raise exception 'A provider checkout is still pending for this cart.' using errcode='23505'; end if;
  if exists(select 1 from public.digital_product_order_items oi left join public.digital_product_cart_items ci
      on ci.cart_id=p_cart_id and ci.product_slug=oi.product_slug and ci.item_state='active'
      left join public.digital_products p on p.id=oi.product_id
    where oi.order_id=p_order_id and (ci.id is null or p.id is null or oi.quantity>ci.quantity or p.product_type<>'ready_made'
      or p.delivery_method<>'protected_download' or p.price is null or p.price<=0 or p.currency<>'GHS'
      or p.status<>'published' or p.published_at is null or p.published_at>pg_catalog.now() or p.is_test_product
      or oi.protected_storage_path is null
      or not exists(select 1 from storage.objects o where o.bucket_id='lbc-digital-products' and o.name=oi.protected_storage_path))) then
    raise exception 'Order contains a product or quantity not eligible for this cart checkout.' using errcode='23514'; end if;
  if not exists(select 1 from public.digital_product_order_items where order_id=p_order_id) then raise exception 'Checkout order has no items.' using errcode='23514'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('order_item_id',oi.id,'product_id',oi.product_id,'product_slug',oi.product_slug,
      'product_name',oi.product_name,'quantity',oi.quantity,'unit_price',oi.unit_price,'discount',oi.discount,
      'currency',oi.currency,'line_total',oi.line_total,'protected_file_snapshot_hash',pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(oi.protected_storage_path,'UTF8')),'hex')) order by oi.product_slug),'[]'::jsonb)
    into v_snapshot from public.digital_product_order_items oi where oi.order_id=p_order_id;
  select e.id into v_reminder_event from public.digital_product_cart_reminder_events e
    where e.id=v_cart.reminder_attribution_event_id and e.cart_id=p_cart_id
      and e.status='provider_accepted' and e.attributed_order_id is null
      and e.provider_accepted_at>=pg_catalog.now()-interval '30 days';
  insert into public.digital_product_cart_checkout_associations(cart_id,order_id,environment,checkout_snapshot,checkout_cart_revision,reminder_event_id,status,expires_at)
    values(p_cart_id,p_order_id,'live',v_snapshot,v_cart.revision+1,v_reminder_event,'pending',p_expires_at) returning id into v_association;
  update public.digital_product_carts set status='checkout_initiated',revision=revision+1,updated_at=pg_catalog.now() where id=p_cart_id;
  return v_association;
end $$;
revoke all on function public.associate_digital_product_cart_checkout(uuid,uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.associate_digital_product_cart_checkout(uuid,uuid,uuid,timestamptz) to service_role;

create or replace function public.expire_digital_product_cart_checkouts()
returns integer language plpgsql security definer set search_path='' as $$
declare v_count integer;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Trusted checkout maintenance required.' using errcode='42501'; end if;
  -- Acquire cart locks before association locks, as in checkout and conversion.
  perform 1 from public.digital_product_carts c
    where c.status='checkout_initiated' or exists(select 1 from public.digital_product_cart_checkout_associations a
      where a.cart_id=c.id and a.status='pending' and a.expires_at<=pg_catalog.now())
    order by c.id for update of c;
  update public.digital_product_cart_checkout_associations a set status='expired',updated_at=pg_catalog.now()
    from public.digital_product_orders o where a.order_id=o.id and a.status='pending' and a.expires_at<=pg_catalog.now() and o.status in ('pending','cancelled','failed');
  get diagnostics v_count=row_count;
  update public.digital_product_carts c set status=case when exists(select 1 from public.digital_product_cart_items i where i.cart_id=c.id and i.item_state='active') then 'active'
      when exists(select 1 from public.digital_product_cart_items i where i.cart_id=c.id and i.item_state='saved') then 'saved' else 'archived' end,
      revision=revision+1,updated_at=pg_catalog.now()
    where c.status='checkout_initiated' and not exists(select 1 from public.digital_product_cart_checkout_associations a join public.digital_product_orders o on o.id=a.order_id where a.cart_id=c.id and a.status='pending' and a.expires_at>pg_catalog.now() and o.status='pending');
  return v_count;
end $$;
revoke all on function public.expire_digital_product_cart_checkouts() from public,anon,authenticated;
grant execute on function public.expire_digital_product_cart_checkouts() to service_role;

create or replace function public.review_digital_product_cart_retention()
returns integer language plpgsql security definer set search_path='' as $$
declare v_count integer; v_days integer;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Trusted cart retention review required.' using errcode='42501'; end if;
  select retention_review_days into v_days from public.digital_product_cart_settings where id;
  update public.digital_product_carts c set status='archived',revision=revision+1,updated_at=pg_catalog.now()
    where c.status in ('active','saved','abandoned') and c.last_meaningful_activity_at<=pg_catalog.now()-make_interval(days=>coalesce(v_days,90))
      and not exists(select 1 from public.digital_product_cart_checkout_associations a join public.digital_product_orders o on o.id=a.order_id where a.cart_id=c.id and a.status='pending' and a.expires_at>pg_catalog.now() and o.status='pending');
  get diagnostics v_count=row_count;
  return v_count;
end $$;
revoke all on function public.review_digital_product_cart_retention() from public,anon,authenticated;
grant execute on function public.review_digital_product_cart_retention() to service_role;

-- Payment finalisation must not depend on optional cart bookkeeping.
create or replace function public.link_verified_order_to_digital_cart()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_cart uuid; v_assoc public.digital_product_cart_checkout_associations%rowtype; v_line record; v_expected integer; v_matched integer:=0; v_cart_revision bigint;
begin
  begin
  if new.status='paid' and old.status is distinct from 'paid' and new.environment='live' then
    select * into v_assoc from public.digital_product_cart_checkout_associations where order_id=new.id;
    if not found then return new; end if;
    v_cart:=v_assoc.cart_id;
    begin
      select revision into v_cart_revision from public.digital_product_carts where id=v_cart for update;
      select * into v_assoc from public.digital_product_cart_checkout_associations where order_id=new.id for update;
      if v_cart_revision is distinct from v_assoc.checkout_cart_revision then
        raise exception 'Cart revision changed since checkout; reconcile without changing purchased entitlements';
      end if;
      if v_assoc.environment is distinct from new.environment or v_assoc.status not in ('pending','expired') then raise exception 'Association state mismatch'; end if;
      if v_assoc.checkout_snapshot is distinct from (
        select coalesce(jsonb_agg(jsonb_build_object('order_item_id',oi.id,'product_id',oi.product_id,'product_slug',oi.product_slug,
          'product_name',oi.product_name,'quantity',oi.quantity,'unit_price',oi.unit_price,'discount',oi.discount,
          'currency',oi.currency,'line_total',oi.line_total,'protected_file_snapshot_hash',pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(oi.protected_storage_path,'UTF8')),'hex')) order by oi.product_slug),'[]'::jsonb)
        from public.digital_product_order_items oi where oi.order_id=new.id) then raise exception 'Checkout snapshot changed'; end if;
      perform 1 from public.digital_product_carts where id=v_cart for update;
      select count(*) into v_expected from public.digital_product_order_items where order_id=new.id;
      for v_line in select oi.product_slug,oi.quantity,ci.id item_id,ci.quantity remaining
        from public.digital_product_order_items oi join public.digital_product_cart_items ci on ci.cart_id=v_cart and ci.product_slug=oi.product_slug and ci.item_state='active'
        where oi.order_id=new.id for update of ci loop
        v_matched:=v_matched+1;
        if v_line.quantity>v_line.remaining then raise exception 'Purchased quantity exceeds cart quantity'; end if;
        update public.digital_product_cart_items set
          quantity=case when v_line.quantity=v_line.remaining then quantity else quantity-v_line.quantity end,
          item_state=case when v_line.quantity=v_line.remaining then 'converted' else 'active' end,updated_at=pg_catalog.now()
          where id=v_line.item_id;
      end loop;
      if v_matched<>v_expected then raise exception 'Cart no longer contains all associated checkout products'; end if;
      insert into public.digital_product_cart_orders(cart_id,order_id) values(v_cart,new.id) on conflict do nothing;
      update public.digital_product_cart_checkout_associations set status='paid',updated_at=pg_catalog.now() where id=v_assoc.id;
      update public.digital_product_carts set status=case when exists(select 1 from public.digital_product_cart_items i where i.cart_id=v_cart and i.item_state='active') then 'active'
          when exists(select 1 from public.digital_product_cart_items i where i.cart_id=v_cart and i.item_state='saved') then 'saved' else 'converted' end,
        converted_order_id=case when not exists(select 1 from public.digital_product_cart_items i where i.cart_id=v_cart and i.item_state in ('active','saved')) then new.id else converted_order_id end,
        revision=revision+1,
        updated_at=pg_catalog.now() where id=v_cart;
      update public.digital_product_cart_reminder_events set attributed_order_id=new.id,updated_at=pg_catalog.now()
        where id=v_assoc.reminder_event_id and cart_id=v_cart and status='provider_accepted' and attributed_order_id is null;
      update public.digital_product_cart_reminder_events set status='suppressed',lease_expires_at=null,updated_at=pg_catalog.now()
        where cart_id=v_cart and status='sending';
    exception when others then
      begin
        insert into public.digital_product_cart_reconciliation(order_id,cart_id,reason_code,details)
          values(new.id,v_cart,'cart_conversion_failed',jsonb_build_object('sqlstate',sqlstate)) on conflict(order_id) do nothing;
      exception when others then raise warning 'Cart reconciliation log could not be written for verified order %.',new.id; end;
      begin
        update public.digital_product_cart_checkout_associations set status='needs_reconciliation',updated_at=pg_catalog.now() where id=v_assoc.id;
      exception when others then raise warning 'Cart association status could not be updated for verified order %.',new.id; end;
    end;
  end if;
  if new.status in ('cancelled','failed') and old.status is distinct from new.status then
    select cart_id into v_cart from public.digital_product_cart_checkout_associations where order_id=new.id;
    if v_cart is not null then perform 1 from public.digital_product_carts where id=v_cart for update; end if;
    update public.digital_product_cart_checkout_associations set status=case when expires_at<=pg_catalog.now() then 'expired' else new.status end,updated_at=pg_catalog.now()
      where order_id=new.id and status='pending';
    update public.digital_product_carts c set status=case when exists(select 1 from public.digital_product_cart_items i where i.cart_id=c.id and i.item_state='active') then 'active'
      when exists(select 1 from public.digital_product_cart_items i where i.cart_id=c.id and i.item_state='saved') then 'saved' else 'archived' end,revision=revision+1,updated_at=pg_catalog.now()
      where c.id=(select a.cart_id from public.digital_product_cart_checkout_associations a where a.order_id=new.id) and c.status='checkout_initiated'
        and not exists(select 1 from public.digital_product_cart_checkout_associations a join public.digital_product_orders o on o.id=a.order_id
          where a.cart_id=c.id and a.status='pending' and a.expires_at>pg_catalog.now() and o.status='pending');
  end if;
  exception when others then
    begin
      if v_cart is not null then
        insert into public.digital_product_cart_reconciliation(order_id,cart_id,reason_code,details)
          values(new.id,v_cart,'cart_trigger_failed',jsonb_build_object('sqlstate',sqlstate)) on conflict(order_id) do nothing;
      end if;
    exception when others then null; end;
    raise warning 'Optional cart bookkeeping failed for order %.',new.id;
  end;
  return new;
end $$;
revoke all on function public.link_verified_order_to_digital_cart() from public,anon,authenticated;
drop trigger if exists digital_product_order_cart_conversion on public.digital_product_orders;
create trigger digital_product_order_cart_conversion after update of status on public.digital_product_orders
for each row execute function public.link_verified_order_to_digital_cart();
alter table public.digital_product_orders disable trigger digital_product_order_cart_conversion;

-- A permission-checked RPC exposes purchaser email for customer support, never tokens or challenge data.
create or replace function public.list_digital_product_admin_cart_customers()
returns table(cart_id uuid,customer_email text) language sql stable security definer set search_path='' as $$
  select c.id,d.email from public.digital_product_carts c join public.digital_product_customers d on d.id=c.customer_id
  where private.has_permission('digital_products.manage') is true
  order by c.last_meaningful_activity_at desc;
$$;
revoke all on function public.list_digital_product_admin_cart_customers() from public,anon;
grant execute on function public.list_digital_product_admin_cart_customers() to authenticated;

-- Restricted analytics event ingestion. An event does not imply revenue; only verified order IDs do.
create or replace function public.record_digital_product_campaign_event(p_campaign_id uuid,p_event_type text,p_session_hash text,p_environment text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Trusted campaign event service required.' using errcode='42501'; end if;
  if p_campaign_id is null or p_event_type is null or p_event_type not in ('impression','click')
    or p_session_hash is null or p_session_hash !~ '^[0-9a-f]{64}$' or p_environment is null or p_environment not in ('test','live') then
    raise exception 'Invalid campaign event.' using errcode='22023'; end if;
  insert into public.digital_product_campaign_events(campaign_id,event_type,environment,order_id,anonymous_session_hash)
  select p_campaign_id,p_event_type,p_environment,null,p_session_hash from public.digital_product_campaigns c
  where c.id=p_campaign_id and c.is_active and c.starts_at<=pg_catalog.now() and c.ends_at>pg_catalog.now();
end $$;
revoke all on function public.record_digital_product_campaign_event(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.record_digital_product_campaign_event(uuid,text,text,text) to service_role;

create or replace function public.associate_digital_product_campaign_checkout(p_campaign_id uuid,p_order_id uuid,p_session_hash text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Trusted campaign checkout association required.' using errcode='42501'; end if;
  if p_campaign_id is null or p_order_id is null or p_session_hash is null or p_session_hash !~ '^[0-9a-f]{64}$'
    or not exists(select 1 from public.digital_product_campaign_events e where e.campaign_id=p_campaign_id and e.event_type='click' and e.environment='live'
      and e.anonymous_session_hash=p_session_hash and e.created_at>=pg_catalog.now()-interval '30 days')
    or not exists(select 1 from public.digital_product_orders o where o.id=p_order_id and o.environment='live' and o.status='pending') then
    raise exception 'Campaign attribution does not match an eligible click and checkout.' using errcode='23514'; end if;
  insert into public.digital_product_campaign_checkout_associations(order_id,campaign_id,anonymous_session_hash)
    values(p_order_id,p_campaign_id,p_session_hash) on conflict(order_id) do nothing;
end $$;
revoke all on function public.associate_digital_product_campaign_checkout(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.associate_digital_product_campaign_checkout(uuid,uuid,text) to service_role;

create or replace function public.record_verified_digital_product_campaign_conversion()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_attr public.digital_product_campaign_checkout_associations%rowtype;
begin
  begin
  if new.status='paid' and old.status is distinct from 'paid' and new.environment='live' then
    select * into v_attr from public.digital_product_campaign_checkout_associations where order_id=new.id;
    if found then
      begin
        insert into public.digital_product_campaign_events(campaign_id,event_type,environment,order_id,anonymous_session_hash)
          values(v_attr.campaign_id,'verified_conversion','live',new.id,v_attr.anonymous_session_hash) on conflict do nothing;
      exception when others then raise warning 'Campaign attribution recording failed for verified order %.',new.id; end;
    end if;
  end if;
  exception when others then raise warning 'Optional campaign bookkeeping failed for order %.',new.id; end;
  return new;
end $$;
revoke all on function public.record_verified_digital_product_campaign_conversion() from public,anon,authenticated;
drop trigger if exists digital_product_order_campaign_conversion on public.digital_product_orders;
create trigger digital_product_order_campaign_conversion after update of status on public.digital_product_orders
for each row execute function public.record_verified_digital_product_campaign_conversion();
alter table public.digital_product_orders disable trigger digital_product_order_campaign_conversion;

-- Scheduled processor reads only active, approved, public campaign metadata.
create or replace function public.list_active_digital_product_campaigns(p_placement text)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'campaign_type',c.campaign_type,'title',c.title,'body',c.body,
    'product_id',c.product_id,'destination_url',c.destination_url,'placements',c.placements,'priority',c.priority,
    'banner_path',c.banner_path,'starts_at',c.starts_at,'ends_at',c.ends_at) order by c.priority,c.starts_at),'[]'::jsonb)
  from public.digital_product_campaigns c
  where c.is_active and c.starts_at<=pg_catalog.now() and c.ends_at>pg_catalog.now() and p_placement=any(c.placements)
    and (c.product_id is null or exists(select 1 from public.digital_products p where p.id=c.product_id and p.status='published' and p.published_at<=pg_catalog.now() and not p.is_test_product));
$$;
revoke all on function public.list_active_digital_product_campaigns(text) from public,anon,authenticated;
grant execute on function public.list_active_digital_product_campaigns(text) to service_role;

-- Post-DDL assertions, run in the same transaction. These are structural, not runtime tests.
do $$
declare v_count integer;
begin
  select count(*) into v_count from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relname in ('digital_product_customers','digital_product_cart_challenges',
    'digital_product_customer_sessions','digital_product_carts','digital_product_cart_items','digital_product_cart_settings',
    'digital_product_cart_reminder_events','digital_product_cart_tokens','digital_product_cart_orders','digital_product_campaigns',
    'digital_product_campaign_events','digital_product_campaign_checkout_associations','digital_product_cart_checkout_associations',
    'digital_product_cart_reconciliation') and c.relrowsecurity;
  if v_count<>14 then raise exception 'Expected 14 new RLS-enabled tables, got %',v_count; end if;
  if not exists(select 1 from public.digital_product_cart_settings where id and not reminders_enabled) then
    raise exception 'Reminder settings must be disabled initially';
  end if;
  if (select count(*) from pg_catalog.pg_trigger where tgrelid='public.digital_product_orders'::regclass
      and tgname in ('digital_product_order_cart_conversion','digital_product_order_campaign_conversion') and tgenabled='D')<>2 then
    raise exception 'Optional payment triggers must remain disabled until integration approval';
  end if;
  if pg_catalog.has_column_privilege('authenticated','public.digital_product_cart_reminder_events','encrypted_message_snapshot','SELECT') then
    raise exception 'Staff role must not have access to encrypted reminder payloads';
  end if;
  if not public.is_valid_digital_cart_reminder_stages('[{"day":14,"enabled":true}]'::jsonb)
    or public.is_valid_digital_cart_reminder_stages('[{"day":14,"enabled":true},{"day":14,"enabled":false}]'::jsonb)
    or public.is_valid_digital_cart_reminder_stages('[{"day":0,"enabled":true}]'::jsonb)
    or public.is_valid_digital_cart_reminder_stages(null) then
    raise exception 'Reminder stage validation self-test failed';
  end if;
  if pg_catalog.has_function_privilege('anon','public.associate_digital_product_cart_checkout(uuid,uuid,uuid,timestamptz)','EXECUTE')
    or pg_catalog.has_function_privilege('authenticated','public.claim_digital_product_cart_reminders(integer)','EXECUTE')
    or not pg_catalog.has_function_privilege('service_role','public.claim_digital_product_cart_reminders(integer)','EXECUTE') then
    raise exception 'Sensitive cart RPC grants failed verification';
  end if;
end;
$$;

-- Validation only: all DDL and data changes above are rolled back.
rollback;
select pg_catalog.to_regclass('public.digital_product_carts') is null as validation_rolled_back;
