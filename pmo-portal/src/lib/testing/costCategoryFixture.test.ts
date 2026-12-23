import { describe, expect, it } from 'vitest';
import { equipmentCost, seedPostedCategoryClaim } from '../../../e2e/support/jobFixtures';

function fixtureDb() {
  const inserts: Record<string, Record<string, unknown>[]> = {};
  const writes = (table: string, row: Record<string, unknown>) => {
    (inserts[table] ??= []).push(row);
    const id = table === 'expense_claims' ? 'claim-1' : table === 'equipment_assets' ? 'asset-1' : 'budget-1';
    return { select: () => ({ single: async () => ({ data: { id }, error: null }) }), error: null };
  };
  const db = { from: (table: string) => ({
    insert: (row: Record<string, unknown>) => writes(table, row),
    upsert: (row: Record<string, unknown>) => writes(table, row),
    update: () => ({ eq: async () => ({ error: null }) }),
  }) };
  return { db, inserts };
}

describe('cost category journey fixtures', () => {
  it('authors equipment for the engineer whose own record must be visible', async () => {
    const { db, inserts } = fixtureDb();
    await equipmentCost(db as never, 'cost', 'project-1', 100, [{ woId: 'wo-1', day: '2026-11-10', hours: 3, authorId: 'engineer-1' }]);
    expect(inserts.equipment_usage_entries[0]).toMatchObject({ author_id: 'engineer-1', work_order_id: 'wo-1', quantity: 3, status: 'Approved' });
    expect(inserts.equipment_usage_entries[0].approver_id).not.toBe('engineer-1');
  });
  it('seeds the approved claim with its pushed approval posting for ledger-mode inclusion', async () => {
    const { db, inserts } = fixtureDb();
    const id = await seedPostedCategoryClaim(db as never, { projectId: 'project-1', workOrderId: 'wo-1', claimantId: 'engineer-1', approverId: 'pm-1', title: 'cost' });
    expect(id).toBe('claim-1');
    expect(inserts.expense_claims[0]).toMatchObject({ work_order_id: 'wo-1', status: 'Approved', amount: 125, currency: 'USD' });
    expect(inserts.expense_posting_erp_mirror[0]).toMatchObject({ claim_id: 'claim-1', posting: 'approval', posting_identity: 'claim-1:approval', push_state: 'pushed' });
  });
});
