-- helux_read.leads: same columns as before, plus tax, work, pay and savings answers from the readiness form. Read-only.
create or replace view helux_read.leads as
 SELECT l.id, btrim(concat_ws(' '::text, l.first_name, l.last_name)) AS name, l.phone, l.email, initcap(btrim(l.city)) AS city, l.zip,
    COALESCE(l.nurture_state, l.assessment ->> 'state'::text) AS state,
    l.current_readiness_score AS readiness, l.initial_readiness_score AS starting_readiness,
    CASE WHEN l.nurture_track = 'dpa'::text THEN 'DPA ready'::text ELSE 'PREPHUB'::text END AS track,
    l.focus_areas, helux_read.lead_source(l.id) AS source, l.home_price, l.estimated_dpa, l.credit_score, l.household_income,
    l.credit_plan_request IS NOT NULL AS asked_for_credit_plan, o.pipeline_stage, o.next_action,
    COALESCE(o.app_started, false) AS application_started,
    (o.application_submitted_at AT TIME ZONE 'America/New_York'::text) AS application_submitted_et,
    (l.dpa_entered_at AT TIME ZONE 'America/New_York'::text) AS became_dpa_ready_et,
    (l.created_at AT TIME ZONE 'America/New_York'::text) AS came_in_et,
    helux_read.lead_is_real(l.id) AS is_real,
    nullif(l.tax_return_history, '') AS tax_returns, l.assessment ->> 'tax_years_filed' AS tax_years_filed,
    nullif(l.employment_history, '') AS work_history, l.assessment ->> 'pay_type' AS pay_type, l.assessment ->> 'savings_range' AS savings_range
   FROM public.prephub_leads l LEFT JOIN public.lead_operations o ON o.lead_id = l.id;
