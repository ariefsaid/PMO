#!/usr/bin/env node
// How much memory each read of the real pages leaves on a database connection. Local stack only, seeded as load-mix.mjs says.
//   SUPABASE_ANON_KEY=... node scripts/perf/plan-memory.mjs [--url http://127.0.0.1:54321] [--db pmo-portal] [--only <text>] [--runs 2] [--jobs 3] [--json out.json]
//   node scripts/perf/plan-memory.mjs --compare dev=a.json branch=b.json      one table of several runs
// 1. Each call of load-mix-routes.json goes through the API once, signed in as its seeded account, while the database logs its statements.
//    So the measured SQL is the SQL that the API really makes.
// 2. A new connection runs each read --runs times, each in its own transaction (`set local role`, claims, read, rollback), and compares
//    pg_backend_memory_contexts before and after. "plans" are the cached plans, "private" is the memory of the process as Linux counts it
//    (planning memory that the process did not give back is only in this one), "peak" is its highest value.
// 3. One connection runs all reads in order, as a connection of the API pool does. "adds" is what each read adds to it in the first round.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fill, dateVars } from './load-run.mjs';
import * as mix from './load-mix.mjs';

const { seedVars, remapProjectIds } = mix;
const mixVars = mix.mixVars ?? (() => ({})); // only where the mix has the daily profit screens

// The settings of the small server that change the memory of a query (SETTINGS in limited-server.sh). The local stack has more work_mem and JIT on.
export const SERVER = ["work_mem = '2184kB'", 'jit = off', 'max_parallel_workers_per_gather = 1'];
export const MB = (bytes) => +(bytes / 1048576).toFixed(1);
const SNAPSHOT = `select 'SNAP', sum(total_bytes), coalesce(sum(total_bytes) filter (where name like 'CachedPlan%'), 0), sum(total_bytes) filter (where name = 'CacheMemoryContext' or (parent = 'CacheMemoryContext' and name not like 'CachedPlan%')) from pg_backend_memory_contexts;
\\! awk '/RssAnon|VmHWM|RssFile|RssShmem/ {printf "%s%s ", $1, $2} END {print ""}' /proc/$PID/status`;

