-- A registration can replace its current phone profile. Keep the original device
-- identifiers in historical calls and messages independently of active profiles.
alter table public.app_calls
  drop constraint app_calls_caller_device_id_fkey,
  drop constraint app_calls_recipient_device_id_fkey;

alter table public.app_call_messages
  drop constraint app_call_messages_sender_device_id_fkey,
  drop constraint app_call_messages_call_id_fkey,
  add constraint app_call_messages_call_id_fkey
    foreign key (call_id) references public.app_calls (id) on delete no action;
