#!/usr/bin/env node
// Guard: every e2e spec's `test` must carry the blank-page diagnostics fixture (e2e/support/diagnosticTest.ts).
// The wiring is a tsconfig `paths` entry mapping '@playwright/test' to that file; without it, or with a
// spec importing the real package as 'playwright/test', a failed run carries no evidence. Run --self-test to prove the detector.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORTAL = path.join(ROOT, 'pmo-portal');
const SUPPORT = 'e2e/support/diagnosticTest.ts';

export function mappingMissing(tsconfigText) {
  // tsconfig.json has no comments, so JSON.parse is safe.
  const target = JSON.parse(tsconfigText).compilerOptions?.paths?.['@playwright/test']?.[0];
  return target !== `./${SUPPORT}`;
}
export const bypasses = (source) => /from\s+['"](?:playwright\/test|@playwright\/test\/index)['"]/.test(source);

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : files(full);
    return /\.(ts|mjs)$/.test(e.name) ? [full] : [];
  });
}

if (process.argv.includes('--self-test')) {
  const ok = (c, m) => { if (!c) { console.error(`self-test failed: ${m}`); process.exit(1); } };
  ok(mappingMissing('{"compilerOptions":{"paths":{}}}'), 'missing mapping must be flagged');
  ok(!mappingMissing(`{"compilerOptions":{"paths":{"@playwright/test":["./${SUPPORT}"]}}}`), 'mapping must pass');
  ok(bypasses(`import { test } from 'playwright/test';`), 'direct import must be flagged');
  ok(!bypasses(`import { test } from '@playwright/test';`), 'normal import must pass');
  console.log('check-e2e-diagnostics self-test ok');
  process.exit(0);
}

const problems = [];
if (mappingMissing(readFileSync(path.join(PORTAL, 'tsconfig.json'), 'utf8'))) problems.push(`tsconfig.json paths must map "@playwright/test" to ./${SUPPORT}`);
if (!existsSync(path.join(PORTAL, SUPPORT))) problems.push(`${SUPPORT} is missing`);
for (const f of files(path.join(PORTAL, 'e2e'))) {
  if (f.endsWith(SUPPORT.replace('e2e/', ''))) continue;
  if (bypasses(readFileSync(f, 'utf8'))) problems.push(`${path.relative(ROOT, f)} imports the real package; import '@playwright/test' so the diagnostics fixture applies`);
}
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log('check-e2e-diagnostics ok');
