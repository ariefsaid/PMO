-- Do not discard the retry contract while any durable receipt exists.
do $$ begin
  if exists (select 1 from public.audit_events where action = 'integration.expense_account_map.atomic') then
    raise exception 'expense account operation receipts exist; rollback would break safe retries';
  end if;
end $$;
drop function public.write_expense_account_map(uuid, uuid, uuid, text, text, text);
drop function public.resolve_expense_account_map_operation(uuid, uuid, uuid, text, text, text);
drop index public.audit_expense_map_operation_3035_idx;
