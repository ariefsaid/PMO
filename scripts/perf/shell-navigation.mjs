/* global window, PopStateEvent -- browser evaluate */
// Local-only shell navigation probe. Reuses the seeded login contract of home-reads.mjs.
import { createRequire } from 'node:module';
const { chromium } = createRequire(new URL('../../pmo-portal/package.json', import.meta.url))('@playwright/test');
const base = process.env.PERF_URL ?? 'http://127.0.0.1:4173';
if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname)) throw Error('local only');
const shell = /shell_bootstrap|organizations|notifications|user_views|safety_records_enabled|actor_may_order_purchases|external_domain_ownership|external_project_bindings|my_waiting_for_you_count/;
const browser = await chromium.launch();
try {
for (const role of ['admin', 'pm']) {
 const context = await browser.newContext({ serviceWorkers: 'block' });
 const page = await context.newPage();
 let reads = [];
 page.on('request', r => { const u = new URL(r.url()); if (u.pathname.includes('/rest/v1/') && shell.test(u.pathname)) reads.push(u.pathname.split('/rest/v1/')[1]); });
 await page.goto(base + '/login');
 await page.getByLabel(/email/i).fill(role + '@acme.test');
 await page.getByLabel(/password/i).fill('Passw0rd!dev');
 await page.getByRole('button', { name: /sign in/i }).click();
 await page.waitForURL(u => !u.pathname.startsWith('/login'));
 async function settle(route) {
  await page.waitForTimeout(Number(process.env.PERF_SETTLE_MS ?? 6000));
  console.log(JSON.stringify({ role, route, reads: reads.length, calls: reads })); reads = [];
 }
 await settle('/');
 for (const route of ['/projects', 'project', '/approvals', '/projects']) {
  if (route === 'project') {
   const link = page.locator('a[href^="/projects/"]').first();
   await link.waitFor(); await link.click();
  } else {
   await page.evaluate(path => { window.history.pushState({}, '', path); window.dispatchEvent(new PopStateEvent('popstate')); }, route);
  }
  await settle(route);
 }
 await context.close();
}
} finally { await browser.close(); }
