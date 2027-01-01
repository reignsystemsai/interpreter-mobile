-- Switches for Helux that can be flipped without an app update. Server only.
-- Turn the Face ID lock off: update public.helux_settings set value = 'off' where key = 'face_id_lock';
create table if not exists public.helux_settings (key text primary key, value text not null, changed_at timestamptz not null default now());
alter table public.helux_settings enable row level security;
revoke all on public.helux_settings from public, anon, authenticated;
grant select on public.helux_settings to service_role;
insert into public.helux_settings (key, value) values ('face_id_lock', 'on') on conflict (key) do nothing;