/** The statements of the database log, with their parameters written in. */
export function parseLog(text) {
  const out = [];
  let cur = null;
  for (const line of text.split('\n')) {
    const m = line.match(/(LOG|DETAIL|ERROR|STATEMENT|HINT|CONTEXT):  (.*)$/);
    if (m && !line.startsWith('\t')) {
      if (!line.includes('authenticator@')) { cur = null; continue; } // the scheduled jobs of the database log between our statements
      const sql = m[1] === 'LOG' && m[2].match(/^(?:execute [^:]+|statement): (.*)$/);
      if (sql) out.push(cur = { sql: sql[1], params: '' });
      else if (m[1] === 'DETAIL' && /^[Pp]arameters: /.test(m[2]) && cur) { cur.params = m[2].replace(/^[Pp]arameters: /, ''); cur.inParams = true; }
      else cur = null;
    } else if (cur && line.startsWith('\t')) cur[cur.inParams ? 'params' : 'sql'] += `\n${line.slice(1)}`;
  }
  return out.map(({ sql, params }) => {
    const values = {};
    for (const [, n, v] of params.matchAll(/\$(\d+) = (NULL|'(?:[^']|'')*')/g)) values[n] = v;
    // The API sends the body of a call as json. A value that is written in has no type, so this says it.
    return sql.replace('SELECT $1 AS json_data', 'SELECT $1::json AS json_data').replace(/\$(\d+)\b/g, (all, n) => values[n] ?? all);
  });
}

export const args = { url: 'http://127.0.0.1:54321', db: 'pmo-portal', runs: 2, jobs: 3, only: '', json: null };
const container = () => `supabase_db_${args.db}`;
export const psqlArgs = (user) => ['exec', '-i', container(), 'psql', '-U', user, '-d', 'postgres', '-qAtX', '-F', '|'];
const query = (sql, user = 'postgres') => execFileSync('docker', [...psqlArgs(user), '-c', sql], { encoding: 'utf8' }).trim();

export async function capture() {
  const anon = process.env.SUPABASE_ANON_KEY;
  if (!anon) throw new Error("set SUPABASE_ANON_KEY (the stack's anon key)");
  if (!['localhost', '127.0.0.1'].includes(new URL(args.url).hostname)) throw new Error('local stack only');
  const here = path.dirname(fileURLToPath(import.meta.url));
  const projects = query("select id from public.projects where code like 'LG-%' order by code limit 30").split('\n');
  const fixture = remapProjectIds(JSON.parse(fs.readFileSync(path.join(here, 'load-mix-routes.json'), 'utf8')), projects);
  const dv = dateVars();
  const reads = new Map(), users = {};
  for (const [screen, r] of Object.entries(fixture)) {
    const [, role, n] = r.email.match(/^lf-(\w+)-(\d+)@/);
    if (!users[r.email]) {
      const s = await fetch(`${args.url}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: anon, 'content-type': 'application/json' }, body: JSON.stringify({ email: r.email, password: 'Passw0rd!dev' }) });
      if (!s.ok) throw new Error(`sign-in ${r.email}: ${s.status}`);
      const vars = { ...dv, ...mixVars(dv), ...seedVars(role, +n) };
      vars.projectId = query(`select project_id from public.work_orders where id = '${vars.workOrderId}'`);
      vars.neededBy = vars.today;
      users[r.email] = { vars, token: (await s.json()).access_token };
    }
    const u = users[r.email];
    for (const c of r.calls) {
      const url = fill(c.path, u.vars), body = c.body ? fill(c.body, u.vars) : undefined;
      const name = url.split('?')[0].replace('/rest/v1/', '');
      if (!name.includes(args.only)) continue;
      const key = `${role} ${c.method} ${url} ${body ?? ''}`;
      if (!reads.has(key)) reads.set(key, { role, name, screen, method: c.method, url, body, headers: c.headers, token: u.token });
    }
  }
  const list = [...reads.values()].map((r, i) => ({ ...r, tag: `plan-memory-${process.pid}-${i}` }));
  const since = new Date(Date.now() - 1000).toISOString();
  query("alter system set log_statement = 'all'", 'supabase_admin');
  query('select pg_reload_conf()', 'supabase_admin');
  try {
    await new Promise((r) => setTimeout(r, 500));
    for (const r of list) {
      const a = await fetch(`${args.url}${r.url}`, { method: r.method, headers: { ...r.headers, apikey: anon, authorization: `Bearer ${r.token}`, 'x-read': r.tag }, body: r.body });
      r.status = a.status;
      await a.text();
    }
    await new Promise((r) => setTimeout(r, 500));
  } finally {
    query('alter system reset log_statement', 'supabase_admin');
    query('select pg_reload_conf()', 'supabase_admin');
  }
  const log = parseLog(execFileSync('sh', ['-c', `docker logs --since ${since} ${container()} 2>&1`], { encoding: 'utf8', maxBuffer: 2 ** 30 }));
  log.forEach((sql, i) => {
    const r = sql.includes('request.headers') && list.find((x) => sql.includes(`"${x.tag}"`));
    // The API calls its guard function between the sign-in and the read, so the read is everything up to the end of the transaction.
    const end = r ? log.findIndex((x, j) => j > i && /^(COMMIT|ROLLBACK)/.test(x)) : -1;
    const sent = log.slice(i + 1, end);
    if (end > 0 && sent.some((x) => x.startsWith('WITH pgrst_source'))) { r.setup = sql; r.sql = sent.join(';\n'); }
  });
  return list;
}

/** Runs the reads on one new connection. Returns the growth at the end, and in `added` the growth of the private memory and its peak after each read of the first round. */
function session(reads, runs) {
  // The API opens its connections as `authenticator`; the role and claims of each read are local to its transaction, as in the API.
  const once = (r) => `begin;\n\\o /dev/null\n${r.setup};\n${r.sql};\n\\o\nrollback;`;
  const input = [...SERVER.map((x) => `set ${x};`), 'select pg_backend_pid() as pid \\gset', '\\setenv PID :pid', SNAPSHOT,
    ...Array.from({ length: runs }, (_, k) => reads.map((r, i) => (k === 0 || i === reads.length - 1 ? `${once(r)}\n${SNAPSHOT}` : once(r)))).flat()].join('\n');
  return new Promise((resolve) => {
    const p = spawn('docker', psqlArgs('postgres'));
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', () => {
      const snaps = [...out.matchAll(/^SNAP\|(\d+)\|(\d*)\|(\d+)$/gm)].map((m) => ({ total: +m[1], plans: +m[2], cache: +m[3] }));
      const rss = [...out.matchAll(/^VmHWM:(\d+) RssAnon:(\d+) RssFile:(\d+) RssShmem:(\d+)/gm)].map((m) => ({ hwm: m[1] * 1024, anon: m[2] * 1024, shared: (+m[3] + +m[4]) * 1024 }));
      const [a, b] = [snaps[0], snaps.at(-1)], [x, y] = [rss[0], rss.at(-1)];
      resolve({ error: err.match(/ERROR:\s+(.*)/)?.[1] ?? null,
        ...(b && y ? { total: MB(b.total - a.total), plans: MB(b.plans - a.plans), cache: MB(b.cache - a.cache), private: MB(y.anon - x.anon), peak: MB(Math.max(...rss.slice(1).map((m) => m.hwm - m.shared)) - x.anon),
          added: reads.map((_, i) => [MB(snaps[i + 1].total - snaps[i].total), MB(rss[i + 1].anon - rss[i].anon)]) } : {}) });
    });
    p.stdin.end(input);
  });
}

const row = (cells) => `| ${cells.join(' | ')} |`;

function compare(files) {
  const runs = files.map((f) => { const [name, file] = f.split('='); return [name, JSON.parse(fs.readFileSync(file, 'utf8'))]; });
  const names = [...new Set(runs.flatMap(([, r]) => r.reads.map((x) => x.name)))];
  // The highest value of each measure over the roles that make the read.
  const cell = (r, name, k) => { const xs = r.reads.filter((x) => x.name === name && x[k] !== undefined && !x.error).map((x) => x[k]); return xs.length ? Math.max(...xs) : null; };
  const M = ['total', 'private', 'peak'];
  const rows = names.map((n) => [n, ...M.flatMap((k) => runs.map(([, r]) => cell(r, n, k)))]).sort((x, y) => (y.at(-1) ?? 0) - (x.at(-1) ?? 0));
  const heads = M.flatMap((k) => runs.map(([n]) => `${k} ${n}`));
  console.log([row(['Read, MB', ...heads]), row(['---', ...heads.map(() => '---:')]),
    row(['**All reads on one connection**', ...M.flatMap((k) => runs.map(([, r]) => `**${r.all[k]}**`))]),
    ...rows.map(([n, ...cs]) => row([`\`${n}\``, ...cs.map((c) => c ?? '–')]))].join('\n'));
}

