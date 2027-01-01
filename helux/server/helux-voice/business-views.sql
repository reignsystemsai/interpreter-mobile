-- What Helix can read for missed calls, the DPA inbox and the program matrix. SELECT only: nothing here can change a record.

-- Someone called in and the call ended before Daisy got a reason, with what has gone back to them since.
create or replace view helux_read.missed_calls as
 SELECT c.id, c.lead_id, btrim(concat_ws(' ', l.first_name, l.last_name)) AS name, l.phone,
    (c.at AT TIME ZONE 'America/New_York') AS called_et, c.summary AS call_notes,
    (b.called AT TIME ZONE 'America/New_York') AS called_back_et, (b.texted AT TIME ZONE 'America/New_York') AS texted_back_et,
    b.called IS NULL AS still_needs_a_call
   FROM (SELECT x.id, x.lead_id, x.summary, COALESCE(x.occurred_at, x.created_at) AS at FROM public.lead_communications x
          WHERE x.channel = 'call' AND x.direction = 'inbound' AND (x.summary ~* 'why the caller called: not captured' OR x.status IN ('missed','no-answer','no_answer','busy','failed'))) c
   JOIN public.prephub_leads l ON l.id = c.lead_id
   CROSS JOIN LATERAL (SELECT min(COALESCE(o.occurred_at, o.created_at)) FILTER (WHERE o.channel = 'call' AND o.status IN ('answered','completed')) AS called,
          min(COALESCE(o.occurred_at, o.created_at)) FILTER (WHERE o.channel = 'sms' AND o.status IN ('sent','delivered')) AS texted
         FROM public.lead_communications o WHERE o.lead_id = c.lead_id AND o.direction = 'outbound' AND COALESCE(o.occurred_at, o.created_at) > c.at) b
  WHERE helux_read.lead_is_real(l.id);

-- The DPA Help Center email inbox, one row per conversation.
create or replace view helux_read.inbox as
 SELECT m.id, m.from_name, m.from_email, m.subject, (m.last_at AT TIME ZONE 'America/New_York') AS last_message_et,
    (m.messages -> -1 ->> 'mine')::boolean AS we_wrote_last, m.needs_reply AND m.handled_at IS NULL AS waiting_on_us,
    (SELECT "left"(t.v ->> 'body', 1200) FROM jsonb_array_elements(m.messages) WITH ORDINALITY t(v, n) WHERE NOT COALESCE((t.v ->> 'mine')::boolean, false) ORDER BY t.n DESC LIMIT 1) AS their_last_message,
    (SELECT count(*) FROM jsonb_array_elements(m.messages) t(v) WHERE jsonb_array_length(COALESCE(t.v -> 'files', '[]'::jsonb)) > 0) AS messages_with_files
   FROM private.mail_threads m;

-- The program matrix.
create or replace view helux_read.programs as
 SELECT p.slug, p.name, p.agency, p.state, p.area_type, p.county, p.city, p.covered_cities, p.excluded_cities, p.coverage_note,
    p.max_amount, p.min_amount, p.pct_of_loan, p.pct_of_price, p.amount_note, p.assistance_type, p.repayment, p.rate_note,
    p.min_credit, p.max_dti, p.max_price, p.price_note, p.max_assets, p.max_ami_pct, p.no_income_cap, p.income_basis, p.income_note,
    p.first_time_required, p.first_time_note, p.veteran_first_time_exempt, p.job_required, p.occupation_rule, p.buyer_contribution, p.education_required, p.other_rules,
    p.funding_status, p.funding_note, p.opens_on, p.opens_note, p.stack_allowed, p.stack_note, p.lien_position, p.is_bond, p.bond_ok, p.bond_note, p.never_with,
    p.uwm_listed, p.uwm_products, p.uwm_product_note, p.uwm_expires_on, p.how_to_apply, COALESCE(p.contact, p.uwm_contact) AS contact, p.rules_loaded, p.last_checked
   FROM public.dpa_tool_programs p WHERE p.active;

-- Income limit for every program, county and household size, worked out the same way the Scenario Desk does it.
create or replace view helux_read.program_income_limits as
 SELECT p.slug, p.name AS program, c.county, h.n AS household_size, p.no_income_cap,
    COALESCE((p.county_size_limits -> c.county ->> CASE WHEN h.n <= 2 THEN 0 ELSE 1 END)::numeric, (p.county_income_limits ->> c.county)::numeric, (p.custom_income_limits ->> h.n::text)::numeric,
      (SELECT a.income_limit FROM public.dpa_tool_ami a WHERE a.state = p.state AND a.county = c.county AND a.ami_pct = p.max_ami_pct AND a.household_size = h.n ORDER BY a.effective_date DESC LIMIT 1)) AS income_limit
   FROM public.dpa_tool_programs p JOIN public.dpa_tool_counties c ON c.state = p.state AND (p.area_type = 'state' OR p.county = c.county) CROSS JOIN generate_series(1, 8) h(n) WHERE p.active;

