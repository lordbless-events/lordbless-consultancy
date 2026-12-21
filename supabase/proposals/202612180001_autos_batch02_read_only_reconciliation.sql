-- Read-only production reconciliation for AUTOS CBBase Batch 02.
-- Run in the Supabase SQL Editor with an authorised read role. This script
-- contains SELECT statements only and does not change catalogue or Storage data.
with expected_batch02(reference, expected_verification_status, expected_photo_count) as (
    values
        ('LBC-CAR-0051', 'verified', 13),
        ('LBC-CAR-0052', 'verified', 13),
        ('LBC-CAR-0053', 'verified', 3),
        ('LBC-CAR-0061', 'verified', 13),
        ('LBC-CAR-0062', 'verified', 3),
        ('LBC-CAR-0067', 'verified', 13),
        ('LBC-CAR-0069', 'verified', 13),
        ('LBC-CAR-0070', 'verified', 13),
        ('LBC-CAR-0071', 'verified', 3),
        ('LBC-CAR-0072', 'verified', 13),
        ('LBC-CAR-0073', 'verified', 13),
        ('LBC-CAR-0075', 'verified', 13),
        ('LBC-CAR-0078', 'verified', 12),
        ('LBC-CAR-0079', 'verified', 13),
        ('LBC-CAR-0089', 'verified', 3),
        ('LBC-CAR-0092', 'verified', 11),
        ('LBC-CAR-0093', 'verified', 13),
        ('LBC-CAR-0098', 'verified', 13),
        ('LBC-CAR-0100', 'verified', 13),
        ('LBC-CAR-0054', 'pending', 3),
        ('LBC-CAR-0055', 'pending', 3),
        ('LBC-CAR-0056', 'pending', 3),
        ('LBC-CAR-0057', 'pending', 3),
        ('LBC-CAR-0058', 'pending', 3),
        ('LBC-CAR-0059', 'pending', 3),
        ('LBC-CAR-0060', 'pending', 3),
        ('LBC-CAR-0063', 'pending', 3),
        ('LBC-CAR-0064', 'pending', 1),
        ('LBC-CAR-0065', 'pending', 3),
        ('LBC-CAR-0066', 'pending', 3),
        ('LBC-CAR-0068', 'pending', 3),
        ('LBC-CAR-0074', 'pending', 3),
        ('LBC-CAR-0076', 'pending', 3),
        ('LBC-CAR-0077', 'pending', 3),
        ('LBC-CAR-0080', 'pending', 3),
        ('LBC-CAR-0081', 'pending', 3),
        ('LBC-CAR-0082', 'pending', 3),
        ('LBC-CAR-0083', 'pending', 3),
        ('LBC-CAR-0084', 'pending', 3),
        ('LBC-CAR-0085', 'pending', 3),
        ('LBC-CAR-0086', 'pending', 3),
        ('LBC-CAR-0087', 'pending', 3),
        ('LBC-CAR-0088', 'pending', 3),
        ('LBC-CAR-0090', 'pending', 3),
        ('LBC-CAR-0091', 'pending', 3),
        ('LBC-CAR-0094', 'pending', 3),
        ('LBC-CAR-0095', 'pending', 3),
        ('LBC-CAR-0096', 'pending', 3),
        ('LBC-CAR-0097', 'pending', 3),
        ('LBC-CAR-0099', 'pending', 3)
),
photo_counts as (
    select p.vehicle_id,
           count(*)::integer as association_count,
           count(*) filter (where p.is_cover)::integer as cover_count,
           count(*) filter (where o.name is not null)::integer as stored_object_count
    from public.autos_vehicle_photos p
    left join storage.objects o
      on o.bucket_id = 'lordbless-autos-catalogue'
     and o.name = p.storage_path
    group by p.vehicle_id
),
reconciliation as (
    select e.*, v.id, v.make, v.model, v.year, v.engine, v.fuel_type,
           v.transmission, v.drivetrain, v.mileage_km, v.status, v.verified_at,
           v.verification_status, v.supplier_name, v.supplier_vehicle_id,
           v.supplier_listing_url,
           coalesce(pc.association_count, 0) as association_count,
           coalesce(pc.cover_count, 0) as cover_count,
           coalesce(pc.stored_object_count, 0) as stored_object_count,
           (v.id is not null and v.supplier_name = 'PT CAR Wholesale' and nullif(btrim(v.supplier_vehicle_id), '') is not null) as supplier_identity_present
    from expected_batch02 e
    left join public.autos_vehicles v on v.reference = e.reference
    left join photo_counts pc on pc.vehicle_id = v.id
),
photo_etags as (
    select p.vehicle_id,
           lower(coalesce(o.metadata ->> 'eTag', o.metadata ->> 'etag')) as etag
    from public.autos_vehicle_photos p
    join storage.objects o
      on o.bucket_id = 'lordbless-autos-catalogue'
     and o.name = p.storage_path
    where nullif(coalesce(o.metadata ->> 'eTag', o.metadata ->> 'etag'), '') is not null
),
catalogue_normalized as (
    select v.*,
           case regexp_replace(lower(btrim(coalesce(v.make, ''))), '[^a-z0-9]', '', 'g')
             when 'vw' then 'volkswagen'
             when 'volkswagen' then 'volkswagen'
             when 'gac' then 'gacmotor'
             when 'gacmotor' then 'gacmotor'
             else regexp_replace(lower(btrim(coalesce(v.make, ''))), '[^a-z0-9]', '', 'g')
           end as normalized_make,
           case regexp_replace(lower(btrim(coalesce(v.model, ''))), '[^a-z0-9]', '', 'g')
             when 'teana' then 'altimateana'
             when 'altima' then 'altimateana'
             when 'accent' then 'reinaaccent'
             when 'reina' then 'reinaaccent'
             when 'tangnewenergy' then 'tang'
             when 'tangdm' then 'tang'
             else regexp_replace(lower(btrim(coalesce(v.model, ''))), '[^a-z0-9]', '', 'g')
           end as normalized_model
    from public.autos_vehicles v
),
catalogue_pairs as (
    select a.reference as reference_a, b.reference as reference_b,
           a.make as make_a, a.model as model_a, a.year,
           a.mileage_km as mileage_a_km, b.mileage_km as mileage_b_km,
           a.engine as engine_a, b.engine as engine_b,
           a.fuel_type as fuel_a, b.fuel_type as fuel_b,
           a.transmission as transmission_a, b.transmission as transmission_b,
           a.drivetrain as drivetrain_a, b.drivetrain as drivetrain_b,
           (nullif(btrim(coalesce(a.supplier_name, '')), '') is not null
             and nullif(btrim(coalesce(a.supplier_vehicle_id, '')), '') is not null
             and lower(btrim(a.supplier_name)) = lower(btrim(b.supplier_name))
             and lower(btrim(a.supplier_vehicle_id)) = lower(btrim(b.supplier_vehicle_id))) as same_supplier_identity,
           (nullif(btrim(coalesce(a.supplier_listing_url, '')), '') is not null
             and lower(btrim(a.supplier_listing_url)) = lower(btrim(b.supplier_listing_url))) as same_listing_url,
           exists (
               select 1 from photo_etags pa
               join photo_etags pb on pb.etag = pa.etag
               where pa.vehicle_id = a.id and pb.vehicle_id = b.id
           ) as shared_storage_etag,
           case when
               nullif(btrim(coalesce(a.supplier_name, '')), '') is not null
               and nullif(btrim(coalesce(a.supplier_vehicle_id, '')), '') is not null
               and lower(btrim(a.supplier_name)) = lower(btrim(b.supplier_name))
               and lower(btrim(a.supplier_vehicle_id)) = lower(btrim(b.supplier_vehicle_id))
               and nullif(btrim(coalesce(a.supplier_listing_url, '')), '') is not null
               and lower(btrim(a.supplier_listing_url)) = lower(btrim(b.supplier_listing_url))
             then 'A candidate: same supplier identity and listing URL'
             when nullif(btrim(coalesce(a.supplier_listing_url, '')), '') is not null
               and lower(btrim(a.supplier_listing_url)) = lower(btrim(b.supplier_listing_url))
             then 'A candidate: same supplier listing URL; verify vehicle identity'
             when nullif(btrim(coalesce(a.supplier_name, '')), '') is not null
               and nullif(btrim(coalesce(a.supplier_vehicle_id, '')), '') is not null
               and lower(btrim(a.supplier_name)) = lower(btrim(b.supplier_name))
               and lower(btrim(a.supplier_vehicle_id)) = lower(btrim(b.supplier_vehicle_id))
             then 'A candidate: same supplier identity; compare vehicle details'
             when a.year is not null and a.year = b.year
               and a.normalized_make = b.normalized_make
               and a.normalized_model = b.normalized_model
               and nullif(regexp_replace(lower(coalesce(a.engine, '')), '[^a-z0-9.]', '', 'g'), '') is not null
               and nullif(regexp_replace(lower(coalesce(b.engine, '')), '[^a-z0-9.]', '', 'g'), '') is not null
               and regexp_replace(lower(a.engine), '[^a-z0-9.]', '', 'g') = regexp_replace(lower(b.engine), '[^a-z0-9.]', '', 'g')
               and nullif(regexp_replace(lower(coalesce(a.fuel_type, '')), '[^a-z0-9.]', '', 'g'), '') is not null
               and nullif(regexp_replace(lower(coalesce(b.fuel_type, '')), '[^a-z0-9.]', '', 'g'), '') is not null
               and regexp_replace(lower(a.fuel_type), '[^a-z0-9.]', '', 'g') = regexp_replace(lower(b.fuel_type), '[^a-z0-9.]', '', 'g')
               and nullif(regexp_replace(lower(coalesce(a.transmission, '')), '[^a-z0-9.]', '', 'g'), '') is not null
               and nullif(regexp_replace(lower(coalesce(b.transmission, '')), '[^a-z0-9.]', '', 'g'), '') is not null
               and regexp_replace(lower(a.transmission), '[^a-z0-9.]', '', 'g') = regexp_replace(lower(b.transmission), '[^a-z0-9.]', '', 'g')
               and nullif(regexp_replace(lower(coalesce(a.drivetrain, '')), '[^a-z0-9.]', '', 'g'), '') is not null
               and nullif(regexp_replace(lower(coalesce(b.drivetrain, '')), '[^a-z0-9.]', '', 'g'), '') is not null
               and regexp_replace(lower(a.drivetrain), '[^a-z0-9.]', '', 'g') = regexp_replace(lower(b.drivetrain), '[^a-z0-9.]', '', 'g')
             then 'B candidate: same normalized model/year and recorded configuration'
             else 'C candidate: related identity or model/year; investigate variant, mileage, photos, and source evidence'
           end as audit_class
    from catalogue_normalized a
    join catalogue_normalized b on a.id < b.id and (
      (nullif(btrim(coalesce(a.supplier_name, '')), '') is not null
       and nullif(btrim(coalesce(a.supplier_vehicle_id, '')), '') is not null
       and lower(btrim(a.supplier_name)) = lower(btrim(b.supplier_name))
       and lower(btrim(a.supplier_vehicle_id)) = lower(btrim(b.supplier_vehicle_id)))
      or (nullif(btrim(coalesce(a.supplier_listing_url, '')), '') is not null
          and lower(btrim(a.supplier_listing_url)) = lower(btrim(b.supplier_listing_url)))
      or exists (
          select 1 from photo_etags pa
          join photo_etags pb on pb.etag = pa.etag
          where pa.vehicle_id = a.id and pb.vehicle_id = b.id
      )
      or (a.year is not null and a.year = b.year
          and a.normalized_make = b.normalized_make
          and a.normalized_model = b.normalized_model)
    )
),
summary as (
    select count(*)::integer as total_records,
           count(*) filter (where status = 'published')::integer as published_records,
           count(*) filter (where status = 'draft')::integer as draft_records,
           count(*) filter (where status = 'unavailable')::integer as unavailable_records,
           count(*) filter (where verification_status = 'verified')::integer as verified_records,
           count(*) filter (where verification_status = 'pending')::integer as pending_records,
           count(*) filter (where verification_status = 'conflict')::integer as conflict_records
    from public.autos_vehicles
)
select 'production_status_counts' as check_name,
       to_jsonb(summary) as details
