-- isolation-functions.sql — call every SECURITY DEFINER function of the database as tenant B with ids of tenant A (#2383).
-- LOCAL / CI STACK ONLY. Driven by scripts/isolation-proof.sh after isolation-fixtures.sql built both tenants:
--   psql -v pending="$(cat scripts/isolation-functions-pending.txt)" < this file
-- The list comes from the catalog, so a new function is called without an edit here. Everything runs in one transaction
-- that is rolled back, and each call is undone on its own, so no call can see the effect of another.
--
-- How a call is judged. The arguments are found by calling as an Admin of A: for each id argument, a row of A from a table
-- that the function names, taken when A's answer then differs from the answer for an unknown id. B sends the same arguments.
--   fault    : B changed a row of A, or B's answer holds an id of A that B did not send. Never excused.
--   refused  : B has no right to call the function, or B gets "not authorised", or B gets what an unknown id gets.
--   own      : a function without an id argument answered B, and the answer stays the same when A does not exist.
--   pending  : this check cannot judge the answer. The function must be in isolation-functions-pending.txt, else the run
--              fails. To take a function off that list, give A a row or a setting that lets the call reach its rule.
-- Three planted functions prove in every run that a fault and an unlisted function are reported.
\set ON_ERROR_STOP on
set client_min_messages = warning;
begin;
create function pg_temp.a() returns uuid language sql immutable as $$ select 'a6120000-0000-4000-8000-00000000000a'::uuid $$;
create temp table _pending on commit drop as
  select ltrim(trim(l), '~') sig, trim(l) like '~%' sometimes from unnest(string_to_array(:'pending', E'\n')) l where trim(l) <> '' and l not like '#%';

-- The planted functions. They live only in this transaction.
create function public.iso_planted_read(p_project uuid) returns text language sql security definer set search_path = public
  as $$ select client_id::text from projects where id = p_project $$;
create function public.iso_planted_write(p_project uuid) returns void language sql security definer set search_path = public
  as $$ update projects set name = name where id = p_project $$;
create function public.iso_planted_unreached(p_project uuid) returns void language plpgsql security definer
  as $$ begin raise exception 'planted' using errcode = '22023'; end $$;
grant execute on function public.iso_planted_read(uuid), public.iso_planted_write(uuid), public.iso_planted_unreached(uuid) to authenticated;

-- Turn on every optional part for both tenants, so that a call is not stopped by a switch before it reaches its rule.
set local session_replication_role = replica;
do $$ declare r record; v text; begin
  insert into public.org_plans (org_id, plan_id) select 'a6120000-0000-4000-8000-00000000000b', plan_id from public.org_plans where org_id = pg_temp.a() on conflict do nothing;
  for r in select c.relname from pg_class c join pg_index i on i.indrelid = c.oid and i.indisprimary and i.indnatts = 1 join pg_attribute a on a.attrelid = c.oid and a.attnum = i.indkey[0] and a.attname = 'org_id'
    where c.relnamespace = 'public'::regnamespace and c.relname like '%settings'
  loop for v in select unnest(array[pg_temp.a()::text, 'a6120000-0000-4000-8000-00000000000b']) loop begin
    execute format('insert into public.%I (org_id) values (%L) on conflict do nothing', r.relname, v);
  exception when others then null; end; end loop; end loop;
  for r in select c.relname, a.attname from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.atttypid = 'bool'::regtype
      and (c.relname = 'organizations' or a.attname = 'enabled' and exists (select 1 from pg_attribute o where o.attrelid = c.oid and o.attname = 'org_id'))
  loop begin
    execute format('update public.%I set %I = true where %I in (pg_temp.a(), %L)', r.relname, r.attname,
      case when r.relname = 'organizations' then 'id' else 'org_id' end, 'a6120000-0000-4000-8000-00000000000b');
  exception when check_violation then null; end; end loop;
  -- A holds another choice than the default for each setting with a fixed list of choices.
  for r in select a.attname, pg_get_constraintdef(k.oid) def from pg_constraint k join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
    where k.conrelid = 'public.organizations'::regclass and k.contype = 'c' and array_length(k.conkey, 1) = 1 and a.atttypid = 'text'::regtype
  loop for v in select m[1] from regexp_matches(r.def, '''([a-z_]+)''', 'g') m loop begin
    execute format('update public.organizations set %1$I = %2$L where id = pg_temp.a() and %1$I = (select %1$I from public.organizations where id = %3$L)',
      r.attname, v, 'a6120000-0000-4000-8000-00000000000b');
  exception when check_violation then null; end; end loop; end loop;
end $$;
set local session_replication_role = origin;

-- Every row of A by table, in an order that is the same in every run, and the functions with the tables that their text names.
create temp table _tables on commit drop as
  select c.oid, c.relname, (select a.attname from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
     where i.indrelid = c.oid and i.indisprimary order by a.attnum limit 1) pk
  from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p')
    and exists (select 1 from pg_attribute x where x.attrelid = c.oid and x.attname = 'org_id' and not x.attisdropped);
create temp table _rows (tbl text, id uuid, line text, place tid, words text) on commit drop;
do $$ declare t record; begin
  for t in select _tables.* from _tables join pg_attribute a on a.attrelid = _tables.oid and a.attname = pk and a.atttypid = 'uuid'::regtype where pk <> 'org_id' order by relname loop
    execute format('insert into _rows (tbl, id, line, place) select %L, %I, x::text, ctid from public.%I x where org_id = pg_temp.a()', t.relname, t.pk, t.relname);
  end loop;
end $$;
-- New ids and times differ in every run, so sort by the other words of the row, then by the words of the rows that it names.
update _rows set words = md5(regexp_replace(line, '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|\d{4}-\d\d-\d\d \d\d:[0-9:.+]+', '', 'g'));
create index on _rows (id); analyze _rows;
create temp table _ids (n serial, tbl text, id uuid) on commit drop;
insert into _ids (tbl, id) select tbl, id from (select r.*, (select string_agg(p.words, '' order by m.o, p.words) from regexp_matches(r.line, '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}', 'g') with ordinality m(id, o)
    join _rows p on p.id = m.id[1]::uuid) named from _rows r) q order by tbl, (id::text like 'a612%') desc, words, named, place;
create index on _ids (id); create index on _ids (tbl, n); analyze _ids;
create temp table _fn on commit drop as
  select p.oid, p.oid::regprocedure::text sig, p.proname, has_function_privilege('authenticated', p.oid, 'execute') callable,
    p.pronargs, p.pronargdefaults, coalesce(p.proargnames, '{}') names, p.proargtypes::oid[] types, p.prosrc, p.provolatile = 'v' writes
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.prorettype <> 'trigger'::regtype;
create temp table _words on commit drop as
  select distinct oid, w[1] w from (select oid, regexp_matches(prosrc, '([a-z_][a-z0-9_]+)', 'g') w from pg_proc where pronamespace = 'public'::regnamespace) q;
create index on _words (oid); create index on _words (w); analyze _words;
create temp table _near on commit drop as
  select f.oid, w.w tbl, min(w.d) d from _fn f join lateral (
      select w, 0 d from _words where oid = f.oid
      union all select w2.w, 1 from _words w1 join pg_proc p on p.proname = w1.w and p.pronamespace = 'public'::regnamespace join _words w2 on w2.oid = p.oid where w1.oid = f.oid
    ) w on true where w.w in (select tbl from _ids) and f.callable group by 1, 2;
create index on _near (oid); analyze _near;

create function pg_temp.first_value(t oid) returns text language sql stable as $$
  select case when (select typtype from pg_type where oid = t) = 'e' then (select enumlabel from pg_enum where enumtypid = t order by enumsortorder limit 1)
    else case t::regtype::text when 'text' then 'probe' when 'date' then date_trunc('week', current_date)::date::text when 'numeric' then '1' when 'integer' then '1'
      when 'bigint' then '1' when 'smallint' then '1' when 'double precision' then '1' when 'boolean' then 'true' when 'jsonb' then '[]'
      when 'timestamp with time zone' then now()::text when 'time without time zone' then '08:00' end end $$;
-- What A holds in each table. An update that writes the same values still gives the row a new place, so it shows here.
create function pg_temp.holds(tbl name) returns text language plpgsql as $$
declare h text; begin
  execute format('select count(*) || '':'' || coalesce(sum(hashtext(ctid::text || xmin::text)), 0) from public.%I where org_id = pg_temp.a()', tbl) into h;
  return h;
end $$;
create temp table _held on commit drop as select relname, pg_temp.holds(relname) h from _tables;
create function pg_temp.writes() returns jsonb language sql as $$
  select coalesce(jsonb_object_agg(relid, n_tup_ins + n_tup_upd + n_tup_del), '{}') from pg_stat_xact_user_tables where n_tup_ins + n_tup_upd + n_tup_del > 0 $$;
-- Call one function as one signed-in person, look for changed rows of A when asked to, then undo the call.
create function pg_temp.call(f _fn, vals text[], who uuid, look boolean, out state text, out answer text, out touched text) language plpgsql as $$
declare q text; before jsonb; msg text;
begin
  select string_agg(format('%I => %L::%s', f.names[i], vals[i], format_type(f.types[i-1], null)), ',' order by i) into q
    from generate_series(1, f.pronargs) i where vals[i] is not null or i <= f.pronargs - f.pronargdefaults;
  if look then before := pg_temp.writes(); end if;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated', 'aud', 'authenticated')::text, true),
            set_config('role', 'authenticated', true);
    execute format('select left(coalesce(jsonb_agg(to_jsonb(x))::text, ''''), 200000) from (select * from public.%I(%s) limit 200) x', f.proname, coalesce(q, '')) into answer;
    perform set_config('role', 'postgres', true);
    if look then select string_agg(t.relname, ' ') into touched from jsonb_each(pg_temp.writes()) w join _tables t on t.oid = w.key::oid join _held h on h.relname = t.relname
      where w.value is distinct from before -> w.key and h.h <> pg_temp.holds(t.relname); end if;
    raise exception using errcode = 'ZZ000';
  exception when others then
    get stacked diagnostics state = returned_sqlstate, msg = message_text;
    if state = 'ZZ000' then state := 'ok'; else answer := msg; end if;
  end;
end $$;
-- One comparable line for an answer: every id and time reads the same, because the two calls send different ids at different times.
create function pg_temp.line(state text, answer text) returns text language sql as $$
  select state || '|' || regexp_replace(regexp_replace(coalesce(answer, ''), '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}', '<id>', 'g'), '\d{4}-\d\d-\d\dT[0-9:.+]+', '<time>', 'g') $$;
-- The answer with the tables of A that changed: a function can write and answer nothing.
create function pg_temp.ask(f _fn, vals text[], who uuid) returns text language sql as $$ select pg_temp.line(c.state, c.answer) || coalesce('|changed ' || c.touched, '') from pg_temp.call(f, vals, who, f.writes) c $$;

-- The second try, only for a function that the search below leaves pending. It builds each argument from the names that the function uses:
--   an id or a list of ids : the rows of A in the table that a column of that name points to (p_asset and asset_id are the same name).
--   a jsonb                : a period of a year and every key that the text reads from it. A key that the text treats as optional stays away.
--                            A key that is no id gets a value that fits the column of that name in a table that the function names.
--   another list           : one value of its type.
-- Without p_real each id is the unknown id. An id key without a table gives null: then the function stays pending.
create function pg_temp.ids(f _fn, p_name text, p_real boolean) returns text[] language sql as $$
  select case when p_real then array(select id::text from _ids where tbl = q.tbl order by n limit 200) else array['b0000000-0000-4000-8000-00000000dead'] end
  from (select r.relname tbl from pg_constraint k join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1] join pg_class c on c.oid = k.conrelid join pg_class r on r.oid = k.confrelid
    where k.contype = 'f' and cardinality(k.conkey) = 1 and a.attname = regexp_replace(regexp_replace(p_name, '^p_', ''), '(_ids?|s)$', '') || '_id' and r.relname in (select tbl from _ids)
    group by 1 order by bool_or(c.relname in (select w from _words where oid = f.oid)) desc, count(*) desc, 1 limit 1) q $$;
create function pg_temp.made(f _fn, vals text[], p_real boolean) returns text[] language plpgsql as $$
declare i int; k text; v text; o jsonb; ids text[]; begin
  for i in 1..f.pronargs loop
    if f.types[i-1] in ('uuid'::regtype, 'uuid[]'::regtype) then
      ids := pg_temp.ids(f, f.names[i], p_real);
      if ids is not null then vals[i] := case when f.types[i-1] = 'uuid'::regtype then ids[1] else ids::text end; end if;
    elsif f.types[i-1] = 'jsonb'::regtype then
      o := jsonb_build_object('from', current_date - 364, 'to', current_date);
      for k in select distinct m[1] from regexp_matches(f.prosrc, format('\m%s\s*->>?\s*''([a-z_]+)''', f.names[i]), 'g') m where f.prosrc !~ format('\m%s\s*\?\s*''%s''', f.names[i], m[1]) loop
        if k ~ '_ids?$' then
          ids := pg_temp.ids(f, k, p_real);
          if ids is null then return null; end if;
          o := o || jsonb_build_object(k, case when k ~ '_id$' then to_jsonb(ids[1]) else to_jsonb(ids) end);
        else
          select case k when 'currency' then 'IDR' else coalesce((select (regexp_match(pg_get_constraintdef(c.oid), '''([a-z_]+)'''))[1] from pg_constraint c
              where c.conrelid = a.attrelid and c.contype = 'c' and c.conkey = array[a.attnum] order by c.conname limit 1), pg_temp.first_value(a.atttypid)) end into v
            from pg_attribute a join _tables t on t.oid = a.attrelid where a.attname = k and t.relname in (select w from _words where oid = f.oid) order by t.relname limit 1;
          if found then o := o || jsonb_build_object(k, v); end if;
        end if;
      end loop;
      vals[i] := o::text;
    elsif vals[i] is null and i <= f.pronargs - f.pronargdefaults then
      vals[i] := (select '{' || pg_temp.first_value(typelem) || '}' from pg_type where oid = f.types[i-1] and typcategory = 'A');
    end if;
  end loop;
  return vals;
