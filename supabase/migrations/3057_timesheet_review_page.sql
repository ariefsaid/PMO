-- Timesheet review, one page at a time. The page read every timesheet ever recorded, with every entry, to show 25 rows.
-- The caller's own access rules decide the sheets, people, projects and orders, exactly as they do for the full read.
-- p_sheet reads one sheet alone, for a link that opens a week the current page does not hold.
create or replace function public.timesheet_review_page(
  p_from date default null, p_to date default null, p_project uuid default null, p_person uuid default null,
  p_search text default null, p_page integer default 1, p_size integer default 25, p_sheet uuid default null)
returns jsonb
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_needle text := lower(btrim(coalesce(p_search, '')));
  v_size integer := least(greatest(coalesce(p_size, 25), 1), 200);
  v_skip integer := (greatest(coalesce(p_page, 1), 1) - 1) * v_size;
begin
  return (
    with sheets as materialized (
      select t.id, t.user_id, t.week_start_date, t.status, o.full_name
        from public.timesheets t left join public.profiles o on o.id = t.user_id
       where p_sheet is null or t.id = p_sheet
    ), kept as materialized (
      select s.* from sheets s
       where (p_person is null or s.user_id = p_person)
         and (p_from is null or s.week_start_date + 6 >= p_from)
         and (p_to is null or s.week_start_date <= p_to)
         and (p_project is null or s.id in (select e.timesheet_id from public.timesheet_entries e where e.project_id = p_project))
         and (v_needle = ''
              or strpos(lower(coalesce(s.full_name, '')), v_needle) > 0
              or strpos(s.week_start_date::text, v_needle) > 0
              or strpos(lower(s.status::text), v_needle) > 0
              or s.id in (select e.timesheet_id from public.timesheet_entries e
                            left join public.projects p on p.id = e.project_id
                            left join public.work_orders w on w.id = e.work_order_id
                           where strpos(lower(coalesce(p.name, '')), v_needle) > 0
                              or strpos(lower(coalesce(w.wo_number, '')), v_needle) > 0
                              or strpos(lower(coalesce(w.title, '')), v_needle) > 0))
    ), page as (
      select k.* from kept k order by k.week_start_date desc, coalesce(k.full_name, ''), k.id offset v_skip limit v_size
    )
    select jsonb_build_object(
      'total', (select count(*) from kept),
      'all', (select count(*) from sheets),
      'people', (select coalesce(jsonb_agg(jsonb_build_object('id', x.user_id, 'full_name', x.full_name)), '[]'::jsonb)
                   from (select distinct s.user_id, s.full_name from sheets s) x),
      'rows', (select coalesce(jsonb_agg(
                 to_jsonb(t) || jsonb_build_object(
                   'owner', case when g.full_name is not null then jsonb_build_object('id', g.user_id, 'full_name', g.full_name) end,
                   'entries', (select coalesce(jsonb_agg(jsonb_build_object(
                       'id', e.id, 'project_id', e.project_id, 'work_order_id', e.work_order_id, 'discipline_id', e.discipline_id,
                       'entry_date', e.entry_date, 'hours', e.hours,
                       'project', case when p.id is not null then jsonb_build_object('id', p.id, 'name', p.name, 'short_name', p.short_name, 'code', p.code) end,
                       'work_order', case when w.id is not null then jsonb_build_object('wo_number', w.wo_number, 'title', w.title) end,
                       'discipline', case when d.id is not null then jsonb_build_object('name', d.name) end) order by e.entry_date, e.id), '[]'::jsonb)
                     from public.timesheet_entries e
                     left join public.projects p on p.id = e.project_id
                     left join public.work_orders w on w.id = e.work_order_id
                     left join public.cost_disciplines d on d.id = e.discipline_id
                    where e.timesheet_id = g.id))
                 order by g.week_start_date desc, coalesce(g.full_name, ''), g.id), '[]'::jsonb)
                 from page g join public.timesheets t on t.id = g.id))
  );
end $$;
revoke all on function public.timesheet_review_page(date, date, uuid, uuid, text, integer, integer, uuid) from public, anon;
grant execute on function public.timesheet_review_page(date, date, uuid, uuid, text, integer, integer, uuid) to authenticated;
