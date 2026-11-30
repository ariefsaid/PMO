-- 2906_engineer_usage_standards.sql: the Engineer job role (and the Lead Engineer, which holds the engineer key) writes consumable usage standards.
-- Held-only (actor_holds_job_role): a person with no job role gains nothing. The insert and update policies of 1154 keep every test and add one admission;
-- the column grants, the archive-not-delete rule and the active-item test are unchanged.
-- Rollback: rollback/2906_engineer_usage_standards_down.sql
drop policy consumable_usage_standards_insert on public.consumable_usage_standards;
create policy consumable_usage_standards_insert on public.consumable_usage_standards for insert
  with check (org_id = (select public.auth_org_id()) and (select public.is_active_member())
              and ((select public.stock_master_writer()) or (select public.actor_holds_job_role('engineer')))   -- mut:rr_engineer_standards
              and public.cus_item_ok(item_id));
drop policy consumable_usage_standards_update on public.consumable_usage_standards;
create policy consumable_usage_standards_update on public.consumable_usage_standards for update
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member())
         and ((select public.stock_master_writer()) or (select public.actor_holds_job_role('engineer'))))
  with check (org_id = (select public.auth_org_id()) and (select public.is_active_member())
              and ((select public.stock_master_writer()) or (select public.actor_holds_job_role('engineer')))
              and (archived_at is not null or public.cus_item_ok(item_id)));
