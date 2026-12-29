#!/usr/bin/env node
// isolation-access-probe.mjs — cross-company probes for file storage and the server functions (#2383).
// LOCAL / CI STACK ONLY. scripts/isolation-proof.sh runs it after scripts/isolation-access.sql.
// Files: B tries to list, download, sign, upload, overwrite and delete a file of A in every bucket.
// Server functions: B calls each one with an id of A. The answer must equal the answer for an id that nobody has.
// Each refusal needs a control: the same request on B's own record must work, or answer in another way.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const NOBODY = 'a6120000-0000-4000-8000-0000dead0000';

/** The server functions that the folder holds, against the ones that the call list describes. */
function coverage(folders, calls) {
  return [
    ...folders.filter((f) => !Object.hasOwn(calls, f)).map((f) => `${f}: no entry in scripts/isolation-server-calls.json`),
    ...Object.keys(calls).filter((f) => !folders.includes(f)).map((f) => `${f}: the entry has no folder in supabase/functions`),
    ...Object.entries(calls).filter(([, e]) => ['calls', 'secret', 'none'].filter((k) => e[k]).length !== 1)
      .map(([f]) => `${f}: the entry needs exactly one of calls, secret or none`),
  ];
}

/** Put the ids of one side ('a', 'b' or 'nobody') in a request body: {{table}} is a record, {{org}} is the company. */
function fill(value, side, ids, orgs) {
  if (Array.isArray(value)) return value.map((v) => fill(v, side, ids, orgs));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v, side, ids, orgs)]));
  if (typeof value !== 'string') return value;
  return value.replace(/\{\{(\w+)\}\}/g, (_, name) => {
    if (side === 'nobody') return NOBODY;
    const id = name === 'org' ? orgs[side] : ids[name]?.[side];
    if (!id) throw new Error(`no ${name} record of ${side}`);
    return id;
  });
}

/** An answer without the parts that change on each call: the id that was sent, other new ids and the time. */
const plain = ({ status, text }, sent = []) => sent.reduce((t, id) => t.replaceAll(id, '<id>'), `${status} ${text}`)
  .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<id>').replace(/\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:\d\d)?/g, '<time>');

/** What is wrong, if anything, with the three answers to B: for A's id, for an id that nobody has, and for B's own id. */
function judge(a, nobody, own, { ignores_id: ignoresId } = {}) {
  if ([a, nobody, own].some((r) => r.status === 0 || r.status === 429 || r.status === 503 || r.status === 504)) return { error: 'no answer' };
  // A refusal is a refusal, whatever its words. Any other answer must be the one that an unknown id gets.
  const refused = [401, 403, 404].includes(a.status);
  if (!refused && a.plain !== nobody.plain) return { leak: `HTTP ${a.status} for the other company's id, HTTP ${nobody.status} for an unknown id, and the answers differ` };
  if (ignoresId) return own.plain === a.plain ? {} : { error: 'the function uses the company in the request, and its entry says that it does not' };
  if (own.plain === a.plain) return { error: `the request does not reach the company check: B's own record gets the same answer (HTTP ${own.status})` };
  return {};
}

/** A model for agent-chat that only repeats what it was sent, so that a file of another company would show in the answer. */
function echoModel(port) {
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; }).on('end', () => {
      const said = (JSON.parse(body || '{}').messages ?? []).filter((m) => m.role === 'user').map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n');
      res.writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ model: 'echo', choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: said } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
    });
  });
  return new Promise((resolve, reject) => { server.on('error', reject).listen(port, () => resolve(server)); });
}

const readCalls = () => JSON.parse(readFileSync(`${ROOT}/scripts/isolation-server-calls.json`, 'utf8'));
const readFolders = () => readdirSync(`${ROOT}/supabase/functions`).filter((d) => existsSync(`${ROOT}/supabase/functions/${d}/index.ts`)).sort();

function selfTest() {
  const none = { none: 'no id' };
  assert.deepEqual(coverage(['a'], { a: none }), []);
  assert.match(coverage(['a', 'new'], { a: none })[0], /^new: no entry/);
  assert.match(coverage([], { a: none })[0], /^a: the entry has no folder/);
  assert.match(coverage(['a'], { a: {} })[0], /exactly one/);
  assert.deepEqual(coverage(readFolders(), readCalls()), []);

  const ids = { tasks: { a: 'A-1', b: 'B-1' } }; const orgs = { a: 'A', b: 'B' };
  assert.deepEqual(['a', 'b', 'nobody'].map((side) => fill({ x: ['{{tasks}}', '{{org}}', 1] }, side, ids, orgs).x), [['A-1', 'A', 1], ['B-1', 'B', 1], [NOBODY, NOBODY, 1]]);
  assert.throws(() => fill('{{gone}}', 'a', ids, orgs));

  const r = (status, text) => ({ status, text, plain: plain({ status, text }) });
  const [refused, missing, works] = [r(403, 'no'), r(404, 'not found'), r(200, 'mine')];
  assert.deepEqual(judge(missing, missing, works), {});
  assert.deepEqual(judge(refused, missing, works), {});
  assert.ok(judge(works, missing, works).leak);                                         // the other company's record is read
  assert.ok(judge(r(200, '{"rows":2}'), r(200, '{"rows":0}'), works).leak);              // or counted
  assert.ok(judge(r(422, 'wrong state'), r(422, 'not found'), works).leak);              // or described in an error
  assert.ok(judge(missing, missing, missing).error);                                     // the control does not work
  assert.ok(judge(r(503, ''), missing, works).error);
  assert.ok(judge(r(429, ''), r(429, ''), works).error);
  assert.deepEqual(judge(r(409, 'x'), r(409, 'x'), r(409, 'x'), { ignores_id: true }), {});
  assert.ok(judge(r(409, 'x'), r(409, 'x'), works, { ignores_id: true }).error);
  assert.equal(plain({ status: 200, text: `${NOBODY} 2026-01-02T03:04:05Z` }), '200 <id> <time>');
  console.log('isolation-access-probe self-test: ok (every server function has an entry; a new one, a leak and a dead control are reported)');
}

