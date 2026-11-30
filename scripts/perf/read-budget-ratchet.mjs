import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { validateRatchet, isUnsettled } from './read-budget-core.mjs';

const file = 'docs/perf/read-budget.json';
const base = process.env.READ_BUDGET_BASE ?? 'origin/dev';
// A missing base ref is an error; a valid ref predating the budget is its initial adoption.
execFileSync('git', ['rev-parse', '--verify', base], { stdio: 'ignore' });
const exists = spawnSync('git', ['cat-file', '-e', `${base}:${file}`]);
const before = exists.status === 0 ? JSON.parse(execFileSync('git', ['show', `${base}:${file}`], { encoding: 'utf8' })) : { routes: [] };
const after = JSON.parse(readFileSync(file, 'utf8'));
validateRatchet(before, after);
for (const row of after.routes.filter(isUnsettled)) console.warn(`UNSETTLED ${row.role} ${row.route}: ${row.issue}; no ceiling enforced`);
for (const row of after.routes) {
  const previous = before.routes.find((r) => r.route === row.route && r.role === row.role);
  if (previous && Number.isInteger(previous.first) && row.first > previous.first) console.warn(`READ BUDGET WARNING ${row.role} ${row.route}: first baseline ${previous.first} -> ${row.first}; informational only`);
}
console.log('Read-budget ratchet valid; tracked unsettled pairs reported above.');
