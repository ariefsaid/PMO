begin;
select plan(3);
select has_function('public', 'my_home_needs', array['user_role','boolean']::text[]);
select is((select prosecdef from pg_proc where oid = 'public.my_home_needs(user_role,boolean)'::regprocedure), false, 'home read keeps caller privileges');
set local role authenticated;
select throws_ok('select public.my_home_needs()', '42501');
rollback;
