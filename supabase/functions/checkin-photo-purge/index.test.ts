import { handleCheckinPhotoPurgeRequest } from './index.ts';

function assertEquals(actual: unknown, expected: unknown, msg = ''): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${msg} expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
  }
}

const SUPA = 'https://pmo-3237-test.supabase.co';
const SECRET = 'synthetic-purge-secret';
function setEnv(env: Record<string, string | null>) {
  for (const [k, v] of Object.entries(env)) { if (v === null) Deno.env.delete(k); else Deno.env.set(k, v); }
}
const BASE_ENV = { SUPABASE_URL: SUPA, SUPABASE_SERVICE_ROLE_KEY: 'synthetic-service-key', CHECKIN_PHOTO_PURGE_SECRET: SECRET };
const req = (auth: string | null = `Bearer ${SECRET}`) =>
  new Request('https://fn.test/checkin-photo-purge', { method: 'POST', headers: auth ? { Authorization: auth } : {} });
const j = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });

type Call = { url: URL; method: string; body: any };
type Mock = {
  /** Paths due, per kind, listed in order; each list call takes up to 200 of the not yet removed ones. */
  due: { expired: string[]; orphan: string[] };
  /** Storage delete answers 500 for a call that holds one of these paths. */
  failPaths?: string[];
  /** Paths the clear function reports as cleared (default: all it is given). */
  clearOnly?: string[];
};
async function withMocks(m: Mock, run: (calls: Call[]) => Promise<void>) {
  const prior = globalThis.fetch;
  const calls: Call[] = [];
  const removed = new Set<string>();
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const r = input instanceof Request ? input : undefined;
    const url = new URL(r?.url ?? String(input));
    const raw = init?.body ?? (r ? await r.clone().text() : undefined);
    const body = typeof raw === 'string' && raw ? JSON.parse(raw) : undefined;
    const method = (init?.method ?? r?.method ?? 'GET').toUpperCase();
    calls.push({ url, method, body });
    if (url.pathname === '/rest/v1/rpc/checkin_photos_due') {
      const list = m.due[body.p_kind as 'expired' | 'orphan'].filter((p) => !removed.has(p) || (m.clearOnly && body.p_kind === 'expired' && !m.clearOnly.includes(p)));
      return j(list.slice(0, body.p_limit).map((path) => ({ path })));
    }
    if (url.pathname === '/rest/v1/rpc/checkin_photo_clear') {
      const only = body.p_paths.filter((p: string) => !m.clearOnly || m.clearOnly.includes(p));
      return j(only.length);
    }
    if (url.pathname === '/storage/v1/object/checkin-photos' && method === 'DELETE') {
      const paths: string[] = body?.prefixes ?? [];
      if (paths.some((p) => (m.failPaths ?? []).includes(p))) return j({ message: 'boom' }, 500);
      paths.forEach((p) => removed.add(p));
      return j(paths.map((name) => ({ name })));
    }
    throw new Error(`Unexpected fetch ${method} ${url.href}`);
  };
  try { await run(calls); } finally { globalThis.fetch = prior; }
}
const deletes = (calls: Call[]) => calls.filter((c) => c.method === 'DELETE').map((c) => c.body.prefixes);
const clears = (calls: Call[]) => calls.filter((c) => c.url.pathname.endsWith('checkin_photo_clear')).map((c) => c.body.p_paths);
const lists = (calls: Call[]) => calls.filter((c) => c.url.pathname.endsWith('checkin_photos_due')).length;
const many = (n: number, prefix: string) => Array.from({ length: n }, (_, i) => `org/user/${prefix}${i}.jpg`);

