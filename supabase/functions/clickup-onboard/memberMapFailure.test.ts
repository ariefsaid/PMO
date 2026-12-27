import { assertEquals } from 'jsr:@std/assert@1';
import { captureMaps } from './index.ts';

const listBody = { statuses: [
  { status: 'to do', type: 'open' }, { status: 'in progress', type: 'custom' }, { status: 'blocked', type: 'custom' }, { status: 'done', type: 'done' }, { status: 'closed', type: 'closed' },
] };
const fetchImpl = (async (url: string | URL | Request) => {
  const u = String(url);
  if (u.endsWith('/member')) return new Response(JSON.stringify({ err: 'forbidden' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
  return new Response(JSON.stringify(listBody), { status: 200, headers: { 'Content-Type': 'application/json' } });
}) as typeof fetch;

Deno.test('#3805 a failed member read is reported, not saved as a good empty map', async () => {
  const maps = await captureMaps({ fetchImpl, token: 't' }, 'list-1', {} as never, 'org-1');
  assertEquals(maps.memberMapFailed, true);
  assertEquals(maps.memberMap, { pmoToClickUp: {}, clickUpToPmo: {} });
});
