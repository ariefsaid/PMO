#!/usr/bin/env node
/**
 * Save one picture of a page at a fixed size. Two uses, one tool, so a screen and its reference are
 * captured the same way:
 *   a reference:  node scripts/screen-shot.mjs https://example.com/page docs/private/references/<name>.png 1440x1300
 *   the app:      node scripts/screen-shot.mjs http://localhost:5173/projects out/projects-before.png 1440x900 --as pm@acme.test
 *   production:   P=<password> node scripts/screen-shot.mjs https://pmo-bfb.pages.dev/work-orders out/spk.png 1867x1124 --as <email> --password-env P --click Columns
 * A localhost page is opened signed in as a seed user (default exec@acme.test), in the light theme. Another
 * site signs in only with --password-env, which names the variable that holds the password.
 * --click "<button name>" (repeatable) presses each visible button in turn before the picture, and the script
 * prints every open menu or dialog that reaches outside the window.
 * Run from the repo root, with the app's dev server already running for a localhost page.
 */
import { checkLoginTarget } from './lib/screenshot-target.mjs';
import { createRequire } from 'node:module';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '../pmo-portal');
const args = process.argv.slice(2);
const as = args.includes('--as') ? args.splice(args.indexOf('--as'), 2)[1] : 'exec@acme.test';
const passwordEnv = args.includes('--password-env') ? args.splice(args.indexOf('--password-env'), 2)[1] : '';
const clicks = [];
while (args.includes('--click')) clicks.push(args.splice(args.indexOf('--click'), 2)[1]);
const [url, out, size = '1440x900'] = args;
if (!url || !out || !/^\d+x\d+$/.test(size)) {
  console.error('usage: node scripts/screen-shot.mjs <url> <out.png> [WIDTHxHEIGHT] [--as email] [--password-env VAR] [--click "<button name>"]...');
  process.exit(2);
}
const [width, height] = size.split('x').map(Number);
const target = new URL(url);
const local = ['localhost', '127.0.0.1'].includes(target.hostname);

if (local || passwordEnv) checkLoginTarget(target);
const { chromium } = createRequire(APP + '/')('@playwright/test');
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width, height }, colorScheme: 'light', deviceScaleFactor: 1 })).newPage();
try {
  if (local || passwordEnv) {
    // The seed password is local test data; it is read from the browser tests' helper, not repeated here.
    const password = passwordEnv
      ? process.env[passwordEnv]
      : /SEED_PASSWORD\s*=\s*['"]([^'"]+)['"]/.exec(readFileSync(APP + '/e2e/helpers.ts', 'utf8'))?.[1];
    if (!password) throw new Error(passwordEnv ? `${passwordEnv} is empty` : 'SEED_PASSWORD not found in pmo-portal/e2e/helpers.ts');
    await page.goto(target.origin + '/login');
    await page.getByLabel(/email/i).waitFor();
    checkLoginTarget(target, page.url());
    await page.getByLabel(/email/i).fill(as);
    checkLoginTarget(target, page.url());
    await page.getByLabel(/password/i).fill(password);
    await page.keyboard.press('Enter');
    await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30000 });
    await page.evaluate("localStorage.setItem('theme', 'light')");
  }
  await page.goto(url, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(2000);
  if (local) await page.evaluate("document.documentElement.classList.remove('dark')");
  for (const name of clicks) {
    await page.getByRole('button', { name }).filter({ visible: true }).first().click();
    await page.waitForTimeout(800);
  }
  const outside = await page.evaluate(() => {
    const { document, innerWidth, innerHeight } = globalThis;
    return [...document.querySelectorAll('[role=menu],[role=dialog],[role=listbox]')].flatMap((e) => {
      const r = e.getBoundingClientRect();
      const off = r.width > 0 && (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight);
      return off ? [`${e.getAttribute('role')} "${e.getAttribute('aria-label') ?? ''}" at ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)} reaches outside ${innerWidth}x${innerHeight}`] : [];
    });
  });
  for (const line of outside) console.log(`OUTSIDE  ${line}`);
  mkdirSync(dirname(resolve(out)), { recursive: true });
  await page.screenshot({ path: out });
  // How to take this picture again: the address, the size and the user, beside the picture.
  appendFileSync(resolve(dirname(resolve(out)), 'captures.tsv'), [basename(out), target.pathname + target.search, size, local || passwordEnv ? as : '', clicks.join(' > '), new Date().toISOString()].join('\t') + '\n');
  console.log(`${out}  ${width}x${height}  ${page.url()}`);
} finally {
  await browser.close();
}
