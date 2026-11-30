import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { validateRatchet } from './read-budget-core.mjs';

const file = 'docs/perf/read-budget.json';
const base = process.env.READ_BUDGET_BASE ?? 'origin/dev';
// A missing base ref is an error; a valid ref predating the budget is its initial adoption.
execFileSync('git', ['rev-parse', '--verify', base], { stdio: 'ignore' });
const exists = spawnSync('git', ['cat-file', '-e', `${base}:${file}`]);
const before = exists.status === 0 ? JSON.parse(execFileSync('git', ['show', `${base}:${file}`], { encoding: 'utf8' })) : { routes: [] };
validateRatchet(before, JSON.parse(readFileSync(file, 'utf8')));
console.log('Read ceilings measured; no unexplained raises or removed route-role rows.');