Deno.test('3237: an expired batch is deleted with one Storage call, then its paths are cleared with one call', async () => {
  setEnv(BASE_ENV);
  await withMocks({ due: { expired: ['org/user/a.jpg', 'org/user/b.jpg'], orphan: [] } }, async (calls) => {
    const res = await handleCheckinPhotoPurgeRequest(req());
    assertEquals(res.status, 200);
    assertEquals(await res.json(), { ok: true, deleted: 2, failed: 0 });
    assertEquals(deletes(calls), [['org/user/a.jpg', 'org/user/b.jpg']]);
    assertEquals(clears(calls), [['org/user/a.jpg', 'org/user/b.jpg']]);
    const order = calls.map((c) => (c.method === 'DELETE' ? 'delete' : c.url.pathname.endsWith('checkin_photo_clear') ? 'clear' : 'list'));
    assertEquals(order, ['list', 'delete', 'clear', 'list', 'list']);
  });
});

Deno.test('3237: 3000 photos are taken in batches of 200, one delete call and one clear call per batch', async () => {
  setEnv(BASE_ENV);
  await withMocks({ due: { expired: many(3000, 'e'), orphan: [] } }, async (calls) => {
    const res = await handleCheckinPhotoPurgeRequest(req());
    assertEquals(await res.json(), { ok: true, deleted: 3000, failed: 0 });
    assertEquals(deletes(calls).length, 15);
    assertEquals(deletes(calls).every((b) => b.length === 200), true);
    assertEquals(clears(calls).length, 15);
  });
});

Deno.test('3237: an unused old upload is deleted and no path is cleared', async () => {
  setEnv(BASE_ENV);
  await withMocks({ due: { expired: [], orphan: ['org/user/unused.jpg'] } }, async (calls) => {
    assertEquals(await (await handleCheckinPhotoPurgeRequest(req())).json(), { ok: true, deleted: 1, failed: 0 });
    assertEquals(deletes(calls), [['org/user/unused.jpg']]);
    assertEquals(clears(calls), []);
  });
});

Deno.test('3237: a failed Storage call clears nothing, stops that kind and does not loop', async () => {
  setEnv(BASE_ENV);
  await withMocks({ due: { expired: ['org/user/a.jpg', 'org/user/b.jpg'], orphan: [] }, failPaths: ['org/user/b.jpg'] }, async (calls) => {
    const res = await handleCheckinPhotoPurgeRequest(req());
    assertEquals(await res.json(), { ok: true, deleted: 0, failed: 2 });
    assertEquals(clears(calls), []);
    assertEquals(deletes(calls).length, 1);
  });
});

Deno.test('3237: a path whose object stays after the call is not cleared and is not tried twice in one run', async () => {
  setEnv(BASE_ENV);
  await withMocks({ due: { expired: ['org/user/a.jpg', 'org/user/b.jpg'], orphan: [] }, clearOnly: ['org/user/a.jpg'] }, async (calls) => {
    const res = await handleCheckinPhotoPurgeRequest(req());
    assertEquals(await res.json(), { ok: true, deleted: 1, failed: 1 });
    assertEquals(deletes(calls).length, 1);
  });
});

Deno.test('3237: with nothing due the run reads twice and does nothing else', async () => {
  setEnv(BASE_ENV);
  await withMocks({ due: { expired: [], orphan: [] } }, async (calls) => {
    assertEquals(await (await handleCheckinPhotoPurgeRequest(req())).json(), { ok: true, deleted: 0, failed: 0 });
    assertEquals(lists(calls), 2);
    assertEquals(calls.length, 2);
  });
});

Deno.test('3237: a wrong or missing bearer, or no configured secret, is refused and touches nothing', async () => {
  setEnv(BASE_ENV);
  await withMocks({ due: { expired: ['org/user/a.jpg'], orphan: [] } }, async (calls) => {
    assertEquals((await handleCheckinPhotoPurgeRequest(req('Bearer wrong'))).status, 401);
    assertEquals((await handleCheckinPhotoPurgeRequest(req(null))).status, 401);
    setEnv({ CHECKIN_PHOTO_PURGE_SECRET: null });
    assertEquals((await handleCheckinPhotoPurgeRequest(req('Bearer '))).status, 401);
    assertEquals(calls.length, 0);
  });
});
