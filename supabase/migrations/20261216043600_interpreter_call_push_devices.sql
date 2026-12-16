create table public.interpreter_call_push_devices (
  device_id uuid primary key references public.speak_profiles(device_id) on delete cascade,
  expo_token text not null
);

alter table public.interpreter_call_push_devices enable row level security;
revoke all on public.interpreter_call_push_devices from public, anon, authenticated;
grant select, insert, update, delete on public.interpreter_call_push_devices to service_role;

-- The Render service role cannot read app_calls directly. Expose only a
-- caller-scoped lookup for ringing and cancelled Classic Call notifications.
create function public.get_interpreter_classic_call_push(p_call_id uuid, p_device_id uuid, p_cancel boolean)
returns table (recipient_device_id uuid, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select c.recipient_device_id, c.created_at
  from public.app_calls c
  where c.id = p_call_id
    and c.caller_device_id = p_device_id
    and c.status = case when p_cancel then 'ended' else 'ringing' end
    and c.created_at > now() - interval '45 seconds';
$$;

revoke all on function public.get_interpreter_classic_call_push(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.get_interpreter_classic_call_push(uuid, uuid, boolean) to service_role;
