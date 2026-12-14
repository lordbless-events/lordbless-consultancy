-- LORDBLESS universal Master Client Service Agreement.
-- Corrected 005B.1 replacement for the UNAPPLIED migration only.
-- V1.0 remains draft. Publication RPC requires explicit readiness confirmation.
-- Verify production consultation schema and operational status values before execution.
-- Apply after the existing identity, consultation, journey, and client-application foundations.
-- Required foundations (repository order): 202610040001_identity_authorization_foundation.sql,
-- 202610060001_client_journeys.sql, 202610100002_assessment_payment_consultations.sql,
-- and 202612050001_client_applications.sql.

begin;

-- PostgreSQL built-in sha256(bytea) avoids dependence on the pgcrypto installation schema.

alter table public.client_consultation_meetings
    add column if not exists completed_at timestamptz,
    add column if not exists completed_by uuid references public.staff_profiles(user_id) on delete restrict;
alter table public.client_consultation_meetings
    add constraint client_consultation_meetings_completion_actor_check
    check ((completed_at is null and completed_by is null) or (completed_at is not null and completed_by is not null));

create table public.master_client_service_agreements (
    id uuid primary key default gen_random_uuid(),
    template_identifier text not null,
    version text not null,
    title text not null,
    content text not null,
    publication_status text not null default 'draft' check (publication_status in ('draft','published')),
    effective_at timestamptz,
    privacy_policy_url text,
    requires_renewed_acceptance boolean not null default false,
    is_current boolean not null default false,
    created_by uuid references public.staff_profiles(user_id) on delete restrict,
    published_by uuid references public.staff_profiles(user_id) on delete restrict,
    created_at timestamptz not null default now(),
    published_at timestamptz,
    publication_confirmed_at timestamptz,
    constraint master_client_service_agreements_identifier_version_uq unique(template_identifier, version),
    constraint master_client_service_agreements_state_check check (
        (publication_status = 'draft' and published_at is null and published_by is null and publication_confirmed_at is null and not is_current)
        or (publication_status = 'published' and published_at is not null and published_by is not null and publication_confirmed_at is not null)
    )
);
create unique index master_client_service_agreements_one_current_idx
    on public.master_client_service_agreements(template_identifier) where is_current;

create table public.client_service_agreement_acceptances (
    id uuid primary key default gen_random_uuid(),
    acceptance_reference text not null unique,
    client_id uuid not null references public.clients(id) on delete restrict,
    auth_user_id uuid not null references auth.users(id) on delete restrict,
    client_code_snapshot text not null,
    legal_name_snapshot text not null,
    agreement_template_id uuid not null references public.master_client_service_agreements(id) on delete restrict,
    template_identifier_snapshot text not null,
    version_snapshot text not null,
    title_snapshot text not null,
    content_snapshot text not null,
    privacy_policy_url_snapshot text not null,
    content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
    signature_data jsonb not null,
    acknowledgement text not null,
    acceptance_status text not null default 'accepted' check (acceptance_status = 'accepted'),
    accepted_at timestamptz not null default clock_timestamp(),
    created_at timestamptz not null default clock_timestamp(),
    constraint client_service_agreement_acceptance_one_version_uq unique(client_id, agreement_template_id)
);
create index client_service_agreement_acceptances_client_accepted_idx
    on public.client_service_agreement_acceptances(client_id, accepted_at desc);

alter table public.master_client_service_agreements enable row level security;
alter table public.client_service_agreement_acceptances enable row level security;
revoke all on public.master_client_service_agreements, public.client_service_agreement_acceptances from public, anon, authenticated;

create or replace function private.initial_consultation_completed(p_client_id uuid)
returns boolean language sql stable security definer
set search_path = pg_catalog, pg_temp
as $fn$
    select p_client_id is not null
       and exists (select 1 from public.client_accounts ca where ca.client_id = p_client_id and ca.access_status = 'active')
       and exists (select 1 from public.client_consultation_meetings m
         join public.client_assessment_payments p on p.id = m.assessment_payment_id and p.client_id = m.client_id
         where m.client_id = p_client_id and m.completed_at is not null and m.status = 'scheduled'
           and p.status = 'paid' and p.verification_status = 'verified')
$fn$;
revoke all on function private.initial_consultation_completed(uuid) from public, anon, authenticated;

