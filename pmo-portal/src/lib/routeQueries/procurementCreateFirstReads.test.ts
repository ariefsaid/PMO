import { QueryClient, type QueryKey } from '@tanstack/react-query';
import { expect, it } from 'vitest';
import { PAGE_FIRST_READ_PATHS, RECORD_FIRST_READ } from './pageFirstReadPaths';
import { PAGES, RECORDS, startPageFirstReads } from './pageFirstReads';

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
});
it('a person who first chooses what they have starts no list', async () => {
  expect(await reads('/procurement/new', 'Admin')).toEqual([]);
});
it('every page with early reads is also in the list that starts them', () => {
  // The project list and the project pages have their own branch in prefetchPrimaryRoute.
  expect(Object.keys(PAGES).filter((path) => path !== '/projects' && !PAGE_FIRST_READ_PATHS.includes(path))).toEqual([]);
  expect(Object.keys(RECORDS).filter((base) => base !== '/projects/' && !RECORD_FIRST_READ.test(`${base}60000000-0000-0000-0000-000000000005`))).toEqual([]);
});
