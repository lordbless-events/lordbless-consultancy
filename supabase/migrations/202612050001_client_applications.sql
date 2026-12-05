-- Individual external applications are distinct from consultancy journeys
-- and assessment decisions. Access is provided only through scoped RPCs so
-- client-visible responses can never expose internal staff notes.

begin;

create unique index if not exists client_journeys_id_client_id_unique_idx
    on public.client_journeys(id, client_id);

create table if not exists public.client_applications (
    id uuid primary key default gen_random_uuid(),
    client_id uuid not null references public.clients(id) on delete restrict,
    journey_id uuid not null,
    title text not null check (length(btrim(title)) > 0),
    application_type text not null check (application_type in (
        'university_admission', 'vocational_training', 'scholarship',
        'employment', 'professional_recognition', 'visa',
        'immigration_residence', 'conference_programme', 'business', 'other'
    )),
    institution_name text not null check (length(btrim(institution_name)) > 0),
    destination_country text not null default '',
    application_reference text,
    submitted_at date,
    status text not null default 'preparing' check (status in (
        'preparing', 'submitted', 'under_review',
        'additional_information_required', 'interview_scheduled',
        'successful', 'unsuccessful', 'withdrawn', 'closed'
    )),
    expected_decision_at date,
    client_update text not null default '',
    action_required text not null default '',
    internal_notes text not null default '',
    client_visible boolean not null default true,
    created_by uuid not null references public.staff_profiles(user_id) on delete restrict,
    updated_by uuid not null references public.staff_profiles(user_id) on delete restrict,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint client_applications_journey_client_fk
        foreign key (journey_id, client_id)
        references public.client_journeys(id, client_id) on delete restrict
);

-- The composite FK prevents an application being attached to another client's
-- journey even if a future privileged writer bypasses the RPC.
create index if not exists client_applications_client_journey_idx
    on public.client_applications(client_id, journey_id, updated_at desc);
create index if not exists client_applications_status_idx
    on public.client_applications(client_id, status, updated_at desc);

create table if not exists public.client_application_history (
    id bigint generated always as identity primary key,
    application_id uuid not null references public.client_applications(id) on delete restrict,
    action text not null check (action in ('created', 'updated')),
    previous_data jsonb,
    new_data jsonb not null,
    reviewer_id uuid not null references public.staff_profiles(user_id) on delete restrict,
    reviewer_name text not null,
    changed_at timestamptz not null default now()
);
create index if not exists client_application_history_application_idx
    on public.client_application_history(application_id, changed_at desc, id desc);

alter table public.client_applications enable row level security;
alter table public.client_application_history enable row level security;
revoke all on public.client_applications from public, anon, authenticated;
revoke all on public.client_application_history from public, anon, authenticated;

create or replace function public.list_client_applications(p_client_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    result jsonb;
begin
    if auth.uid() is null
       or private.has_permission('applications.read') is distinct from true
       or private.can_access_client(p_client_id) is distinct from true then
        raise exception 'Application read permission is required for this client.' using errcode = '42501';
    end if;

    select jsonb_build_object(
        'journeys', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', j.id, 'title', j.title, 'journey_type', j.journey_type,
                'service', j.service, 'destination', j.destination, 'status', j.status
            ) order by j.created_at desc, j.id)
            from public.client_journeys j where j.client_id = p_client_id
        ), '[]'::jsonb),
        'applications', coalesce((
            select jsonb_agg(to_jsonb(a) order by a.updated_at desc, a.id)
            from public.client_applications a where a.client_id = p_client_id
        ), '[]'::jsonb),
        'history', coalesce((
            select jsonb_agg(to_jsonb(h) order by h.changed_at desc, h.id desc)
            from public.client_application_history h
            join public.client_applications a on a.id = h.application_id
            where a.client_id = p_client_id
        ), '[]'::jsonb)
    ) into result;
    return result;
end;
$$;

