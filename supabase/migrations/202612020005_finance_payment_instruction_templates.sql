-- Reusable Finance payment instructions. Apply after prerequisite finance
-- migrations 001-003 (and in sequence after 004 when that writer is applied).
-- This migration is local only and has not been applied.
begin;

do $$
begin
    if to_regprocedure('private.has_finance_permission(text)') is null then
        raise exception 'Finance permission helper is required before payment instruction templates can be installed.';
    end if;
end;
$$;

create table if not exists public.finance_payment_instruction_templates (
    id uuid primary key default gen_random_uuid(),
    name text not null check (length(btrim(name)) between 2 and 100),
    currency text not null check (currency in ('EUR','USD','GHS','CNY')),
    payment_method text not null check (payment_method in ('bank_transfer','mobile_money','card','cash','other')),
    instructions text not null check (length(btrim(instructions)) between 2 and 4000),
    is_active boolean not null default true,
    created_by uuid not a references auth.users(id) on delete restrict,
    updated_by uuid not null references auth.users(id) on delete restrict,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (currency, payment_method, name)
);

create index if not exists finance_payment_instruction_templates_lookup_idx
    on public.finance_payment_instruction_templates(currency, payment_method, is_active, name);

create or replace function private.prevent_finance_payment_template_creator_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if new.created_by is distinct from old.created_by
       or new.created_at is distinct from old.created_at then
        raise exception 'Payment template creation metadata is immutable.' using errcode = '42501';
    end if;
    return new;
end;
$$;
revoke all on function private.prevent_finance_payment_template_creator_change() from public, anon, authenticated;

drop trigger if exists finance_payment_instruction_templates_set_updated_at
    on public.finance_payment_instruction_templates;
create trigger finance_payment_instruction_templates_set_updated_at
    before update on public.finance_payment_instruction_templates
    for each row execute function private.set_updated_at();
drop trigger if exists finance_payment_instruction_templates_protect_creator
    on public.finance_payment_instruction_templates;
create trigger finance_payment_instruction_templates_protect_creator
    before update on public.finance_payment_instruction_templates
    for each row execute function private.prevent_finance_payment_template_creator_change();

alter table public.finance_payment_instruction_templates enable row level security;
revoke all on public.finance_payment_instruction_templates from public, anon;
grant select, insert, update on public.finance_payment_instruction_templates to authenticated;

drop policy if exists finance_payment_instruction_templates_read on public.finance_payment_instruction_templates;
create policy finance_payment_instruction_templates_read
    on public.finance_payment_instruction_templates for select to authenticated
    using (private.has_finance_permission('finance.read'));

drop policy if exists finance_payment_instruction_templates_create on public.finance_payment_instruction_templates;
create policy finance_payment_instruction_templates_create
    on public.finance_payment_instruction_templates for insert to authenticated
    with check (
        private.has_finance_permission('finance.requests')
        and created_by = (select auth.uid())
        and updated_by = (select auth.uid())
    );

drop policy if exists finance_payment_instruction_templates_update on public.finance_payment_instruction_templates;
create policy finance_payment_instruction_templates_update
    on public.finance_payment_instruction_templates for update to authenticated
    using (private.has_finance_permission('finance.requests'))
    with check (
        private.has_finance_permission('finance.requests')
        and updated_by = (select auth.uid())
    );

commit;
