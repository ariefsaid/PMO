#!/usr/bin/env node
/**
 * error-drill.mjs — packaging for the controlled non-production fault drill (spec FR-PHO-108,
 * AC-PHO-104; runbook docs/runbooks/posthog-operations.md § S2 has the human steps).
 *
 * Three subcommands; everything that needs a credential says so and exits 0 with a clear message
 * when it is missing (the source-map step's posture). Nothing here provisions, deploys, or
 * messages anyone. The Mac never builds: `check-dist` judges a dist built elsewhere
 * (test box / CI / Director), it does not produce one.
 *
 *   preflight                 Report which drill steps can run here and which need the Director's
 *                             credentials (CLI upload key / read API key). Always exit 0.
 *   check-dist --dist <dir>   Assert a DRILL/DEPLOY build output is symbolication-ready: no `.map`
 *                             survives (maps are never served — FR-PHO-011) and the JS chunks
 *                             carry the injected `//# chunkId=` reference (the SDK's join key).
 *   verify --release <sha7>   Query the stored $exception events for the drill release and judge
 *                             the symbolication evidence chain: ingestion attached the release
 *                             ($exception_release), frames carry chunk_id, and a frame resolves
 *                             toward a source-style path with a line number. Needs POSTHOG_API_KEY
 *                             (read key, G-B) + POSTHOG_PROJECT_ID; skips clearly without them.
 *
 * The actual fault (an uncommitted `throw` in a route component's render path), the build and the
 * preview serve stay manual — see the runbook. This script is the judge of the result.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Pure: collect every file under dir. */
export function walkFiles(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walkFiles(p));
    else out.push(p);
  }
  return out;
}

/**
 * Pure: the check-dist rules over [{path, text}] entries (path is a relative name; text is the
 * file content, lazily provided by the caller so tests need no fixture tree). Returns problems[].
 */
export function checkDistProblems(entries) {
  const problems = [];
  const maps = entries.filter((e) => e.path.endsWith('.map'));
  const chunks = entries.filter((e) => e.path.endsWith('.js'));
  if (maps.length) problems.push(`${maps.length} .map file(s) survived in dist — maps must never be served (FR-PHO-011)`);
  if (chunks.length === 0) problems.push('no .js files found — is this the built dist?');
  const withChunkId = chunks.filter((e) => e.text.includes('chunkId='));
  if (chunks.length > 0 && withChunkId.length === 0) {
    problems.push('no JS chunk carries a chunkId= reference — the sourcemap inject step did not run');
  } else if (withChunkId.length < chunks.length) {
    // A PARTLY injected dist must fail too (REV-errors 2.2b): a missed chunk's frames can never
    // symbolicate, and "check-dist ok" on it would be a silent false pass at the O-gate.
    problems.push(
      `${chunks.length - withChunkId.length} of ${chunks.length} JS chunk(s) carry no chunkId= reference`
      + ' — the inject step must cover every chunk (a missed chunk cannot symbolicate)',
    );
  }
  return { problems, chunks: chunks.length, maps: maps.length, withChunkId: withChunkId.length };
}

/**
 * Pure: judge one stored $exception event's symbolication evidence (AC-PHO-104). event comes from
 * toDrillEvent. Passing requires ALL of: ingestion's release stamp present and equal to the drill
 * release, at least one chunk_id frame (the injected bundle is what threw), and at least one frame
 * resolving toward a source-style path with a line number (not a minified /assets/ bundle path).
 */
export function judgeDrillEvent(event, release) {
  const problems = [];
  if (!event?.exceptionRelease) problems.push('no $exception_release on the stored event — ingestion did not attach release info');
  else if (event.exceptionRelease !== release) problems.push(`$exception_release ${event.exceptionRelease} ≠ drill release ${release}`);
  const frames = event?.frames ?? [];
  if (!frames.some((f) => f.chunk_id)) {
    problems.push('no frame carries chunk_id — the served bundle was not the injected one (or the SDK saw a different deploy)');
  }
  const resolved = frames.filter(
    (f) => typeof f.filename === 'string' && (f.line_no ?? 0) > 0 && !/\/assets\/[A-Za-z0-9._-]+\.m?js(\?.*)?$/.test(f.filename),
  );
  if (!resolved.length) problems.push('no frame resolves to a source-style path with a line number — open the issue in PostHog and check the symbol set for this release');
  return { ok: problems.length === 0, problems };
}

/** Pure: the HogQL that fetches the drill events (asserted fields as columns, parsed in JS). */
export function drillQuery(release) {
  return `SELECT uuid, properties.$exception_release, properties.service, properties.$exception_list
FROM events
WHERE event = '$exception'
  AND properties.release = '${release}'
  AND timestamp > now() - INTERVAL 24 HOUR
LIMIT 20`;
}

