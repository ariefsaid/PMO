#!/usr/bin/env node
// What one API connection holds while it serves the real mix, and what a correction changes. Local stack only, seeded as load-mix.mjs says.
//   SUPABASE_ANON_KEY=... node scripts/perf/connection-memory.mjs --save calls.json      capture the SQL of every call once (plan-memory.mjs)
//   node scripts/perf/connection-memory.mjs --calls calls.json --name base [--set "a = b; ..."] [--before "<sql>"] [--after "<sql>"] [--prepare f.sql]
//        [--rounds 3] [--reopen <calls>] [--json out.json] [--each out.json]
// A round is the list of screens in proportion to the real mix (ROLES of load-mix.mjs), in one fixed shuffled order, each with all its calls.
// Every call is its own transaction on one connection, as in the API. --before runs inside each transaction after the sign-in, --after before its
// end, and --prepare once before the first call (it stays in the database: undo it yourself). --reopen takes a new connection after so many calls.
// "Mean private" is the mean over all calls: what one connection costs the server while it works.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { ROLES } from './load-mix.mjs';
import { percentile } from './load-run.mjs';
import { MB, SERVER, capture, psqlArgs } from './plan-memory.mjs';

const o = { calls: null, save: null, name: 'base', set: '', before: '', after: '', prepare: '', rounds: 3, reopen: 0, json: null, each: null };
for (let i = 2; i < process.argv.length; i += 2) {
  const k = process.argv[i].replace(/^--/, '');
  if (!(k in o)) throw new Error(`unknown argument ${process.argv[i]}`);
  o[k] = ['rounds', 'reopen'].includes(k) ? Number(process.argv[i + 1]) : process.argv[i + 1];
}

/** One round: every screen at least once, the others by weight, in an order that is the same in every run. */
export function screensOfRound(size = 60) {
  const weight = Object.values(ROLES).flatMap((r) => {
    const all = Object.values(r.screens).reduce((a, b) => a + b, 0);
    return Object.entries(r.screens).map(([s, w]) => [s, (r.share / r.think) * (w / all)]);
  });
  const sum = weight.reduce((a, [, w]) => a + w, 0);
  const list = weight.flatMap(([s, w]) => Array(Math.max(1, Math.round((w / sum) * size))).fill(s));
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
}

if (o.save) {
  const list = (await capture()).filter((r) => r.sql && r.status < 400);
  // capture() keeps one copy of a call that several screens make, so the file says which screens make it.
  const routes = JSON.parse(fs.readFileSync(new URL('./load-mix-routes.json', import.meta.url), 'utf8'));
  const calls = list.map(({ role, name, screen, setup, sql }) => ({ role, name, screen, setup, sql }));
  const screens = Object.fromEntries(Object.entries(routes).map(([s, r]) => {
    const role = r.email.match(/^lf-(\w+)-/)[1];
    const names = new Set(r.calls.map((c) => c.path.split('?')[0].replace('/rest/v1/', '')));
    return [s, calls.flatMap((c, i) => (c.role === role && (c.screen === s || (names.has(c.name) && !calls.some((d) => d.name === c.name && d.screen === s))) ? [i] : []))];
  }));
  fs.writeFileSync(o.save, JSON.stringify({ calls, screens }));
  console.log(`${calls.length} calls saved`);
  process.exit(0);
}

const { calls, screens } = JSON.parse(fs.readFileSync(o.calls, 'utf8'));
const round = screensOfRound().flatMap((s) => screens[s]);
const MEMORY = "\\! awk '/RssAnon|VmHWM|RssFile|RssShmem/ {printf \"%s%s \", $1, $2} END {print \"\"}' /proc/$PID/status";
const CONTEXTS = `select 'SNAP', sum(total_bytes), sum(free_bytes), coalesce(sum(total_bytes) filter (where name = 'CachedPlan'), 0), coalesce(sum(total_bytes) filter (where name in ('CachedPlanSource', 'CachedPlanQuery')), 0), coalesce(sum(total_bytes) filter (where name like 'PL/pgSQL%'), 0), sum(total_bytes) filter (where name = 'CacheMemoryContext' or name = 'index info' or name like 'relation rules%' or name like '%policy%') from pg_backend_memory_contexts;`;
const once = (i) => `\\echo CALL ${i}\n\\timing on\nbegin;\n${calls[i].setup};\n${o.before}\n\\o /dev/null\n${calls[i].sql};\n${o.after}\n\\o\ncommit;\n\\timing off\n\\echo END\n${MEMORY}`;
const open = [...SERVER.map((x) => `set ${x};`), o.set && `${o.set};`, 'select pg_backend_pid() as pid \\gset', '\\setenv PID :pid'];
let served = 0;
const input = [o.prepare && fs.readFileSync(o.prepare, 'utf8'), ...open, CONTEXTS, MEMORY,
  ...Array.from({ length: o.rounds }, () => [...round.flatMap((i) => (o.reopen && served++ && (served - 1) % o.reopen === 0 ? ['\\connect -', ...open, once(i)] : [once(i)])), '\\echo ROUND', CONTEXTS, MEMORY]).flat()].filter(Boolean).join('\n');

