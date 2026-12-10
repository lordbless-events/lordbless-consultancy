begin;

do $$
begin
  if to_regclass('public.digital_product_assets') is null
     or to_regclass('public.digital_products') is null then
    raise exception 'The Digital Products catalogue foundation must be applied first.';
  end if;
end;
$$;

-- Add explicitly recorded recovery steps without treating link issuance as a completed download.
do $$
begin
  if to_regclass('public.digital_product_delivery_events') is null then
    raise exception 'The Digital Products recovery migration must be applied first.';
  end if;
end;
$$;

alter table public.digital_product_delivery_events
  drop constraint if exists digital_product_delivery_events_event_type_check;
alter table public.digital_product_delivery_events
  add constraint digital_product_delivery_events_event_type_check
  check (event_type in (
    'purchase_confirmation_sent',
    'entitlement_created',
    'recovery_code_requested',
    'recovery_code_verified',
    'download_link_issued',
    'purchase_access_recovered'
  ));

create unique index if not exists digital_product_entitlement_created_event_unique_idx
  on public.digital_product_delivery_events(order_id)
  where event_type = 'entitlement_created';

create or replace function public.record_digital_product_entitlement_created(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Trusted payment processing is required.' using errcode = '42501';
  end if;
  if p_order_id is null or not exists (
    select 1
    from public.digital_product_orders o
    join public.digital_product_receipts r on r.order_id = o.id
    where o.id = p_order_id and o.status = 'paid'
  ) or not exists (
    select 1
    from public.digital_product_order_items i
    join public.digital_product_entitlements e on e.order_item_id = i.id
    where i.order_id = p_order_id
  ) then
    raise exception 'A verified paid order with an entitlement is required.' using errcode = '23514';
  end if;
  insert into public.digital_product_delivery_events(order_id,event_type,source,details)
  values(p_order_id,'entitlement_created','payment_confirmation','{}'::jsonb)
  on conflict (order_id) where event_type = 'entitlement_created' do nothing;
end;
$$;

revoke all on function public.record_digital_product_entitlement_created(uuid) from public, anon, authenticated;
grant execute on function public.record_digital_product_entitlement_created(uuid) to service_role;

create or replace function public.reorder_digital_product_previews(
  p_product_id uuid,
  p_asset_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  expected_count integer;
  requested_count integer;
  unique_count integer;
  preview_id uuid;
  position_index integer := 0;
begin
  if auth.uid() is null or private.has_permission('digital_products.manage') is distinct from true then
    raise exception 'Digital product management permission is required.' using errcode = '42501';
  end if;
  if p_product_id is null or p_asset_ids is null then
    raise exception 'A product and its ordered preview list are required.' using errcode = '22023';
  end if;

  perform 1 from public.digital_products where id = p_product_id for update;
  if not found then
    raise exception 'The selected product was not found.' using errcode = 'P0002';
  end if;

  select count(*) into expected_count
  from public.digital_product_assets a
  where a.product_id = p_product_id and a.asset_type = 'preview';

  select count(*), count(distinct value)
  into requested_count, unique_count
  from unnest(p_asset_ids) as supplied(value);

  if requested_count <> expected_count or unique_count <> requested_count
     or exists (
       select 1
       from unnest(p_asset_ids) as supplied(value)
       where not exists (
         select 1 from public.digital_product_assets a
         where a.id = supplied.value
           and a.product_id = p_product_id
           and a.asset_type = 'preview'
       )
     ) then
    raise exception 'The preview list changed. Reload the product and try again.' using errcode = '22023';
  end if;

  foreach preview_id in array p_asset_ids loop
    update public.digital_product_assets
    set sort_order = position_index
    where id = preview_id
      and product_id = p_product_id
      and asset_type = 'preview';
    position_index := position_index + 1;
  end loop;
end;
$$;

revoke all on function public.reorder_digital_product_previews(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_digital_product_previews(uuid, uuid[]) to authenticated;

commit;
