import { assert, assertEquals } from 'jsr:@std/assert@1.0.0';
import { generateKeyPair, exportJWK, SignJWT, createLocalJWKSet } from 'jose';

/**
 * AC-AIO-007 (compose handler emission) — the shipped handler emits the compose's retry
 * events (#1532 S1, spec posthog-ai-retries-cost.spec.md FR-AIO-003/004): one textless error
 * generation per failed transport attempt, the final generation with the attempt ordinal and
 * the consumed repair count, one trace id per compose, cost only when the provider reports it,
 * and no prompt/spec text anywhere on the wire.
 *
 * Shipped `handleComposeViewRequest` + mocked `globalThis.fetch` (the served-test pattern).
 */

function assertEq<T>(actual: T, expected: T, msg?: string): void {
  assertEquals(actual, expected, msg);
}

(Deno as unknown as { serve: (h: unknown) => unknown }).serve = () => ({ finished: Promise.resolve() });
const { handleComposeViewRequest, setTestJwks } = await import('./index.ts');

const SUPABASE_URL = 'https://edge-test.supabase.test';
const { publicKey, privateKey } = await generateKeyPair('ES256', { extractable: true });
const publicJwk = await exportJWK(publicKey);
publicJwk.kid = 'edge-test-key';
publicJwk.alg = 'ES256';
setTestJwks(createLocalJWKSet({ keys: [publicJwk] }));

const mintJwt = async (userId: string): Promise<string> => {
  const now = Math.floor(Date.now() / 1000);
  return await new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'ES256', kid: 'edge-test-key' })
    .setIssuer(`${SUPABASE_URL}/auth/v1`)
    .setAudience('authenticated')
    .setSubject(userId)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(privateKey);
};

const VALID_SPEC = {
  version: 1,
  panels: [{
    id: 'p1', primitive: 'KPITile',
    querySpec: { entity: 'projects', select: ['id'], aggregate: { fn: 'count', column: 'id', alias: 'count' } },
  }],
};
/** Unknown entity → compile ValidationError → one repair attempt. */
const INVALID_SPEC = {
  version: 1,
  panels: [{ id: 'p2', primitive: 'KPITile', querySpec: { entity: 'secret_salaries', select: ['id'] } }],
};

const PROMPT = 'show my SECRET prompt words';

interface ModelScript { status: number; body: unknown }

async function runCompose(script: ModelScript[]) {
  const envKeys = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ANON_KEY', 'OPENROUTER_API_KEY', 'POSTHOG_PROJECT_KEY'];
  const prevEnv = Object.fromEntries(envKeys.map((k) => [k, Deno.env.get(k)]));
  Deno.env.set('SUPABASE_URL', SUPABASE_URL);
  Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'synthetic-service-role-key');
  Deno.env.set('SUPABASE_ANON_KEY', 'synthetic-anon-key');
  Deno.env.set('OPENROUTER_API_KEY', 'synthetic-openrouter-key');
  Deno.env.set('POSTHOG_PROJECT_KEY', 'phc_test');

  const originalFetch = globalThis.fetch;
  const aiEvents: Array<{ event: string; properties: Record<string, unknown> }> = [];
  let step = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input, init);
    const url = new URL(req.url);
    const method = req.method.toUpperCase();
    const body = method === 'GET' ? '' : await req.clone().text();

    if (url.hostname.endsWith('posthog.com') && url.pathname === '/i/v0/e/') {
      const parsed = JSON.parse(body) as { event: string; properties: Record<string, unknown> };
      if (parsed.event.startsWith('$ai_')) aiEvents.push(parsed);
      return Response.json({});
    }
    if (url.pathname === '/rest/v1/rpc/rate_limit_hit') return Response.json(true);
    if (url.pathname === '/rest/v1/rpc/service_feature_enabled') return Response.json(true);
    if (url.pathname === '/rest/v1/profiles') {
      return new Response(JSON.stringify({ org_id: 'org-test-1' }), { status: 200, headers: { 'content-type': 'application/vnd.pgrst.object+json' } });
    }
    if (url.hostname === 'openrouter.ai' && url.pathname === '/api/v1/chat/completions') {
      const s = script[Math.min(step, script.length - 1)];
      step++;
      return new Response(typeof s.body === 'string' ? s.body : JSON.stringify(s.body), { status: s.status, headers: { 'content-type': 'application/json' } });
    }
    if (url.pathname === '/rest/v1/agent_usage') {
      return Response.json(JSON.parse(body), { status: 201, headers: { 'content-type': 'application/vnd.pgrst.object+json' } });
    }
    if (url.pathname === '/rest/v1/error_events') return new Response(null, { status: 201 });
    throw new Error(`unexpected fetch: ${method} ${url.href}`);
  }) as typeof fetch;

  try {
    const jwt = await mintJwt('test-user-1');
    const request = new Request('http://edge.test/compose-view', {
      method: 'POST',
      headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: PROMPT, orgId: 'org-test-1' }),
    });
    const response = await handleComposeViewRequest(request);
    const responseBody = await response.json() as Record<string, unknown>;
    // The emissions are fire-and-forget floats: let the mocked fetches settle.
    for (let n = 0; n < 20; n++) await new Promise((r) => setTimeout(r, 0));
    return { status: response.status, body: responseBody, aiEvents };
  } finally {
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) Deno.env.delete(k);
      else Deno.env.set(k, v as string);
    }
  }
}