from summary
union all
select 'batch02_record_and_photo_reconciliation',
       jsonb_build_object(
           'expected_rows', count(*),
           'rows_with_expected_supplier_identity_fields', count(*) filter (where supplier_identity_present),
           'verified_rows_matching_expected_state_and_complete_photos', count(*) filter (
               where expected_verification_status = 'verified'
               and supplier_identity_present
                 and status = 'draft'
                 and verification_status = expected_verification_status
                 and verified_at is not null
                 and year >= 2016
                 and nullif(btrim(make), '') is not null
                 and nullif(btrim(model), '') is not null
                 and association_count = expected_photo_count
                 and cover_count = 1
                 and stored_object_count = expected_photo_count
           ),
           'expected_verified_photo_associations', sum(expected_photo_count) filter (where expected_verification_status = 'verified'),
           'actual_verified_photo_associations', sum(association_count) filter (where expected_verification_status = 'verified'),
           'verified_photo_objects_missing_from_storage', sum(association_count - stored_object_count) filter (where expected_verification_status = 'verified'),
           'pending_package_rows_found_in_production', count(*) filter (where id is not null and expected_verification_status = 'pending'),
           'pending_package_rows_published_or_marked_verified', count(*) filter (
               where expected_verification_status = 'pending'
                 and id is not null
                 and (status = 'published' or verification_status <> 'pending')
           ),
           'rows', jsonb_agg(jsonb_build_object(
               'reference', reference,
               'expected_verification_status', expected_verification_status,
               'production_record_found', id is not null,
               'supplier_identity_present', supplier_identity_present,
               'production_supplier_vehicle_id', supplier_vehicle_id,
               'production_status', status,
               'production_verification_status', verification_status,
               'verification_status_matches_package', verification_status = expected_verification_status,
               'verified_at_present', verified_at is not null,
               'publication_identity_complete', year >= 2016 and nullif(btrim(make), '') is not null and nullif(btrim(model), '') is not null,
               'expected_photo_count', expected_photo_count,
               'actual_photo_associations', association_count,
               'cover_count', cover_count,
               'stored_objects_found', stored_object_count,
               'publication_photo_requirements_met', cover_count = 1 and stored_object_count = association_count
           ) order by reference)
       )
from reconciliation
union all
select 'potential_same_model_year_catalogue_pairs',
       coalesce(jsonb_agg(to_jsonb(catalogue_pairs) order by reference_a, reference_b), '[]'::jsonb)
from catalogue_pairs
union all
select 'unexpected_batch02_reference_range_records',
       coalesce(jsonb_agg(jsonb_build_object('reference', v.reference, 'supplier_name', v.supplier_name, 'supplier_vehicle_id', v.supplier_vehicle_id, 'status', v.status) order by v.reference), '[]'::jsonb)
from public.autos_vehicles v
where v.reference between 'LBC-CAR-0051' and 'LBC-CAR-0100'
  and not exists (select 1 from expected_batch02 e where e.reference = v.reference);
