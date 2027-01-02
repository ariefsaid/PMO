/**
 * #3952: who changes the short name and the type of a work order after issue. The lists below are READ from the body of
 * `set_work_order_type_short_name` (migration 3183), so a change of the database rule turns this test red.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILT_IN_ROLES } from './builtInRoles';
import { LIGHT_ROLE_KEYS } from './lightAccount';
import { can, type Role } from './policy';

const sql = readFileSync(join(process.cwd(), '../supabase/migrations/3183_work_order_types_and_line_columns.sql'), 'utf8');
const body = sql.slice(sql.indexOf('create function public.set_work_order_type_short_name'), sql.indexOf('revoke all on function public.set_work_order_type_short_name'));
const levels = [...(/auth_role\(\) not in \(([^)]*)\)/.exec(body)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1]);
const jobRoles = [...body.matchAll(/actor_holds_job_role\('([^']+)'\)/g)].map((m) => m[1]);

const ROLES: Role[] = ['Admin', 'Executive', 'Project Manager', 'Finance', 'Engineer'];
const KEYS = [null, ...BUILT_IN_ROLES.map((role) => role.key)];
/** The database rule in words: no light account; then one of the access levels, or a holder of the named job role (2837: a Lead Engineer holds the engineer key). */
const databaseAdmits = (role: Role, key: string | null) =>
  !(LIGHT_ROLE_KEYS as readonly (string | null)[]).includes(key)
  && (levels.includes(role) || jobRoles.some((held) => key === held || (held === 'engineer' && key === 'lead_engineer')));

describe('workOrderNameType.edit (#3952)', () => {
  it('refuses an inactive member', () => {
    expect(can('edit', 'workOrderNameType', { realRole: 'Project Manager', activeMember: false })).toBe(false);
  });

  it('reads the rule it is compared with from the migration', () => {
    expect(levels).toEqual(['Admin', 'Executive', 'Project Manager', 'Finance']);
    expect(jobRoles).toEqual(['engineer']);
    expect(body).toContain('perform public.assert_not_light()');
  });

  it.each(ROLES.flatMap((role) => KEYS.map((key) => [role, key] as const)))('%s with the job role %s: the screen offers it exactly when the database accepts it', (role, key) => {
    expect(can('edit', 'workOrderNameType', { realRole: role, builtInRoleKey: key })).toBe(databaseAdmits(role, key));
  });

  it.each(['Draft', 'Issued', 'Closed', 'Cancelled'])('has no status test: %s', (status) => {
    expect(can('edit', 'workOrderNameType', { realRole: 'Project Manager', record: { status } })).toBe(true);
    expect(can('edit', 'workOrderNameType', { realRole: 'Engineer', record: { status } })).toBe(false);
  });

  it('is the rule of creating a work order, for every role at its own access level', () => {
    for (const { key, base } of BUILT_IN_ROLES) {
      const ctx = { realRole: base, builtInRoleKey: key };
      expect([key, can('edit', 'workOrderNameType', ctx)]).toEqual([key, can('create', 'workOrder', ctx)]);
    }
  });
});