const p = spawn('docker', psqlArgs('postgres'));
let out = '', err = '';
p.stdout.on('data', (d) => { out += d; });
p.stderr.on('data', (d) => { err += d; });
p.stdin.end(input);
await new Promise((r) => p.on('close', r));

const rounds = [];
let cur = { ms: [], anon: [], peak: [] }, ms = null, call = null;
const each = {};
for (const line of out.split('\n')) {
  let m;
  if ((m = line.match(/^CALL (\d+)/))) { call = +m[1]; ms = 0; }
  else if ((m = line.match(/^Time: ([\d.]+) ms/)) && ms !== null) ms += +m[1];
  else if (line === 'END') { cur.ms.push(ms); (each[call] ??= []).push({ ms: +ms.toFixed(1), round: rounds.length + 1 }); ms = null; }
  else if ((m = line.match(/^SNAP\|(.*)/))) cur.snap = m[1].split('|').map(Number);
  else if ((m = line.match(/VmHWM:(\d+) .*?RssAnon:(\d+) RssFile:(\d+) RssShmem:(\d+)/))) {
    const anon = m[2] * 1024;
    if (call !== null && cur.ms.length > cur.anon.length) { each[call].at(-1).private = MB(anon); cur.anon.push(anon); }
    else { cur.private = anon; if (!rounds.length || cur.ms.length) rounds.push(cur); cur = { ms: [], anon: [] }; }
  }
}
const [start, ...done] = rounds;
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const row = (r, i) => `| ${o.name} | ${i + 1} | ${MB(r.snap[0])} | ${MB(r.snap[2])} | ${MB(r.snap[3])} | ${MB(r.snap[4])} | ${MB(r.snap[5])} | ${MB(r.private)} | ${MB(mean(r.anon))} | ${MB(Math.max(...r.anon))} | ${percentile(r.ms, 50).toFixed(1)} | ${percentile(r.ms, 95).toFixed(0)} | ${(r.ms.reduce((a, b) => a + b, 0) / 1000).toFixed(1)} |`;
console.log(`${round.length} calls in each round. New connection: ${MB(start.snap[0])} MB in contexts, ${MB(start.private)} MB private.`);
console.log('| Case | Round | In contexts MB | Ready plans | Query trees | Functions | Descriptions | Private MB | Mean private MB | Highest private MB | Middle ms | Slowest 5% ms | All calls s |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
done.forEach((r, i) => console.log(row(r, i)));
const errors = [...new Set(err.match(/ERROR:.*/g) ?? [])];
if (errors.length) { console.log(`ERRORS: ${err.match(/ERROR:/g).length}\n${errors.slice(0, 5).join('\n')}`); process.exitCode = 1; }
if (o.each) fs.writeFileSync(o.each, JSON.stringify(Object.entries(each).map(([i, e]) => ({ role: calls[i].role, name: calls[i].name, e })), null, 1));
if (o.json) fs.writeFileSync(o.json, JSON.stringify({ name: o.name, rounds: done.map((r) => ({ curve: r.anon.map((a, i) => [calls[round[i]].name, MB(a), +r.ms[i].toFixed(1)]), mean: mean(r.anon), snap: r.snap, private: r.private, highest: Math.max(...r.anon), p50: percentile(r.ms, 50), p95: percentile(r.ms, 95) })) }, null, 1));
