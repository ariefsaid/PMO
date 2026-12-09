#!/usr/bin/env node
// #2958: prove the slow-journey summary path that the CI upload step collects. The Playwright report says
// which passing journeys used 60% or more of their limit; this counts the summary files under the run's
// output root and fails when one is missing, so a renamed file or a stale upload glob is caught on the run
// that made it instead of staying unproven.
// The fixture decides on its own clock and the report records the runner's, so this demands a file only for
// a pass CLEARLY above the share: a journey within MARGIN of the boundary may or may not have one.
// usage: node scripts/check-slow-journey-files.mjs <output-root> <playwright-report.json> [...]
//        node scripts/check-slow-journey-files.mjs --self-test
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { audit } from './check-e2e-time-budget.mjs';
import { SLOW_JOURNEY_FILE, SLOW_JOURNEY_SHARE } from '../pmo-portal/e2e/support/slowJourney.mjs';

const SELF_TEST_LABEL = 'check-slow-journey-files self-test';
const MARGIN = 0.02; // two clocks decide: a pass this close to the share may or may not have written a file

/** The summary files under a run's output root, at any depth (the test's own dir and the attachment copy). */
export function summaryFiles(root) {
  const found = [];
  const visit = (dir) => {
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile() && entry.name === SLOW_JOURNEY_FILE) found.push(full);
    }
  };
  if (statSync(root, { throwIfNoEntry: false })?.isDirectory()) visit(root);
  return found;
}

function slowPasses(report) {
  const result = audit([{ source: 'playwright.json', report }]);
  return result.measurements.filter((measurement) => measurement.status === 'passed'
    && measurement.utilization >= SLOW_JOURNEY_SHARE + MARGIN).length;
}

export function check(root, reports) {
  let expected = 0;
  for (const report of reports) expected += slowPasses(report);
  const files = summaryFiles(root);
  return { expected, found: files.length, ok: files.length >= expected };
}

function fixture(duration, timeout = 1000, status = 'expected', resultStatus = 'passed') {
  return {
    suites: [{
      title: 'case.spec.ts',
      file: 'e2e/case.spec.ts',
      specs: [{
        title: 'journey',
        file: 'e2e/case.spec.ts',
        line: 7,
        tests: [{
          projectName: 'chromium',
          status,
          timeout,
          annotations: [],
          results: [{ status: resultStatus, duration, retry: 0 }],
        }],
      }],
    }],
    errors: [],
  };
}

function selfTest() {
  const ok = (condition, label) => {
    if (!condition) {
      console.error(`${SELF_TEST_LABEL}: ${label}`);
      process.exit(1);
    }
  };
  const root = mkdtempSync(path.join(tmpdir(), 'slow-journey-files-'));
  try {
    const testDirectory = path.join(root, 'case-journey-chromium');
    mkdirSync(path.join(testDirectory, 'attachments'), { recursive: true });
    const file = path.join(testDirectory, SLOW_JOURNEY_FILE);
    writeFileSync(file, '{}\n');

    ok(check(root, [fixture(700)]).ok, 'a 70% pass with its file passes');
    ok(!check(root, [fixture(700), fixture(800)]).ok, 'two slow passes with one file fail');

    // Playwright stores its own copy as slow-journey-summary-json-<hash>.json in attachments/; the upload
    // glob matches only the exact name, so that copy must not stand in for a missing original.
    writeFileSync(path.join(testDirectory, 'attachments', `${SLOW_JOURNEY_FILE}-json-abc.json`), '{}\n');
    ok(check(root, [fixture(700)]).found === 1, 'the hashed attachment copy is not the upload target');

    // With the only file gone, each case below fails if its rule wrongly demands a summary.
    rmSync(file);
    ok(check(root, [fixture(610)]).ok, 'a pass within the boundary margin may keep no file');
    ok(check(root, [fixture(500)]).ok, 'a fast pass needs no file');
    ok(check(root, [fixture(700, 1000, 'expected', 'failed')]).ok, 'a failed attempt needs no summary');
    ok(check(root, [fixture(0, 1000, 'skipped', 'skipped')]).ok, 'a skipped test needs no summary');
    ok(!check(root, [fixture(700)]).ok, 'a missing file at the upload path fails');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  console.log(`${SELF_TEST_LABEL}: ok`);
}

const invokedDirectly = process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url;
if (invokedDirectly) {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--self-test') {
    selfTest();
  } else if (args.length < 2) {
    console.error('usage: node scripts/check-slow-journey-files.mjs <output-root> <playwright-report.json> [...]');
    console.error('       node scripts/check-slow-journey-files.mjs --self-test');
    process.exit(2);
  } else {
    const [root, ...reportPaths] = args;
    const reports = [];
    let failed = false;
    for (const reportPath of reportPaths) {
      try {
        reports.push(JSON.parse(readFileSync(reportPath, 'utf8')));
      } catch {
        console.error(`ERROR report=${path.basename(reportPath)} code=unreadable-report`);
        failed = true;
      }
    }
    if (failed) process.exit(1);
    const result = check(root, reports);
    if (!result.ok) {
      console.error(`ERROR slow-journey summary: expected ${result.expected}, found ${result.found} under the run output root`);
      process.exit(1);
    }
    console.log(`slow-journey summaries: ok (slow passes ${result.expected}, files ${result.found})`);
  }
}
