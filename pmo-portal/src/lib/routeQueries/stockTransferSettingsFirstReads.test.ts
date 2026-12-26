import { QueryClient, type QueryKey } from '@tanstack/react-query';
import { expect, it } from 'vitest';
import { startPageFirstReads } from './pageFirstReads';

/** The reads that start with the page, for an organisation whose transfers use this mode. */
async function reads(mode: string, role: 'Admin' | 'Finance') {
  const client = new QueryClient();
  const started: QueryKey[] = [];
  await startPageFirstReads(client, { userId: 'u1', orgId: 'o1', role, profileRole: role, isCurrent: () => true }, '/administration/stock-transfers', async ({ queryKey }) => {
    started.push(queryKey);
    if (queryKey[0] === 'stock-transfer-settings') client.setQueryData(queryKey, { mode });
  });
  return started.map((key) => key[0]);
}

it('the stock transfer settings start their reads with the page (#3785)', async () => {
  expect(await reads('two_step', 'Admin')).toEqual(['stock-warehouses', 'stock-transfer-settings', 'stock-items', 'stock-transfers']);
});
it('one-step transfers do not read the lists that only two-step transfers show', async () => {
  expect(await reads('one_step', 'Admin')).toEqual(['stock-warehouses', 'stock-transfer-settings']);
});
it('a person who cannot change stock settings starts nothing early', async () => {
  expect(await reads('two_step', 'Finance')).toEqual([]);
});