create or replace view helux_read.program_tiers as
 SELECT t.program_slug AS slug, p.name AS program, t.over_ami_pct, t.up_to_ami_pct, t.max_amount, t.note FROM public.dpa_tool_tiers t JOIN public.dpa_tool_programs p ON p.slug = t.program_slug;
create or replace view helux_read.county_limits as
 SELECT a.county, a.state, a.ami_pct, a.household_size, a.income_limit, c.fha_limit_1unit AS fha_loan_limit, a.effective_date FROM public.dpa_tool_ami a LEFT JOIN public.dpa_tool_counties c ON c.county = a.county AND c.state = a.state;
create or replace view helux_read.zips as SELECT z.zip, z.city, z.cities, z.county, z.state FROM public.dpa_tool_zips z;
create or replace view helux_read.program_changes as
 SELECT u.program_slug AS slug, p.name AS program, u.found_on, u.kind, u.what, u.before_value, u.after_value, u.needs_review FROM public.dpa_tool_updates u LEFT JOIN public.dpa_tool_programs p ON p.slug = u.program_slug;

-- Each client's place on Program Tracks: what they fit, and everything still in their way. Same function the Manager uses.
create or replace function helux_read.tracks() returns table(r jsonb) language sql stable security definer set search_path to '' as $$ select row_data from private.program_lanes(null, false) $$;
revoke all on function helux_read.tracks() from public, anon, authenticated;
grant execute on function helux_read.tracks() to helux_reader;
create or replace view helux_read.client_matches as
 SELECT (t.r ->> 'id')::uuid AS lead_id, btrim(concat_ws(' ', t.r ->> 'first', t.r ->> 'last')) AS name, t.r ->> 'phone' AS phone, t.r ->> 'city' AS city, t.r ->> 'zip' AS zip,
    t.r ->> 'bucket' = 'cherry' AS ready, t.r ->> 'lane' AS credit_lane, (SELECT array_agg(b) FROM jsonb_array_elements_text(t.r -> 'blocks') b) AS holding_them_back,
    (t.r ->> 'score')::int AS credit_score, (t.r ->> 'income')::numeric AS income, (t.r ->> 'price')::numeric AS home_price, (t.r ->> 'fits_price')::numeric AS price_their_income_supports,
    (t.r ->> 'household')::int AS household_size, t.r ->> 'pay' AS pay_type, t.r ->> 'saved' AS savings_range, (t.r ->> 'need')::numeric AS cash_needed, (t.r ->> 'gap')::numeric AS cash_short,
    (t.r ->> 'tax_ok')::boolean AS taxes_ok, (t.r ->> 'work_ok')::boolean AS work_ok, (t.r ->> 'fit')::int AS programs_open_now,
    (SELECT string_agg(concat_ws(' ', x ->> 'name', '$' || (x ->> 'amount'), 'funds', x ->> 'funding'), '; ') FROM jsonb_array_elements(t.r -> 'programs') x WHERE NOT (x ->> 'later')::boolean) AS programs_now,
    (SELECT string_agg(concat_ws(' ', x ->> 'name', '$' || (x ->> 'amount'), 'no funds now, opens', COALESCE(x ->> 'opens_on', 'date not set')), '; ') FROM jsonb_array_elements(t.r -> 'programs') x WHERE (x ->> 'later')::boolean) AS programs_later,
    t.r ->> 'app' AS application, (t.r ->> 'approved')::boolean AS lender_approved, (t.r ->> 'archived')::boolean AS archived
   FROM helux_read.tracks() t;

grant select on helux_read.missed_calls, helux_read.inbox, helux_read.programs, helux_read.program_income_limits, helux_read.program_tiers, helux_read.county_limits, helux_read.zips, helux_read.program_changes, helux_read.client_matches to helux_reader;
revoke all on helux_read.missed_calls, helux_read.inbox, helux_read.programs, helux_read.program_income_limits, helux_read.program_tiers, helux_read.county_limits, helux_read.zips, helux_read.program_changes, helux_read.client_matches from anon, authenticated;
