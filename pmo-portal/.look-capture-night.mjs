// usage: node .look-capture-night.mjs <baseUrl> <tag> <outDir> <width>x<height>
import { chromium } from '@playwright/test';
const [, , base, tag, outDir, vp] = process.argv;
const [w, h] = vp.split('x').map(Number);
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: 'light', deviceScaleFactor: 1 });
const page = await ctx.newPage();
let errs = [];
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
page.on('pageerror', (e) => errs.push('pageerror: ' + String(e).slice(0, 200)));
await page.goto(base + '/login');
await page.getByLabel(/email/i).fill('exec@acme.test');
await page.getByLabel(/password/i).fill('Passw0rd!dev');
await page.keyboard.press('Enter');
await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30000 });
await page.evaluate(() => { try { localStorage.setItem('theme', 'light'); } catch {} });
const settle = async () => {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(1800);
  await page.evaluate(() => document.documentElement.classList.remove('dark'));
};
const firstId = async (list, re) => {
  await page.goto(base + list); await settle();
  const hrefs = await page.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href')));
  const hit = hrefs.find((x) => re.test(x));
  if (hit) return hit.split('?')[0];
  const row = page.locator('tbody tr, [role=row]').nth(1);
  if (await row.count()) { await row.click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(1500); const u = new URL(page.url()).pathname; if (re.test(u)) return u; }
  return null;
};
const routes = [['dashboard', '/'], ['approvals', '/approvals'], ['projects', '/projects']];
const proj = await firstId('/projects', /^\/projects\/[0-9a-f-]{36}/);
if (proj) for (const t of ['', '/spk', '/budget', '/procurement', '/tasks']) routes.push(['project' + (t ? '-' + t.slice(1) : ''), proj + t]);
routes.push(['work-orders', '/work-orders']);
const wo = await firstId('/work-orders', /^\/work-orders\/[0-9a-f-]{36}/); if (wo) routes.push(['work-order', wo]);
routes.push(['procurement', '/procurement']);
const pr = '/procurement/61000000-0000-0000-0000-000000000008';
if (pr) routes.push(['procurement-detail', pr]);
routes.push(['stock', '/stock'], ['equipment', '/equipment'], ['site-reports', '/site-reports']);
const sr = await firstId('/site-reports', /^\/site-reports\/[0-9a-f-]{36}/); if (sr) routes.push(['site-report', sr]);
routes.push(['incidents', '/incidents'], ['companies', '/companies'], ['contacts', '/contacts'], ['sales', '/sales'],
  ['finance-receivables', '/finance/receivables'], ['finance-payables', '/finance/payables'], ['administration', '/administration']);
console.log('ids', { proj, wo, pr, sr });
for (const [name, path] of routes) {
  errs = [];
  await page.goto(base + path); await settle();
  const info = await page.evaluate(() => {
    const t = document.body.innerText;
    return { loading: /loading/i.test(t), errorBoundary: /something went wrong|unexpected error|error boundary/i.test(t), url: location.pathname };
  });
  await page.screenshot({ path: `${outDir}/${name}-${w}-${tag}.png`, fullPage: true });
  console.log(JSON.stringify({ name, path, ...info, consoleErrors: errs.length, first: errs[0] || null }));
}
await browser.close();
