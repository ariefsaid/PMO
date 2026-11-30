/**
 * Read-budget round (1 Dec): the new-procurement screen starts the form's reads when a type is chosen, not on the choice list.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Role } from '@/src/auth/AuthContext';
import { ReadsHarness } from '@/test/readInventory';
import { recordReads } from '@/test/readCalls';
import ProcurementCreate from './ProcurementCreate';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function settle(calls: { length: number }) {
  let last = -1; let stable = 0;
  for (let i = 0; i < 200 && stable < 30; i++) { await new Promise((r) => setTimeout(r, 50)); stable = calls.length === last ? stable + 1 : 0; last = calls.length; }
}
const names = (calls: { name: string }[]) => calls.map((c) => c.name);

describe('the new-procurement screen', () => {
  it('Admin on the choice list reads none of the form’s pickers or lists', async () => {
    const calls = recordReads();
    render(<ReadsHarness role={'Admin' as Role} path="/procurement/new" route="/procurement/new"><ProcurementCreate /></ReadsHarness>);
    await screen.findByText('A new need');
    await settle(calls);
    for (const absent of ['rest/projects', 'rest/stock_items', 'rest/cost_disciplines', 'rest/rpc/get_purchase_line_planning']) expect(names(calls)).not.toContain(absent);
    expect(calls.filter((c) => c.name === 'rest/companies')).toEqual([]);
  }, 60_000);

  it('choosing a new need starts the project and supplier lists and the stock list', async () => {
    const calls = recordReads();
    render(<ReadsHarness role={'Admin' as Role} path="/procurement/new" route="/procurement/new"><ProcurementCreate /></ReadsHarness>);
    fireEvent.click(await screen.findByText('A new need'));
    await waitFor(() => {
      expect(names(calls)).toContain('rest/projects');
      expect(names(calls)).toContain('rest/stock_items');
      expect(calls.some((c) => c.name === 'rest/companies')).toBe(true);
    });
  }, 60_000);

  it('an Engineer, who has one choice, starts on the form and reads its lists at once', async () => {
    const calls = recordReads();
    render(<ReadsHarness role={'Engineer' as Role} path="/procurement/new" route="/procurement/new"><ProcurementCreate /></ReadsHarness>);
    await waitFor(() => expect(names(calls)).toContain('rest/projects'));
    await settle(calls);
    expect(names(calls)).toContain('rest/stock_items');
  }, 60_000);
});
