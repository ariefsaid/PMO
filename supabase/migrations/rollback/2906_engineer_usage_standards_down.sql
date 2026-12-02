-- Rollback of 2877: only the stock master writers write usage standards again (1154).
drop policy consumable_usage_standards_insert on public.consumable_usage_standards;
create policy consumable_usage_standards_insert on public.consumable_usage_standards for insert
  with check (org_id = (select public.auth_org_id()) and (select public.is_active_member())
              and (select public.stock_master_writer()) and public.cus_item_ok(item_id));
drop policy consumable_usage_standards_update on public.consumable_usage_standards;
create policy consumable_usage_standards_update on public.consumable_usage_standards for update
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member()) and (select public.stock_master_writer()))
  with check (org_id = (select public.auth_org_id()) and (select public.is_active_member())
              and (select public.stock_master_writer()) and (archived_at is not null or public.cus_item_ok(item_id)));