create or replace function public.mark_initial_client_consultation_completed(p_client_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $fn$
declare v_meeting public.client_consultation_meetings%rowtype; v_candidate_count integer;
begin
    if auth.uid() is null or private.has_permission('consultations.manage') is distinct from true
       or private.can_access_client(p_client_id) is distinct from true
       or not exists(select 1 from public.staff_profiles sp where sp.user_id = auth.uid() and sp.active) then
        raise exception 'Authorized consultation access to this client is required.' using errcode = '42501';
    end if;
    -- Do not guess which meeting is initial if the existing schema permits ambiguity.
    select count(*) into v_candidate_count
      from public.client_consultation_meetings m
      join public.client_assessment_payments p on p.id = m.assessment_payment_id and p.client_id = m.client_id
     where m.client_id = p_client_id and m.status = 'scheduled'
       and p.status = 'paid' and p.verification_status = 'verified';
    if v_candidate_count <> 1 then
        raise exception 'Exactly one scheduled initial consultation linked to a verified assessment payment is required; review the existing consultation record.' using errcode = '22023';
    end if;
    select m.* into strict v_meeting
      from public.client_consultation_meetings m
      join public.client_assessment_payments p on p.id = m.assessment_payment_id and p.client_id = m.client_id
     where m.client_id = p_client_id and m.status = 'scheduled'
       and p.status = 'paid' and p.verification_status = 'verified'
     for update of m, p;
    if v_meeting.starts_at is null or v_meeting.starts_at > now() then
        raise exception 'The scheduled consultation time has not yet passed.' using errcode = '22023';
    end if;
    if v_meeting.completed_at is not null then
        return jsonb_build_object('meeting_id', v_meeting.id, 'completed_at', v_meeting.completed_at, 'unchanged', true);
    end if;
    update public.client_consultation_meetings m
       set completed_at = clock_timestamp(), completed_by = auth.uid(), updated_by = auth.uid()
     where m.id = v_meeting.id returning * into v_meeting;
    return jsonb_build_object('meeting_id', v_meeting.id, 'completed_at', v_meeting.completed_at, 'unchanged', false);
end
$fn$;
revoke all on function public.mark_initial_client_consultation_completed(uuid) from public, anon;
grant execute on function public.mark_initial_client_consultation_completed(uuid) to authenticated;

create or replace function private.guard_completed_initial_consultation()
returns trigger language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $fn$
begin
    if old.completed_at is not null and (
        new.client_id is distinct from old.client_id or new.assessment_payment_id is distinct from old.assessment_payment_id
        or new.status is distinct from old.status or new.starts_at is distinct from old.starts_at
        or new.timezone is distinct from old.timezone or new.duration_minutes is distinct from old.duration_minutes
        or new.completed_at is distinct from old.completed_at or new.completed_by is distinct from old.completed_by
    ) then raise exception 'A completed initial consultation is retained as historical evidence.' using errcode = '42501'; end if;
    return new;
end
$fn$;
revoke all on function private.guard_completed_initial_consultation() from public, anon, authenticated;
drop trigger if exists client_consultation_completed_immutable on public.client_consultation_meetings;
create trigger client_consultation_completed_immutable before update on public.client_consultation_meetings
for each row execute function private.guard_completed_initial_consultation();

create or replace function public.list_master_client_service_agreements()
returns jsonb language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $fn$
declare v_result jsonb;
begin
    if auth.uid() is null or private.has_permission('settings.manage') is distinct from true then
        raise exception 'Agreement management permission is required.' using errcode = '42501';
    end if;
    select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc, a.version desc), '[]'::jsonb)
      into v_result from public.master_client_service_agreements a;
    return v_result;
end
$fn$;
revoke all on function public.list_master_client_service_agreements() from public, anon;
grant execute on function public.list_master_client_service_agreements() to authenticated;

