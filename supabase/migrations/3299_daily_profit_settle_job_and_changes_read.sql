-- 3299_daily_profit_settle_job_and_changes_read.sql — daily profit: the nightly run over every organisation, and the read of the changes (REQ-27).
--
-- daily_profit_settle_all settles each organisation from its first day to its own yesterday, one calendar month at a time, so a bill that arrives
-- much later is still recorded. The first day is that of its first validated report or its first seal. A day before the first validated report
-- cannot have shown a profit, so it needs no seal. Each month runs in its own block: a fault is logged with the organisation and the month, and
-- the run goes on with the next month and the next organisation.
--
-- The job runs at 19:15 UTC, which is 02:15 in Jakarta. It sets its own time limit: the limit of the database is made for a request of a person,
-- and one run over all organisations would lose every organisation when it ends there.
--
-- daily_profit_changes gives the changes of one project in a period. The record holds totals that include pay, so a reader without the pay right
-- gets the cause and the date, and no amount (INV-4).
--
-- Test: supabase/tests/3298_daily_profit_settle.test.sql. Rollback: rollback/3299_daily_profit_settle_job_and_changes_read_down.sql.
--
-- The empty bodies of 3271 go:
-- drops: daily_profit_settle_all() | "begin return 0; end" | the empty answer is replaced by the run
-- drops: daily_profit_changes(jsonb) | "if not public.dp_may_read((p ->> 'project_id')::uuid) then" | dp_read_project asks the same right and refuses a malformed id
-- drops: daily_profit_changes(jsonb) | "raise exception 'DP_ROLE: you have no right to read this' using errcode = '42501';" | dp_read_project raises it
-- drops: daily_profit_changes(jsonb) | "end if;" | dp_read_project raises it
-- drops: daily_profit_changes(jsonb) | "return '[]'::jsonb;" | the empty answer is replaced by the changes

create or replace function public.daily_profit_settle_all() returns integer
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_month date; v_last date; v_changed integer := 0; v_state text; v_error text;
begin
  for v_org in select o.id from public.organizations o order by o.id loop
    v_month := null;
    begin
      v_last := public.org_today(v_org) - 1;
      select date_trunc('month', min(x.day)::timestamp)::date into v_month                                              -- mut:dps_late
        from (select min(d.work_date) as day from public.daily_site_reports d where d.org_id = v_org and d.archived_at is null and d.status = 'validated'
              union all select min(s.work_date) from public.daily_profit_seals s where s.org_id = v_org) x;
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_error = message_text;
      raise warning 'daily profit settle: organisation % was not settled: % %', v_org, v_state, v_error;
    end;
    while v_month <= v_last loop
      begin
        v_changed := v_changed + public.daily_profit_settle(v_org, v_month, (v_month + interval '1 month - 1 day')::date);
      exception when others then                                                                                        -- mut:dps_fault
        get stacked diagnostics v_state = returned_sqlstate, v_error = message_text;
        raise warning 'daily profit settle: organisation %, month % was not settled: % %', v_org, to_char(v_month, 'YYYY-MM'), v_state, v_error;
      end;
      v_month := (v_month + interval '1 month')::date;
    end loop;
  end loop;
  return v_changed;
end $$;

select cron.schedule('daily-profit-settle', '15 19 * * *', $$set statement_timeout = '1h'; select public.daily_profit_settle_all()$$);

create or replace function public.daily_profit_changes(p jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_project uuid; v_pay boolean; v_from date; v_to date;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_project := public.dp_read_project(p);                                                                               -- mut:dpc_right
  v_pay := public.daily_profit_sees_pay();                                                                              -- mut:dpc_pay
  select r.p_from, r.p_to into v_from, v_to from public.dp_read_period(p) r;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'projectId', c.project_id, 'date', c.work_date, 'settledAt', c.settled_at,
             'oldProfit', case when v_pay then c.old_profit end, 'newProfit', case when v_pay then c.new_profit end, 'amountsShown', v_pay,
             'causes', to_jsonb(c.causes), 'groups', case when v_pay then c.groups else '[]'::jsonb end)
             order by c.settled_at desc, c.work_date desc, c.id), '[]'::jsonb)
      from public.daily_profit_changes c
     where c.org_id = (select public.auth_org_id()) and c.project_id = v_project and c.work_date between v_from and v_to);
end $$;