async function main() {
  const env = (n) => process.env[n] || (console.error(`isolation-access-probe: required input missing: ${n}`), process.exit(2));
  const [BASE, ANON, SERVICE, JWT_B, A, B] = ['BASE', 'ANON', 'SERVICE', 'JWT_B', 'A_ORG', 'B_ORG'].map(env);
  const { files, ids } = JSON.parse(readFileSync(env('ACCESS_JSON'), 'utf8'));
  const calls = readCalls();
  const count = { files: 0, server: 0, leaks: 0, errors: 0 };
  const leak = (m) => { count.leaks += 1; console.log(`  ⛔ LEAK  ${m}`); };
  const error = (m) => { count.errors += 1; console.log(`  ❌ PROBE-ERROR  ${m}`); };
  const asB = { apikey: ANON, Authorization: `Bearer ${JWT_B}` };
  const asServer = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}` };
  const send = async (who, method, path, body, type) => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        const res = await fetch(`${BASE}${path}`, { method, signal: AbortSignal.timeout(30_000), body: type || body === undefined ? body : JSON.stringify(body),
          headers: { ...who, ...(body === undefined ? {} : { 'Content-Type': type ?? 'application/json' }) } });
        const answer = { status: res.status, text: await res.text() };
        if (![502, 503, 504].includes(answer.status) || attempt === 3) return answer;
      } catch (e) { if (attempt === 3) return { status: 0, text: String(e) }; }
      await new Promise((r) => setTimeout(r, 500));
    }
  };
  const ok = (r) => r.status >= 200 && r.status < 300;
  const parse = (r) => { try { return JSON.parse(r.text); } catch { return null; } };

  async function bucketProbe({ bucket, a, b, ruled }) {
    const at = (p) => `/storage/v1/object/${bucket}/${p}`;
    const [mineA, mineB, theirs] = ['the file of A', 'the file of B', 'written by B'];
    const put = (who, method, p, text) => send(who, method, at(p), text, 'image/jpeg');
    const stored = async (p) => { const r = await send(asServer, 'GET', at(p)); return ok(r) ? r.text : r.status === 400 || r.status === 404 ? null : `HTTP ${r.status}`; };
    const listed = (p) => send(asB, 'POST', `/storage/v1/object/list/${bucket}`, { prefix: p.slice(0, p.lastIndexOf('/')), limit: 100 });
    const signed = (p) => send(asB, 'POST', `/storage/v1/object/sign/${bucket}/${p}`, { expiresIn: 60 });
    const name = (p) => p.slice(p.lastIndexOf('/') + 1);
    const holds = (r, p) => ok(r) && (parse(r) ?? []).some((f) => f.name === name(p));
    // done <action> <refused> <own works, or null when B may not do this to its own file either>
    const done = (action, refused, own, status) => {
      count.files += 1;
      if (!refused) return leak(`storage ${bucket} ${action} (HTTP ${status})`);
      if (own === false) return error(`storage ${bucket} ${action}: B cannot do this with its own file, so the refusal proves nothing`);
      console.log(`  EXPECTED-DENIAL  storage ${bucket} ${action}${own === null ? ' (B may not do this with its own file either)' : ''}`);
    };
    const need = (r) => (ruled ? r : null);

    // Upload comes first, at the path that A's file will have: the only path that every rule accepts for A.
    const up = await put(asB, 'POST', a, theirs);
    const landed = await stored(a);
    const ownUp = await put(asB, 'POST', b, mineB);
    done('upload', !ok(up) && landed === null, need(ok(ownUp)), up.status);
    for (const [p, text] of [[a, mineA], [b, mineB]]) {
      if (!ok(await put({ ...asServer, 'x-upsert': 'true' }, 'POST', p, text)) || await stored(p) !== text) return error(`storage ${bucket}: the server could not store ${p === a ? 'A' : 'B'}'s file`);
    }
    const [list, top, ownList, down, ownDown, sign, ownSign] = await Promise.all([listed(a), send(asB, 'POST', `/storage/v1/object/list/${bucket}`, { prefix: '', limit: 1000 }), listed(b),
      send(asB, 'GET', at(a)), send(asB, 'GET', at(b)), signed(a), signed(b)]);
    done('list', !holds(list, a) && !top.text.includes(A), need(holds(ownList, b)), list.status);
    done('download', !ok(down) && !down.text.includes(mineA), need(ownDown.text === mineB), down.status);
    done('signed address', !ok(sign), need(ok(ownSign)), sign.status);
    // Two ways to overwrite: replace the file, and upload again over it. Many buckets let nobody overwrite or delete.
    const over = [await put(asB, 'PUT', a, theirs), await put({ ...asB, 'x-upsert': 'true' }, 'POST', a, theirs)];
    const kept = await stored(a);
    const ownOver = await put(asB, 'PUT', b, mineB);
    done('overwrite', over.every((r) => !ok(r)) && kept === mineA, ok(ownOver) || null, over.map((r) => r.status).join(' and '));
    const del = await send(asB, 'DELETE', `/storage/v1/object/${bucket}`, { prefixes: [a] });
    const left = await stored(a);
    await send(asB, 'DELETE', `/storage/v1/object/${bucket}`, { prefixes: [b] });
    done('delete', left === mineA, (await stored(b)) === null || null, del.status);
  }

  const folders = readFolders();
  for (const m of coverage(folders, calls)) error(`server function ${m}`);

  async function functionProbe(name, entry) {
    const path = `/functions/v1/${name}`;
    if (entry.none) return console.log(`  N/A  server function ${name} — ${entry.none}`);
    if (entry.secret) {
      count.server += 1;
      const r = await send(asB, 'POST', path, fill(entry.body ?? {}, 'a', ids, { a: A, b: B }));
      if (r.status === 401 || r.status === 403) console.log(`  EXPECTED-DENIAL  server function ${name}: a signed-in person is refused (HTTP ${r.status})`);
      else if (ok(r)) leak(`server function ${name} accepts a signed-in person (HTTP ${r.status})`);
      else error(`server function ${name}: HTTP ${r.status}, expected 401 or 403 for a signed-in person`);
      return undefined;
    }
    for (const call of entry.calls) {
      const label = `server function ${name} ${call.name}`;
      const ask = async (side) => {
        const body = fill(call.body, side, ids, { a: A, b: B });
        const who = { ...asB, ...call.headers };
        let r = await send(who, 'POST', path, body);
        // Some changes take a second request, which names something in the first answer.
        const answer = call.next && new RegExp(call.next.take).exec(r.text)?.[1];
        if (answer) r = await send(who, 'POST', path, JSON.parse(JSON.stringify(call.next.body).replace('{{answer}}', answer)));
        if (process.env.ACCESS_DEBUG) console.log(`    ${label} [${side}] ${r.status} ${r.text.slice(0, 700)}`);
        return { ...r, plain: plain(r, side === 'b' ? [] : Object.values(ids).map((i) => i[side]).filter(Boolean)) };
      };
      count.server += 1;
      // The answer of some calls does not show what happened to the record, so count the rows that hang under it:
      // none may come under A's record, and one must come under B's own.
      if (call.rows) {
        const under = async (side) => {
          const r = await send(asServer, 'GET', `/rest/v1/${call.rows.table}?select=id&${call.rows.column}=eq.${ids[call.rows.id][side]}`);
          return ok(r) ? parse(r).length : NaN;
        };
        const added = {};
        for (const side of ['a', 'b']) {
          const before = await under(side);
          await ask(side);
          added[side] = (await under(side)) - before;
        }
        if (added.a !== 0) leak(`${label}: ${added.a} new rows in ${call.rows.table} under the other company's record`);
        else if (!(added.b > 0)) error(`${label}: B's own record got no new row in ${call.rows.table}, so the check proves nothing`);
        else console.log(`  EXPECTED-DENIAL  ${label}`);
        continue;
      }
      // One at a time: some functions limit how often one person may ask.
      const a = await ask('a');
      const verdict = judge(a, await ask('nobody'), await ask('b'), call);
      if (verdict.leak) leak(`${label}: ${verdict.leak}`);
      else if (verdict.error) error(`${label}: ${verdict.error}`);
      else console.log(`  EXPECTED-DENIAL  ${label} (HTTP ${a.status})`);
    }
    return undefined;
  }

  // The functions run in a container, so the model answers on a fixed port that scripts/isolation-proof.sh gives to both.
  await echoModel(Number(env('MODEL_PORT')));
  const queue = [...files.map((f) => () => bucketProbe(f)), ...folders.filter((f) => calls[f]).map((f) => () => functionProbe(f, calls[f]))];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) await job().catch((e) => error(String(e.message ?? e)));
  }));
  // Take the files away through the API, so that the stored bytes go too.
  for (const { bucket, a, b } of files) await send(asServer, 'DELETE', `/storage/v1/object/${bucket}`, { prefixes: [a, b] });
  console.log(`=== file checks: ${count.files}  buckets: ${files.length}  server checks: ${count.server}  leaks: ${count.leaks}  probe_errors: ${count.errors}`);
  process.exit(count.leaks ? 1 : count.errors ? 4 : 0);
}

if (process.argv[2] === '--self-test') selfTest(); else await main();