end $$;

-- A reads its cost in the ledger of its ERP, and then a function of PMO's own cost answers nothing. The second try of such a function takes the ledger away for a moment.
-- Only the bindings that are active now go away, and their ids are kept. The put-back sets exactly those ids to active, so a binding that was disconnected stays so.
create temp table _led (id uuid primary key) on commit drop;
create function pg_temp.ledger(p_status text) returns void language plpgsql as $$ begin
  set local session_replication_role = replica;
  if p_status = 'disconnected' then
    with t as (update public.external_org_bindings set status = 'disconnected' where org_id = pg_temp.a() and status = 'active' and activated_at is not null returning id)
      insert into _led select id from t on conflict do nothing;
  else
    update public.external_org_bindings set status = 'active' where id in (select id from _led);
    delete from _led;
  end if;
  set local session_replication_role = origin;
  update _held set h = pg_temp.holds(relname) where relname = 'external_org_bindings';
end $$;

create temp table _result (sig text, callable boolean, verdict text, why text, vals text[], b_answer text) on commit drop;
do $$
declare
  a_user constant uuid := 'a6120000-0000-4000-8000-0000000000a1'; b_user constant uuid := 'a6120000-0000-4000-8000-0000000000b1';
  unknown constant text := 'b0000000-0000-4000-8000-00000000dead';
  f _fn; r record; c record; vals text[]; try text[]; none text[]; idpos int[]; cur text; a0 text; b0 text; b1 text; got text; round int; i int; reached boolean; has_id boolean; ledger boolean; v text; w text; seeker uuid;