create or replace function public.save_client_application(
    p_client_id uuid,
    p_journey_id uuid,
    p_application_id uuid,
    p_title text,
    p_application_type text,
    p_institution_name text,
    p_destination_country text,
    p_application_reference text,
    p_submitted_at date,
    p_status text,
    p_expected_decision_at date,
    p_client_update text,
    p_action_required text,
    p_internal_notes text,
    p_client_visible boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    saved public.client_applications%rowtype;
    previous jsonb;
    reviewer text;
    operation text;
begin
    if auth.uid() is null
       or private.has_permission('applications.write') is distinct from true
       or private.can_access_client(p_client_id) is distinct from true then
        raise exception 'Application write permission is required for this client.' using errcode = '42501';
    end if;
    if p_client_id is null or p_journey_id is null
       or nullif(btrim(p_title), '') is null
       or nullif(btrim(p_institution_name), '') is null
       or p_application_type not in (
            'university_admission', 'vocational_training', 'scholarship',
            'employment', 'professional_recognition', 'visa',
            'immigration_residence', 'conference_programme', 'business', 'other'
       )
       or p_status not in (
            'preparing', 'submitted', 'under_review',
            'additional_information_required', 'interview_scheduled',
            'successful', 'unsuccessful', 'withdrawn', 'closed'
       ) then
        raise exception 'Enter a title, organisation, valid application type and status.' using errcode = '22023';
    end if;
    if not exists (
        select 1 from public.client_journeys j
        where j.id = p_journey_id and j.client_id = p_client_id
    ) then
        raise exception 'The selected journey does not belong to this client.' using errcode = '23514';
    end if;
    select nullif(btrim(sp.display_name), '') into reviewer
    from public.staff_profiles sp where sp.user_id = auth.uid() and sp.active;
    if reviewer is null then
        raise exception 'An active staff profile is required to record an application.' using errcode = '42501';
    end if;

    if p_application_id is null then
        operation := 'created';
        insert into public.client_applications (
            client_id, journey_id, title, application_type, institution_name,
            destination_country, application_reference, submitted_at, status,
            expected_decision_at, client_update, action_required, internal_notes,
            client_visible, created_by, updated_by
        ) values (
            p_client_id, p_journey_id, btrim(p_title), p_application_type, btrim(p_institution_name),
            coalesce(btrim(p_destination_country), ''), nullif(btrim(p_application_reference), ''),
            p_submitted_at, p_status, p_expected_decision_at, coalesce(btrim(p_client_update), ''),
            coalesce(btrim(p_action_required), ''), coalesce(btrim(p_internal_notes), ''),
            coalesce(p_client_visible, true), auth.uid(), auth.uid()
        ) returning * into saved;
    else
        operation := 'updated';
        select a.* into saved
        from public.client_applications a
        where a.id = p_application_id and a.client_id = p_client_id
        for update;
        if not found then
            raise exception 'Application not found for this client.' using errcode = 'P0002';
        end if;
        previous := to_jsonb(saved);
        update public.client_applications set
            journey_id = p_journey_id,
            title = btrim(p_title), application_type = p_application_type,
            institution_name = btrim(p_institution_name),
            destination_country = coalesce(btrim(p_destination_country), ''),
            application_reference = nullif(btrim(p_application_reference), ''),
            submitted_at = p_submitted_at, status = p_status,
            expected_decision_at = p_expected_decision_at,
            client_update = coalesce(btrim(p_client_update), ''),
            action_required = coalesce(btrim(p_action_required), ''),
            internal_notes = coalesce(btrim(p_internal_notes), ''),
            client_visible = coalesce(p_client_visible, saved.client_visible),
            updated_by = auth.uid(), updated_at = now()
        where id = p_application_id and client_id = p_client_id
        returning * into saved;
    end if;

    insert into public.client_application_history (
        application_id, action, previous_data, new_data, reviewer_id, reviewer_name
    ) values (
        saved.id, operation, previous, to_jsonb(saved), auth.uid(), reviewer
    );
    return to_jsonb(saved);
end;
$$;

create or replace function public.list_my_client_applications()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    active_client_id uuid := private.current_client_id();
    result jsonb;
begin
    if auth.uid() is null or active_client_id is null then
        raise exception 'An active client account is required to view applications.' using errcode = '42501';
    end if;
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', a.id,
        'journey_id', a.journey_id,
        'journey_title', j.title,
        'title', a.title,
        'application_type', a.application_type,
        'institution_name', a.institution_name,
        'destination_country', a.destination_country,
        'application_reference', a.application_reference,
        'submitted_at', a.submitted_at,
        'status', a.status,
        'expected_decision_at', a.expected_decision_at,
        'client_update', a.client_update,
        'action_required', a.action_required,
        'updated_at', a.updated_at
    ) order by case when a.status in ('successful','unsuccessful','withdrawn','closed') then 1 else 0 end,
       a.updated_at desc, a.id), '[]'::jsonb)
    into result
    from public.client_applications a
    join public.client_journeys j on j.id = a.journey_id and j.client_id = a.client_id
    where a.client_id = active_client_id and a.client_visible;
    return result;
end;
$$;

revoke all on function public.list_client_applications(uuid) from public, anon;
revoke all on function public.save_client_application(uuid, uuid, uuid, text, text, text, text, text, date, text, date, text, text, text, boolean) from public, anon;
revoke all on function public.list_my_client_applications() from public, anon;
grant execute on function public.list_client_applications(uuid) to authenticated;
grant execute on function public.save_client_application(uuid, uuid, uuid, text, text, text, text, text, date, text, date, text, text, text, boolean) to authenticated;
grant execute on function public.list_my_client_applications() to authenticated;

commit;
