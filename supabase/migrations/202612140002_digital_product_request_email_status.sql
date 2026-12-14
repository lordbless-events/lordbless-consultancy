-- Assignment 007C: request email delivery state and permission-checked resend.
-- Apply after 202612070002_digital_products_quotation_workflow.sql.
begin;

alter table public.digital_product_requests
  add column if not exists acknowledgement_email_status text not null default 'not_applicable',
  add column if not exists acknowledgement_email_attempts integer not null default 0,
  add column if not exists acknowledgement_email_attempted_at timestamptz,
  add column if not exists acknowledgement_email_provider_id text,
  add column if not exists admin_notification_status text not null default 'not_applicable',
  add column if not exists admin_notification_provider_id text,
  add column if not exists admin_notification_attempted_at timestamptz;

alter table public.digital_product_requests
  add constraint digital_product_requests_ack_email_status_check
    check (acknowledgement_email_status in ('not_applicable','pending','sending','provider_accepted','failed','not_configured')),
  add constraint digital_product_requests_ack_email_attempts_check
    check (acknowledgement_email_attempts between 0 and 10),
  add constraint digital_product_requests_admin_email_status_check
    check (admin_notification_status in ('not_applicable','pending','sending','provider_accepted','failed','not_configured'));

create or replace function public.begin_digital_product_request_ack_resend(p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.digital_product_requests%rowtype; product_name text;
begin
  if auth.uid() is null or private.has_permission('digital_products.manage') is distinct from true then
    raise exception 'Digital product management permission is required.' using errcode='42501';
  end if;
  select * into r from public.digital_product_requests where id=p_request_id for update;
  if not found then raise exception 'Customer request was not found.' using errcode='P0002'; end if;
  if r.acknowledgement_email_status not in ('failed','not_configured')
     and (r.acknowledgement_email_status <> 'sending'
       or r.acknowledgement_email_attempted_at is null
       or r.acknowledgement_email_attempted_at >= now()-interval '10 minutes') then
    raise exception 'Only a failed acknowledgement or a recent interrupted attempt can be resent.' using errcode='23514';
  end if;
  if r.acknowledgement_email_status <> 'sending' and r.acknowledgement_email_attempts >= 4 then
    raise exception 'The request email retry limit has been reached.' using errcode='54000';
  end if;
  if r.acknowledgement_email_status <> 'sending' and r.acknowledgement_email_attempted_at is not null and r.acknowledgement_email_attempted_at > now()-interval '5 minutes' then
    raise exception 'Wait before retrying this request email.' using errcode='54000';
  end if;
  select p.name into product_name from public.digital_products p where p.id=r.product_id;
  update public.digital_product_requests set acknowledgement_email_status='sending', acknowledgement_email_attempts=case when acknowledgement_email_status='sending' then acknowledgement_email_attempts else acknowledgement_email_attempts+1 end,
    acknowledgement_email_attempted_at=clock_timestamp() where id=r.id returning * into r;
  return jsonb_build_object('id',r.id,'request_reference',r.request_reference,'customer_name',r.customer_name,
    'customer_email',r.customer_email,'product_name',coalesce(product_name,'Personalised digital product'),
    'attempt',r.acknowledgement_email_attempts);
end;
$$;
revoke all on function public.begin_digital_product_request_ack_resend(uuid) from public, anon;
grant execute on function public.begin_digital_product_request_ack_resend(uuid) to authenticated;

create or replace function public.complete_digital_product_request_ack_email(
  p_request_id uuid, p_status text, p_provider_id text default null, p_attempt integer default null
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Trusted email processing is required.' using errcode='42501'; end if;
  if p_status not in ('provider_accepted','failed') or p_request_id is null or p_attempt is null then
    raise exception 'The request email result is invalid.' using errcode='22023';
  end if;
  update public.digital_product_requests set acknowledgement_email_status=p_status,
    acknowledgement_email_provider_id=case when p_status='provider_accepted' then left(p_provider_id,255) else null end,
    acknowledgement_email_attempted_at=clock_timestamp()
   where id=p_request_id and acknowledgement_email_attempts=p_attempt and acknowledgement_email_status='sending';
  if not found then raise exception 'The request email attempt is no longer current.' using errcode='40001'; end if;
end;
$$;
revoke all on function public.complete_digital_product_request_ack_email(uuid,text,text,integer) from public, anon, authenticated;
grant execute on function public.complete_digital_product_request_ack_email(uuid,text,text,integer) to service_role;

commit;
