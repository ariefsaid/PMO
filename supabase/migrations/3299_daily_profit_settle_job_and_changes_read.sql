-- 3299_daily_profit_settle_job_and_changes_read.sql — daily profit: the nightly run over every organisation (REQ-27).
--
-- daily_profit_settle_all settles each organisation from its first day to its own yesterday, one calendar month at a time, so a bill that arrives
-- much later is still recorded. The first day is that of its first validated report or its first seal. A day before the first validated report
-- cannot have shown a profit, so it needs no seal. Each month runs in its own block: a fault is logged with the organisation and the month, and
-- the run goes on with the next month and the next organisation.
--
-- The job runs at 19:15 UTC, which is 02:15 in Jakarta. It sets its own time limit: the limit of the database is made for a request of a person,
-- and one run over all organisations would lose every organisation when it ends there.
--
-- daily_profit_day (3296) reads the changes that a run records.
--
-- Test: supabase/tests/3298_daily_profit_settle.test.sql. Rollback: rollback/3299_daily_profit_settle_job_and_changes_read_down.sql.
--
-- The empty body of 3271 goes:
-- drops: daily_profit_settle_all() | "begin return 0; end" | the empty answer is replaced by the run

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
