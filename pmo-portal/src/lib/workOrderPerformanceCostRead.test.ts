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
