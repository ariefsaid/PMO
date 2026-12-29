#!/usr/bin/env node
// #3534: the shared signed-in shell and every route keep their script size.
//
// Bytes are COMPRESSED: gzip, in decimal bytes. #3526 sets the ceilings "in decimal bytes over the same gzip server".
// Response headers are not counted. The ceilings, per open of a route, shared shell included:
//   shared shell 300,000 bytes · the project tabs as listed below (#3526) · every other route 480,000 · 45 scripts.
//
// It reads a finished production build and starts none. A route's scripts are the ones index.html loads plus the
// route's own list in the route map that startupPreload.ts writes into index.html: route table, page, and all they
// import. The shared shell is the set of scripts that every route downloads.
// Code that a page starts by itself later (a dynamic import, such as a chart or a data file) is not in the map, so
// these figures are lower than a browser measures. scripts/perf/route-sweep.mjs measures a real open.
//
// A figure over its ceiling has its present size in route-size-baseline.json. That file only goes down: a limit may not
// rise above, or be added to, the one on the base branch (ROUTE_SIZE_BASE, default origin/dev). Before the file is on
// the base branch, --write records today's sizes. After that, --write only lowers them.
//
//   node scripts/check-route-size.mjs           # after `npm run build` in pmo-portal/ (or PMO_DIST_DIR=<dir>)
//   node scripts/check-route-size.mjs --write   # record or lower the limits
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const BASELINE = 'scripts/route-size-baseline.json';
const MAX_SCRIPTS = 45;
const SHELL_BYTES = 300_000;
const ROUTE_BYTES = 480_000;
/** #3526, "Proposed JS ceiling". Tabs that are absent here have the same 480,000 as every other route. */
const PROJECT_BYTES = { activity: 400_000, history: 400_000, overview: 450_000, ':tab': 450_000, budget: 440_000, orders: 460_000, materials: 430_000, documents: 440_000, issues: 430_000 };
/** Two builds of the same source differ by up to about 200 bytes a route: build time, commit and file names are in the code. */
export const NOISE_BYTES = 1_000;
/** Routes that the map leaves out, with the name of their page file. */
const UNMAPPED = { '/people/:personId': 'PersonDetail', '/equipment/people/:personId': 'PersonDetail' };

export function ceilingFor(name) {
  if (name === 'shell') return { bytes: SHELL_BYTES, scripts: MAX_SCRIPTS };
  const [, tab] = name.match(/^\/projects\/:projectId(?:\/(.+))?$/) ?? [];
  const project = name === '/projects/:projectId' ? PROJECT_BYTES.overview : PROJECT_BYTES[tab];
  return { bytes: project ?? ROUTE_BYTES, scripts: MAX_SCRIPTS };
}

