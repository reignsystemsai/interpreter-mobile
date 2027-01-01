-- The 4-digit code for Lifestyle 6. Only its scrambled form is kept. Five wrong tries closes it for 15 minutes.
-- Set or change it (never write the code in a file): select public.helux_life_code_set('0000');
-- Switch it off: update public.helux_settings set value = 'off' where key = 'life_code_lock';
create or replace function public.helux_life_code_set(p_code text) returns void language plpgsql security definer set search_path to '' as $$
begin
  if p_code !~ '^\d{4}$' then raise exception 'Four digits'; end if;
  insert into public.helux_settings (key, value, changed_at) values ('life_code', extensions.crypt(p_code, extensions.gen_salt('bf', 10)), now()), ('life_code_lock', 'on', now()), ('life_code_tries', '0', now())
    on conflict (key) do update set value = excluded.value, changed_at = now();
end $$;
create or replace function public.helux_life_code_check(p_code text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare tries int; at timestamptz; good boolean;
begin
  select value::int, changed_at into tries, at from public.helux_settings where key = 'life_code_tries' for update;
  if not found then return jsonb_build_object('ok', false, 'left', 0); end if;
  if tries >= 5 then
    if at > now() - interval '15 minutes' then return jsonb_build_object('ok', false, 'wait', ceil(extract(epoch from at + interval '15 minutes' - now()) / 60)); end if;
    tries := 0;
  end if;
  select coalesce(p_code ~ '^\d{4}$' and value = extensions.crypt(p_code, value), false) into good from public.helux_settings where key = 'life_code';
  good := coalesce(good, false);
  update public.helux_settings set value = case when good then '0' else (tries + 1)::text end, changed_at = now() where key = 'life_code_tries';
  return case when good then jsonb_build_object('ok', true) when tries + 1 >= 5 then jsonb_build_object('ok', false, 'wait', 15) else jsonb_build_object('ok', false, 'left', 4 - tries) end;
end $$;
revoke all on function public.helux_life_code_set(text) from public, anon, authenticated;
revoke all on function public.helux_life_code_check(text) from public, anon, authenticated;
grant execute on function public.helux_life_code_check(text) to service_role;
