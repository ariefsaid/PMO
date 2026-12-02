import { assertEquals } from 'jsr:@std/assert@1';
import { capturePosthogException, type PosthogExceptionContext } from './posthogError.ts';

// deno-lint-ignore no-explicit-any
type Sent = Record<string, any>;

/** Mock globalThis.fetch, capture the parsed bodies, restore afterwards. */
function capture(opts: { reject?: boolean } = {}) {
  const sent: Sent[] = [];
  const orig = globalThis.fetch;
  globalThis.fetch = ((_u: unknown, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return opts.reject ? Promise.reject(new Error('posthog down')) : Promise.resolve(new Response('{}'));
  }) as typeof fetch;
  return { sent, restore: () => { globalThis.fetch = orig; } };
}

async function withKey(fn: (c: ReturnType<typeof capture>) => Promise<void>, opts: { reject?: boolean } = {}) {
  Deno.env.set('POSTHOG_PROJECT_KEY', 'phc_t');
  const c = capture(opts);
  try {
    await fn(c);
  } finally {
    c.restore();
    Deno.env.delete('POSTHOG_PROJECT_KEY');
  }
}

const ctx: PosthogExceptionContext = {
  fn: 'agent-chat',
  errorCode: 'MODEL_TIMEOUT',
  contextId: 'run-1',
  orgId: 'org-1',
};

Deno.test('AC-PHO-101 sends $exception with exactly the allowlisted keys incl. release and service', () =>
  withKey(async (c) => {
    await capturePosthogException(ctx);
    assertEquals(c.sent.length, 1);
    const body = c.sent[0];
    assertEquals(body.api_key, 'phc_t');
    assertEquals(body.event, '$exception');
    assertEquals(body.distinct_id, 'edge:agent-chat');
    // RC-1/RC-2: the grouping keys — every edge exception names its deployment (release) and tier (service).
    assertEquals(body.properties.release, 'dev'); // unstamped checkout → the version.ts placeholder
    assertEquals(body.properties.service, 'pmo-portal-edge');
    assertEquals(body.properties.fn, 'agent-chat');
    assertEquals(body.properties.error_code, 'MODEL_TIMEOUT');
    assertEquals(body.properties.context_id, 'run-1');
    assertEquals(body.properties.org_id, 'org-1');
    assertEquals(Array.isArray(body.properties.$exception_list), true);
    // FR-PHO-102: allowlist by construction — no key outside the fixed set may appear.
    assertEquals(
      Object.keys(body.properties).sort(),
      ['$exception_list', 'context_id', 'error_code', 'fn', 'org_id', 'release', 'service'],
    );
  }));

Deno.test('AC-PHO-101 optional keys are omitted (not undefined) when not supplied', () =>
  withKey(async (c) => {
    await capturePosthogException({ fn: 'health', errorCode: 'X' });
    assertEquals(
      Object.keys(c.sent[0].properties).sort(),
      ['$exception_list', 'error_code', 'fn', 'release', 'service'],
    );
  }));

Deno.test('AC-PHO-101 no POSTHOG_PROJECT_KEY → no fetch at all (unconfigured deploy skips silently)', async () => {
  const c = capture();
  try {
    await capturePosthogException(ctx);
    assertEquals(c.sent.length, 0);
  } finally {
    c.restore();
  }
});

Deno.test('AC-PHO-101 fetch rejection is swallowed (fire-and-forget: never perturbs the error path)', () =>
  withKey(
    async (c) => {
      await capturePosthogException(ctx); // must resolve, not throw
      assertEquals(c.sent.length, 1);
    },
    { reject: true },
  ));

Deno.test('AC-PHO-101 mutation check: the synthetic exception entry still keys the issue by fn + error code', () =>
  withKey(async (c) => {
    await capturePosthogException(ctx);
    const entry = c.sent[0].properties.$exception_list[0];
    assertEquals(entry.type, 'MODEL_TIMEOUT');
    assertEquals(entry.value, '[agent-chat] MODEL_TIMEOUT');
    assertEquals(entry.mechanism, { handled: true, synthetic: true });
  }));