async function main(argv) {
  if (argv[0] === '--compare') return compare(argv.slice(1));
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i].replace(/^--/, '');
    if (!(k in args)) throw new Error(`unknown argument ${argv[i]}`);
    args[k] = ['runs', 'jobs'].includes(k) ? Number(argv[i + 1]) : argv[i + 1];
  }
  const list = await capture();
  const ready = list.filter((r) => r.sql && r.status < 400);
  const queue = [...ready];
  const [all] = await Promise.all([session(ready, args.runs),
    ...Array.from({ length: args.jobs }, async () => { for (let r; (r = queue.shift());) Object.assign(r, await session([r], args.runs)); })]);
  ready.forEach((r, i) => { [r.added, r.addedPrivate] = all.added?.[i] ?? []; });
  delete all.added;
  const reads = list.map(({ role, name, screen, status, error, total, plans, cache, private: priv, peak, added, addedPrivate }) => ({ role, name, screen, status, error, total, plans, cache, private: priv, peak, added, addedPrivate }));
  const failed = list.filter((r) => r.status < 400 && (r.error || !r.sql));
  if (failed.length) { console.error(`${failed.length} reads answered in the API and failed here: ${failed[0].name}: ${failed[0].error ?? 'no statement found in the log'}`); process.exitCode = 1; }
  if (args.json) fs.writeFileSync(args.json, JSON.stringify({ all, reads }, null, 1));
  console.log([row(['Role', 'Read', 'total MB', 'plans MB', 'cache MB', 'private MB', 'peak MB', 'adds to one connection, private MB']), row(['---', '---', '---:', '---:', '---:', '---:', '---:', '---:']),
    ...reads.sort((a, b) => (b.total ?? -1) - (a.total ?? -1)).map((r) => row([r.role, r.name, r.total ?? `status ${r.status}`, r.plans ?? '', r.cache ?? '', r.private ?? '', r.error ?? r.peak ?? '', r.addedPrivate ?? ''])),
    row(['all', `${ready.length} reads on one connection`, all.total, all.plans, all.cache, all.private, all.error ?? all.peak, ''])].join('\n'));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(1); });
