-- #3484: a task's due date (end_date) is never before its start date when both are set.
-- Either date alone stays allowed. If an existing row breaks the rule, this statement fails and
-- names the constraint: list those rows and decide their dates before pushing again.
alter table public.tasks add constraint tasks_end_on_or_after_start
  check (start_date is null or end_date is null or end_date >= start_date);