begin
  for f in select * from _fn where not callable order by sig loop
    -- No right to call it: the call itself must say so. The arguments hold values, because a call with only nulls may never run.
    vals := '{}';
    for i in 1..f.pronargs loop vals[i] := coalesce(pg_temp.first_value(f.types[i-1]), case when f.types[i-1] = 'uuid'::regtype then unknown end); end loop;
    r := pg_temp.call(f, vals, b_user, true);
    insert into _result values (f.sig, false, case when r.state = '42501' and r.answer like 'permission denied for function%' then 'refused' else 'fault' end, 'no right to call, but the call ran', vals, null);
  end loop;
  for f in select * from _fn where callable order by sig loop
    vals := '{}'; idpos := '{}';
    for i in 1..f.pronargs loop
      if f.types[i-1] = 'uuid'::regtype then vals[i] := unknown; idpos := idpos || i;
      elsif f.types[i-1] = 'uuid[]'::regtype then vals[i] := '{' || unknown || '}'; idpos := idpos || i;
      elsif i <= f.pronargs - f.pronargdefaults then vals[i] := pg_temp.first_value(f.types[i-1]);
      else vals[i] := null; end if;
    end loop;
    reached := false; none := vals;
    -- The person who looks for arguments: an Admin of A when there is an id to find, else B for its own organisation.
    seeker := case when cardinality(idpos) > 0 then a_user else b_user end;
    cur := pg_temp.ask(f, vals, seeker);
    if cardinality(idpos) > 0 then
      -- Two ids can be needed at once, so first fill every id from the table that the argument is named after.
      try := vals;
      foreach i in array idpos loop
        select x.id::text into v from _near n join _ids x on x.tbl = n.tbl where n.oid = f.oid and n.tbl like '%' || rtrim(regexp_replace(f.names[i], '^p_|_ids?$', '', 'g'), 'sy') || '%' order by n.d, length(n.tbl), n.tbl, x.n limit 1;
        if found then try[i] := case when f.types[i-1] = 'uuid[]'::regtype then '{' || v || '}' else v end; end if;
      end loop;
      got := pg_temp.ask(f, try, a_user);
      if got <> cur then vals := try; cur := got; end if;
    end if;
    for round in 1..3 loop
      if cardinality(idpos) > 0 then
        -- Ids of A: the company itself, then one row of each table that the function names (the nearest first).
        foreach i in array idpos loop
          continue when vals[i] not like '%' || unknown || '%';
          for c in select id from (select pg_temp.a() id, -1 d, '' tbl, 0 n union all select x.id, n.d, n.tbl, x.n from _near n cross join lateral (select id, _ids.n from _ids where tbl = n.tbl order by _ids.n limit case round when 1 then 1 else 4 end) x where n.oid = f.oid) q order by d, tbl, n limit 40 * round loop
            try := vals; try[i] := case when f.types[i-1] = 'uuid[]'::regtype then '{' || c.id || '}' else c.id::text end;
            got := pg_temp.ask(f, try, a_user);
            if got <> cur then vals := try; cur := got; exit; end if;
          end loop;
        end loop;
        none := vals;
        foreach i in array idpos loop none[i] := case when f.types[i-1] = 'uuid[]'::regtype then '{' || unknown || '}' else unknown end; end loop;
        a0 := pg_temp.ask(f, none, a_user);
        reached := a0 <> cur;
      end if;
      exit when reached or round = 3 or cardinality(idpos) = 0 and cur ~ '^(ok|42501)';
      -- The function may stop at another argument first: try the words that its own text compares with.
      for i in 1..f.pronargs loop
        continue when i = any(idpos) or i > f.pronargs - f.pronargdefaults;
        for v in select q.v from (select distinct m[1] from regexp_matches(f.prosrc, '''([A-Za-z][A-Za-z_ &-]{1,30})''', 'g') m where f.types[i-1] = 'text'::regtype
                                  union all select x from unnest(array['{}', '[{}]', '{"from":"2000-01-01","to":"2100-01-01"}']) x where f.types[i-1] = 'jsonb'::regtype
                                  union all select 'false' where f.types[i-1] = 'bool'::regtype) q(v) order by q.v limit 40 loop
          try := vals; try[i] := v; got := pg_temp.ask(f, try, seeker);
          if got <> cur then vals := try; cur := got; exit when got !~ '^(22|23|P0001)'; end if;
        end loop;
      end loop;
    end loop;
    has_id := cardinality(idpos) > 0; ledger := false;
    for attempt in 1..2 loop
      b0 := pg_temp.ask(f, none, b_user);
      r := pg_temp.call(f, vals, b_user, true); b1 := pg_temp.line(r.state, r.answer);
      v := 'pending'; w := b1;
      if r.touched is not null then v := 'fault'; w := 'changed ' || r.touched;
      elsif exists (select 1 from regexp_matches(coalesce(r.answer, ''), '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}', 'g') m join _ids on _ids.id = m[1]::uuid where position(m[1] in vals::text) = 0)
        then v := 'fault'; w := 'returned an id of A';
      elsif r.state = '42501' then v := 'refused';
      elsif not has_id then if r.state = 'ok' then v := 'own'; end if;
      elsif reached and (b1 = b0 or r.state = 'P0002') then v := 'refused'; end if;
      exit when v <> 'pending' or attempt = 2;
      try := pg_temp.made(f, vals, true); none := pg_temp.made(f, none, false);
      exit when try is null or try = vals;
      vals := try; has_id := vals <> none;
      ledger := f.prosrc ~ 'org_reads_erp_ledger';
      if ledger then perform pg_temp.ledger('disconnected'); end if;
      reached := has_id and pg_temp.ask(f, vals, a_user) <> pg_temp.ask(f, none, a_user);
    end loop;
    if ledger then perform pg_temp.ledger('active'); end if;
    insert into _result values (f.sig, true, v, w, vals, b1);
  end loop;

  -- Take A away and ask the functions without an id argument again: B's answer must not depend on A.
  set local session_replication_role = replica;
  for r in select k.oid::regclass::text tbl, t.tgname from pg_trigger t join pg_class k on k.oid = t.tgrelid
    where k.relnamespace = 'public'::regnamespace and t.tgenabled = 'A' and not t.tgisinternal loop
    execute format('alter table %s disable trigger %I', r.tbl, r.tgname); end loop;
  for r in select relname from _tables loop execute format('delete from public.%I where org_id = pg_temp.a()', r.relname); end loop;
  delete from public.organizations where id = pg_temp.a();
  delete from _held;  -- nothing of A is left to change
  set local session_replication_role = origin;
  for c in select x.sig, x.b_answer, x.vals from _result x where x.verdict = 'own' loop
    select * into f from _fn where sig = c.sig;
    b1 := pg_temp.ask(f, c.vals, b_user);
    if b1 <> c.b_answer then update _result set verdict = 'pending', why = 'the answer differs when A is gone' where sig = c.sig; end if;
  end loop;
