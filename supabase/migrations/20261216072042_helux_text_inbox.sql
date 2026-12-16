create table phone_private.direct_texts (
  app_id text not null,
  id uuid not null,
  sender_device_id uuid not null,
  recipient_device_id uuid not null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default clock_timestamp(),
  primary key (app_id, id),
  check (sender_device_id <> recipient_device_id),
  foreign key (app_id, sender_device_id) references phone_private.profiles (app_id, device_id),
  foreign key (app_id, recipient_device_id) references phone_private.profiles (app_id, device_id)
);

alter table phone_private.direct_texts enable row level security;
revoke all on table phone_private.direct_texts from public, anon, authenticated, service_role;

create index direct_texts_sender on phone_private.direct_texts (app_id, sender_device_id, created_at desc, id desc);
create index direct_texts_recipient on phone_private.direct_texts (app_id, recipient_device_id, created_at desc, id desc);

create function phone_private.list_text_inbox(app text, device uuid)
returns table (peer_id uuid, peer_name text, peer_phone text, body text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with latest as (
    select distinct on (peer) peer, text.body, text.created_at
    from phone_private.direct_texts text
    cross join lateral (
      select case when text.sender_device_id = device then text.recipient_device_id else text.sender_device_id end as peer
    ) entry
    where text.app_id = app
      and device in (text.sender_device_id, text.recipient_device_id)
      and phone_private.owns_device(app, device)
    order by peer, text.created_at desc, text.id desc
  )
  select latest.peer, profile.display_name, profile.phone_e164, latest.body, latest.created_at
  from latest
  join phone_private.profiles profile on profile.app_id = app and profile.device_id = latest.peer
  order by latest.created_at desc, latest.peer;
$$;

create function phone_private.list_text_thread(app text, device uuid, peer uuid, before_id uuid)
returns table (id uuid, sender_device_id uuid, body text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select text.id, text.sender_device_id, text.body, text.created_at
  from phone_private.direct_texts text
  where text.app_id = app and phone_private.owns_device(app, device)
    and ((text.sender_device_id = device and text.recipient_device_id = peer)
      or (text.sender_device_id = peer and text.recipient_device_id = device))
    and (before_id is null or (text.created_at, text.id) < (
      select prior.created_at, prior.id from phone_private.direct_texts prior
      where prior.app_id = app and prior.id = before_id
        and ((prior.sender_device_id = device and prior.recipient_device_id = peer)
          or (prior.sender_device_id = peer and prior.recipient_device_id = device))
    ))
  order by text.created_at desc, text.id desc
  limit 51;
$$;

create function phone_private.send_text(app text, device uuid, peer uuid, message_id uuid, message text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  sent_id uuid;
begin
  if not phone_private.owns_device(app, device) or peer is null or peer = device
     or not exists (
       select 1 from phone_private.profiles profile
       join phone_private.test_enrollments enrollment
         on enrollment.app_id = profile.app_id and enrollment.phone_e164 = profile.phone_e164
       where profile.app_id = app and profile.device_id = peer
         and enrollment.enabled and enrollment.claimed_by = profile.user_id
     ) then
    raise exception 'This conversation is unavailable.' using errcode = '42501';
  end if;
  if message_id is null or message is null or char_length(btrim(message)) not between 1 and 2000 then
    raise exception 'Enter a message of 1 to 2,000 characters.' using errcode = '22023';
  end if;
  insert into phone_private.direct_texts (app_id, id, sender_device_id, recipient_device_id, body)
  values (app, message_id, device, peer, btrim(message))
  on conflict (app_id, id) do nothing
  returning id into sent_id;
  if sent_id is null then
    select text.id into sent_id from phone_private.direct_texts text
    where text.app_id = app and text.id = message_id and text.sender_device_id = device
      and text.recipient_device_id = peer and text.body = btrim(message);
    if sent_id is null then
      raise exception 'Message could not be saved. Please try again.' using errcode = '23505';
    end if;
  end if;
  return sent_id;
end;
$$;

revoke all on function phone_private.list_text_inbox(text, uuid) from public, anon, authenticated, service_role;
revoke all on function phone_private.list_text_thread(text, uuid, uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function phone_private.send_text(text, uuid, uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function phone_private.list_text_inbox(text, uuid) to authenticated;
grant execute on function phone_private.list_text_thread(text, uuid, uuid, uuid) to authenticated;
grant execute on function phone_private.send_text(text, uuid, uuid, uuid, text) to authenticated;

create function public.phone_list_text_inbox(p_app_id text, p_device_id uuid)
returns table (peer_id uuid, peer_name text, peer_phone text, body text, created_at timestamptz)
language sql stable set search_path = '' as $$
  select * from phone_private.list_text_inbox(p_app_id, p_device_id);
$$;

create function public.phone_list_text_thread(p_app_id text, p_device_id uuid, p_peer_id uuid, p_before_id uuid default null)
returns table (id uuid, sender_device_id uuid, body text, created_at timestamptz)
language sql stable set search_path = '' as $$
  select * from phone_private.list_text_thread(p_app_id, p_device_id, p_peer_id, p_before_id);
$$;

create function public.phone_send_text(p_app_id text, p_device_id uuid, p_peer_id uuid, p_message_id uuid, p_body text)
returns uuid language sql set search_path = '' as $$
  select phone_private.send_text(p_app_id, p_device_id, p_peer_id, p_message_id, p_body);
$$;

revoke all on function public.phone_list_text_inbox(text, uuid) from public, anon, authenticated, service_role;
revoke all on function public.phone_list_text_thread(text, uuid, uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.phone_send_text(text, uuid, uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.phone_list_text_inbox(text, uuid) to authenticated;
grant execute on function public.phone_list_text_thread(text, uuid, uuid, uuid) to authenticated;
grant execute on function public.phone_send_text(text, uuid, uuid, uuid, text) to authenticated;