/** Pure: parse one query-API result row into the shape judgeDrillEvent expects. */
export function toDrillEvent([uuid, exceptionRelease, service, exceptionList]) {
  const first = Array.isArray(exceptionList) ? exceptionList[0] : null;
  const frames = first?.stacktrace?.frames ?? [];
  return {
    uuid,
    exceptionRelease,
    service,
    frames: frames.map((f) => ({
      filename: typeof f?.filename === 'string' ? f.filename : undefined,
      chunk_id: f?.chunk_id,
      line_no: f?.lineno ?? f?.line_no,
    })),
  };
}

export function isRunAsMain(importMetaUrl, argv1) {
  return !!argv1 && importMetaUrl === pathToFileURL(argv1).href;
}

async function runCheckDist(distArg) {
  const dist = resolve(distArg ?? 'dist');
  let entries;
  try {
    entries = walkFiles(dist).map((p) => ({ path: p, text: p.endsWith('.js') ? readFileSync(p, 'utf8') : '' }));
  } catch {
    console.error(`check-dist FAILED: cannot read ${dist} (build a deploy-shaped bundle where builds run, then copy it here)`);
    return 1;
  }
  const { problems, chunks, withChunkId } = checkDistProblems(entries);
  if (problems.length) {
    console.error(`check-dist FAILED:\n  - ${problems.join('\n  - ')}`);
    return 1;
  }
  console.log(`check-dist ok: ${chunks} JS chunks (${withChunkId} carry chunkId=), 0 .map files — maps are not served and the injected chunk ids are in place`);
  return 0;
}

async function runVerify(release) {
  const KEY = process.env.POSTHOG_API_KEY;
  if (!KEY) {
    console.log('verify skipped: POSTHOG_API_KEY missing (read key, G-B) — the stored-event proof runs where the Director holds the key');
    return 0;
  }
  if (!release || !/^[0-9a-f]{7,40}$/.test(release)) {
    console.error('verify FAILED: pass --release <sha the drill built with>');
    return 1;
  }
  const PID = process.env.POSTHOG_PROJECT_ID;
  if (!/^\d+$/.test(String(PID ?? ''))) {
    console.error('verify FAILED: POSTHOG_PROJECT_ID must be the numeric project id');
    return 1;
  }
  const HOST = (process.env.POSTHOG_HOST || 'https://us.i.posthog.com').replace(/\/$/, '');
  let res;
  try {
    res = await fetch(`${HOST}/api/projects/${PID}/query/`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: { kind: 'HogQLQuery', query: drillQuery(release) } }),
    });
  } catch (e) {
    console.error(`verify FAILED: query unreachable: ${e?.message ?? e}`);
    return 1;
  }
  const text = await res.text();
  if (!res.ok) {
    console.error(`verify FAILED: query ${res.status}: ${text.slice(0, 300)}`);
    return 1;
  }
  const { results = [] } = JSON.parse(text);
  if (!results.length) {
    console.error(`verify FAILED: no $exception stored for release ${release} in the last 24h — did the drill fault fire on the injected bundle, and did the upload use the same sha?`);
    return 1;
  }
  let unresolved = 0;
  for (const row of results) {
    const judged = judgeDrillEvent(toDrillEvent(row), release);
    if (judged.ok) console.log(`ok: event ${row[0]} carries release info, chunk_id frames and a source-style frame (service ${row[2]})`);
    else {
      unresolved++;
      console.log(`unresolved: event ${row[0]}: ${judged.problems.join('; ')}`);
    }
  }
  if (unresolved === results.length) {
    console.error(`verify FAILED: all ${unresolved} stored event(s) lack symbolication evidence — open the issue in PostHog; check the symbol set for release ${release}`);
    return 1;
  }
  console.log(`verify ok: ${results.length - unresolved}/${results.length} stored drill event(s) resolve toward their source; eyeball the issue view for file:line and record the receipt privately (AC-PHO-104 O-gate)`);
  return 0;
}

async function main(argv) {
  const cmd = argv[0] ?? 'preflight';
  const arg = (name) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  if (cmd === 'preflight') {
    const cliKey = process.env.POSTHOG_CLI_API_KEY ? 'present' : 'MISSING';
    const readKey = process.env.POSTHOG_API_KEY ? 'present' : 'MISSING';
    console.log(
      `drill preflight:\n`
      + `  build (with fault) + upload ... needs the CLI upload secret (POSTHOG_CLI_API_KEY: ${cliKey}); runs where builds run (test box / Director), never on this Mac\n`
      + `  serve + throw the fault ..... manual, runbook § S2 (vite preview; no production deploy)\n`
      + `  check-dist .................. runs here against a copied dist\n`
      + `  verify (stored event) ....... needs the read key (POSTHOG_API_KEY: ${readKey})${readKey === 'MISSING' ? ' — will skip with a message' : ''}`,
    );
    return 0;
  }
  if (cmd === 'check-dist') return runCheckDist(arg('--dist'));
  if (cmd === 'verify') return runVerify(arg('--release'));
  console.error('usage: error-drill.mjs preflight | check-dist --dist <dir> | verify --release <sha7>');
  return 2;
}

if (isRunAsMain(import.meta.url, process.argv[1])) {
  process.exit(await main(process.argv.slice(2)));
}
