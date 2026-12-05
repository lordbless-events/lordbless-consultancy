-- Correct the already-deployed application listing RPC to use the current
-- client_journeys.operational_status column while keeping its JSON contract.
-- Apply after 202612050001_client_applications.sql.

begin;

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
                'service', j.service, 'destination', j.destination, 'status', j.operational_status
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

revoke all on function public.list_client_applications(uuid) from public, anon;
grant execute on function public.list_client_applications(uuid) to authenticated;

commit;
