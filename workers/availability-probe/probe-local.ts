/**
 * probe-local.ts — the LIVE acceptance runner for the availability probe (#3306, AC-11).
 *
 * Runs the REAL probe path (runProbe, the same code the cron executes) against a live stack:
 *   - frontend: the built SPA served locally (vite preview)
 *   - api:      the served `health` edge function (supabase functions serve)
 *   - journey:  a dedicated probe identity in the local DB (role Engineer, least-privilege)
 *   - posthog:  a LOCAL capture receiver started by this script (no real PostHog project is
 *               touched; the wire contract is what AC-11 proves)
 *
 * Output: one JSON line per captured event + a final PASS/FAIL line. Exit code 0 only when all
 * three checks are green, exactly four events arrived, and every event passed the allowlist
 * check. Configuration comes from process env (same variable names as the Worker bindings).
 *
 * Local-only usage (from the repo root, stack + served functions + SPA up):
 *   eval "$(supabase status -o env)"   # API_URL / ANON_KEY
 *   workers/availability-probe/probe-local.ts via `npm run probe:local` (see package.json)
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { runProbe } from './src/run.ts';
import { PROBE_RUN_PROPERTIES } from './src/probeResult.ts';

interface CapturedEvent {
  at: string;
  body: Record<string, unknown>;
}

/** A local capture receiver that mimics POST /i/v0/e/ (200 with a tiny JSON body). */
function startReceiver(): Promise<{ port: number; events: CapturedEvent[]; close: () => void }> {
  const events: CapturedEvent[] = [];
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    let raw = '';
    req.on('data', (chunk: Buffer) => {
      raw += chunk.toString('utf8');
    });
    req.on('end', () => {
      try {
        events.push({ at: new Date().toISOString(), body: JSON.parse(raw) as Record<string, unknown> });
      } catch {
        events.push({ at: new Date().toISOString(), body: { _unparseable: true } });
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{}');
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({ port, events, close: () => server.close() });
    });
  });
}

async function waitUntilReachable(url: string, tries = 30, delayMs = 1_000): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, delayMs));
  }
  return false;
}

function fail(message: string): never {
  console.log(`FAIL probe-local: ${message}`);
  process.exit(1);
}

async function main(): Promise<void> {
  const frontendUrl = process.env.FRONTEND_URL;
  const supabaseUrl = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  const probeEmail = process.env.PROBE_EMAIL;
  const probePassword = process.env.PROBE_PASSWORD;
  if (!frontendUrl || !supabaseUrl || !anonKey || !probeEmail || !probePassword) {
    fail('set FRONTEND_URL, SUPABASE_URL, SUPABASE_ANON_KEY, PROBE_EMAIL, PROBE_PASSWORD in the environment');
  }

  const receiver = await startReceiver();
  console.log(`PASS probe-local: capture receiver listening on 127.0.0.1:${receiver.port}`);

  const feUp = await waitUntilReachable(frontendUrl);
  if (!feUp) fail(`frontend not reachable at ${frontendUrl} (serve the built SPA first)`);
  const apiUp = await waitUntilReachable(`${supabaseUrl}/functions/v1/health`);
  if (!apiUp) fail(`health function not reachable at ${supabaseUrl} (serve functions first)`);

  const summary = await runProbe({
    FRONTEND_URL: frontendUrl,
    SUPABASE_URL: supabaseUrl,
    SUPABASE_ANON_KEY: anonKey,
    POSTHOG_HOST: `http://127.0.0.1:${receiver.port}`,
    POSTHOG_PROJECT_KEY: 'phc_local_acceptance_receiver',
    PROBE_EMAIL: probeEmail,
    PROBE_PASSWORD: probePassword,
    PROBE_LOCATION: process.env.PROBE_LOCATION ?? 'test-box',
    PROBE_ENVIRONMENT: process.env.PROBE_ENVIRONMENT ?? 'box',
  });

  console.log('PASS probe-local: run summary ' + JSON.stringify(summary));

  if (summary.configError) fail(`config error: ${summary.configError}`);
  if (!summary.checks?.every((c) => c.ok)) fail(`not all checks green: ${JSON.stringify(summary.checks)}`);
  if (summary.ingest?.sent !== 4 || summary.ingest?.failed !== 0) {
    fail(`expected 4/4 events ingested, got ${JSON.stringify(summary.ingest)}`);
  }
  if (receiver.events.length !== 4) fail(`receiver captured ${receiver.events.length} events, expected 4`);

  const runIds = new Set<string>();
  const checksSeen = new Set<string>();
  for (const e of receiver.events) {
    console.log('PASS probe-local: captured event ' + JSON.stringify(e.body));
    const b = e.body as Record<string, unknown>;
    if (b.event !== 'probe_run') fail(`wrong event name: ${String(b.event)}`);
    if (b.distinct_id !== 'probe:availability') fail(`wrong distinct_id: ${String(b.distinct_id)}`);
    const props = (b.properties ?? {}) as Record<string, unknown>;
    if (props.$process_person_profile !== false) fail('$process_person_profile must be false');
    for (const key of Object.keys(props)) {
      if (key !== '$process_person_profile' && !PROBE_RUN_PROPERTIES.has(key)) {
        fail(`captured property outside the allowlist: ${key}`);
      }
    }
    if (typeof props.run_id === 'string') runIds.add(props.run_id);
    if (typeof props.check === 'string') checksSeen.add(props.check);
    const flat = JSON.stringify(e.body);
    for (const forbidden of [probeEmail, probePassword, 'http://', 'https://']) {
      if (flat.includes(forbidden)) fail(`captured event contains forbidden text (${forbidden.slice(0, 7)}…)`);
    }
  }
  if (runIds.size !== 1) fail(`expected ONE run_id across the four events, got ${runIds.size}`);
  for (const c of ['fe', 'api', 'journey', 'run']) {
    if (!checksSeen.has(c)) fail(`missing check event: ${c}`);
  }

  receiver.close();
  console.log('PASS probe-local: AC-11 acceptance — 3 checks green, 4 allowlisted probe_run events, one run_id');
}

main().catch((err: unknown) => {
  fail(err instanceof Error ? err.message : String(err));
});
