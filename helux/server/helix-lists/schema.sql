-- Helix's lists: calls and texts Doug approved together, sent by the server at the time he set.
create table public.helix_lists (
  id uuid primary key, owner_id uuid not null references auth.users(id), label text not null check (char_length(label) between 1 and 80),
  run_at timestamptz not null, tz text not null default 'America/New_York',
  status text not null default 'scheduled' check (status in ('scheduled','running','done','cancelled')),
  created_at timestamptz not null default now(), finished_at timestamptz, seen_at timestamptz);
create table public.helix_list_items (
  id uuid primary key default gen_random_uuid(), list_id uuid not null references public.helix_lists(id) on delete cascade,
  pos int not null, kind text not null check (kind in ('call','text')), name text not null, phone text not null check (phone ~ '^\+[1-9]\d{7,14}$'),
  message text not null check (char_length(message) between 1 and 1800),
  status text not null default 'waiting' check (status in ('waiting','claimed','calling','done','no_answer','failed','unsure','removed')),
  action_id uuid, started_at timestamptz, finished_at timestamptz, result text, unique (list_id, pos));
create index helix_lists_open on public.helix_lists (run_at) where status in ('scheduled','running');
-- Only the server can read or write these; the phone goes through the helix-lists function.
alter table public.helix_lists enable row level security;
alter table public.helix_list_items enable row level security;
revoke all on public.helix_lists, public.helix_list_items from anon, authenticated;

-- Saves an approved list. A changed list replaces the old one in the same step, so both can never go out.
create function public.helix_list_create(p_owner uuid, p jsonb) returns uuid language plpgsql security definer set search_path to '' as $$
declare v_id uuid := (p->>'id')::uuid; v_old uuid := nullif(p->>'replaces','')::uuid; v_at timestamptz := coalesce(nullif(p->>'run_at','')::timestamptz, now());
begin
  if exists (select 1 from public.helix_lists where id = v_id and owner_id = p_owner) then return v_id; end if;
  if jsonb_array_length(p->'items') not between 1 and 25 then raise exception 'A list holds 1 to 25 calls and texts.'; end if;
  if v_at < now() - interval '5 minutes' then raise exception 'That time has already passed.'; end if;
  if v_at > now() + interval '60 days' then raise exception 'That is more than 60 days away.'; end if;
  if v_old is not null then
    update public.helix_lists set status = 'cancelled', finished_at = now() where id = v_old and owner_id = p_owner and status = 'scheduled';
    if not found then raise exception 'The first list already went out or was cancelled, so nothing was changed.'; end if;
    update public.helix_list_items set status = 'removed' where list_id = v_old and status = 'waiting';
  end if;
  insert into public.helix_lists (id, owner_id, label, run_at, tz) values (v_id, p_owner, p->>'label', v_at, p->>'tz');
  insert into public.helix_list_items (list_id, pos, kind, name, phone, message)
    select v_id, n, i->>'kind', i->>'name', i->>'phone', i->>'message' from jsonb_array_elements(p->'items') with ordinality t(i, n);
  return v_id;
end $$;

-- Hands out one thing to send. Each is handed out once, ever; and never a second call while one is under way.
create function public.helix_list_claim(p_list uuid, p_kind text) returns setof public.helix_list_items language plpgsql security definer set search_path to '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('helix-list-claim', 0));
  if p_kind = 'call' and exists (select 1 from public.helix_list_items where kind = 'call' and status in ('claimed','calling')) then return; end if;
  return query update public.helix_list_items set status = 'claimed', started_at = now() where id = (
    select i.id from public.helix_list_items i join public.helix_lists l on l.id = i.list_id
    where i.list_id = p_list and l.status = 'running' and i.kind = p_kind and i.status = 'waiting' order by i.pos limit 1) returning *;
end $$;

-- The clock proves itself with a key nobody has to see.
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'helix_lists_key');
create function public.helix_lists_key_ok(k text) returns boolean language sql stable security definer set search_path to '' as
$$ select char_length(k) = 64 and exists (select 1 from vault.decrypted_secrets where name = 'helix_lists_key' and decrypted_secret = k) $$;

revoke all on function public.helix_list_create(uuid, jsonb), public.helix_list_claim(uuid, text), public.helix_lists_key_ok(text) from public, anon, authenticated;
grant execute on function public.helix_list_create(uuid, jsonb), public.helix_list_claim(uuid, text), public.helix_lists_key_ok(text) to service_role;

-- So Helix can answer "what goes out at 8?" and "how did my morning list go?".
create view helux_read.scheduled_lists as
  select l.id as list_id, l.label, l.status as list_status, l.run_at at time zone 'America/New_York' as goes_out_et,
    i.id as item_id, i.pos, i.kind, i.name, i.phone, i.message, i.status, i.result,
    i.started_at at time zone 'America/New_York' as started_et, i.finished_at at time zone 'America/New_York' as finished_et
  from public.helix_lists l join public.helix_list_items i on i.list_id = l.id;
grant select on helux_read.scheduled_lists to helux_reader;

-- Every minute, and only when something is due.
select cron.schedule('helix-lists', '* * * * *', $cron$
  select net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/helix-lists',
    headers := jsonb_build_object('Content-Type','application/json','x-helix-lists-key',(select decrypted_secret from vault.decrypted_secrets where name = 'helix_lists_key')),
    body := '{"action":"tick"}'::jsonb, timeout_milliseconds := 10000)
  where exists (select 1 from public.helix_lists where status = 'running' or (status = 'scheduled' and run_at <= now()))
$cron$);
