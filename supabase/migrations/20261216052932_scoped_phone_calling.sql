-- Legacy Interpreter clients and RPCs address these tables without an app ID.
-- Reserve them for Interpreter and put authenticated phone apps behind their own API.
alter table public.profiles add column app_id text not null default 'interpreter'
  check (app_id = 'interpreter');
alter table public.speak_profiles add column app_id text not null default 'interpreter'
  check (app_id = 'interpreter');
alter table public.app_calls add column app_id text not null default 'interpreter'
  check (app_id = 'interpreter');

create schema phone_private;
revoke all on schema phone_private from public;
grant usage on schema phone_private to authenticated;

create table phone_private.apps (
  id text primary key,
  enabled boolean not null default false
);
insert into phone_private.apps (id) values ('helux');

-- These are private test enrollments. Phone and email are provided by the
-- tester for matching against the roster and are not verified by this flow.
create table phone_private.test_enrollments (
  app_id text not null references phone_private.apps (id),
  phone_e164 text not null check (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  email text not null check (email = lower(btrim(email)) and length(email) between 3 and 254),
  enabled boolean not null default true,
  installation_id uuid,
  claimed_by uuid references auth.users (id) on delete set null,
  primary key (app_id, phone_e164),
  unique (app_id, email),
  unique (app_id, installation_id),
  unique (app_id, claimed_by)
);

create function public.phone_reserve_test_installation(
  p_app_id text, p_phone text, p_email text, p_installation_id uuid
)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_installation_id is null then
    return false;
  end if;
  update phone_private.test_enrollments as enrollment set installation_id = p_installation_id
    where enrollment.app_id = p_app_id and enrollment.phone_e164 = p_phone
      and enrollment.email = lower(btrim(p_email)) and enrollment.enabled
      and exists (select 1 from phone_private.apps where id = p_app_id and enabled)
      and (enrollment.installation_id is null or enrollment.installation_id = p_installation_id);
  return found;
exception when unique_violation then
  return false;
end;
$$;
revoke all on function public.phone_reserve_test_installation(text, text, text, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.phone_reserve_test_installation(text, text, text, uuid) to service_role;

create table phone_private.profiles (
  app_id text not null references phone_private.apps (id),
  user_id uuid not null references auth.users (id) on delete cascade,
  device_id uuid not null default gen_random_uuid(),
  phone_e164 text not null check (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  display_name text not null check (length(display_name) between 1 and 120),
  primary key (app_id, device_id),
  unique (app_id, user_id),
  unique (app_id, phone_e164),
  foreign key (app_id, phone_e164) references phone_private.test_enrollments (app_id, phone_e164)
);

create table public.phone_app_calls (
  id uuid primary key default gen_random_uuid(),
  app_id text not null references phone_private.apps (id),
  caller_device_id uuid not null,
  recipient_device_id uuid not null,
  status text not null default 'ringing' check (status in ('ringing', 'active', 'declined', 'ended')),
  media_kind text not null check (media_kind in ('audio', 'video')),
  created_at timestamptz not null default clock_timestamp(),
  answered_at timestamptz,
  ended_at timestamptz,
  unique (app_id, id),
  check (caller_device_id <> recipient_device_id),
  foreign key (app_id, caller_device_id) references phone_private.profiles (app_id, device_id) on delete cascade,
  foreign key (app_id, recipient_device_id) references phone_private.profiles (app_id, device_id) on delete cascade
);
create index phone_app_calls_caller_idx on public.phone_app_calls (app_id, caller_device_id, status);
create index phone_app_calls_recipient_idx on public.phone_app_calls (app_id, recipient_device_id, status, created_at desc);

create table phone_private.messages (
  id uuid primary key default gen_random_uuid(),
  app_id text not null,
  call_id uuid not null,
  sender_device_id uuid not null,
  body text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default clock_timestamp(),
  foreign key (app_id, call_id) references public.phone_app_calls (app_id, id) on delete cascade,
  foreign key (app_id, sender_device_id) references phone_private.profiles (app_id, device_id) on delete cascade
);
create index phone_messages_call_idx on phone_private.messages (app_id, call_id, created_at);

create function phone_private.owns_device(app text, device uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from phone_private.profiles as profile
    join phone_private.apps on apps.id = profile.app_id
    join phone_private.test_enrollments as enrollment
      on enrollment.app_id = profile.app_id and enrollment.phone_e164 = profile.phone_e164
    where profile.app_id = app and profile.device_id = device and apps.enabled
      and enrollment.enabled and enrollment.claimed_by = profile.user_id
      and profile.user_id = (select auth.uid())
  );
$$;


alter table public.phone_app_calls enable row level security;
revoke all on table public.phone_app_calls from public, anon, authenticated, service_role;
grant select on table public.phone_app_calls to authenticated;
create policy phone_call_participants_read on public.phone_app_calls for select to authenticated
  using (phone_private.owns_device(app_id, caller_device_id)
      or phone_private.owns_device(app_id, recipient_device_id));
alter publication supabase_realtime add table public.phone_app_calls;

create function phone_private.register_device(app text, first_name text, last_name text, phone text, email_address text)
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
      and auth_email = app || '.' || enrollment.installation_id::text || '@install.invalid'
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

create function phone_private.resolve_device(app text, phone text)
returns uuid language sql stable security definer set search_path = '' as $$
  select recipient.device_id from phone_private.profiles as recipient
  join phone_private.test_enrollments as enrollment
    on enrollment.app_id = recipient.app_id and enrollment.phone_e164 = recipient.phone_e164
  where recipient.app_id = $1 and recipient.phone_e164 = $2
    and enrollment.enabled and enrollment.claimed_by = recipient.user_id
    and exists (select 1 from phone_private.profiles as caller
      where caller.app_id = app and caller.user_id = auth.uid()
        and phone_private.owns_device(app, caller.device_id));
$$;

create function phone_private.create_call(app text, caller uuid, recipient_phone text, media text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  recipient uuid;
  call_id uuid;
begin
  if not phone_private.owns_device(app, caller) then
    raise exception 'Call access denied.' using errcode = '42501';
  end if;
  recipient := phone_private.resolve_device(app, recipient_phone);
  if recipient is null or recipient = caller then
    raise exception 'Recipient is unavailable.';
  end if;
  -- Lock both installations in stable order before checking for a concurrent call.
  perform device_id from phone_private.profiles where app_id = app and device_id in (caller, recipient)
    order by device_id for update;
  update public.phone_app_calls set status = 'ended', ended_at = clock_timestamp()
    where app_id = app and status = 'ringing' and created_at <= clock_timestamp() - interval '90 seconds'
      and (caller_device_id in (caller, recipient) or recipient_device_id in (caller, recipient));
  if exists (select 1 from public.phone_app_calls where app_id = app
    and (status = 'ringing' or (status = 'active' and answered_at > clock_timestamp() - interval '12 hours'))
    and (caller_device_id in (caller, recipient) or recipient_device_id in (caller, recipient))) then
    raise exception 'One of these devices is already in a call.';
  end if;
  insert into public.phone_app_calls (app_id, caller_device_id, recipient_device_id, media_kind)
    values (app, caller, recipient, media) returning id into call_id;
  return jsonb_build_object('call_id', call_id, 'recipient_device_id', recipient);
end;
$$;

create function phone_private.participant_call(app text, call_id uuid, device uuid)
returns public.phone_app_calls language plpgsql stable security definer set search_path = '' as $$
declare
  result public.phone_app_calls;
begin
  if phone_private.owns_device(app, device) then
    select * into result from public.phone_app_calls
      where app_id = app and id = call_id and device in (caller_device_id, recipient_device_id);
  end if;
  if result.id is null then
    raise exception 'Call access denied.' using errcode = '42501';
  end if;
  return result;
end;
$$;

create function phone_private.remote_profile(app text, call_id uuid, device uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('display_name', profile.display_name, 'phone_e164', profile.phone_e164)
  from phone_private.participant_call(app, call_id, device) as call
  join phone_private.profiles as profile on profile.app_id = app and profile.device_id =
    case when call.caller_device_id = device then call.recipient_device_id else call.caller_device_id end;
$$;

create function phone_private.answer_call(app text, call_id uuid, device uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  updated_status text;
begin
  if not phone_private.owns_device(app, device) then
    raise exception 'Call access denied.' using errcode = '42501';
  end if;
  update public.phone_app_calls set status = 'active', answered_at = clock_timestamp()
    where app_id = app and id = call_id and recipient_device_id = device and status = 'ringing'
      and created_at > clock_timestamp() - interval '90 seconds'
    returning status into updated_status;
  return updated_status;
end;
$$;

create function phone_private.finish_call(app text, call_id uuid, device uuid, final_status text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  existing public.phone_app_calls := phone_private.participant_call(app, call_id, device);
  updated_status text;
begin
  if final_status is null or final_status not in ('declined', 'ended')
     or (final_status = 'declined' and existing.recipient_device_id <> device) then
    raise exception 'Call access denied.' using errcode = '42501';
  end if;
  update public.phone_app_calls set status = final_status, ended_at = clock_timestamp()
    where app_id = app and id = call_id
      and (status = 'ringing' or (status = 'active' and final_status = 'ended'))
    returning status into updated_status;
  return updated_status;
end;
$$;

create function phone_private.list_messages(app text, call_id uuid, device uuid)
returns table(id uuid, sender_device_id uuid, body text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select message.id, message.sender_device_id, message.body, message.created_at
  from phone_private.participant_call(app, call_id, device) as call
  join phone_private.messages as message on message.app_id = call.app_id and message.call_id = call.id
  order by message.created_at, message.id;
$$;

create function phone_private.send_message(app text, call_id uuid, device uuid, message text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  existing public.phone_app_calls := phone_private.participant_call(app, call_id, device);
begin
  perform 1 from public.phone_app_calls
    where app_id = app and id = existing.id and status = 'active' for update;
  if not found then
    raise exception 'Call is no longer active.';
  end if;
  insert into phone_private.messages (app_id, call_id, sender_device_id, body)
    values (app, existing.id, device, btrim(message));
end;
$$;

CREATE OR REPLACE FUNCTION phone_private.issue_token(p_app_id text, p_call_id uuid, p_device_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  call_record public.phone_app_calls := phone_private.participant_call(p_app_id, p_call_id, p_device_id);
  livekit_url text;
  livekit_api_key text;
  livekit_api_secret text;
  issued_at bigint := floor(extract(epoch from clock_timestamp()))::bigint;
  token_header text;
  token_payload text;
  token_signature text;
begin
  if call_record.status <> 'active'
    and (call_record.status <> 'ringing' or call_record.caller_device_id <> p_device_id
      or call_record.created_at <= clock_timestamp() - interval '90 seconds') then
    raise exception 'Call is no longer active.';
  end if;

  select decrypted_secret into livekit_url
  from vault.decrypted_secrets
  where name = 'LIVEKIT_URL'
  order by updated_at desc
  limit 1;

  select decrypted_secret into livekit_api_key
  from vault.decrypted_secrets
  where name = 'LIVEKIT_API_KEY'
  order by updated_at desc
  limit 1;

  select decrypted_secret into livekit_api_secret
  from vault.decrypted_secrets
  where name = 'LIVEKIT_API_SECRET'
  order by updated_at desc
  limit 1;

  if nullif(trim(livekit_url), '') is null
    or nullif(trim(livekit_api_key), '') is null
    or nullif(trim(livekit_api_secret), '') is null then
    raise exception 'LiveKit Vault secrets are not configured.';
  end if;

  token_header := translate(
    encode(convert_to('{"alg":"HS256","typ":"JWT"}', 'UTF8'), 'base64'),
    E'+/=\n',
    '-_'
  );

  token_payload := translate(
    encode(
      convert_to(
        jsonb_build_object(
          'exp', issued_at + 600,
          'iss', trim(livekit_api_key),
          'nbf', issued_at - 5,
          'sub', p_device_id::text,
          'video', jsonb_build_object(
            'room', p_app_id || ':classic:' || p_call_id::text,
            'roomJoin', true,
            'canPublish', true,
            'canPublishSources', case when call_record.media_kind = 'video'
              then jsonb_build_array('microphone', 'camera') else jsonb_build_array('microphone') end,
            'canSubscribe', true
          )
        )::text,
        'UTF8'
      ),
      'base64'
    ),
    E'+/=\n',
    '-_'
  );

  token_signature := translate(
    encode(
      extensions.hmac(
        convert_to(token_header || '.' || token_payload, 'UTF8'),
        convert_to(trim(livekit_api_secret), 'UTF8'),
        'sha256'
      ),
      'base64'
    ),
    E'+/=\n',
    '-_'
  );

  return jsonb_build_object(
    'participant_token', token_header || '.' || token_payload || '.' || token_signature,
    'server_url', trim(livekit_url)
  );
end;
$function$;

revoke execute on all functions in schema phone_private from public, anon, authenticated, service_role;
grant execute on function phone_private.owns_device(text, uuid) to authenticated;

grant execute on function phone_private.register_device(text, text, text, text, text) to authenticated;
create function public.phone_register_calling_profile(p_app_id text, p_first_name text, p_last_name text, p_phone_e164 text, p_email text)
returns jsonb language sql set search_path = '' as $$
  select phone_private.register_device(p_app_id, p_first_name, p_last_name, p_phone_e164, p_email);
$$;
revoke all on function public.phone_register_calling_profile(text, text, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.phone_register_calling_profile(text, text, text, text, text) to authenticated;

grant execute on function phone_private.resolve_device(text, text) to authenticated;
create function public.phone_resolve_speak_device(p_app_id text, p_phone text)
returns uuid language sql set search_path = '' as $$
  select phone_private.resolve_device(p_app_id, p_phone);
$$;
revoke all on function public.phone_resolve_speak_device(text, text) from public, anon, authenticated, service_role;
grant execute on function public.phone_resolve_speak_device(text, text) to authenticated;

grant execute on function phone_private.create_call(text, uuid, text, text) to authenticated;
create function public.phone_create_direct_app_call(p_app_id text, p_caller_device_id uuid, p_recipient_phone_e164 text, p_media_kind text)
returns jsonb language sql set search_path = '' as $$
  select phone_private.create_call(p_app_id, p_caller_device_id, p_recipient_phone_e164, p_media_kind);
$$;
revoke all on function public.phone_create_direct_app_call(text, uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.phone_create_direct_app_call(text, uuid, text, text) to authenticated;

grant execute on function phone_private.remote_profile(text, uuid, uuid) to authenticated;
create function public.phone_get_direct_call_remote_profile(p_app_id text, p_call_id uuid, p_device_id uuid)
returns jsonb language sql set search_path = '' as $$
  select phone_private.remote_profile(p_app_id, p_call_id, p_device_id);
$$;
revoke all on function public.phone_get_direct_call_remote_profile(text, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.phone_get_direct_call_remote_profile(text, uuid, uuid) to authenticated;

grant execute on function phone_private.answer_call(text, uuid, uuid) to authenticated;
create function public.phone_answer_direct_app_call(p_app_id text, p_call_id uuid, p_recipient_device_id uuid)
returns text language sql set search_path = '' as $$
  select phone_private.answer_call(p_app_id, p_call_id, p_recipient_device_id);
$$;
revoke all on function public.phone_answer_direct_app_call(text, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.phone_answer_direct_app_call(text, uuid, uuid) to authenticated;

grant execute on function phone_private.finish_call(text, uuid, uuid, text) to authenticated;
create function public.phone_finish_direct_app_call(p_app_id text, p_call_id uuid, p_device_id uuid, p_final_status text)
returns text language sql set search_path = '' as $$
  select phone_private.finish_call(p_app_id, p_call_id, p_device_id, p_final_status);
$$;
revoke all on function public.phone_finish_direct_app_call(text, uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.phone_finish_direct_app_call(text, uuid, uuid, text) to authenticated;

grant execute on function phone_private.issue_token(text, uuid, uuid) to authenticated;
create function public.phone_issue_livekit_call_token(p_app_id text, p_call_id uuid, p_device_id uuid)
returns jsonb language sql set search_path = '' as $$
  select phone_private.issue_token(p_app_id, p_call_id, p_device_id);
$$;
revoke all on function public.phone_issue_livekit_call_token(text, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.phone_issue_livekit_call_token(text, uuid, uuid) to authenticated;

grant execute on function phone_private.list_messages(text, uuid, uuid) to authenticated;
create function public.phone_list_direct_call_messages(p_app_id text, p_call_id uuid, p_device_id uuid)
returns table(id uuid, sender_device_id uuid, body text, created_at timestamptz) language sql set search_path = '' as $$
  select * from phone_private.list_messages(p_app_id, p_call_id, p_device_id);
$$;
revoke all on function public.phone_list_direct_call_messages(text, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.phone_list_direct_call_messages(text, uuid, uuid) to authenticated;

grant execute on function phone_private.send_message(text, uuid, uuid, text) to authenticated;
create function public.phone_send_direct_call_message(p_app_id text, p_call_id uuid, p_sender_device_id uuid, p_body text)
returns void language sql set search_path = '' as $$
  select phone_private.send_message(p_app_id, p_call_id, p_sender_device_id, p_body);
$$;
revoke all on function public.phone_send_direct_call_message(text, uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.phone_send_direct_call_message(text, uuid, uuid, text) to authenticated;

create table phone_private.push_devices (
  app_id text not null,
  device_id uuid not null,
  platform text not null check (platform in ('ios', 'android')),
  provider text not null check (provider = 'expo' or (provider = 'fcm' and platform = 'android')),
  token text not null check (length(token) between 20 and 4096),
  updated_at timestamptz not null default clock_timestamp(),
  primary key (app_id, device_id, platform),
  unique (app_id, provider, token),
  foreign key (app_id, device_id) references phone_private.profiles (app_id, device_id) on delete cascade
);

create function phone_private.register_push_device(app text, device uuid, platform text, provider text, token text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not phone_private.owns_device(app, device) then
    raise exception 'Device access denied.' using errcode = '42501';
  end if;
  insert into phone_private.push_devices (app_id, device_id, platform, provider, token)
    values (app, device, platform, provider, token)
    on conflict on constraint push_devices_pkey do update
      set provider = excluded.provider, token = excluded.token, updated_at = clock_timestamp();
end;
$$;
revoke all on function phone_private.register_push_device(text, uuid, text, text, text) from public, anon, authenticated, service_role;
grant execute on function phone_private.register_push_device(text, uuid, text, text, text) to authenticated;

create function public.phone_register_push_device(p_app_id text, p_device_id uuid, p_platform text, p_provider text, p_token text)
returns void language sql set search_path = '' as $$
  select phone_private.register_push_device(p_app_id, p_device_id, p_platform, p_provider, p_token);
$$;
revoke all on function public.phone_register_push_device(text, uuid, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.phone_register_push_device(text, uuid, text, text, text) to authenticated;


-- Installation accounts must not initialize a legacy Interpreter account.
create or replace function public.handle_new_interpreter_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.raw_app_meta_data ->> 'phone_install_app' = 'helux' then
    return new;
  end if;
  insert into public.profiles (id, full_name) values (new.id, new.raw_user_meta_data ->> 'full_name');
  insert into public.subscription_entitlements (user_id) values (new.id);
  insert into public.notification_preferences (user_id) values (new.id);
  return new;
end;
$$;

create or replace function public.sync_interpreter_directory_user()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.raw_app_meta_data ->> 'phone_install_app' = 'helux' then
    return new;
  end if;
  insert into public.interpreter_user_directory (user_id, email_hash, updated_at)
  values (
    new.id,
    case when new.email is null then null else encode(digest(lower(trim(new.email)), 'sha256'), 'hex') end,
    now()
  )
  on conflict (user_id) do update set email_hash = excluded.email_hash, updated_at = now();
  return new;
end;
$$;

-- Legacy anon clients retain their existing policies. An installation token
-- cannot use authenticated access to the Interpreter account and call tables.
create policy helux_installations_excluded on public.profiles as restrictive for all to authenticated
  using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'phone_install_app', '') <> 'helux')
  with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'phone_install_app', '') <> 'helux');
create policy helux_installations_excluded on public.basic_calls as restrictive for all to authenticated
  using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'phone_install_app', '') <> 'helux')
  with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'phone_install_app', '') <> 'helux');
create policy helux_installations_excluded on public.app_calls as restrictive for select to authenticated
  using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'phone_install_app', '') <> 'helux');