const specResponse = (spec: unknown, opts: { usage?: Record<string, number>; attempts?: unknown[] } = {}) => ({
  status: 200,
  body: {
    model: 'deepseek/deepseek-v4.1-flash-1017',
    choices: [{
      finish_reason: 'tool_calls',
      message: { role: 'assistant', content: null, tool_calls: [{ id: 'call-1', type: 'function', function: { name: 'compose_view', arguments: JSON.stringify(spec) } }] },
    }],
    usage: opts.usage ?? { prompt_tokens: 110, completion_tokens: 40, total_tokens: 150 },
    ...(opts.attempts ? { attempts: opts.attempts } : {}),
  },
});

Deno.test('AC-AIO-007 a retried, repaired compose: error attempt generation + final with repair count, one trace, no text', async () => {
  // Real transport retry on the first model call (429 then 200 carrying an invalid spec → one
  // repair), then the repaired call succeeds with a provider-reported cost.
  const { status, aiEvents } = await runCompose([
    { status: 429, body: JSON.stringify({ error: { message: 'rate limited' } }) },
    specResponse(INVALID_SPEC),
    specResponse(VALID_SPEC, { usage: { prompt_tokens: 90, completion_tokens: 60, total_tokens: 150, cost: 0.0002 } }),
  ]);
  assertEq(status, 200);
  const gens = aiEvents.filter((e) => e.event === '$ai_generation');
  assertEquals(gens.length, 2, `expected 2 generations, got ${JSON.stringify(aiEvents)}`);
  const traceIds = new Set(gens.map((g) => g.properties.$ai_trace_id));
  assertEquals(traceIds.size, 1, 'one compose = one trace id');

  const [err, final] = gens;
  assertEq(err.properties.$ai_is_error, true);
  assertEq(err.properties.attempt, 1);
  assertEq(err.properties.error_code, 'RATE_LIMITED');
  assertEq(err.properties.$ai_http_status, 429);
  assertEq('$ai_total_cost_usd' in err.properties, false);
  assertEq('$ai_input_tokens' in err.properties, false);
  assertEq('$ai_input' in err.properties, false);

  assertEq(final.properties.$ai_is_error, false);
  assertEq(final.properties.attempt, 2);
  assertEq(final.properties.repair_attempts, 1);
  assertEq(final.properties.$ai_output_tokens, 300); // tokensUsed = both calls' totals (the coarse sanctioned proxy)
  assertEq(final.properties.$ai_total_cost_usd, 0.0002);
  assertEq(final.properties.$ai_cost_passthrough, true);
  assertEq('$ai_input_tokens' in final.properties, false); // the compose split is unknown: omitted, not zero

  const wire = JSON.stringify(aiEvents);
  for (const leak of ['SECRET', 'prompt words', 'salaries', 'KPITile', 'rate limited']) {
    assertEquals(wire.includes(leak), false, `leaked: ${leak}`);
  }
});

Deno.test('AC-AIO-007 a fully failed compose: one error generation per burned attempt under one trace', async () => {
  const fail = { status: 503, body: JSON.stringify({ error: { message: 'upstream down' } }) };
  const { status, aiEvents } = await runCompose([fail, fail, fail]);
  assertEq(status, 502);
  const gens = aiEvents.filter((e) => e.event === '$ai_generation');
  // Exactly one generation per burned transport attempt: no phantom (N+1)th zero-latency event.
  assertEquals(gens.length, 3);
  assertEquals(gens.map((g) => g.properties.attempt), [1, 2, 3]);
  assertEquals(gens.every((g) => g.properties.$ai_is_error === true), true);
  assertEquals(gens.map((g) => g.properties.$ai_http_status), [503, 503, 503]);
  assertEquals(new Set(gens.map((g) => g.properties.$ai_trace_id)).size, 1);
  const wire = JSON.stringify(aiEvents);
  for (const leak of ['SECRET', 'prompt words', 'upstream down', 'synthetic-openrouter-key']) {
    assertEquals(wire.includes(leak), false, `leaked: ${leak}`);
  }
});

Deno.test('AC-AIO-007 a non-transport failure still emits its terminal error generation', async () => {
  // A 200 whose body is not a usable completion: no transport attempt failed, so the terminal
  // event is the only error signal of the compose and must be emitted.
  const { status, aiEvents } = await runCompose([{ status: 200, body: JSON.stringify({ choices: [] }) }]);
  assertEq(status, 502);
  const gens = aiEvents.filter((e) => e.event === '$ai_generation');
  assertEquals(gens.length, 1);
  assertEquals(gens[0].properties.$ai_is_error, true);
  assertEquals(gens[0].properties.attempt, 1);
  assertEquals(gens[0].properties.error_code, 'UPSTREAM_ERROR');
});
