-- What Helix has read out of each credit report, tax return and bank statement. Server only: no client, realtor or browser can read it.
create table if not exists public.helux_paper_reads (
  document_id uuid primary key, lead_id uuid not null references public.prephub_leads(id) on delete cascade, kind text not null check (kind in ('credit','tax','bank')),
  facts jsonb, problem text, tries int not null default 0, taken_at timestamptz, read_at timestamptz, created_at timestamptz not null default now());
create index if not exists helux_paper_reads_lead on public.helux_paper_reads(lead_id);
alter table public.helux_paper_reads enable row level security;
revoke all on public.helux_paper_reads from public, anon, authenticated;
grant select, insert, update, delete on public.helux_paper_reads to service_role;

create or replace function private.helux_papers_wanted() returns table(document_id uuid, lead_id uuid, kind text, bucket text, path text, mime text, added timestamptz)
language sql stable security definer set search_path to '' as $$
  select q.* from (
    select d.id, d.lead_id, case d.category when 'tax' then 'tax' else 'bank' end, 'prephub-documents', d.storage_path, d.mime_type, coalesce(d.saved_at, d.created_at)
      from public.prephub_documents d where d.state = 'saved' and d.category in ('tax','bank') and d.size_bytes < 30000000
    union all
    select r.id, r.lead_id, 'credit', 'prephub-credit-reports', r.storage_path, case when r.storage_path ~* '\.pdf$' then 'application/pdf' when r.storage_path ~* '\.png$' then 'image/png' else 'image/jpeg' end, r.created_at
      from public.prephub_credit_reports r) q(document_id, lead_id, kind, bucket, path, mime, added)
  join public.prephub_leads l on l.id = q.lead_id where helux_read.lead_is_real(l.id) $$;
revoke all on function private.helux_papers_wanted() from public, anon, authenticated;

-- Hands out up to ten unread papers. Three tries each, 150 a day, and a removed file's facts are removed too.
create or replace function public.helux_papers_take() returns table(document_id uuid, kind text, bucket text, path text, mime text)
language plpgsql security definer set search_path to '' as $$
#variable_conflict use_column
begin
  delete from public.helux_paper_reads r where not exists (select 1 from public.prephub_documents d where d.id = r.document_id and d.state = 'saved') and not exists (select 1 from public.prephub_credit_reports c where c.id = r.document_id);
  if (select count(*) from public.helux_paper_reads where taken_at > now() - interval '1 day') >= 150 then return; end if;
  return query with pick as (
    select w.* from private.helux_papers_wanted() w left join public.helux_paper_reads r on r.document_id = w.document_id
    where r.document_id is null or (r.facts is null and r.tries < 3 and r.taken_at < now() - interval '4 minutes') order by w.added desc limit 10),
  mine as (insert into public.helux_paper_reads as r (document_id, lead_id, kind, tries, taken_at) select p.document_id, p.lead_id, p.kind, 1, now() from pick p
    on conflict (document_id) do update set tries = r.tries + 1, taken_at = now() where r.facts is null and r.taken_at < now() - interval '4 minutes' returning r.document_id)
  select p.document_id, p.kind, p.bucket, p.path, p.mime from pick p join mine m on m.document_id = p.document_id;
end $$;
revoke all on function public.helux_papers_take() from public, anon, authenticated;
grant execute on function public.helux_papers_take() to service_role;

-- Calls the reader only when something is waiting.
create or replace function public.helux_papers_kick() returns boolean language plpgsql security definer set search_path to '' as $$
declare s text := (extract(epoch from clock_timestamp()) * 1000)::bigint::text;
begin
  if not exists (select 1 from private.helux_papers_wanted() w left join public.helux_paper_reads r on r.document_id = w.document_id where r.document_id is null or (r.facts is null and r.tries < 3 and r.taken_at < now() - interval '4 minutes')) then return false; end if;
  perform net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/helux-papers', body := '{}'::jsonb, timeout_milliseconds := 10000,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-helux-signature', s || '.' || encode(extensions.hmac('helux-papers:' || s, public.prephub_contacts_broker_key(), 'sha256'), 'hex')));
  return true;
end $$;
revoke all on function public.helux_papers_kick() from public, anon, authenticated;
grant execute on function public.helux_papers_kick() to service_role;
select cron.schedule('helux-papers', '*/5 * * * *', 'select public.helux_papers_kick()');
