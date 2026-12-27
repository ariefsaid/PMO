import { QueryClient, type QueryKey } from '@tanstack/react-query';
import { expect, it } from 'vitest';
import { startPageFirstReads } from './pageFirstReads';

async function reads(path: string, role: 'Admin' | 'Engineer') {
  const client = new QueryClient();
  client.setQueryData(['orgFeatures', 'own', 'o1'], { display: { procurement: true } });
  const started: QueryKey[] = [];
  const url = new URL(path, 'https://app.test');
  await startPageFirstReads(client, { userId: 'u1', orgId: 'o1', role, profileRole: role, isCurrent: () => true }, url.pathname, async ({ queryKey }) => { started.push(queryKey); }, url.searchParams);
  return started.map((key) => key[0]);
}

it('the purchase form starts its project and supplier lists with the page (#3785)', async () => {
  expect(await reads('/procurement/new', 'Engineer')).toEqual(['projects', 'companies']);
  expect(await reads('/procurement/new?have=need', 'Admin')).toEqual(['projects', 'companies']);
});
it('a person who first chooses what they have starts no list, and "new" is never read as a record', async () => {
  expect(await reads('/procurement/new', 'Admin')).toEqual([]);
  expect(await reads('/companies/new', 'Admin')).toEqual([]);
});
it('a record address still starts its record', async () => {
  expect(await reads('/procurement/60000000-0000-0000-0000-000000000005', 'Admin')).toHaveLength(1);
});
