-- LOCAL ONLY. Times the reads of payment requests on the large-org seeds and payment-requests-seed.sql, and prints the plans inside them.
-- Run by scripts/perf/payment-requests-run.sh plans, as the superuser of the stack's database container.
-- Part 1 calls each read six times for each role and gives the first call and the middle one. Part 2 calls each read once more with auto_explain, because the
-- plan of the call itself is one line: every statement inside the function that takes 1 ms or more is printed below the line "## role | read".
\set ON_ERROR_STOP on
\pset footer off
create temp table who (sort int, role text, email text);
insert into who values (1, 'finance', 'lf-finance_officer-1@perf.test'), (2, 'executive', 'lf-executive-1@perf.test'), (3, 'admin', 'lf-administrator-1@perf.test'),
  (4, 'project manager', 'lf-project_manager-1@perf.test'), (5, 'site supervisor', 'lf-site_supervisor-1@perf.test');
create temp table reads (sort int, read text, call text);
insert into reads values
  (1, 'request list', 'select public.payment_requests_list()::text'),
  (2, 'request list, search', 'select public.payment_requests_list(''{"search": "field supplier 17"}'')::text'),
  (3, 'request list, waiting for me', 'select public.payment_requests_list(''{"group": "waiting_for_me"}'')::text'),
  (4, 'one request', format('select public.payment_request_detail(%L)::text', md5('lf-pr-1')::uuid)),
  (5, 'payment lists', 'select public.payment_list_index()::text'),
  (6, 'one payment list, 200 lines', format('select public.payment_list_detail(%L)::text', md5('lf-pl-285')::uuid)),
  (7, 'picker', format('select public.payment_list_candidates(%L)::text', md5('lf-pl-300')::uuid)),
  (8, 'picker, search', format('select public.payment_list_candidates(%L, ''field supplier 17'')::text', md5('lf-pl-300')::uuid)),
  (9, 'unpaid fast track bills', 'select public.payment_request_fast_track_bills()::text'),
  (10, 'waiting count', 'select public.my_waiting_for_you_count()::text');
create temp table timing (role text, read text, n int, ms numeric, bytes int, refusal text);

-- One call as this person through the client role. Gives the size of the answer, or the refusal.
create function pg_temp.ask(p_email text, p_call text, out bytes int, out refusal text) language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select p.id from public.profiles p where p.email = p_email), 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin execute p_call into v; bytes := length(v); exception when others then refusal := sqlstate || ' ' || sqlerrm; end;
  reset role;
end $$;

do $$
declare c record; a record; t timestamptz;
begin
  for c in select * from who w cross join reads r order by r.sort, w.sort loop
    for i in 1..6 loop
      t := clock_timestamp();
      a := pg_temp.ask(c.email, c.call);
      insert into timing values (c.role, c.read, i, extract(epoch from clock_timestamp() - t) * 1000, a.bytes, a.refusal);
      exit when a.refusal is not null;
    end loop;
  end loop;
end $$;
\echo '########## PART 1: times in milliseconds, six calls each'
select r.read, w.role, round(max(t.ms) filter (where t.n = 1)) as first_call, round(percentile_cont(0.5) within group (order by t.ms)::numeric) as middle, round(max(t.ms)) as slowest,
       coalesce(max(t.refusal), round(max(t.bytes) / 1024.0) || ' kB') as answer
  from timing t join who w using (role) join reads r using (read) group by r.sort, r.read, w.sort, w.role order by r.sort, w.sort;

\echo '########## PART 2: the plans of the statements inside the reads'
load 'auto_explain';
set auto_explain.log_min_duration = '1ms';
set auto_explain.log_analyze = on;
set auto_explain.log_timing = off;
set auto_explain.log_buffers = on;
set auto_explain.log_nested_statements = on;
set auto_explain.log_level = notice;
do $$
declare c record; a record;
begin
  for c in select w.role, w.email, r.read, r.call from who w join reads r on exists (select 1 from timing t where t.role = w.role and t.read = r.read and t.refusal is null) order by r.sort, w.sort loop
    raise notice '## % | %', c.role, c.read;
    a := pg_temp.ask(c.email, c.call);
  end loop;
end $$;
