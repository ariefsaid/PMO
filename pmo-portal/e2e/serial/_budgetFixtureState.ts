// @e2e-isolation: serial — restores the org-wide rows a budget journey changed; it never removes a row the journey did not create.
import type { SupabaseClient } from '@supabase/supabase-js';

type Row = Record<string, unknown>;

/** Runs SQL as the database owner: `org_features` gives the service role SELECT only. Throws when the SQL fails. */
type OwnerSql = (sql: string) => void;

const literal = (value: string): string => `'${value.replace(/'/g, "''")}'`;

/** Write complete `org_features` rows, over any row already there. */
function writeFeatures(ownerSql: OwnerSql, rows: Row[]): void {
  ownerSql(`insert into public.org_features (org_id, feature_key, enabled, updated_at, updated_by)
    select org_id, feature_key, enabled, coalesce(updated_at, now()), updated_by
    from jsonb_populate_recordset(null::public.org_features, ${literal(JSON.stringify(rows))}::jsonb)
    on conflict (org_id, feature_key) do update
    set enabled = excluded.enabled, updated_at = excluded.updated_at, updated_by = excluded.updated_by;`);
}

/** Switch the sweep passes the journey does not exercise off for the org. */
export function switchFeaturesOff(ownerSql: OwnerSql, orgId: string, featureKeys: string[]): void {
  writeFeatures(ownerSql, featureKeys.map((feature_key) => ({ org_id: orgId, feature_key, enabled: false })));
}

/** The org-wide rows a budget journey changes, captured complete (every column) before the first change. */
export interface OrgState {
  binding: Row | null;
  map: Row[];
  features: Row[];
}

/** Remove the push-failure notices of ONE budget version; other budgets' notices are not the journey's to delete. */
export async function removeBudgetPushNotices(admin: SupabaseClient, orgId: string, versionId: string): Promise<void> {
  await admin.from('notifications').delete().eq('org_id', orgId)
    .contains('metadata', { action_required: 'budget-push-failed', versionId });
}

/**
 * Put the captured rows back verbatim. No capture means the journey changed nothing yet, so nothing is touched.
 * Every step runs even when an earlier one failed; the failures are reported together at the end.
 */
export async function restoreOrgState(
  admin: SupabaseClient,
  { ownerSql, orgId, featureKeys, prior, ownMapRowIds }: { ownerSql: OwnerSql; orgId: string; featureKeys: string[]; prior: OrgState | undefined; ownMapRowIds: string[] },
): Promise<void> {
  if (!prior) return;
  const failures: string[] = [];
  const step = async (name: string, write: () => PromiseLike<{ error: { message: string } | null }> | void): Promise<void> => {
    try {
      const error = (await write())?.error;
      if (error) failures.push(`${name}: ${error.message}`);
    } catch (error) {
      failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  await step('sweep lock', () => admin.from('erp_sweep_lock').delete().eq('org_id', orgId));
  if (prior.features.length) await step('feature restore', () => writeFeatures(ownerSql, prior.features));
  const added = featureKeys.filter((key) => !prior.features.some((row) => row.feature_key === key));
  if (added.length) {
    await step('feature cleanup', () => ownerSql(
      `delete from public.org_features where org_id = ${literal(orgId)} and feature_key in (${added.map(literal).join(', ')});`,
    ));
  }
  if (ownMapRowIds.length) await step('category-map cleanup', () => admin.from('budget_category_account_map').delete().in('id', ownMapRowIds));
  // By id, not a plain insert: setup can fail after the capture but before the prior rows were removed.
  if (prior.map.length) await step('category-map restore', () => admin.from('budget_category_account_map').upsert(prior.map, { onConflict: 'id' }));
  await step('binding restore', () => (prior.binding
    ? admin.from('external_org_bindings').upsert(prior.binding, { onConflict: 'org_id,external_tier' })
    : admin.from('external_org_bindings').delete().eq('org_id', orgId).eq('external_tier', 'erpnext')));

  if (failures.length) throw new Error(`fixture restore failed — ${failures.join('; ')}`);
}
