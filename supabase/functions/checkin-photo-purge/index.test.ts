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
/** `failPaths`: object paths whose Storage delete answers 500. */
async function withMocks(due: unknown[], failPaths: string[], run: (calls: Call[]) => Promise<void>) {
  const prior = globalThis.fetch;
  const calls: Call[] = [];
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const r = input instanceof Request ? input : undefined;
    const url = new URL(r?.url ?? String(input));
    const raw = init?.body ?? (r ? await r.clone().text() : undefined);
    const body = typeof raw === 'string' && raw ? JSON.parse(raw) : undefined;
    const method = (init?.method ?? r?.method ?? 'GET').toUpperCase();
    calls.push({ url, method, body });
    if (url.pathname === '/rest/v1/rpc/checkin_photos_due') return j(due);
    if (url.pathname === '/rest/v1/rpc/checkin_photo_clear') return new Response(null, { status: 204 });
    if (url.pathname === '/storage/v1/object/checkin-photos' && method === 'DELETE') {
      const paths: string[] = body?.prefixes ?? [];
      if (paths.some((p) => failPaths.includes(p))) return j({ message: 'boom' }, 500);
      return j(paths.map((name) => ({ name })));
    }
    throw new Error(`Unexpected fetch ${method} ${url.href}`);
  };
  try { await run(calls); } finally { globalThis.fetch = prior; }
}

const EXPIRED = { kind: 'expired', id: 'chk-1', path: 'org/user/old.jpg' };
const ORPHAN = { kind: 'orphan', id: null, path: 'org/user/unused.jpg' };
const deletes = (calls: Call[]) => calls.filter((c) => c.method === 'DELETE').map((c) => c.body.prefixes[0]);
const clears = (calls: Call[]) => calls.filter((c) => c.url.pathname.endsWith('checkin_photo_clear')).map((c) => c.body);

Deno.test('3237: an expired photo is deleted from Storage, then its path is cleared', async () => {
  setEnv(BASE_ENV);
  await withMocks([EXPIRED], [], async (calls) => {
    const res = await handleCheckinPhotoPurgeRequest(req());
    assertEquals(res.status, 200);
    assertEquals(await res.json(), { ok: true, deleted: 1, failed: 0 });
    assertEquals(deletes(calls), ['org/user/old.jpg']);
    assertEquals(clears(calls), [{ p_id: 'chk-1', p_path: 'org/user/old.jpg' }]);
    const order = calls.map((c) => (c.method === 'DELETE' ? 'delete' : c.url.pathname.endsWith('checkin_photo_clear') ? 'clear' : 'list'));
    assertEquals(order, ['list', 'delete', 'clear']);
  });
});

Deno.test('3237: an unused old upload is deleted and no path is cleared', async () => {
  setEnv(BASE_ENV);
  await withMocks([ORPHAN], [], async (calls) => {
    assertEquals((await (await handleCheckinPhotoPurgeRequest(req())).json()), { ok: true, deleted: 1, failed: 0 });
    assertEquals(deletes(calls), ['org/user/unused.jpg']);
    assertEquals(clears(calls), []);
  });
});

Deno.test('3237: a failed object delete leaves the path in place and the run goes on with the next photo', async () => {
  setEnv(BASE_ENV);
  await withMocks([EXPIRED, { kind: 'expired', id: 'chk-2', path: 'org/user/old2.jpg' }], ['org/user/old.jpg'], async (calls) => {
    const res = await handleCheckinPhotoPurgeRequest(req());
    assertEquals(await res.json(), { ok: true, deleted: 1, failed: 1 });
    assertEquals(clears(calls), [{ p_id: 'chk-2', p_path: 'org/user/old2.jpg' }]);
  });
});

Deno.test('3237: a rerun with nothing due deletes nothing', async () => {
  setEnv(BASE_ENV);
  await withMocks([], [], async (calls) => {
    assertEquals(await (await handleCheckinPhotoPurgeRequest(req())).json(), { ok: true, deleted: 0, failed: 0 });
    assertEquals(deletes(calls), []);
  });
});

Deno.test('3237: a wrong or missing bearer, or no configured secret, is refused and touches nothing', async () => {
  setEnv(BASE_ENV);
  await withMocks([EXPIRED], [], async (calls) => {
    assertEquals((await handleCheckinPhotoPurgeRequest(req('Bearer wrong'))).status, 401);
    assertEquals((await handleCheckinPhotoPurgeRequest(req(null))).status, 401);
    setEnv({ CHECKIN_PHOTO_PURGE_SECRET: null });
    assertEquals((await handleCheckinPhotoPurgeRequest(req('Bearer '))).status, 401);
    assertEquals(calls.length, 0);
  });
});
