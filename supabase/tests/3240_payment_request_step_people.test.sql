-- 3240_payment_request_step_people.test.sql. Migration under test: 3240.
-- Who holds each step: the named people or the active Finance members, the Executives for the fast track, never the requester. An Admin names the people.
-- MUTATION NOTES (break the line tagged in 3240; the named assertion must go red; restore):
--   mut:pr_team_default ..... 'without a named person the active Finance members hold the documents step' and 'a named person replaces the default'
--   mut:pr_holder_requester . 'the requester is never a holder'
--   mut:pr_reader_held ...... 'a person who holds or held a step is a reader, and the person whom the Admin took off a waiting step is not'
--   mut:pr_holder_overhead .. 'a named Operational Manager does not hold the check of an overhead request' (3235_payment_request_send.test.sql)
--   mut:pr_holder_now ....... 'a Finance member who is not named for the Finance approval does not decide the fast track check'
--   mut:pr_break_glass ...... 'an Admin decides the project step as break-glass, and no other step'
--   mut:pr_stuck_once ....... 'the Admin hears once that a step has no holder'
--   mut:pr_people_admin ..... 'only an Admin names the people of a step'
--   mut:pr_people_changed ... 'a save from an older copy is refused'
--   mut:pr_people_hold ...... 'a person who may not hold a step is refused by name'
--   mut:pr_refresh_admin .... 'only an Admin refreshes the holders'
begin;
create extension if not exists pgtap;
select no_plan();
\ir 3240_payment_request_fixture.inc

-- The short names of a list of people.
create function pg_temp.names(ids uuid[]) returns text language sql as $$ select coalesce(string_agg(p.k, ' ' order by p.k), '') from person p where pg_temp.i(p.k) = any (ids) $$;
create function pg_temp.save(s text, people text[], expected text default null) returns text language sql as $$
  select format('select payment_request_step_people_save(%L, %L::uuid[]%s)', s, (select coalesce(array_agg(pg_temp.i(x)), '{}') from unnest(people) x),
    case when expected is not null then format(', %L::uuid[]', (select coalesce(array_agg(pg_temp.i(x)), '{}') from unnest(string_to_array(nullif(expected, '-'), ' ')) x)) else '' end) $$;

select pg_temp.purchase('p1'), pg_temp.request('r1', 'p1');
select is(pg_temp.names(payment_request_step_holders(pg_temp.i('r1'), 'documents')), 'f1 f2 f3', 'without a named person the active Finance members hold the documents step');
select is(pg_temp.names(payment_request_step_holders(pg_temp.i('r1'), 'project')), 'ex pm', 'the approvers of the project hold the project step');
select is(pg_temp.names(payment_request_step_holders(pg_temp.i('r1'), 'fast_track')), 'ex f1 f2 f3', 'the Executives and the people of the Finance approval hold the fast track step');
select is((select pg_temp.names(holder_ids) from payment_request_steps where request_id = pg_temp.i('r1') and step = 'project'), 'ex pm', 'a step stores its holders when it opens');
select is(pg_temp.notices('pm', 'r1'), 'Payment request waiting for you', 'and each holder is told');
select is((select string_agg(p.k || ' ' || x.reason, ', ' order by p.k, x.reason) from payment_request_readers x join person p on pg_temp.i(p.k) = x.user_id where x.request_id = pg_temp.i('r1')),
  'en requester, ex holder, pm holder, pm project_manager', 'the requester, the holders and the project manager become readers');
update payment_requests set requester_id = pg_temp.i('f1') where id = pg_temp.i('r1');
select is(pg_temp.names(payment_request_step_holders(pg_temp.i('r1'), 'documents')), 'f2 f3', 'the requester is never a holder');
update payment_requests set requester_id = pg_temp.i('en') where id = pg_temp.i('r1');

-- ── payment_request_step_people_save ───────────────────────────────────────────────────────────────
select is((select string_agg(k || ' ' || pg_temp.try(k, pg_temp.save('documents', '{f2}')), ', ' order by k) from unnest(array['en', 'ex', 'f1', 'pa', 'pm']) k),
  'en 42501 not authorized, ex 42501 not authorized, f1 42501 not authorized, pa 42501 not authorized, pm 42501 not authorized', 'only an Admin names the people of a step');
select is(pg_temp.try('fu', pg_temp.save('documents', '{f2}')), '42501 LIGHT_ACCOUNT', 'a field account is refused');
select is(pg_temp.try('fx', pg_temp.save('documents', '{f2}')), '42501 INACTIVE', 'an inactive member is refused');
select is(pg_temp.try('oa', pg_temp.save('documents', '{f2}')), 'P0002 person not found', 'an Admin of another organisation does not see the person');
select is(pg_temp.ask('ad', pg_temp.save('documents', '{f2}', '-')), format('{"step": "documents", "user_ids": ["%s"], "stuck_request_ids": []}', pg_temp.i('f2')), 'an Admin names a person');
select is(pg_temp.names(payment_request_step_holders(pg_temp.i('r1'), 'documents')), 'f2', 'a named person replaces the default');
select is(pg_temp.names(payment_request_step_holders(pg_temp.i('r1'), 'tax')), 'f1 f2 f3', 'the other steps keep their people');
select is(pg_temp.try('ad', pg_temp.save('documents', '{f3}', '-')), '23514 PR_CHANGED', 'a save from an older copy is refused');
select is(pg_temp.try('ad', pg_temp.save('documents', '{f3}', 'f2')) like '{%', true, 'a save from the current copy is stored');
select is((select string_agg(k || ' ' || pg_temp.try('ad', pg_temp.save('documents', array[k])), ', ' order by k) from unnest(array['en', 'fu', 'fx', 'of', 'pa']) k),
  'en 23514 PR_CANNOT_HOLD, fu 23514 PR_CANNOT_HOLD, fx 23514 PR_CANNOT_HOLD, of P0002 person not found, pa 23514 PR_CANNOT_HOLD', 'a person who may not hold a step is refused by name');
