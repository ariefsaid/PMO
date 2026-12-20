/**
 * Read-budget round (1 Dec): what the procurement list asks the data client for on open, counted at the request layer.
 * Only the reads that must not start (or must start) are named; the list itself and its linked documents are not asserted here.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Role } from '@/src/auth/AuthContext';
import { ReadsHarness } from '@/test/readInventory';
import { recordReads } from '@/test/readCalls';
import ProcurementPage from './Procurement';

// test/setup.ts stubs both job-role hooks (answer: no); the real reads are what this file counts.
vi.unmock('@/src/hooks/useOrderJobRoles');
vi.unmock('@/src/hooks/usePurchaseCaseRead');

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function open(role: Role) {
  const calls = recordReads();
  render(<ReadsHarness role={role} path="/procurement" route="/procurement"><ProcurementPage /></ReadsHarness>);
  await waitFor(() => expect(calls.some((c) => c.name === 'rest/procurements' || c.name === 'rest/rpc/purchase_list_page')).toBe(true));
  let last = -1; let stable = 0;
  for (let i = 0; i < 200 && stable < 30; i++) { await new Promise((r) => setTimeout(r, 50)); stable = calls.length === last ? stable + 1 : 0; last = calls.length; }
  return calls;
}
const names = (calls: { name: string }[]) => calls.map((c) => c.name);

describe('the procurement list on open', () => {
  it('opens the Project Manager list with one scoped first-page read', async () => {
    const calls = await open('Project Manager');
    const listReads = calls.filter((c) => ['rest/rpc/purchase_list_page', 'rest/projects', 'rest/procurements', 'rest/rpc/actor_may_order_purchases', 'rest/rpc/actor_may_read_purchase_cases'].includes(c.name));
    expect(listReads.map((c) => c.name)).toEqual(['rest/rpc/purchase_list_page']);
  }, 60_000);
  it('Admin reads no job-role answer (they narrow only an Engineer’s or a Project Manager’s rows) and no import reference list', async () => {
    const calls = await open('Admin');
    expect(names(calls)).not.toContain('rest/rpc/actor_may_order_purchases');
    expect(names(calls)).not.toContain('rest/rpc/actor_may_read_purchase_cases');
    expect(names(calls)).not.toContain('rest/projects');
    expect(calls.filter((c) => c.name === 'rest/companies')).toEqual([]);
  }, 60_000);

  it('Engineer still reads both job-role answers', async () => {
    const names_ = names(await open('Engineer'));
    expect(names_).toContain('rest/rpc/actor_may_order_purchases');
    expect(names_).toContain('rest/rpc/actor_may_read_purchase_cases');
  }, 60_000);

  it('opening Export & import reads the project and supplier lists the import wizards need', async () => {
    const calls = await open('Admin');
    fireEvent.click(screen.getByRole('button', { name: /export & import/i }));
    await waitFor(() => {
      expect(names(calls)).toContain('rest/projects');
      expect(calls.some((c) => c.name === 'rest/companies')).toBe(true);
    });
  }, 60_000);
});
