-- Assignment 007C: make customer request retries idempotent without changing old records.
-- Apply after 202612140002_digital_product_request_email_status.sql.
begin;

alter table public.digital_product_requests
  add column if not exists submission_id uuid;

create unique index if not exists digital_product_requests_submission_id_unique_idx
  on public.digital_product_requests(submission_id)
  where submission_id is not null;

commit;
