// Unit tests for the org-state restore and cleanup the AC-018 budget journey relies on (#2554).
/**
 * The journey changes org-wide rows (category map, feature switches, ERP binding). These tests pin that it
 * puts back exactly what it captured, touches nothing it did not capture, and never deletes shared rows.
 * Lives in `test/` because the vitest projects exclude `e2e/**`.
 */
import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { removeBudgetPushNotices, restoreOrgState, switchFeaturesOff, type OrgState } from '../e2e/serial/_budgetFixtureState';

type Row = Record<string, unknown>;
const ORG = 'org-1';
const PASSES = ['erp_sync', 'erp_purchases'];

/** An in-memory client: just the filters and writes the two helpers use. */
function fakeDb(tables: Record<string, Row[]>): SupabaseClient {
  const from = (table: string) => {
    const filters: Array<(row: Row) => boolean> = [];
    let write = (): void => {};
    const chain = {
      delete: () => {
        write = () => { tables[table] = (tables[table] ?? []).filter((row) => !filters.every((f) => f(row))); };
        return chain;
      },
      upsert: (input: Row | Row[], { onConflict }: { onConflict: string }) => {
        const keys = onConflict.split(',');
        write = () => {
          for (const row of [input].flat()) {
            const kept = (tables[table] ?? []).filter((old) => !keys.every((k) => old[k] === row[k]));
            tables[table] = [...kept, row];
          }
        };
        return chain;
      },
      eq: (key: string, value: unknown) => { filters.push((row) => row[key] === value); return chain; },
      in: (key: string, values: unknown[]) => { filters.push((row) => values.includes(row[key])); return chain; },
      contains: (key: string, part: Row) => {
        filters.push((row) => Object.entries(part).every(([k, v]) => (row[key] as Row)[k] === v));
        return chain;
      },
      then: (done: (value: { error: { message: string } | null }) => unknown) => {
        write();
        return Promise.resolve(done({ error: null }));
      },
    };
    return chain;
  };
  return { from } as unknown as SupabaseClient;
}

const priorMapRow = { id: 'map-1', org_id: ORG, category: 'Labor', erp_account: 'Wages', is_push_target: false, updated_by: 'user-9', updated_at: '2026-01-02T03:04:05Z' };
const otherMapRow = { id: 'map-2', org_id: ORG, category: 'Travel', erp_account: 'Travel', is_push_target: true, updated_by: null, updated_at: '2026-01-01T00:00:00Z' };
const priorBinding = { org_id: ORG, external_tier: 'erpnext', version_major: 15, config: { company: 'Prior' } };
const priorFeature = { org_id: ORG, feature_key: 'erp_sync', enabled: true };
const prior: OrgState = { binding: priorBinding, map: [priorMapRow], features: [priorFeature] };

const mutated = () => ({
  budget_category_account_map: [otherMapRow, { id: 'own-1', org_id: ORG, category: 'Labor', erp_account: 'Salary' }] as Row[],
  external_org_bindings: [{ org_id: ORG, external_tier: 'erpnext', version_major: 16 }] as Row[],
  erp_sweep_lock: [] as Row[],
});

describe('#2554 restoreOrgState', () => {
  it('puts back the complete prior rows and removes only the journey\'s own map rows', async () => {
    const tables = mutated();
    const ownerSql: string[] = [];
    await restoreOrgState(fakeDb(tables), { ownerSql: (sql) => { ownerSql.push(sql); }, orgId: ORG, featureKeys: PASSES, prior, ownMapRowIds: ['own-1'] });
    expect(tables.budget_category_account_map).toEqual([otherMapRow, priorMapRow]);
    // The switch that existed is written back; the one the journey added is deleted. Nothing else is named.
    expect(ownerSql).toHaveLength(2);
    expect(ownerSql[0]).toContain(JSON.stringify([priorFeature]));
    expect(ownerSql[1]).toBe(`delete from public.org_features where org_id = '${ORG}' and feature_key in ('erp_purchases');`);
    expect(tables.external_org_bindings).toEqual([priorBinding]);
  });

  it('changes nothing when setup failed before the prior state was captured', async () => {
    const tables = mutated();
    const ownerSql: string[] = [];
    await restoreOrgState(fakeDb(tables), { ownerSql: (sql) => { ownerSql.push(sql); }, orgId: ORG, featureKeys: PASSES, prior: undefined, ownMapRowIds: [] });
    expect(tables).toEqual(mutated());
    expect(ownerSql).toEqual([]);
  });

  it('restores cleanly when setup failed after the capture but before the prior map rows were removed', async () => {
    const tables = { ...mutated(), budget_category_account_map: [otherMapRow, priorMapRow] as Row[] };
    const ownerSql: string[] = [];
    await restoreOrgState(fakeDb(tables), { ownerSql: (sql) => { ownerSql.push(sql); }, orgId: ORG, featureKeys: PASSES, prior, ownMapRowIds: [] });
    expect(tables.budget_category_account_map).toEqual([otherMapRow, priorMapRow]);
  });

  it('still restores the map and the binding when the feature restore fails, and reports the failure', async () => {
    const tables = mutated();
    await expect(restoreOrgState(fakeDb(tables), { ownerSql: () => { throw new Error('org_features refused'); }, orgId: ORG, featureKeys: PASSES, prior, ownMapRowIds: ['own-1'] }))
      .rejects.toThrow('org_features refused');
    expect(tables.budget_category_account_map).toEqual([otherMapRow, priorMapRow]);
    expect(tables.external_org_bindings).toEqual([priorBinding]);
  });
});

describe('#2554 switchFeaturesOff', () => {
  it('writes a disabled row for each pass and lets a refused write stop the setup', () => {
    const ownerSql: string[] = [];
    switchFeaturesOff((sql) => { ownerSql.push(sql); }, ORG, PASSES);
    expect(ownerSql.join()).toContain(JSON.stringify(PASSES.map((feature_key) => ({ org_id: ORG, feature_key, enabled: false }))));
    expect(() => switchFeaturesOff(() => { throw new Error('refused'); }, ORG, PASSES)).toThrow('refused');
  });
});

describe('#2554 removeBudgetPushNotices', () => {
  it('removes the notices of the given version and leaves every other notice', async () => {
    const notice = (action_required: string, versionId: string): Row => ({ org_id: ORG, metadata: { action_required, versionId } });
    const tables = { notifications: [notice('budget-push-failed', 'own'), notice('budget-push-failed', 'someone-else'), notice('other', 'own')] };
    await removeBudgetPushNotices(fakeDb(tables), ORG, 'own');
    expect(tables.notifications).toEqual([notice('budget-push-failed', 'someone-else'), notice('other', 'own')]);
  });
});
