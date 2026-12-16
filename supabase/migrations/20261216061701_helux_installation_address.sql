-- An installation can claim any unregistered phone number. Registration is
-- independent of the contact email and does not send verification messages.
alter table phone_private.test_enrollments drop constraint test_enrollments_app_id_email_key;

create or replace function public.phone_reserve_test_installation(
  p_app_id text, p_phone text, p_email text, p_installation_id uuid
)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_installation_id is null or p_phone is null or p_phone !~ '^\+[1-9][0-9]{6,14}$'
     or p_email is null or length(p_email) > 254
     or p_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
     or not exists (select 1 from phone_private.apps where id = p_app_id and enabled) then
    return false;
  end if;
  insert into phone_private.test_enrollments as installation
    (app_id, phone_e164, email, installation_id)
    values (p_app_id, p_phone, lower(btrim(p_email)), p_installation_id)
  on conflict (app_id, phone_e164) do update set installation_id = excluded.installation_id
    where installation.enabled and installation.email = excluded.email
      and (installation.installation_id is null or installation.installation_id = excluded.installation_id);
  return found;
exception when unique_violation then
  return false;
end;
$$;

-- Use a reserved example.com address with automatic confirmation.
create or replace function phone_private.register_device(app text, first_name text, last_name text, phone text, email_address text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  auth_email text;
  matched_phone text;
  device uuid;
begin
  select users.email into auth_email
    from auth.users
    where users.id = owner_id and users.raw_app_meta_data ->> 'phone_install_app' = app;
  if auth_email is null
     or nullif(btrim(first_name), '') is null or nullif(btrim(last_name), '') is null
     or length(btrim(first_name) || ' ' || btrim(last_name)) > 120
     or not exists (select 1 from phone_private.apps where id = app and enabled) then
    raise exception 'Registration is unavailable.' using errcode = '42501';
  end if;

  update phone_private.test_enrollments as enrollment set claimed_by = owner_id
    where enrollment.app_id = app and enrollment.phone_e164 = phone
      and enrollment.email = lower(btrim(email_address)) and enrollment.enabled
      and auth_email = app || '.' || enrollment.installation_id::text || '@example.com'
      and (enrollment.claimed_by is null or enrollment.claimed_by = owner_id)
    returning enrollment.phone_e164 into matched_phone;
  if matched_phone is null then
    raise exception 'Registration is unavailable.' using errcode = '42501';
  end if;

  insert into phone_private.profiles (app_id, user_id, phone_e164, display_name)
    values (app, owner_id, matched_phone, btrim(first_name) || ' ' || btrim(last_name))
    on conflict on constraint profiles_app_id_user_id_key do update
      set display_name = excluded.display_name
    returning device_id into device;
  return jsonb_build_object('app_id', app, 'device_id', device);
exception when unique_violation then
  raise exception 'Registration is unavailable.' using errcode = '42501';
end;
$$;

