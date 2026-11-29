-- New built-in job role: Lead Engineer (owner ruling 2026-11-29). Engineer access level, project control function, officer tier.
-- MONEY-VISIBILITY CHANGE FOR EVERY ORGANISATION: the Lead Engineer checks a draft work order's contract lines against the unit-rate
-- catalogue, which needs the rates, so the role holds sees_prices. In an organisation that hides prices from requesters, a Lead Engineer
-- now sees contract line and catalogue rates; the Engineer job role is unchanged and still sees them blank. With hide-prices off nothing changes.
-- The Lead Engineer holds every right the Engineer job role holds: its capability rows are copied (billing_steps_view) and every
-- "holds the engineer key" test (actor_holds_job_role('engineer'), restated below) also admits it. Nothing else widens.
-- drops: actor_holds_job_role(text) | "select coalesce(public.holds_job_role(auth.uid(), p_key)" | The key tested is now the person's own, or lead_engineer when the engineer key is asked of a Lead Engineer.
-- drops: actor_holds_job_role(text) | "and public.actor_built_in_role() is not distinct from p_key, false)" | Same: compared with the resolved key.
-- Rollback: rollback/2837_lead_engineer_role_down.sql

insert into public.built_in_roles (key, base_level, tier, function_key, sort_order, name_en, name_id) values
('lead_engineer','Engineer','officer','project_control',75,'Lead Engineer','Insinyur Utama');

insert into public.built_in_role_capabilities (role_key, capability) values
('lead_engineer','billing_steps_view');
-- mut:len_sees_prices — delete the next row and supabase/tests/2837_lead_engineer_role.test.sql AC-LEN-003 goes red.
insert into public.built_in_role_capabilities (role_key, capability) values
('lead_engineer','sees_prices');

-- 2040 body, two changes (search_path now ends in pg_temp, per the definer register): a Lead Engineer holds the engineer key too (and still holds its own, p_key = 'lead_engineer').
create or replace function public.actor_holds_job_role(p_key text) returns boolean
  language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select coalesce(public.holds_job_role(auth.uid(), k.key)
                  and public.actor_built_in_role() is not distinct from k.key, false)                     -- mut:rr_held_only
    from (select case when p_key = 'engineer' and public.actor_built_in_role() = 'lead_engineer'          -- mut:len_holds_engineer
                      then 'lead_engineer' else p_key end as key) k
$$;
