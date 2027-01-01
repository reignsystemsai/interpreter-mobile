-- One client's whole file in one read: who they are, where they stand, what's left, and every recent touch. Changes nothing.
create or replace function public.helux_client_file(p_name text default '', p_phone text default '') returns jsonb
language plpgsql stable security definer set search_path to '' set statement_timeout to '9s' as $$
declare v_ids uuid[]; v uuid; n text := btrim(regexp_replace(lower(coalesce(p_name,'')), '[^a-z'' -]+', ' ', 'g')); d text := right(regexp_replace(coalesce(p_phone,''), '\D', '', 'g'), 10); out jsonb; trk jsonb;
  w text[];
begin
  w := array_remove(regexp_split_to_array(n, '\s+'), '');
  if length(d) = 10 then
    select array_agg(l.id order by l.created_at desc) into v_ids from public.prephub_leads l where right(regexp_replace(coalesce(l.phone,''), '\D', '', 'g'), 10) = d and helux_read.lead_is_real(l.id);
  end if;
  if v_ids is null and cardinality(w) > 0 then
    select array_agg(id order by created_at desc) into v_ids from (select l.id, l.created_at from public.prephub_leads l where helux_read.lead_is_real(l.id)
      and (select bool_and(lower(concat_ws(' ', l.first_name, l.last_name)) like '%'||x||'%') from unnest(w) x) order by l.created_at desc limit 6) q;
    -- His words come through a microphone: "Casey" for Cassi, "Crafford" for Crawford.
    if v_ids is null then
      select array_agg(id order by created_at desc) into v_ids from (select l.id, l.created_at from public.prephub_leads l where helux_read.lead_is_real(l.id)
        and (select count(*) from unnest(w) x where lower(l.first_name) like left(x,3)||'%' or lower(l.last_name) like left(x,4)||'%') >= least(cardinality(w), 2) order by l.created_at desc limit 6) q;
    end if;
  end if;
  if v_ids is null then return jsonb_build_object('found', 0); end if;
  if (select count(distinct lower(concat_ws(' ', first_name, last_name))) from public.prephub_leads where id = any(v_ids)) > 1 then
    return jsonb_build_object('found', cardinality(v_ids), 'which_one', (select jsonb_agg(jsonb_build_object('name', btrim(concat_ws(' ', l.first_name, l.last_name)), 'city', initcap(l.city), 'phone', l.phone, 'came_in', (l.created_at at time zone 'America/New_York')::date) order by l.created_at desc) from public.prephub_leads l where l.id = any(v_ids)));
  end if;
  v := v_ids[1];
  select row_data into trk from private.program_lanes(v, false) limit 1;
  select jsonb_strip_nulls(jsonb_build_object(
    'found', 1, 'lead_id', v,
    'person', (select to_jsonb(x) - 'id' - 'is_real' from helux_read.leads x where x.id = v),
    'where_they_stand', jsonb_build_object(
      'step', (select case when o.preapproval_received then 'Lender approved' when o.application_submitted_at is not null or a.submitted_at is not null then 'Loan application submitted, with the lender'
          when o.app_started or a.lead_id is not null then 'Loan application started, not finished' when l.nurture_track = 'dpa' then 'DPA ready, has not started the loan application' else 'In PREPHUB, still preparing ('||coalesce(l.current_readiness_score,0)||'% ready)' end
        from public.prephub_leads l left join public.lead_operations o on o.lead_id = l.id left join public.prephub_applications a on a.lead_id = l.id where l.id = v limit 1),
      'archived', (select o.archived_at is not null from public.lead_operations o where o.lead_id = v),
      'stuck_on', (select a.stall from public.prephub_audit_leads a where a.lead_id = v), 'system_next_action', (select a.next_action from public.prephub_audit_leads a where a.lead_id = v),
      'needs_doug', (select a.needs_doug from public.prephub_audit_leads a where a.lead_id = v),
      'last_in_prephub_et', (select max(m.occurred_at) at time zone 'America/New_York' from public.manager_prephub_activity m where m.lead_id = v)),
    'still_to_do', (select jsonb_agg(t.title||': '||t.description order by t.position) from public.preparation_tasks t where t.lead_id = v and not t.completed),
    'finished', (select jsonb_agg(t.title order by t.position) from public.preparation_tasks t where t.lead_id = v and t.completed),
    'holding_them_back', trk -> 'blocks', 'cash_needed', trk -> 'need', 'cash_short', trk -> 'gap', 'savings_range', trk -> 'saved', 'price_their_income_supports', trk -> 'fits_price',
    'programs', (select jsonb_agg(jsonb_build_object('name', p ->> 'name', 'amount', p -> 'amount', 'funds', p ->> 'funding', 'not_open_yet', p -> 'later', 'opens', p -> 'opens_on')) from jsonb_array_elements(coalesce(trk -> 'programs', '[]'::jsonb)) p),
    'programs_if_640_credit', (select c.at_640 from public.dpa_client_programs c where c.lead_id = v),
    'agreed_to', (select jsonb_object_agg(q.channel, q.agreed) from (select distinct on (p.channel) p.channel, p.agreed from public.dpa_permissions p where p.lead_id = v order by p.channel, p.agreed_at desc) q),
    'do_not_call', (select bool_or(h.do_not_call) from public.helux_cases h where h.lead_id = v),
    'missed_calls', (select jsonb_agg(jsonb_build_object('called_et', m.called_et, 'called_back_et', m.called_back_et, 'texted_back_et', m.texted_back_et) order by m.called_et desc) from helux_read.missed_calls m where m.lead_id = v),
    'bookings', (select jsonb_agg(jsonb_build_object('when_et', q.starts_at at time zone 'America/New_York', 'how', q.meeting_type, 'status', q.status)) from (select b.* from public.ws_bookings b join public.ws_leads wl on wl.id = b.lead_id where right(regexp_replace(coalesce(wl.phone,''), '\D', '', 'g'), 10) = (select right(regexp_replace(coalesce(phone,''), '\D', '', 'g'), 10) from public.prephub_leads where id = v) order by b.starts_at desc limit 4) q),
    'notes', (select jsonb_agg(jsonb_build_object('at_et', q.at_et, 'note', left(q.body, 500))) from (select * from helux_read.lead_notes where lead_id = v order by at_et desc limit 6) q),
    'daisy_calls', (select jsonb_agg(jsonb_build_object('at_et', q.at_et, 'result', coalesce(q.call_status, q.status), 'summary', left(q.summary, 500))) from (select * from helux_read.daisy_calls where lead_id = v order by at_et desc limit 4) q),
    'recent_touches', (select jsonb_agg(jsonb_build_object('at_et', q.at_et, 'how', q.channel, 'direction', q.direction, 'what', left(coalesce(nullif(q.summary, ''), q.subject), 260), 'status', q.status)) from (select * from helux_read.messages where lead_id = v order by at_et desc limit 14) q),
    'documents', (select jsonb_agg(distinct q.document) from helux_read.documents q where q.lead_id = v),
    'file_checklist', (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('item', i ->> 'label', 'done', i -> 'done', 'note', nullif(i ->> 'note', '')))) from jsonb_array_elements(private.prephub_file(v) -> 'items') i),
    'home_buying', (select to_jsonb(h) - 'id' - 'lead_id' from helux_read.home_buyers h where h.lead_id = v limit 1)
  )) into out;
  return out;
end $$;
revoke all on function public.helux_client_file(text, text) from public, anon, authenticated;
grant execute on function public.helux_client_file(text, text) to service_role;

-- A full call script with pauses and yes/no branches fits in a scheduled list too.
alter table public.helix_list_items drop constraint if exists helix_list_items_message_check;
alter table public.helix_list_items add constraint helix_list_items_message_check check (char_length(message) between 1 and 1800);
