import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

it('computes project costs once within the performance reader, including expense lines', () => {
  const dir = join(process.cwd(), '../supabase/migrations');
  const definitions = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().flatMap((f) => {
    const sql = readFileSync(join(dir, f), 'utf8');
    return [...sql.matchAll(/create\s+or\s+replace\s+function\s+public\.get_work_order_performance\s*\([^]*?\$\$;/gi)].map((m) => m[0]);
  });
  const latest = definitions.at(-1);
  expect(latest).toBeDefined();
  expect([...latest!.matchAll(/public\.work_order_cost_amounts\s*\(p_project_id\)/gi)]).toHaveLength(1);
  expect(latest).toMatch(/cost_source\s+as\s+materialized/i);
});

it('keeps the predecessor calculation and supplies a guarded rollback', () => {
  const dir = join(process.cwd(), '../supabase/migrations');
  const prior = readFileSync(join(dir, '2755_org_day_remainder.sql'), 'utf8');
  const up = readFileSync(join(dir, '3021_performance_cost_single_read.sql'), 'utf8');
  const down = readFileSync(join(dir, 'rollback/3021_performance_cost_single_read_down.sql'), 'utf8');
  const definition = /create\s+or\s+replace\s+function\s+public\.get_work_order_performance\s*\([^]*?\$\$;/i;
  const baseline = prior.match(definition)?.[0];
  const changed = up.match(definition)?.[0];
  expect(baseline).toBeDefined();
  expect(changed?.replace('  with cost_source as materialized (\n    select * from public.work_order_cost_amounts(p_project_id)\n  ), costs as materialized (', '  with costs as materialized (').replaceAll('from cost_source c', 'from public.work_order_cost_amounts(p_project_id) c')).toBe(baseline);
  expect(down).toContain('rollback refused: performance reader is not the 3021 definition');
  expect(down.match(definition)?.[0]).toBe(baseline);
});

it('bundles the gated project costs once for both private server consumers', () => {
  const sql = readFileSync(join(process.cwd(), '../supabase/migrations/3021_performance_cost_single_read.sql'), 'utf8');
  expect(sql).toMatch(/create\s+function\s+public\.work_order_cost_tab_bundle\s*\(/i);
  expect(sql).toMatch(/revoke\s+all\s+on\s+function\s+public\.work_order_idle_cost_from_input/i);
  expect(sql).toMatch(/revoke\s+all\s+on\s+function\s+public\.work_order_performance_from_input/i);
});

it('refuses a field account before the bundle enters section result handling', () => {
  const sql = readFileSync(join(process.cwd(), '../supabase/migrations/3021_performance_cost_single_read.sql'), 'utf8');
  const bundle = sql.match(/create function public\.work_order_cost_tab_bundle\([^]*?end \$\$;/i)?.[0];
  expect(bundle).toBeDefined();
  const guard = bundle!.indexOf('perform public.assert_not_light();');
  const handling = bundle!.indexOf('begin\n    select coalesce(jsonb_agg(to_jsonb(c)');
  expect(guard).toBeGreaterThan(-1);
  expect(handling).toBeGreaterThan(-1);
  expect(guard).toBeLessThan(handling);
});

it('retains the original idle and performance gates and calculations inside the private helpers', () => {
  const dir = join(process.cwd(), '../supabase/migrations');
  const original = readFileSync(join(dir, '2768_pm_reads_own_project_money.sql'), 'utf8');
  const sql = readFileSync(join(dir, '3021_performance_cost_single_read.sql'), 'utf8');
  const idle = original.match(/CREATE OR REPLACE FUNCTION public\.work_order_idle_cost\(p_project_id uuid\)[^]*?end \$function\$;/i)?.[0];
  const idleHelper = sql.match(/create function public\.work_order_idle_cost_from_input\([^]*?end \$function\$;/i)?.[0];
  const performance = sql.match(/create or replace function public\.get_work_order_performance\([^]*?end \$\$;/i)?.[0];
  const performanceHelper = sql.match(/create function public\.work_order_performance_from_input\([^]*?end \$\$;/i)?.[0];
  const propagation = "  if p_cost_error is not null then\n    raise exception using errcode = (p_cost_error->>'code'), message = (p_cost_error->>'message'),\n      detail = coalesce(p_cost_error->>'details', ''), hint = coalesce(p_cost_error->>'hint', '');\n  end if;\n";
  expect(idleHelper?.replace('create function public.work_order_idle_cost_from_input(p_project_id uuid, p_cost jsonb, p_cost_error jsonb)', 'CREATE OR REPLACE FUNCTION public.work_order_idle_cost(p_project_id uuid)').replace('STABLE SECURITY INVOKER', 'STABLE SECURITY DEFINER').replace(propagation, '').replace('from jsonb_to_recordset(p_cost) as c(source text, work_order_id uuid, amount text, reason text, quantity numeric, quantity_unit text, labour_class_id uuid)', 'from public.work_order_cost_amounts(p_project_id) c')).toBe(idle);
  expect(performanceHelper?.replace('create function public.work_order_performance_from_input(p_project_id uuid, p_as_of date, p_cost jsonb, p_cost_error jsonb)', 'create or replace function public.get_work_order_performance(p_project_id uuid, p_as_of date default null)').replace('security invoker', 'security definer').replace(propagation, '').replace('select * from jsonb_to_recordset(p_cost) as c(source text, record_id uuid, work_order_id uuid, occurred_on date, currency text, amount text, reason text)', 'select * from public.work_order_cost_amounts(p_project_id)')).toBe(performance);
});

it('uses only the gated server reader and never accepts client-supplied cost amounts', () => {
  const sql = readFileSync(join(process.cwd(), '../supabase/migrations/3021_performance_cost_single_read.sql'), 'utf8');
  const bundle = sql.match(/create function public\.work_order_cost_tab_bundle\([^]*?end \$\$;/i)?.[0];
  expect(bundle).toBeDefined();
  expect([...bundle!.matchAll(/public\.work_order_cost_amounts\s*\(p_project_id\)/gi)]).toHaveLength(1);
  const args = bundle!.split(') returns jsonb')[0];
  expect(args).not.toMatch(/jsonb|p_cost\b/i);
  expect(bundle).toMatch(/security definer/i);
  expect(bundle).toMatch(/'costAmounts'[^]*'idleCost'[^]*'performance'/);
});
