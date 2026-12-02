#!/usr/bin/env node
// Mutation witness for the server-telemetry slice (#3307/#3305, spec server-telemetry.spec.md):
// break the money telemetry signal at its anchor (the outbox write-back's trace hand-off) and the
// money-transition trace tests must go red. Same pattern as scripts/odoo-replay-auth-mutation.mjs.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fail, runDenoTest, summary } from './lib/denoWitness.mjs';
import process from 'node:process';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = resolve(REPO, 'supabase/functions/adapter-dispatch/moneyOutboxDeps.ts');
const TEST = 'supabase/functions/adapter-dispatch/moneyOutboxDeps.pushOutcome.test.ts';
const CONFIG = 'supabase/functions/adapter-dispatch/deno.json';
// opts.trace -> undefined: the write-backs still emit the EVENT, but no span ever reaches a run trace.
const FROM = /(, opts\.trace\)\.catch\(\(\) => undefined\);) \/\/ mut:ph-money-telemetry/;
const run = () => runDenoTest(REPO, CONFIG, TEST);

const original = readFileSync(SOURCE, 'utf8');
if (!FROM.test(original)) { console.error('mutation anchor `mut:ph-money-telemetry` not found'); process.exit(2); }
let mutated;
try {
  writeFileSync(SOURCE, original.replace(FROM, ', undefined).catch(() => undefined); // mut:ph-money-telemetry'));
  mutated = run();
} finally {
  writeFileSync(SOURCE, original); // restore first: fail() exits, and exit skips finally blocks
}
const m = summary(mutated);
if (m.failed !== 1) fail(`expected 1 failed (the AC-SET-010 trace test) with the money telemetry signal disabled, saw ${m.failed}`, mutated);
const total = m.passed + m.failed;
// The restored run must be fully green over the same tests the mutated run ran (no hard-coded count).
const clean = run();
const c = summary(clean);
if (c.failed !== 0 || c.passed !== total) fail(`restored source is not green (passed ${c.passed} of ${total}, failed ${c.failed})`, clean);
console.log('money-telemetry mutation: the trace test goes red when the signal is broken, green when restored');
