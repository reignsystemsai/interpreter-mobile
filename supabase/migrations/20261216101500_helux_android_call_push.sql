create function phone_private.notify_helux_android_call()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  push_token text;
  caller_name text;
  deadline timestamptz := new.created_at + interval '85 seconds';
  push_type text;
begin
  if new.app_id <> 'helux' or deadline <= clock_timestamp() then
    return new;
  end if;
  if tg_op = 'INSERT' and new.status = 'ringing' then
    push_type := 'phone.incoming';
  elsif tg_op = 'UPDATE' and old.status = 'ringing' and new.status <> 'ringing' then
    push_type := 'phone.cancel';
  else
    return new;
  end if;

  select devices.token into push_token
    from phone_private.push_devices devices
   where devices.app_id = new.app_id and devices.device_id = new.recipient_device_id
     and devices.platform = 'android' and devices.provider = 'expo'
     and devices.token ~ '^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$';
  if push_token is null then
    return new;
  end if;

  if push_type = 'phone.incoming' then
    select left(profile.display_name, 80) into caller_name
      from phone_private.profiles profile
     where profile.app_id = new.app_id and profile.device_id = new.caller_device_id;
  end if;

  -- Data-only delivery lets Android's native service render a CallStyle alert.
  -- pg_net sends only after the call transaction commits.
  perform net.http_post(
    url := 'https://exp.host/--/api/v2/push/send',
    headers := '{"Content-Type":"application/json","Accept":"application/json"}'::jsonb,
    timeout_milliseconds := 4500,
    body := jsonb_build_object(
      'to', push_token, 'priority', 'high',
      'expiration', floor(extract(epoch from deadline))::bigint,
      'data', jsonb_build_object(
        'type', push_type, 'appId', new.app_id, 'callId', new.id,
        'kind', 'classic', 'callerLabel', coalesce(caller_name, ''),
        'expiresAt', floor(extract(epoch from deadline) * 1000)::bigint
      )
    )
  );
  return new;
exception when others then
  raise warning 'Helux call push could not be queued (%)', sqlstate;
  return new;
end;
$$;

revoke all on function phone_private.notify_helux_android_call() from public, anon, authenticated, service_role;

create trigger helux_android_call_push
after insert or update of status on public.phone_app_calls
for each row when (new.app_id = 'helux')
execute function phone_private.notify_helux_android_call();
