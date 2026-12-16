create table public.call_transcripts (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null references public.app_calls(id),
  speaker_device_id uuid not null,
  speaker_role text not null check (speaker_role in ('caller', 'recipient')),
  spoken_language text not null,
  original_text text,
  translated_text text,
  translated_language text not null,
  started_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (original_text is not null or translated_text is not null)
);

create index call_transcripts_call_started_idx
  on public.call_transcripts (call_id, started_at);

create table public.call_recordings (
  call_id uuid primary key references public.app_calls(id),
  storage_path text not null unique,
  duration_s numeric(10, 3) not null check (duration_s > 0),
  created_at timestamptz not null default now(),
  check (
    storage_path in (
      'call-recordings/' || call_id::text || '.ogg',
      'call-recordings/' || call_id::text || '.mp4'
    )
  )
);

alter table public.call_transcripts enable row level security;
alter table public.call_recordings enable row level security;
revoke all on public.call_transcripts, public.call_recordings from public, anon, authenticated;
grant select, insert, update, delete on public.call_transcripts, public.call_recordings to service_role;

insert into storage.buckets (id, name, public)
values ('call-recordings', 'call-recordings', false)
on conflict (id) do update set public = false;

create policy "Interpreter recordings require a server credential"
  on storage.objects as restrictive for all to anon, authenticated
  using (bucket_id <> 'call-recordings')
  with check (bucket_id <> 'call-recordings');
