import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

// The rollback of 3223 gives each of its five reads the body that the read had before 3223.
const DOWN = 'rollback/3223_work_order_labour_start_down.sql';

function body(file: string, name: string): string {
  const sql = readFileSync(resolve(__dirname, '../../../supabase/migrations', file), 'utf8');
  const found = [...sql.matchAll(new RegExp(`create (?:or replace )?function public\\.${name}\\([\\s\\S]*?\\bas\\s+(\\$\\w*\\$)([\\s\\S]*?)\\1`, 'gi'))];
  expect(found, `${file}: one definition of ${name}`).toHaveLength(1);
  return found[0][2].split('\n').map((line) => line.trim()).filter(Boolean).join('\n');
}

it.each([
  ['work_order_cost_amounts', '3206_work_order_cost_masked_labour.sql'],
  ['work_order_cost_amounts_unrounded', '3112_project_cost_complete.sql'],
  ['work_order_cost_category_rollup', '3043_work_order_cost_category_mapping.sql'],
  ['work_order_dashboard_costs', '3085_board_cost_skips_projects_without_cost.sql'],
  ['project_work_order_panels', '3042_work_order_plan_readers_count_total_once.sql'],
])('the rollback of 3223 restores %s as %s defines it', (name, prior) => {
  expect(body(DOWN, name)).toBe(body(prior, name));
});
