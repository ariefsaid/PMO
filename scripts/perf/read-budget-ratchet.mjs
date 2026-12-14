import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { validateRatchet, validateCatalogueCoverage, isUnsettled } from './read-budget-core.mjs';

const file = 'scripts/perf/read-budget-baseline.json';
const base = process.env.READ_BUDGET_BASE ?? 'origin/dev';
// A missing base ref is an error; a valid ref predating the budget is its initial adoption.
execFileSync('git', ['rev-parse', '--verify', base], { stdio: 'ignore' });
const exists = spawnSync('git', ['cat-file', '-e', `${base}:${file}`]);
const after = JSON.parse(readFileSync(file, 'utf8'));
let before;
if (exists.status === 0) {
  before = JSON.parse(execFileSync('git', ['show', `${base}:${file}`], { encoding: 'utf8' }));
} else {
  // One-time adoption: grandfather only pairs present in the old route catalogue. New pairs
  // introduced in this change still start at the 8/15 target.
  const catalogueFile = 'docs/perf/read-budget.json';
  const oldCatalogue = JSON.parse(execFileSync('git', ['show', `${base}:${catalogueFile}`], { encoding: 'utf8' }));
  before = { routes: oldCatalogue.routes.map((old) => {
    const adopted = after.routes.find((row) => row.route === old.route && row.role === old.role);
    if (!adopted) throw new Error(`missing adopted baseline: ${old.route} ${old.role}`);
    return adopted;
  }) };
}
validateRatchet(before, after);
if (exists.status !== 0) {
  // Until the base branch contains the new baseline, compare to the commit that first added it
  // or the explicitly recorded one-time refresh. Later commits in the batch cannot raise it.
  const refresh = 'scripts/perf/read-budget-refresh.json';
  const refreshHistory = spawnSync('git', ['log', '--diff-filter=A', '--format=%H', '-1', 'HEAD', '--', refresh], { encoding: 'utf8' });
  if (refreshHistory.status !== 0) throw new Error('could not check baseline refresh');
  if (refreshHistory.stdout.trim() && !existsSync(refresh)) throw new Error('baseline refresh cannot be removed');
  const anchorFile = existsSync(refresh) ? refresh : file;
  const adoption = spawnSync('git', ['log', '--diff-filter=A', '--format=%H', '-1', 'HEAD', '--', anchorFile], { encoding: 'utf8' });
  if (adoption.status !== 0) throw new Error('could not find baseline adoption');
  if (adoption.stdout.trim()) {
    const adopted = JSON.parse(execFileSync('git', ['show', `${adoption.stdout.trim()}:${file}`], { encoding: 'utf8' }));
    validateRatchet(adopted, after);
  }
}
validateCatalogueCoverage(JSON.parse(readFileSync('docs/perf/read-budget.json', 'utf8')).routes, after.routes);
for (const row of after.routes.filter(isUnsettled)) console.warn(`UNSETTLED ${row.role} ${row.route}: ${row.issue}; no ceiling enforced`);
console.log('Read-budget ratchet valid; tracked unsettled pairs reported above.');
