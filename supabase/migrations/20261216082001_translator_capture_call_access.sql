create function public.start_translator_capture_call(
  p_call_id uuid,
  p_caller_device_id uuid,
  p_recipient_device_id uuid,
  p_caller_language text,
  p_recipient_language text,
  p_caller_voice text,
  p_recipient_voice text,
  p_created_at timestamptz
) returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.app_calls (
    id, app_id, caller_device_id, recipient_device_id, translation_enabled,
    caller_language_code, recipient_language_code, caller_voice, recipient_voice,
    status, created_at, answered_at
  ) values (
    p_call_id, 'interpreter', p_caller_device_id, p_recipient_device_id, true,
    p_caller_language, p_recipient_language, p_caller_voice, p_recipient_voice,
    'active', p_created_at, pg_catalog.now()
  ) on conflict (id) do nothing;
$$;

create function public.finish_translator_capture_call(
  p_call_id uuid,
  p_caller_device_id uuid,
  p_recipient_device_id uuid,
  p_status text,
  p_ended_at timestamptz
) returns void
language sql
security definer
set search_path = ''
as $$
  update public.app_calls
  set status = p_status, ended_at = p_ended_at
  where id = p_call_id
    and caller_device_id = p_caller_device_id
    and recipient_device_id = p_recipient_device_id
    and app_id = 'interpreter'
    and translation_enabled
    and status = 'active'
    and p_status in ('declined', 'ended');
$$;

revoke all on function public.start_translator_capture_call(uuid, uuid, uuid, text, text, text, text, timestamptz)
  from public, anon, authenticated;
revoke all on function public.finish_translator_capture_call(uuid, uuid, uuid, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.start_translator_capture_call(uuid, uuid, uuid, text, text, text, text, timestamptz)
  to service_role;
grant execute on function public.finish_translator_capture_call(uuid, uuid, uuid, text, timestamptz)
  to service_role;