end $$;

do $$ begin
  if (select string_agg(verdict, ',' order by sig) from _result where sig like 'iso_planted%') is distinct from 'fault,pending,fault' then
    raise exception 'isolation-functions: a planted function was not reported: %', (select string_agg(sig || '=' || verdict, ', ') from _result where sig like 'iso_planted%');
  end if;
  delete from _result where sig like 'iso_planted%';
end $$;
\if :{?dump}
select sig, verdict, why, vals from _result where callable order by verdict, sig;
\endif
select 'FAULT ' || sig || ': ' || why from _result where verdict = 'fault' order by sig;
select 'UNLISTED ' || sig || ': the check cannot judge it yet' from _result r where verdict = 'pending' and not exists (select 1 from _pending p where p.sig = r.sig) order by sig;
select 'GONE ' || sig || ': remove it from isolation-functions-pending.txt' from _pending p where not exists (select 1 from _fn f where f.sig = p.sig) order by sig;
select 'note: ' || sig || ' is judged now. Remove it from isolation-functions-pending.txt' from _pending join _result using (sig) where verdict in ('refused', 'own') and not sometimes order by sig;
select format('=== functions called: %s  judged: %s  pending: %s  faults: %s  unlisted: %s', count(*), count(*) filter (where verdict in ('refused', 'own')),
  count(*) filter (where verdict = 'pending'), count(*) filter (where verdict = 'fault'),
  count(*) filter (where verdict = 'pending' and not exists (select 1 from _pending p where p.sig = r.sig)) + (select count(*) from _pending p where not exists (select 1 from _fn f where f.sig = p.sig))) from _result r;
rollback;