/** Route pattern → the files its early download names, from the script startupPreload.ts writes. */
function routeMap(html) {
  const [, names, lists, routes] = html.match(/const files = ("[^"]*")\.split\(' '\), lists = (\[.*?\]), routes = (\[.*\]);/) ?? [];
  const [, folder] = html.match(/link\.href = ("[^"]*") \+ files\[position\]/) ?? [];
  if (!names || !folder) throw new Error('No route map in index.html. startupPreload.ts writes it; update this check when its form changes.');
  const files = JSON.parse(names).split(' ');
  const steps = JSON.parse(lists);
  return Object.fromEntries(JSON.parse(routes).map(([route, list]) => {
    let position = 0;
    return [route, steps[list].split(' ').map((step) => `${JSON.parse(folder)}${files[position += Number(step)]}.js`)];
  }));
}

export function measure(dist, unmapped = UNMAPPED) {
  const html = readFileSync(join(dist, 'index.html'), 'utf8');
  const startup = [...html.matchAll(/(?:src|href)="([^"]+\.js)"/g)].map((match) => match[1]);
  const routes = routeMap(html);
  const assets = readdirSync(join(dist, 'assets'));
  const chunk = (name) => {
    const found = assets.filter((file) => file.startsWith(`${name}-`) && file.length === `${name}-12345678.js`.length && file.endsWith('.js'));
    if (found.length !== 1) throw new Error(`Expected one ${name} file in the build, found ${found.length}. Correct UNMAPPED in this check.`);
    return `/assets/${found[0]}`;
  };
  const read = (file) => readFileSync(join(dist, file));
  const withImports = (roots) => {
    const seen = new Set();
    for (const queue = [...roots]; queue.length;) {
      const file = queue.pop();
      if (seen.has(file)) continue;
      seen.add(file);
      queue.push(...[...read(file).toString().matchAll(/(?:\bfrom|\bimport)\s*["'`]\.\/([^"'`]+\.js)["'`]/g)].map((match) => `/assets/${match[1]}`));
    }
    return [...seen];
  };
  for (const [route, page] of Object.entries(unmapped)) routes[route] ??= withImports([chunk('app-routes'), chunk(page)]);

  const gzip = new Map();
  const size = (files) => {
    let bytes = 0;
    for (const file of files) {
      if (!gzip.has(file)) gzip.set(file, gzipSync(read(file)).length);
      bytes += gzip.get(file);
    }
    return { bytes, scripts: files.size };
  };
  const sets = Object.entries(routes).map(([route, files]) => [route, new Set([...startup, ...files])]);
  const shared = [...sets[0][1]].filter((file) => sets.every(([, files]) => files.has(file)));
  return { shell: size(new Set(shared)), routes: Object.fromEntries(sets.map(([route, files]) => [route, size(files)])) };
}

const everything = ({ shell, routes }) => ({ shell, ...routes });
const number = (value) => value.toLocaleString('en-US');

export function failuresFor(sizes, limits) {
  const now = everything(sizes);
  const failures = Object.keys(limits).filter((name) => !now[name]).map((name) => `${name}: this route is gone. Remove its limit (--write does this).`);
  for (const [name, figures] of Object.entries(now)) for (const [unit, ceiling] of Object.entries(ceilingFor(name))) {
    const recorded = limits[name]?.[unit];
    if (figures[unit] <= Math.max(ceiling, (recorded ?? 0) + (recorded && unit === 'bytes' ? NOISE_BYTES : 0))) continue;
    failures.push(`${name}: ${number(figures[unit])} ${unit}, over its ${recorded ? `recorded limit of ${number(recorded)}` : `ceiling of ${number(ceiling)}`}`);
  }
  return failures;
}

export function raised(before, after) {
  return Object.entries(after).flatMap(([name, limits]) => Object.entries(limits)
    .filter(([unit, limit]) => !(limit <= before[name]?.[unit]))
    .map(([unit, limit]) => `${name}: the ${unit} limit may only go down (${before[name]?.[unit] ? number(before[name][unit]) : 'none'} → ${number(limit)})`));
}

/** The limits to record: all figures over their ceiling, or with earlier limits, those limits lowered. */
export function lowered(sizes, before) {
  const result = {};
  for (const [name, figures] of Object.entries(everything(sizes))) for (const [unit, ceiling] of Object.entries(ceilingFor(name))) {
    const limit = before ? Math.min(figures[unit], before[name]?.[unit] ?? 0) : figures[unit];
    if (limit > ceiling) (result[name] ??= {})[unit] = limit;
  }
  return result;
}

/** Addresses in the route table that no measured route matches. `/home` only forwards to `/`. */
export function uncoveredRoutes(routeTable, measured) {
  const patterns = measured.map((route) => new RegExp(`^${route.replace(/:\w+/g, '[^/]+')}$`));
  return [...new Set([...routeTable.matchAll(/path: '([^']+)'/g)].map((match) => match[1]))]
    .filter((route) => route !== '*' && route !== '/home' && !patterns.some((pattern) => pattern.test(route)));
}

function baseLimits() {
  const ref = process.env.ROUTE_SIZE_BASE || 'origin/dev';
  // A missing base branch is an error. A base branch without the file means that this change adds it.
  execFileSync('git', ['rev-parse', '--verify', ref], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
  const shown = spawnSync('git', ['show', `${ref}:${BASELINE}`], { cwd: ROOT, encoding: 'utf8' });
  return shown.status === 0 ? JSON.parse(shown.stdout) : null;
}

function main() {
  const dist = resolve(process.env.PMO_DIST_DIR ?? join(ROOT, 'pmo-portal/dist'));
  if (!existsSync(join(dist, 'index.html'))) throw new Error(`No build in ${dist}. Run \`npm run build\` in pmo-portal/ first.`);
  const sizes = measure(dist);
  const base = baseLimits();
  const path = join(ROOT, BASELINE);
  if (process.argv.includes('--write')) {
    const limits = lowered(sizes, base);
    writeFileSync(path, `${JSON.stringify(limits, null, 2)}\n`);
    console.log(`${BASELINE}: ${Object.keys(limits).length} limits ${base ? 'lowered or kept' : 'recorded'}`);
    return;
  }
  const limits = JSON.parse(readFileSync(path, 'utf8'));
  console.log('   gzip bytes  scripts  route (largest first)');
  for (const [name, { bytes, scripts }] of [['shell', sizes.shell], ...Object.entries(sizes.routes).sort(([, a], [, b]) => b.bytes - a.bytes)])
    console.log(`${number(bytes).padStart(13)}  ${String(scripts).padStart(7)}  ${name}${limits[name] ? '  (over its ceiling, recorded)' : ''}`);
  const failures = [
    ...failuresFor(sizes, limits),
    ...(base ? raised(base, limits) : []),
    ...uncoveredRoutes(readFileSync(join(ROOT, 'pmo-portal/appRoutes.tsx'), 'utf8'), Object.keys(sizes.routes)).map((route) => `${route}: not measured. Add its page file to UNMAPPED in this check.`),
  ];
  if (failures.length) {
    console.error(`\ncheck-route-size: ${failures.length} problem(s)\n  ${failures.join('\n  ')}\nLoad less before the first content: keep charts, editors, exports and other pages' code behind a dynamic import.`);
    process.exit(1);
  }
  console.log('\ncheck-route-size: no size over its limit');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
