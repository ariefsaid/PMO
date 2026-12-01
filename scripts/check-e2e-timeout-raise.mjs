#!/usr/bin/env node
// Guard: a commit that RAISES an e2e timeout (test.setTimeout, `timeout:` options incl. expect,
// test.slow, playwright config timeouts) must say so with `Timeout-OK: <owner's words>` in its
// message. Owner rule: a timeout is an app-speed signal; raising one needs the owner's words.
//   node scripts/check-e2e-timeout-raise.mjs [--base origin/dev] | --self-test
// Known limits (accepted): a value behind a constant or computed expression is not read, and a
// merge-resolution edit has no per-commit diff of its own. CI's per-commit check is a drift
// guard against "widen it to go green", not a guard against someone set on evading it.
// ponytail: a raise = an added timeout above the removed one in the same hunk (paired in order),
// or, with nothing removed to pair with, above Playwright's default (30 s for test-level setters,
// 5 s for every `...timeout:` option) or any test.slow(. Comment lines are skipped; a number in a
// trailing comment is still read.
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PATHS = ['pmo-portal/e2e', 'pmo-portal/playwright.config.ts'];
const NUM = '[\\d_ *.]+?';
const VALUE = new RegExp(
  `\\b(set(?:Default(?:Navigation)?)?Timeout)\\(\\s*(${NUM})\\s*\\)` // setTimeout( / setDefaultTimeout( / setDefaultNavigationTimeout(
  + `|\\b(timeout|actionTimeout|navigationTimeout|globalTimeout|expectTimeout)\\s*[:=]\\s*(${NUM})\\s*[,;)}\\n]` // options, config keys, `x = 1;`
  + '|(test\\.slow)\\(',
  'g',
);

const num = (expr) => expr.replace(/_/g, '').split('*').reduce((p, x) => p * Number(x), 1);
const isComment = (line) => /^\s*(\/\/|\/\*|\*)/.test(line);
const timeouts = (line) => isComment(line) ? [] : [...line.matchAll(VALUE)].map((m) => (m[5]
  ? { value: Infinity, def: 0 }
  : { value: num(m[2] ?? m[4]), def: m[1] ? 30000 : 5000 }));

// Unified diff (-U0) -> descriptions of raised timeouts. `raised` is injectable for the mutation.
export function raises(diff, raised = (add, del) => add > del) {
  const found = [];
  let file = '';
  let del = [];
  let add = [];
  const flush = () => {
    add.forEach((a, i) => {
      const d = del[i]?.value;
      if (d === undefined ? raised(a.value, a.def) : raised(a.value, d)) found.push(`${file}: ${d ?? `default ${a.def}`} -> ${a.value}`);
    });
    del = [];
    add = [];
  };
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) { flush(); file = line.slice(6); }
    else if (line.startsWith('@@')) flush();
    else if (line.startsWith('-') && !line.startsWith('---')) del.push(...timeouts(line.slice(1) + '\n'));
    else if (line.startsWith('+')) add.push(...timeouts(line.slice(1) + '\n'));
  }
  flush();
  return found;
}

const git = (...a) => spawnSync('git', a, { encoding: 'utf8' });

function main(base) {
  const mb = git('merge-base', base, 'HEAD');
  if (mb.status !== 0) { console.log(`check-e2e-timeout-raise: ${base} not found, skipped`); return 0; }
  const shas = git('rev-list', '--no-merges', `${mb.stdout.trim()}..HEAD`).stdout.split('\n').filter(Boolean);
  let bad = 0;
  for (const sha of shas) {
    const msg = git('log', '-1', '--format=%B', sha).stdout;
    if (/^Timeout-OK:\s*\S+/m.test(msg)) continue;
    const diff = git('show', '-U0', '--format=', sha, '--', ...PATHS).stdout;
    for (const r of raises(diff)) { console.error(`${sha.slice(0, 9)} raises a timeout (${r}); add 'Timeout-OK: <owner words>' to its message`); bad++; }
  }
  if (!bad) console.log(`check-e2e-timeout-raise: ok (${shas.length} commits)`);
  return bad ? 1 : 0;
}

function selfTest() {
  const rep = (rm, ad) => `+++ b/pmo-portal/e2e/a.spec.ts\n@@ -1 +1 @@\n-${rm}\n+${ad}\n`;
  const ins = (...ad) => `+++ b/pmo-portal/e2e/a.spec.ts\n@@ -0,0 +1 @@\n${ad.map((l) => `+${l}`).join('\n')}\n`;
  const n = (diff, raised) => raises(diff, raised).length;
  // replaced lines
  assert.equal(n(rep('test.setTimeout(120_000);', 'test.setTimeout(180_000);')), 1);
  assert.equal(n(rep('await x.click({ timeout: 5_000 });', 'await x.click({ timeout: 10 * 1000 });')), 1);
  assert.equal(n(rep('  timeout: 30_000,', '  timeout: 60_000,')), 1);
  assert.equal(n(rep('await a();', 'test.slow();')), 1);
  assert.equal(n(rep('test.setTimeout(180_000);', 'test.setTimeout(120_000);')), 0, 'lowering is fine');
  assert.equal(n(rep('test.setTimeout(120_000);', 'test.setTimeout(120_000);')), 0, 'unchanged is fine');
  // inserted lines: above the default is a raise
  assert.equal(n(ins('test.setTimeout(900_000);')), 1);
  assert.equal(n(ins('test.slow();')), 1);
  assert.equal(n(ins('test.describe.configure({ timeout: 90_000 });')), 1);
  assert.equal(n(ins('await page.goto(url, { timeout: 15_000 });')), 1);
  assert.equal(n(ins('await expect(a).toBeVisible({ timeout: 20_000 });')), 1);
  assert.equal(n(ins('await l.click({ timeout: 5_000 });')), 0, 'the 5 s default is not a raise');
  assert.equal(n(ins('test.setTimeout(30_000);')), 0, 'the 30 s test default is not a raise');
  assert.equal(n(ins('// was timeout: 90_000', ' * timeout: 90_000')), 0, 'comment lines are skipped');
  // camelCase knobs and `;`-terminated assignment
  for (const line of ['actionTimeout: 20_000,', 'navigationTimeout: 60_000,', 'globalTimeout: 3_600_000,', 'page.setDefaultTimeout(60_000);', 'page.setDefaultNavigationTimeout(60_000);', 'const o = { expectTimeout = 20_000 };', 'timeout = 20_000;']) {
    assert.equal(n(ins(line)), 1, line);
  }
  assert.equal(n(rep('actionTimeout: 10_000,', 'actionTimeout: 20_000,')), 1);
  assert.equal(n(rep('page.setDefaultTimeout(60_000);', 'page.setDefaultTimeout(30_000);')), 0);
  // mutation: a check that never reports a raise must be caught by the fixtures above
  for (const diff of [rep('test.setTimeout(120_000);', 'test.setTimeout(180_000);'), ins('test.setTimeout(900_000);'), ins('actionTimeout: 20_000,')]) {
    assert.equal(n(diff, () => false), 0);
    assert.equal(n(diff), 1);
  }
  console.log('check-e2e-timeout-raise: self-test ok');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  if (a.includes('--self-test')) selfTest();
  else process.exitCode = main(a[a.indexOf('--base') + 1] || 'origin/dev');
}