select is(pg_temp.try('ad', pg_temp.save('project', '{f2}')), '22023 unknown step', 'the project step takes no named people');
update organizations set payment_requests_enabled = false where id = pg_temp.i('org');
select is(pg_temp.try('ad', pg_temp.save('tax', '{f3}')) like '{%', true, 'the people are named before payment requests are on');
select is(pg_temp.ask('ad', 'select payment_request_refresh_holders()'), 'P0001 PR_OFF', 'a refresh needs payment requests to be on');
update organizations set payment_requests_enabled = true where id = pg_temp.i('org');
select is((select count(*)::int from audit_events where org_id = pg_temp.i('org') and action = 'payment_request.step_people'), 1, 'a save writes an audit event');

-- As what each person decides a step now.
create function pg_temp.deciders(s text) returns text language plpgsql as $$
declare p record; v text; begin
  for p in select k from person where job is distinct from 'field_user' order by k loop
    perform pg_temp.act(p.k);
    v := concat_ws(', ', nullif(v, ''), p.k || ' ' || payment_request_decider(pg_temp.i('r1'), s));
  end loop;
  perform pg_temp.act(null); return v;
end $$;
select pg_temp.ask('ad', pg_temp.save('finance', '{f3}'));
select is(pg_temp.deciders('fast_track'), 'ex holder, f3 holder', 'a Finance member who is not named for the Finance approval does not decide the fast track check');
select is(pg_temp.deciders('project') || ' / ' || pg_temp.deciders('documents'), 'ad break_glass, ex holder, pm holder / f2 holder', 'an Admin decides the project step as break-glass, and no other step');

-- ── holders follow the people ──────────────────────────────────────────────────────────────────────
select pg_temp.ask('pm', pg_temp.decide('r1', 'project'));
select is((select pg_temp.names(holder_ids) from payment_request_steps where request_id = pg_temp.i('r1') and step = 'documents'), 'f2', 'the documents step waits for the named person');
update profiles set status = 'disabled' where id = pg_temp.i('f2');
select is((select string_agg(k || ' ' || pg_temp.try(k, 'select payment_request_refresh_holders()'), ', ' order by k) from unnest(array['en', 'ex', 'f1', 'fu', 'pa', 'pm']) k),
  'en 42501 not authorized, ex 42501 not authorized, f1 42501 not authorized, fu 42501 LIGHT_ACCOUNT, pa 42501 not authorized, pm 42501 not authorized', 'only an Admin refreshes the holders');
select is(pg_temp.ask('oa', 'select payment_request_refresh_holders()'), '{"updated": 0, "stuck_request_ids": []}', 'a refresh stays inside the organisation of the caller');
-- The Admin who refreshes is the acting user and gets the answer. Another Admin gets the notice.
update profiles set role = 'Admin' where id = pg_temp.i('pm2');
select is(pg_temp.ask('ad', 'select payment_request_refresh_holders()'), format('{"updated": 2, "stuck_request_ids": ["%s"]}', pg_temp.i('r1')), 'a refresh finds the step that has no holder left');
select is(pg_temp.ask('ad', 'select payment_request_refresh_holders()'), format('{"updated": 0, "stuck_request_ids": ["%s"]}', pg_temp.i('r1')), 'a second refresh changes nothing and still names it');
select is(pg_temp.notices('pm2', 'r1'), 'Payment request has no approver', 'the Admin hears once that a step has no holder');
select is(pg_temp.ask('ad', pg_temp.save('documents', '{f3}')), format('{"step": "documents", "user_ids": ["%s"], "stuck_request_ids": []}', pg_temp.i('f3')), 'naming another person fills the step');
select is((select pg_temp.names(holder_ids) from payment_request_steps where request_id = pg_temp.i('r1') and step = 'documents'), 'f3', 'and the waiting step has that holder');
select is(pg_temp.notices('f3', 'r1') like '%Payment request waiting for you', true, 'who is told');
select is((select string_agg(p.k, ' ' order by p.k) from payment_request_readers x join person p on pg_temp.i(p.k) = x.user_id where x.request_id = pg_temp.i('r1') and x.reason = 'holder'), 'ex f1 f3 pm',
  'a person who holds or held a step is a reader, and the person whom the Admin took off a waiting step is not');
select pg_temp.ask('ad', pg_temp.save('documents', '{}'));
select is((select count(*)::int from payment_request_step_people where step = 'documents' and org_id = pg_temp.i('org')), 0, 'an empty list returns to the default');

-- ── no client role writes the table or calls an internal part ──────────────────────────────────────
select is(pg_temp.ask('ad', format('insert into payment_request_step_people values (%L, ''tax'', %L)', pg_temp.i('org'), pg_temp.i('f1'))), '42501 permission denied for table payment_request_step_people', 'an Admin does not write the table');
select is((select coalesce(string_agg(p.proname, ', '), '') from pg_proc p where p.pronamespace = 'public'::regnamespace
            and p.proname in ('payment_request_step_team', 'payment_request_step_holders', 'payment_request_decider', 'payment_request_actor_reads', 'payment_request_log', 'payment_request_notify',
                              'payment_request_notify_stuck', 'payment_request_refresh_readers', 'payment_request_open_step', 'payment_request_recompute_holders')
            and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('service_role', p.oid, 'execute'))), '', 'no role calls an internal part');
select * from finish();
rollback;