-- Accept HTTPS URLs without embedded credentials or site-relative paths (not //host).
-- This is format validation only, not a network/accessibility check.
create or replace function private.valid_agreement_privacy_url(p_url text)
returns boolean language sql immutable
set search_path = pg_catalog, pg_temp
as $fn$
    select coalesce(length(p_url) between 2 and 2048
      and p_url !~ '[[:space:][:cntrl:]]' and strpos(p_url, chr(92)) = 0
      and (p_url ~ '^/[A-Za-z0-9][^[:space:]]*$'
        or p_url ~ '^https://[A-Za-z0-9][A-Za-z0-9.-]*\.[A-Za-z]{2,}(/[^[:space:]]*)?$'), false)
$fn$;
revoke all on function private.valid_agreement_privacy_url(text) from public, anon, authenticated;

create or replace function public.save_master_client_service_agreement_draft(
    p_template_id uuid, p_title text, p_content text, p_privacy_policy_url text, p_effective_at timestamptz
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $fn$
declare v_saved public.master_client_service_agreements%rowtype;
begin
    if auth.uid() is null or private.has_permission('settings.manage') is distinct from true
       or not exists(select 1 from public.staff_profiles sp where sp.user_id = auth.uid() and sp.active) then
        raise exception 'Agreement management permission is required.' using errcode = '42501';
    end if;
    if p_title is null or length(btrim(p_title)) not between 8 and 180
       or p_content is null or length(btrim(p_content)) not between 1000 and 60000 then
        raise exception 'Provide an agreement title and complete agreement text.' using errcode = '22023';
    end if;
    if nullif(btrim(coalesce(p_privacy_policy_url,'')),'') is not null
       and private.valid_agreement_privacy_url(btrim(p_privacy_policy_url)) is distinct from true then
        raise exception 'Use an HTTPS privacy policy URL or a site-relative path.' using errcode = '22023';
    end if;
    update public.master_client_service_agreements a
       set title = btrim(p_title), content = p_content,
           privacy_policy_url = nullif(btrim(coalesce(p_privacy_policy_url,'')),''), effective_at = p_effective_at
     where a.id = p_template_id and a.publication_status = 'draft'
     returning * into v_saved;
    if not found then raise exception 'Only an existing draft can be edited.' using errcode = '42501'; end if;
    return to_jsonb(v_saved);
end
$fn$;
revoke all on function public.save_master_client_service_agreement_draft(uuid,text,text,text,timestamptz) from public, anon;
grant execute on function public.save_master_client_service_agreement_draft(uuid,text,text,text,timestamptz) to authenticated;

create or replace function public.create_master_client_service_agreement_draft(p_version text, p_title text, p_content text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $fn$
declare v_saved public.master_client_service_agreements%rowtype;
begin
    if auth.uid() is null or private.has_permission('settings.manage') is distinct from true
       or not exists(select 1 from public.staff_profiles sp where sp.user_id = auth.uid() and sp.active) then
        raise exception 'Agreement management permission is required.' using errcode = '42501';
    end if;
    if p_version is null or p_version !~ '^[0-9]+\.[0-9]+$'
       or p_title is null or length(btrim(p_title)) not between 8 and 180
       or p_content is null or length(btrim(p_content)) not between 1000 and 60000 then
        raise exception 'Provide a new numeric version, title and complete agreement text.' using errcode = '22023';
    end if;
    insert into public.master_client_service_agreements(template_identifier,version,title,content,created_by)
    values('LBC-MCSA',btrim(p_version),btrim(p_title),p_content,auth.uid()) returning * into v_saved;
    return to_jsonb(v_saved);
end
$fn$;
revoke all on function public.create_master_client_service_agreement_draft(text,text,text) from public, anon;
grant execute on function public.create_master_client_service_agreement_draft(text,text,text) to authenticated;

create or replace function public.publish_master_client_service_agreement(p_template_id uuid, p_requires_renewed_acceptance boolean, p_publication_confirmed boolean)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $fn$
declare v_draft public.master_client_service_agreements%rowtype;
begin
    if auth.uid() is null or private.has_permission('settings.manage') is distinct from true
       or not exists(select 1 from public.staff_profiles sp where sp.user_id = auth.uid() and sp.active) then
        raise exception 'Agreement publication permission is required.' using errcode = '42501';
    end if;
    if p_publication_confirmed is distinct from true then
        raise exception 'Confirm legal review, approved accessible Privacy Policy, and authorization to publish.' using errcode = '22023';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('LBC-MCSA:publication',0));
    select * into v_draft from public.master_client_service_agreements a where a.id = p_template_id and a.publication_status = 'draft' for update;
    if not found then raise exception 'Select an unpublished draft to publish.' using errcode = 'P0002'; end if;
    if v_draft.effective_at is null or v_draft.effective_at > now() then raise exception 'Set an effective date that has arrived before publication.' using errcode = '22023'; end if;
    if private.valid_agreement_privacy_url(v_draft.privacy_policy_url) is distinct from true then raise exception 'An approved, accessible Privacy Policy URL is required before publication.' using errcode = '22023'; end if;
    update public.master_client_service_agreements a set is_current = false
     where a.template_identifier = v_draft.template_identifier and a.is_current;
    update public.master_client_service_agreements a
       set publication_status = 'published', published_by = auth.uid(), published_at = clock_timestamp(), publication_confirmed_at = clock_timestamp(),
           requires_renewed_acceptance = coalesce(p_requires_renewed_acceptance,false), is_current = true
     where a.id = v_draft.id returning * into v_draft;
    return to_jsonb(v_draft);
end
$fn$;
revoke all on function public.publish_master_client_service_agreement(uuid,boolean,boolean) from public, anon;
grant execute on function public.publish_master_client_service_agreement(uuid,boolean,boolean) to authenticated;

-- A signature must cover the latest mandatory renewal, even after minor versions.
create or replace function private.qualifying_service_agreement_acceptance(p_client_id uuid, p_current_id uuid)
returns uuid language sql stable security definer
set search_path = pg_catalog, pg_temp
as $fn$
    select a.id
      from public.client_service_agreement_acceptances a
      join public.master_client_service_agreements signed on signed.id = a.agreement_template_id
      join public.master_client_service_agreements cur on cur.id = p_current_id
     where a.client_id = p_client_id
       and signed.template_identifier = cur.template_identifier
       and signed.publication_status = 'published'
       and signed.published_at <= cur.published_at
       and not exists (
          select 1 from public.master_client_service_agreements required
           where required.template_identifier = cur.template_identifier
             and required.publication_status = 'published'
             and required.requires_renewed_acceptance
             and required.published_at <= cur.published_at
             and required.published_at > signed.published_at
       )
     order by signed.published_at desc, a.accepted_at desc, a.id
     limit 1
$fn$;
revoke all on function private.qualifying_service_agreement_acceptance(uuid,uuid) from public, anon, authenticated;

create or replace function public.get_my_client_service_agreement()
returns jsonb language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $fn$
declare v_client uuid; v_current public.master_client_service_agreements%rowtype; v_acceptance public.client_service_agreement_acceptances%rowtype;
begin
    v_client := private.current_client_id();
    if auth.uid() is null or v_client is null then return jsonb_build_object('status','not_required','reason','active_client_account_required'); end if;
    if private.initial_consultation_completed(v_client) is distinct from true then return jsonb_build_object('status','not_required','reason','initial_consultation_incomplete'); end if;
    select * into v_current from public.master_client_service_agreements a
     where a.template_identifier = 'LBC-MCSA' and a.publication_status = 'published' and a.is_current and a.effective_at <= now()
     order by a.published_at desc limit 1;
    if not found then return jsonb_build_object('status','not_required','reason','no_published_agreement'); end if;
    select * into v_acceptance from public.client_service_agreement_acceptances a
     where a.id = private.qualifying_service_agreement_acceptance(v_client, v_current.id);
    if found then
        return jsonb_build_object('status','signed','version',v_current.version,'acceptance_id',v_acceptance.id,
            'acceptance_reference',v_acceptance.acceptance_reference,'accepted_at',v_acceptance.accepted_at,
            'accepted_version',v_acceptance.version_snapshot,'client_code',v_acceptance.client_code_snapshot,
            'legal_name',v_acceptance.legal_name_snapshot,'title',v_acceptance.title_snapshot);
    end if;
    return jsonb_build_object('status','awaiting_signature','template_id',v_current.id,'version',v_current.version,
        'title',v_current.title,'content',v_current.content,'privacy_policy_url',v_current.privacy_policy_url,
        'client_code',(select c.client_code from public.clients c where c.id = v_client),
        'legal_name',(select c.full_name from public.clients c where c.id = v_client),
        'requires_renewed_acceptance',v_current.requires_renewed_acceptance);
end
$fn$;
revoke all on function public.get_my_client_service_agreement() from public, anon;
grant execute on function public.get_my_client_service_agreement() to authenticated;

create or replace function public.accept_master_client_service_agreement(
    p_template_id uuid, p_version text, p_legal_name text, p_name_confirmed boolean,
    p_acknowledged boolean, p_signature_data jsonb
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $fn$
declare v_client uuid; v_client_row public.clients%rowtype; v_template public.master_client_service_agreements%rowtype;
        v_existing public.client_service_agreement_acceptances%rowtype; v_ref text; v_method text; v_point jsonb; v_stroke jsonb; v_count integer := 0;
begin
    v_client := private.current_client_id();
    if auth.uid() is null or v_client is null or private.initial_consultation_completed(v_client) is distinct from true then
        raise exception 'An active registered client with a completed, verified initial consultation is required.' using errcode = '42501';
    end if;
    if p_template_id is not null then
        select * into v_existing from public.client_service_agreement_acceptances a
         where a.client_id = v_client and a.agreement_template_id = p_template_id;
        if found then return jsonb_build_object('accepted',true,'unchanged',true,'acceptance_id',v_existing.id,'acceptance_reference',v_existing.acceptance_reference,'accepted_at',v_existing.accepted_at); end if;
    end if;
    if p_name_confirmed is distinct from true or p_acknowledged is distinct from true then raise exception 'Confirm your registered legal name and explicitly accept the agreement.' using errcode = '22023'; end if;
    if p_legal_name is null or length(btrim(p_legal_name)) = 0 then raise exception 'Registered legal-name confirmation is required.' using errcode = '22023'; end if;
    select * into v_client_row from public.clients c where c.id = v_client;
    if not found or btrim(p_legal_name) is distinct from btrim(v_client_row.full_name)
       or nullif(btrim(v_client_row.client_code),'') is null then
        raise exception 'The confirmed name must match the registered client profile. Contact support if it is incorrect.' using errcode = '22023';
    end if;
    select * into v_template from public.master_client_service_agreements a
     where a.id = p_template_id and a.template_identifier = 'LBC-MCSA' and a.version = p_version
       and a.publication_status = 'published' and a.is_current and a.effective_at <= now() for share;
    if not found then raise exception 'This agreement version is no longer available for acceptance.' using errcode = '42501'; end if;
    select * into v_existing from public.client_service_agreement_acceptances a
     where a.id = private.qualifying_service_agreement_acceptance(v_client, v_template.id);
    if found then return jsonb_build_object('accepted',true,'unchanged',true,'acceptance_id',v_existing.id,'acceptance_reference',v_existing.acceptance_reference,'accepted_at',v_existing.accepted_at); end if;
    if private.valid_agreement_privacy_url(v_template.privacy_policy_url) is distinct from true then raise exception 'The applicable Privacy Policy is unavailable.' using errcode = '42501'; end if;
    if p_signature_data is null or octet_length(p_signature_data::text) > 65536 or jsonb_typeof(p_signature_data) <> 'object' then raise exception 'Provide a valid, appropriately sized digital signature.' using errcode = '22023'; end if;
    v_method := p_signature_data ->> 'method';
    if v_method = 'typed' then
        if btrim(coalesce(p_signature_data ->> 'text','')) is distinct from btrim(v_client_row.full_name) then raise exception 'Typed signature must match the registered legal name.' using errcode = '22023'; end if;
    elsif v_method = 'drawn' then
        if jsonb_typeof(p_signature_data -> 'strokes') is distinct from 'array' then raise exception 'Draw a signature before accepting.' using errcode = '22023'; end if;
        if jsonb_array_length(p_signature_data -> 'strokes') not between 1 and 16 then raise exception 'Draw a signature before accepting.' using errcode = '22023'; end if;
        for v_stroke in select value from jsonb_array_elements(p_signature_data -> 'strokes') loop
            if jsonb_typeof(v_stroke) is distinct from 'array' then raise exception 'Signature strokes are incomplete.' using errcode = '22023'; end if;
            if jsonb_array_length(v_stroke) < 2 then raise exception 'Signature strokes are incomplete.' using errcode = '22023'; end if;
            for v_point in select value from jsonb_array_elements(v_stroke) loop
                v_count := v_count + 1;
                if v_count > 2500 or jsonb_typeof(v_point -> 'x') is distinct from 'number' or jsonb_typeof(v_point -> 'y') is distinct from 'number'
                   or (v_point ->> 'x')::numeric not between 0 and 1 or (v_point ->> 'y')::numeric not between 0 and 1 then raise exception 'Signature data is invalid or exceeds the permitted size.' using errcode = '22023'; end if;
            end loop;
        end loop;
    else raise exception 'Select a supported digital signature method.' using errcode = '22023';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(v_client::text || ':' || v_template.id::text,0));
    select * into v_existing from public.client_service_agreement_acceptances a where a.client_id = v_client and a.agreement_template_id = v_template.id;
    if found then return jsonb_build_object('accepted',true,'unchanged',true,'acceptance_id',v_existing.id,'acceptance_reference',v_existing.acceptance_reference,'accepted_at',v_existing.accepted_at); end if;
    v_ref := 'LBC-CSA-' || to_char(clock_timestamp() at time zone 'UTC','YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,10));
    insert into public.client_service_agreement_acceptances(
        acceptance_reference,client_id,auth_user_id,client_code_snapshot,legal_name_snapshot,
        agreement_template_id,template_identifier_snapshot,version_snapshot,title_snapshot,content_snapshot,privacy_policy_url_snapshot,
        content_sha256,signature_data,acknowledgement
    ) values (
        v_ref,v_client,auth.uid(),coalesce(v_client_row.client_code,''),v_client_row.full_name,
        v_template.id,v_template.template_identifier,v_template.version,v_template.title,v_template.content,v_template.privacy_policy_url,
        encode(pg_catalog.sha256(convert_to(v_template.content,'UTF8')),'hex'),p_signature_data,
        'I confirm that I have read, understood and voluntarily accept the LORDBLESS CONSULTANCY Master Client Service Agreement and its applicable terms and conditions.'
    ) returning * into v_existing;
    return jsonb_build_object('accepted',true,'unchanged',false,'acceptance_id',v_existing.id,'acceptance_reference',v_existing.acceptance_reference,'accepted_at',v_existing.accepted_at);
end
$fn$;
revoke all on function public.accept_master_client_service_agreement(uuid,text,text,boolean,boolean,jsonb) from public, anon;
grant execute on function public.accept_master_client_service_agreement(uuid,text,text,boolean,boolean,jsonb) to authenticated;

create or replace function public.admin_client_service_agreement_status(p_client_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $fn$
declare v_current public.master_client_service_agreements%rowtype; v_acceptance public.client_service_agreement_acceptances%rowtype;
begin
    if auth.uid() is null or private.has_permission('clients.read') is distinct from true
       or private.can_access_client(p_client_id) is distinct from true then raise exception 'Authorized client access is required.' using errcode = '42501'; end if;
    if private.initial_consultation_completed(p_client_id) is distinct from true then return jsonb_build_object('status','not_yet_required'); end if;
    select * into v_current from public.master_client_service_agreements a where a.template_identifier='LBC-MCSA'
      and a.publication_status='published' and a.is_current and a.effective_at <= now() order by a.published_at desc limit 1;
    if not found then return jsonb_build_object('status','not_yet_required','reason','no_published_agreement'); end if;
    select * into v_acceptance from public.client_service_agreement_acceptances a
     where a.id = private.qualifying_service_agreement_acceptance(p_client_id, v_current.id);
    if found then return jsonb_build_object('status','signed','version',v_current.version,'acceptance_id',v_acceptance.id,'acceptance_reference',v_acceptance.acceptance_reference,'accepted_at',v_acceptance.accepted_at,'accepted_version',v_acceptance.version_snapshot); end if;
    return jsonb_build_object('status','awaiting_signature','version',v_current.version,'requires_renewed_acceptance',v_current.requires_renewed_acceptance);
end
$fn$;
revoke all on function public.admin_client_service_agreement_status(uuid) from public, anon;
grant execute on function public.admin_client_service_agreement_status(uuid) to authenticated;

create or replace function public.get_signed_client_service_agreement(p_acceptance_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $fn$
declare v_acceptance public.client_service_agreement_acceptances%rowtype;
begin
    if auth.uid() is null then raise exception 'Authentication is required.' using errcode = '42501'; end if;
    select * into v_acceptance from public.client_service_agreement_acceptances a where a.id=p_acceptance_id;
    if not found then raise exception 'Signed agreement not found.' using errcode = 'P0002'; end if;
    if private.current_client_id() is distinct from v_acceptance.client_id and (
       (private.has_permission('clients.read') is distinct from true and private.has_permission('documents.read') is distinct from true)
       or private.can_access_client(v_acceptance.client_id) is distinct from true
    ) then raise exception 'You are not authorized to view this signed agreement.' using errcode = '42501'; end if;
    return jsonb_build_object('acceptance_id',v_acceptance.id,'acceptance_reference',v_acceptance.acceptance_reference,
      'client_code',v_acceptance.client_code_snapshot,'legal_name',v_acceptance.legal_name_snapshot,
      'template_identifier',v_acceptance.template_identifier_snapshot,'version',v_acceptance.version_snapshot,
      'title',v_acceptance.title_snapshot,'content',v_acceptance.content_snapshot,'privacy_policy_url',v_acceptance.privacy_policy_url_snapshot,'content_sha256',v_acceptance.content_sha256,
      'signature_data',v_acceptance.signature_data,'acknowledgement',v_acceptance.acknowledgement,
      'accepted_at',v_acceptance.accepted_at,'acceptance_status',v_acceptance.acceptance_status);
end
$fn$;
revoke all on function public.get_signed_client_service_agreement(uuid) from public, anon;
grant execute on function public.get_signed_client_service_agreement(uuid) to authenticated;

create or replace function public.list_client_service_agreements_for_staff(p_client_id uuid default null)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $fn$
declare v_result jsonb;
begin
    if auth.uid() is null or (private.has_permission('clients.read') is distinct from true and private.has_permission('documents.read') is distinct from true) then
        raise exception 'Client or document read permission is required.' using errcode = '42501';
    end if;
    if p_client_id is not null and private.can_access_client(p_client_id) is distinct from true then raise exception 'Desk access to this client is required.' using errcode = '42501'; end if;
    select coalesce(jsonb_agg(jsonb_build_object(
        'acceptance_id',a.id,'client_id',a.client_id,'client_code',a.client_code_snapshot,'legal_name',a.legal_name_snapshot,
        'version',a.version_snapshot,'acceptance_reference',a.acceptance_reference,'accepted_at',a.accepted_at
    ) order by a.accepted_at desc),'[]'::jsonb)
    into v_result from public.client_service_agreement_acceptances a
    where (p_client_id is null or a.client_id=p_client_id) and private.can_access_client(a.client_id) is true;
    return v_result;
end
$fn$;
revoke all on function public.list_client_service_agreements_for_staff(uuid) from public, anon;
grant execute on function public.list_client_service_agreements_for_staff(uuid) to authenticated;

create or replace function private.agreement_allows_service_progression(p_client_id uuid)
returns boolean language sql stable security definer
set search_path = pg_catalog, pg_temp
as $fn$
    select case
      when private.initial_consultation_completed(p_client_id) is not true then true
      when not exists(select 1 from public.master_client_service_agreements a where a.template_identifier='LBC-MCSA' and a.publication_status='published' and a.is_current and a.effective_at <= now()) then true
      else exists(select 1 from public.master_client_service_agreements c where c.template_identifier='LBC-MCSA' and c.publication_status='published' and c.is_current and c.effective_at <= now()
        and private.qualifying_service_agreement_acceptance(p_client_id,c.id) is not null)
    end
$fn$;
revoke all on function private.agreement_allows_service_progression(uuid) from public, anon, authenticated;

create or replace function private.guard_client_service_progression()
returns trigger language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $fn$
declare v_needs_acceptance boolean := false;
begin
    if tg_table_name = 'client_journeys' then
        if new.operational_status = 'active' then
            if tg_op = 'INSERT' then v_needs_acceptance := true;
            else v_needs_acceptance := old.operational_status is distinct from 'active'; end if;
        end if;
        if v_needs_acceptance and private.agreement_allows_service_progression(new.client_id) is distinct from true then
            raise exception 'Accept the applicable Client Service Agreement before starting new consultancy work.' using errcode = '42501';
        end if;
    elsif tg_table_name = 'client_applications' and tg_op = 'INSERT' then
        v_needs_acceptance := true;
        if v_needs_acceptance and private.agreement_allows_service_progression(new.client_id) is distinct from true then
            raise exception 'Accept the applicable Client Service Agreement before progressing a new application.' using errcode = '42501';
        end if;
    end if;
    return new;
end
$fn$;
revoke all on function private.guard_client_service_progression() from public, anon, authenticated;
drop trigger if exists client_journeys_service_agreement_progression on public.client_journeys;
create trigger client_journeys_service_agreement_progression before insert or update of operational_status on public.client_journeys for each row execute function private.guard_client_service_progression();
drop trigger if exists client_applications_service_agreement_progression on public.client_applications;
create trigger client_applications_service_agreement_progression before insert on public.client_applications for each row execute function private.guard_client_service_progression();

create or replace function private.guard_master_client_service_agreement_immutable()
returns trigger language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $fn$
begin
    if old.publication_status = 'published' then
        if old.is_current and not new.is_current
           and new.publication_status is not distinct from old.publication_status
           and new.template_identifier is not distinct from old.template_identifier and new.version is not distinct from old.version
           and new.title is not distinct from old.title and new.content is not distinct from old.content
           and new.effective_at is not distinct from old.effective_at and new.privacy_policy_url is not distinct from old.privacy_policy_url
           and new.requires_renewed_acceptance is not distinct from old.requires_renewed_acceptance
           and new.published_at is not distinct from old.published_at and new.published_by is not distinct from old.published_by
           and new.publication_confirmed_at is not distinct from old.publication_confirmed_at
           and new.created_by is not distinct from old.created_by and new.created_at is not distinct from old.created_at then return new; end if;
        raise exception 'Published agreement versions are immutable.' using errcode = '42501';
    end if;
    if new.template_identifier is distinct from old.template_identifier or new.version is distinct from old.version
       or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at then raise exception 'Agreement identity and version cannot be edited.' using errcode = '42501'; end if;
    if new.publication_status is distinct from old.publication_status and not (old.publication_status='draft' and new.publication_status='published') then raise exception 'Invalid agreement publication transition.' using errcode = '42501'; end if;
    return new;
end
$fn$;
revoke all on function private.guard_master_client_service_agreement_immutable() from public, anon, authenticated;
create trigger master_client_service_agreements_immutable before update on public.master_client_service_agreements
for each row execute function private.guard_master_client_service_agreement_immutable();

create or replace function private.guard_client_service_agreement_acceptance_immutable()
returns trigger language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $fn$
begin
    raise exception 'Signed client service agreement records are immutable.' using errcode = '42501';
end
$fn$;
revoke all on function private.guard_client_service_agreement_acceptance_immutable() from public, anon, authenticated;
create trigger client_service_agreement_acceptances_immutable before update or delete on public.client_service_agreement_acceptances
for each row execute function private.guard_client_service_agreement_acceptance_immutable();

insert into public.master_client_service_agreements(template_identifier,version,title,content,publication_status) values ('LBC-MCSA','1.0','Master Client Service Agreement',$agreement$**LORDBLESS CONSULTANCY**

*Connecting People. Moving Possibilities.*

### MASTER CLIENT SERVICE AGREEMENT

**Version:** 1.0

### 1. Introduction

This agreement establishes the terms and conditions governing the professional relationship between LORDBLESS CONSULTANCY, hereafter referred to as the Consultancy, and the registered client.

By digitally signing this agreement, the client acknowledges having read, understood and accepted the applicable terms and conditions.

### 2. Scope of Services

LORDBLESS CONSULTANCY provides professional guidance, consultancy, administrative assistance and facilitation services in areas including:

- Global Education
- Global Careers
- Travel and Tourism
- Business Services and China Desk
- Gold Services
- Other mutually agreed consultancy services.

The specific services, deliverables, applicable fees and payment arrangements shall be communicated and agreed upon separately.

Acceptance of this agreement does not automatically commit the client to purchasing additional services.

### 3. Responsibilities of the Consultancy

LORDBLESS CONSULTANCY agrees to:

- Provide professional and responsible guidance.
- Communicate relevant requirements, procedures and applicable fees.
- Assist clients with agreed documentation and application processes.
- Provide reasonable updates on the progress of agreed services.
- Handle client information responsibly and confidentially.
- Perform its agreed responsibilities with reasonable care and diligence.

### 4. Responsibilities of the Client

The client agrees to:

- Provide accurate, complete and truthful personal information.
- Submit genuine, valid and authentic documents.
- Cooperate with the Consultancy throughout the service process.
- Respond promptly to requests for information and documentation.
- Fulfil agreed financial obligations.
- Inform the Consultancy of changes that may affect their applications or eligibility.
- Comply with applicable institutional, professional, immigration and regulatory requirements.

### 5. Eligibility and Assessment

The initial consultation and assessment are intended to help identify suitable opportunities and determine the client's readiness for the requested service.

Recommendations made by LORDBLESS CONSULTANCY do not constitute an official determination of eligibility by any educational institution, employer, professional regulatory body, immigration authority or other independent organisation.

The client acknowledges that additional requirements may arise during the service process.

### 6. Fees, Payments and External Costs

Consultancy fees are charged according to the agreed scope of services.

The initial consultation and assessment fee covers the professional consultation and assessment services provided.

External expenses, including institutional application fees, credential evaluation fees, visa fees, examination fees, translation, travel and other third-party charges, are separate from consultancy fees unless expressly included.

Additional chargeable services must be communicated to and agreed upon by the client before they are undertaken.

All payments received by the Consultancy shall be appropriately recorded and acknowledged.

### 7. Cancellation and Refunds

The client may request cancellation or discontinuation of a service.

Any applicable refund shall be determined with consideration of:

- Services already performed.
- Agreed contractual and refund conditions.
- Expenses already incurred with the client's authorisation.
- Non-recoverable third-party payments.
- Applicable legal requirements.

Fees relating to consultation, assessment or other services already properly completed may be non-refundable, subject to applicable law.

A negative application outcome does not automatically establish an entitlement to a refund for consultancy services properly performed.

Nothing in this agreement restricts any refund or cancellation rights that cannot lawfully be excluded.

### 8. Independent Decisions and No Guarantee

LORDBLESS CONSULTANCY provides professional assistance and facilitation but does not control decisions made by independent institutions or authorities.

The Consultancy does not guarantee:

- Admission into educational institutions.
- Employment or job placement.
- Professional registration or licensing.
- Credential assessment outcomes.
- Visa, residence permit or immigration approval.
- Business approvals or commercial outcomes.
- Specific processing or completion timelines.

Final decisions remain with the relevant institutions, employers, regulatory bodies, government authorities or independent organisations.

The Consultancy shall not be responsible for unfavourable decisions solely attributable to such independent parties where the Consultancy has properly fulfilled its agreed obligations.

### 9. Processing Times and Delays

Processing timelines communicated to clients are estimates unless expressly agreed otherwise.

Delays may arise from institutional procedures, document verification, incomplete documentation, regulatory changes, third-party processing requirements or circumstances beyond the reasonable control of the Consultancy.

The Consultancy shall make reasonable efforts to communicate significant developments affecting the client's service.

### 10. Privacy and Information Handling

The client acknowledges that personal information and supporting documents may be collected, stored and processed for the administration and delivery of agreed consultancy services.

Where necessary and lawfully authorised, relevant information may be shared with educational institutions, employers, professional regulatory bodies, credential assessment organisations, immigration authorities and authorised service providers.

Information may be transferred internationally where required for the agreed service, subject to applicable data protection requirements.

Personal information shall be handled in accordance with the Consultancy's Privacy Policy and applicable law.

### 11. Fraud and Misrepresentation

The submission of false, forged, altered or misleading documents or information is strictly prohibited.

Where there are reasonable grounds to suspect fraud, misrepresentation or unlawful conduct, the Consultancy may suspend the affected service while the matter is investigated and, where justified, terminate the service relationship.

Such matters may be reported to relevant authorities where legally permitted or required.

Any resulting financial obligations or refunds shall be determined according to the agreed terms and applicable law.

### 12. Limitation of Liability

LORDBLESS CONSULTANCY shall not be held responsible for losses arising solely from:

- False or incomplete information provided by the client.
- Failure by the client to fulfil applicable requirements.
- Independent decisions made by third parties.
- Unforeseeable regulatory or policy changes beyond the Consultancy's reasonable control.

Nothing in this agreement excludes liability arising from the Consultancy's own fraud, negligence, breach of contract or any other liability that cannot lawfully be excluded.

### 13. Communication and Dispute Resolution

Clients are encouraged to communicate concerns or complaints directly to the Consultancy through its official communication channels.

Both parties shall make reasonable efforts to resolve disagreements amicably.

This agreement is intended to be governed by the laws of Ghana, subject to any applicable mandatory legal protections and rights.

### 14. Agreement Validity and Electronic Acceptance

This master agreement applies to the client's continuing relationship with LORDBLESS CONSULTANCY across all mutually agreed consultancy services.

The client is not required to sign a new master agreement for every additional consultancy service unless material contractual changes or applicable legal requirements make renewed acceptance necessary.

The electronic acceptance record shall include the client's identity, permanent Client ID, agreement version, digital signature and date of acceptance.

### CLIENT ACKNOWLEDGEMENT AND DECLARATION

By signing this agreement, I confirm that:

- I have read and understood the terms and conditions.
- The information and documents I provide are truthful and authentic.
- I understand that consultancy services do not guarantee successful applications or favourable decisions.
- I understand my responsibilities and financial obligations.
- I acknowledge the applicable privacy and information-handling provisions.
- I voluntarily accept this agreement and intend my electronic signature to signify my acceptance.

**I HEREBY ACCEPT THE LORDBLESS CONSULTANCY MASTER CLIENT SERVICE AGREEMENT.**

Full legal name: Automatically retrieved from the registered client profile for confirmation.

Client ID: Automatically retrieved from the existing client record.

Digital signature: Completed electronically by the client.

Date and time: Automatically recorded upon acceptance.

Agreement version: 1.0.$agreement$,'draft');

commit;
