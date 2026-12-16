-- Apply only to SpeakTele project yxjzjgkgmzwdbyqsfyfy.
-- Preserve existing rows, including duplicate registrations, so users can correct them.
begin;

create or replace function public.speaktele_check_registered_phone()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.phone_number_e164, 829417));
  if exists (
    select 1 from public.device_installations as installation
    where installation.phone_number_e164 = new.phone_number_e164
      and installation.device_id <> new.device_id
  ) then
    raise exception 'phone_already_registered' using errcode = 'P0004';
  end if;
  return new;
end;
$$;

revoke all on function public.speaktele_check_registered_phone() from public, anon, authenticated;
drop trigger if exists speaktele_check_registered_phone on public.device_installations;
create trigger speaktele_check_registered_phone
before insert or update of phone_number_e164, device_id on public.device_installations
for each row execute function public.speaktele_check_registered_phone();

commit;
