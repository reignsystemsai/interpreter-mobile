alter table public.call_recordings drop constraint call_recordings_check;
alter table public.call_recordings add constraint call_recordings_path_check check (
  storage_path in (
    'call-recordings/' || call_id::text || '.wav',
    'call-recordings/' || call_id::text || '.ogg',
    'call-recordings/' || call_id::text || '.mp4'
  )
);

create index call_recordings_created_at_idx on public.call_recordings (created_at);

create function public.expired_translator_recordings(p_before timestamptz)
returns table (object_name text)
language sql stable security definer
set search_path = ''
as $$
  select old.object_name
  from (
    select o.name as object_name
    from storage.objects o
    where o.bucket_id = 'call-recordings'
      and o.created_at < least(p_before, statement_timestamp() - interval '7 days')
    union
    select split_part(r.storage_path, '/', 2)
    from public.call_recordings r
    where r.created_at < least(p_before, statement_timestamp() - interval '7 days')
  ) old
  where old.object_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(wav|ogg|mp4)$'
  order by old.object_name
  limit 1000;
$$;

revoke all on function public.expired_translator_recordings(timestamptz) from public, anon, authenticated;
grant execute on function public.expired_translator_recordings(timestamptz) to service_role;

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- If Render is asleep when recordings expire, wake the existing service through
-- its public health route. The worker uses its own server credential for deletion.
select cron.schedule(
  'interpreter-recording-retention-wake',
  '*/10 * * * *',
  $job$
    select net.http_get(
      url := 'https://interpreter-api-fycw.onrender.com/health',
      timeout_milliseconds := 60000
    )
    where exists (select 1 from public.expired_translator_recordings(now()));
  $job$
);
