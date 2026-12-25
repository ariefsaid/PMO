-- 3079_stamp_org_id_one_lookup.test.sql: the organisation stamped on a new row is the same as before for every caller and every supplied
-- organisation, and the caller's profile is looked up once for each stamped row instead of twice. The earlier body (0074, with the search
-- path of 2690) is written out below and run through the same cases.
begin;
create extension if not exists pgtap;
select plan(9);

insert into organizations (id, name, default_currency, default_timezone) values
  ('30790000-0000-0000-0000-00000000000a', 'RW Org A', 'IDR', 'Asia/Jakarta'),
  ('30790000-0000-0000-0000-00000000000b', 'RW Org B', 'IDR', 'Asia/Jakarta');
insert into auth.users (id, email) values
  ('30790000-0000-0000-0000-0000000000a1', 'rw79-a1@example.com'),
  ('30790000-0000-0000-0000-0000000000b1', 'rw79-b1@example.com'),
  ('30790000-0000-0000-0000-0000000000f1', 'rw79-f1@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('30790000-0000-0000-0000-0000000000a1', '30790000-0000-0000-0000-00000000000a', 'RW a1', 'rw79-a1@example.com', 'Engineer', 'active'),
  ('30790000-0000-0000-0000-0000000000b1', '30790000-0000-0000-0000-00000000000b', 'RW b1', 'rw79-b1@example.com', 'Engineer', 'active');

-- A table with the stamp trigger and no policy, so the only reader of the profile is the stamp itself.
create temp table st (id serial, who text, supplied text, org_id uuid default '00000000-0000-0000-0000-000000000001');
create trigger st_stamp_org_id before insert on st for each row execute function public.stamp_org_id();
create temp table res (arm text, who text, supplied text, stamped uuid);
create temp table lookups (arm text, n bigint);
grant all on st, res, lookups to authenticated;
grant usage on sequence st_id_seq to authenticated;
create or replace function pg_temp._as(p_sub text) returns void language sql as $$
  select set_config('request.jwt.claims', case when p_sub = '' then '' else json_build_object('sub', p_sub, 'role', 'authenticated')::text end, true) $$;
grant execute on function pg_temp._as(text) to authenticated;
create or replace function pg_temp.profile_reads() returns bigint language sql as $$
  select coalesce((select seq_scan + idx_scan from pg_stat_xact_user_tables where relname = 'profiles' and schemaname = 'public'), 0) $$;
grant execute on function pg_temp.profile_reads() to authenticated;

create or replace function pg_temp.run(p_arm text) returns void language plpgsql as $$
declare w record; s record; v_before bigint; v_sql text;
begin
  for w in select * from (values ('member of A', '30790000-0000-0000-0000-0000000000a1'), ('member of B', '30790000-0000-0000-0000-0000000000b1'),
                                 ('no profile', '30790000-0000-0000-0000-0000000000f1'), ('no sign-in', '')) x(who, sub) loop
    perform pg_temp._as(w.sub);
    for s in select * from (values ('nothing', null), ('seed organisation', '00000000-0000-0000-0000-000000000001'),
                                   ('organisation A', '30790000-0000-0000-0000-00000000000a'), ('organisation B', '30790000-0000-0000-0000-00000000000b')) y(label, org) loop
      begin
        if s.org is null then insert into st (who, supplied, org_id) values (w.who, s.label, null);
        else insert into st (who, supplied, org_id) values (w.who, s.label, s.org::uuid); end if;
        insert into res select p_arm, w.who, s.label, org_id from st where who = w.who and supplied = s.label and id = (select max(id) from st);
      exception when others then
        insert into res values (p_arm, w.who, s.label, null);
      end;
    end loop;
  end loop;
  perform pg_temp._as('30790000-0000-0000-0000-0000000000a1');
  v_before := pg_temp.profile_reads();
  insert into st (who, supplied, org_id) select 'bulk', 'nothing', null from generate_series(1, 10);
  insert into lookups values (p_arm, pg_temp.profile_reads() - v_before);
end $$;
grant execute on function pg_temp.run(text) to authenticated;

set local role authenticated;
select pg_temp.run('n');
reset role;
create temp table facts as
  select p.prosecdef, p.proconfig::text as config, p.proacl::text as acl, p.prorettype::regtype::text as ret from pg_proc p where p.oid = 'public.stamp_org_id()'::regprocedure;

create or replace function public.stamp_org_id() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth_org_id() is not null
     and (new.org_id is null or new.org_id = '00000000-0000-0000-0000-000000000001') then
    new.org_id := auth_org_id();
  end if;
  return new;
end $$;
set local role authenticated;
select pg_temp.run('o');
reset role;

select is((select count(*)::int from res where arm = 'n'), 16, 'every caller and supplied organisation ran against the new body');
select is((select count(*)::int from res where arm = 'o'), 16, 'every caller and supplied organisation ran against the earlier body');
select is_empty($$select who, supplied, stamped from res where arm = 'n' except select who, supplied, stamped from res where arm = 'o'$$, 'no case stamps a different organisation than the earlier body (new minus earlier)');
select is_empty($$select who, supplied, stamped from res where arm = 'o' except select who, supplied, stamped from res where arm = 'n'$$, 'no case stamps a different organisation than the earlier body (earlier minus new)');
select is((select stamped from res where arm = 'n' and who = 'member of A' and supplied = 'nothing'), '30790000-0000-0000-0000-00000000000a'::uuid, 'a member gets their own organisation when none is given');
select is((select stamped from res where arm = 'n' and who = 'member of A' and supplied = 'seed organisation'), '30790000-0000-0000-0000-00000000000a'::uuid, 'a member gets their own organisation when the seed organisation is given');
select is((select stamped from res where arm = 'n' and who = 'member of A' and supplied = 'organisation B'), '30790000-0000-0000-0000-00000000000b'::uuid, 'an organisation that is not the caller''s is left as it is, for the row policy to refuse');
select is((select n from lookups where arm = 'n') * 2, (select n from lookups where arm = 'o'), 'the profile is read once for each stamped row, half as often as before');
select is((select prosecdef and config = '{"search_path=public, pg_temp"}' and acl = '{=X/postgres,postgres=X/postgres,service_role=X/postgres}' and ret = 'trigger' from facts), true, 'the function is still a definer trigger function with the same search path and grants');

select * from finish();
rollback;
