#!/usr/bin/env node
/* global document -- used only inside page.evaluate callbacks, which run in the browser */
/**
 * The rendered proof of one screen: the app page beside its reference page, in 12 renders
 * (2 widths x 3 text sizes x app and reference), written as one page a person reads in one look.
 *
 *   node scripts/proof.mjs /procurement --ref https://reui.io/blocks/data-grid/advanced/data-grid-advanced-28 --as exec@acme.test
 *   options: --base http://localhost:5173   the running dev server (or SHOT_BASE)
 *            --allow id,id                   finding ids to let through (a known, ticketed defect); they are named on the page
 *            --ref-clip preview|<css selector> clip the reference render to one element ("preview" = the block's preview
 *                                             frame on reui.io, opened on its own address at the frame's width, so no site menu); default: the whole page
 *            --click <selector>               click this element on the app page after it loads, before the picture, so a
 *                                             dialog or drawer is open in it; repeat the flag for several clicks in order
 *            --out docs/private/proof/<name> where the page and the pictures go (default: from the route)
 *
 * On every app render it runs three checks:
 *   1. the taste inspector in app mode (.claude/skills/taste/scripts/inspect.mjs --app), each FAIL blocks;
 *   2. the impeccable detector on the live page (impeccable detect --cdp), each non-advisory finding blocks;
 *   3. a raw colour check: a literal colour in an inline style or an arbitrary class (bg-[#fff]) blocks.
 * The impeccable critique score is read from the newest saved critique of the route (.impeccable/critique/).
 * It is shown, never counted. Exit 0 = no blocking finding. Exit 1 = at least one. Exit 2 = bad usage.
 * The page and the pictures are not tracked: write them under docs/private/ or a scratch folder.
 * Run from the repo root, with the app's dev server already running.
 */
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const APP = join(ROOT, 'pmo-portal');

// The app sets its text size from localStorage 'text-size' (pmo-portal/index.html); CSS zooms the root.
export const TEXT_SIZES = [
  { name: 'default', zoom: 1 },
  { name: 'large', zoom: 1.125 },
  { name: 'larger', zoom: 1.25 },
];
export const WIDTHS = [1440, 390];
const HEIGHT = { 1440: 900, 390: 844 };

/** Pure: the element the reference render is clipped to; null = the whole page. */
export function refClipSelector(value) {
  if (!value) return null;
  return value === 'preview' ? 'iframe[src*="/preview/"]' : value;
}

/**
 * Pure: the detector's spawn result -> its findings. The detector exits 0 with no finding and 2 with findings,
 * both with a JSON array on stdout. Any other exit, a failed start, empty output or output that is not an array
 * is a blocking `detector-error`, never "no findings".
 */
export function detectorFindings({ status, stdout, stderr, error } = {}) {
  const fail = (message) => [{ antipattern: 'detector-error', severity: 'error', message: String(message).slice(0, 200) }];
  if (error) return fail(error.message ?? error);
  if (status !== 0 && status !== 2) return fail(`exit ${status}: ${stderr || stdout || 'no output'}`);
  if (!stdout || !stdout.trim()) return fail(stderr || 'empty output');
  try {
    const found = JSON.parse(stdout);
    return Array.isArray(found) ? found : fail('output is not a list of findings');
  } catch (e) {
    return fail(`output is not JSON: ${e.message}`);
  }
}

/** Pure: did the page land on the route? A redirect (to the sign-in page, say) does not end with it. */
export function landedOnRoute(url, route) {
  let path;
  try { path = new URL(url).pathname; } catch { return false; }
  const bare = (p) => (p.length > 1 ? p.replace(/\/+$/, '') : p);
  return bare(path).endsWith(bare(route));
}

/** Pure: pull every `--click <selector>` out of the arguments. Returns the selectors, in order, and the arguments left. */
export function takeClicks(args) {
  const steps = [];
  const rest = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--click' && args[i + 1] !== undefined) steps.push(args[++i]);
    else rest.push(args[i]);
  }
  return { steps, rest };
}

/** Pure: the 12 renders. */
export function renderPlan() {
  return ['app', 'reference'].flatMap((side) => TEXT_SIZES.flatMap((s) => WIDTHS.map((width) => ({ side, size: s.name, zoom: s.zoom, width }))));
}

// A literal colour is a hex or a colour function holding numbers. hsl(var(--token)) holds a token: it passes.
const LITERAL = String.raw`#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(\s*[\d.-]`;
const COLOUR_IN_STYLE = new RegExp(LITERAL, 'i');
const COLOUR_IN_CLASS = new RegExp(String.raw`\[[^\]]*(?:${LITERAL})`, 'i');

/** Pure: elements as { style, cls } -> the ones that carry a literal colour. A var() value is a token. */
export function rawColours(elements) {
  const hits = [];
  for (const { style = '', cls = '' } of elements) {
    const s = style.replace(/var\([^)]*\)/g, '').replace(/mask[\w-]*:[^;]*;?/g, '');
    const m = COLOUR_IN_STYLE.exec(s);
    if (m) hits.push({ where: 'style', value: m[0], text: style.slice(0, 80) });
    const c = COLOUR_IN_CLASS.exec(cls);
    if (c) hits.push({ where: 'class', value: c[0], text: cls.split(/\s+/).find((x) => COLOUR_IN_CLASS.test(x)) });
  }
  return hits;
}

/** Pure: what stops the run. A taste WARN and a detector advisory only show. */
export function blockingFindings({ taste = [], detect = [], raw = [], allow = [] }) {
  const all = [
    ...taste.filter((f) => f.level === 'FAIL').map((f) => ({ ...f, source: 'taste' })),
    ...detect.filter((f) => f.severity !== 'advisory' && !f.advisory).map((f) => ({ ...f, id: f.antipattern ?? f.id, source: 'impeccable' })),
    ...raw.map((f) => ({ ...f, id: 'raw-colour', source: 'raw-colour' })),
  ];
  // The same finding at the same text size on several widths or elements is one line, with its count.
  const seen = new Map();
  for (const f of all) {
    const key = [f.source, f.id, f.message ?? f.snippet ?? f.text ?? f.value ?? ''].join('|');
    if (seen.has(key)) seen.get(key).count += 1;
    else seen.set(key, { ...f, count: 1 });
  }
  return [...seen.values()].filter((f) => !allow.includes(f.id));
}

/** Pure: snapshots { mtime, text } -> "28/40" from the newest one that names the route, else null. */
export function critiqueScore(snapshots, route) {
  const named = snapshots.filter((s) => s.text.includes(route)).sort((a, b) => b.mtime - a.mtime);
  for (const { text } of named) {
    const total = /total_score\D{1,4}(\d+)/.exec(text)?.[1];
    const max = /max_score\D{1,4}(\d+)/.exec(text)?.[1];
    if (total && max) return `${total}/${max}`;
  }
  return null;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Pure: the one proof page. `results` holds the findings per size; `shots` maps `side-size-width` to a file. */
export function proofPage({ route, ref, role, base, when, score, results, shots, allow = [] }) {
  const blocking = results.flatMap((r) => r.blocking);
  const status = blocking.length ? `FAIL: ${blocking.length} blocking finding(s)` : 'PASS: no blocking finding';
  const rows = TEXT_SIZES.map((s) => {
    const r = results.find((x) => x.size === s.name);
    const cells = WIDTHS.map((w) => `<tr><td class="w">${w} px</td>${['app', 'reference'].map((side) => {
      const f = shots[`${side}-${s.name}-${w}`];
      return `<td>${f ? `<a href="${esc(f)}"><img src="${esc(f)}" loading="lazy"></a>` : 'not rendered'}</td>`;
    }).join('')}</tr>`).join('');
    const list = r.blocking.length
      ? `<ul class="bad">${r.blocking.map((f) => `<li><b>${esc(f.source)}: ${esc(f.id)}</b>${f.count > 1 ? ` (x${f.count})` : ''} ${esc(f.message ?? f.snippet ?? f.text ?? f.value ?? '')}</li>`).join('')}</ul>`
      : '<p class="ok">No blocking finding.</p>';
    const shown = r.shown.length ? `<p class="soft">Shown, not blocking: ${r.shown.map((f) => esc(f.id)).join(', ')}</p>` : '';
    return `<h2>Text size: ${s.name} (zoom ${s.zoom})</h2><table><tr><th></th><th>App ${esc(route)}</th><th>Reference</th></tr>${cells}</table>${list}${shown}`;
  }).join('');
  return `<!doctype html><meta charset="utf-8"><title>Proof ${esc(route)}</title>
<style>body{font:14px/1.5 system-ui;margin:24px;color:#18181b}table{border-collapse:collapse;width:100%}td,th{vertical-align:top;border:1px solid #e4e4e7;padding:6px}
td.w{width:60px;white-space:nowrap}img{max-width:100%;display:block}h1{font-size:20px}h2{font-size:16px;margin-top:28px}.bad{color:#b91c1c}.ok{color:#15803d}.soft{color:#71717a}</style>
<h1>${esc(status)}</h1>
<p>Route <b>${esc(route)}</b> on ${esc(base)} as <b>${esc(role)}</b>. Reference <a href="${esc(ref)}">${esc(ref)}</a>. ${esc(when)}</p>
<p>Impeccable critique score: <b>${score ? esc(score) : 'no saved critique for this route'}</b> (shown only, never blocks).</p>${allow.length ? `<p class="soft">Let through by --allow: ${esc(allow.join(', '))}</p>` : ''}${rows}`;
}

// ---------------------------------------------------------------------------------------------
async function freePort() {
  return new Promise((res, rej) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); });
    s.on('error', rej);
  });
}

function readCritiques() {
  const dir = join(ROOT, '.impeccable', 'critique');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /\.(md|json)$/.test(f)).map((f) => ({ mtime: statSync(join(dir, f)).mtimeMs, text: readFileSync(join(dir, f), 'utf8') }));
}

async function main() {
  const { steps: clicks, rest: args } = takeClicks(process.argv.slice(2));
  const take = (name, def) => { const i = args.indexOf(name); if (i === -1) return def; return args.splice(i, 2)[1] ?? def; };
  const ref = take('--ref');
  const role = take('--as', 'exec@acme.test');
  const base = (take('--base', process.env.SHOT_BASE || 'http://localhost:5173')).replace(/\/$/, '');
  const refClip = refClipSelector(take('--ref-clip', ''));
  const allow = take('--allow', '').split(',').filter(Boolean);
  const route = args[0];
  if (!route?.startsWith('/') || !ref || !/^https?:/.test(ref)) {
    console.error('usage: node scripts/proof.mjs /route --ref https://reference.example/page [--as seed-user-email] [--base http://localhost:5173] [--ref-clip preview] [--click selector] [--out dir]');
    process.exit(2);
  }
  const out = resolve(take('--out', join(ROOT, 'docs/private/proof', route.replace(/^\//, '').replace(/[^\w-]+/g, '-') || 'home')));
  mkdirSync(out, { recursive: true });
  const origin = new URL(base).origin;

  const { chromium } = createRequire(APP + '/')('@playwright/test');
  const password = /SEED_PASSWORD\s*=\s*['"]([^'"]+)['"]/.exec(readFileSync(APP + '/e2e/helpers.ts', 'utf8'))?.[1];
  if (!password) throw new Error('SEED_PASSWORD not found in pmo-portal/e2e/helpers.ts');
  const cdpPort = await freePort();
  const browser = await chromium.launch({ args: [`--remote-debugging-port=${cdpPort}`] });
  const secrets = mkdtempSync(join(tmpdir(), 'proof-'));
  const shots = {};
  let frameSrc = null; // the block preview's own address, read at the first width that shows the frame
  const results = [];
  try {
    // One real sign-in. Each text size is the same session plus its own localStorage value.
    const login = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
    const lp = await login.newPage();
    await lp.goto(origin + '/login');
    await lp.getByLabel(/email/i).fill(role);
    await lp.getByLabel(/password/i).fill(password);
    await lp.keyboard.press('Enter');
    await lp.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30000 });
    const session = await login.storageState();
    await login.close();
    const stateFor = (size) => {
      const state = JSON.parse(JSON.stringify(session));
      let o = state.origins.find((x) => x.origin === origin);
      if (!o) state.origins.push((o = { origin, localStorage: [] }));
      o.localStorage = o.localStorage.filter((i) => i.name !== 'text-size' && i.name !== 'theme').concat([{ name: 'text-size', value: size }, { name: 'theme', value: 'light' }]);
      return state;
    };

    for (const s of TEXT_SIZES) {
      const state = stateFor(s.name);
      const stateFile = join(secrets, `${s.name}.json`);
      writeFileSync(stateFile, JSON.stringify(state), { mode: 0o600 });
      const taste = [], detect = [], raw = [];

      for (const width of WIDTHS) {
        const viewport = { width, height: HEIGHT[width] };
        // The app render, the detector and the raw colour scan share one live page.
        const ctx = await browser.newContext({ viewport, colorScheme: 'light', storageState: state });
        const page = await ctx.newPage();
        let navError = '';
        await page.goto(base + route, { waitUntil: 'networkidle', timeout: 45000 }).catch((e) => { navError = e.message; });
        await page.waitForTimeout(2000);
        if (!landedOnRoute(page.url(), route)) {
          detect.push({ antipattern: 'wrong-page', severity: 'error', message: `landed on ${page.url()}, not ${route}${navError ? ` (${navError.slice(0, 100)})` : ''}`, width, size: s.name });
        }
        for (const selector of clicks) {
          await page.locator(selector).first().click({ timeout: 15000 });
          await page.waitForTimeout(3000);
        }
        await page.evaluate("document.documentElement.classList.remove('dark')");
        const file = `app-${s.name}-${width}.png`;
        await page.screenshot({ path: join(out, file), fullPage: true });
        shots[`app-${s.name}-${width}`] = file;
        const elements = await page.evaluate(() => [...document.querySelectorAll('[style],[class]')].map((e) => ({ style: e.getAttribute('style') || '', cls: typeof e.className === 'string' ? e.className : '' })));
        for (const hit of rawColours(elements)) raw.push({ ...hit, width, size: s.name });
        const d = spawnSync(join(ROOT, '.claude/skills/impeccable/scripts/impeccable'), ['detect', '--cdp', String(cdpPort), '--target', new URL(base).host + route, '--json'], { encoding: 'utf8', maxBuffer: 64 << 20 });
        for (const f of detectorFindings(d)) detect.push({ ...f, width, size: s.name });
        await ctx.close();

        // The reference render, zoomed like the app's text size so the two compare.
        const rctx = await browser.newContext({ viewport, colorScheme: 'light', deviceScaleFactor: 1 });
        const rpage = await rctx.newPage();
        await rpage.goto(ref, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => {});
        await rpage.waitForTimeout(2500);
        await rpage.evaluate((z) => { document.documentElement.style.zoom = String(z); }, s.zoom);
        await rpage.waitForTimeout(500);
        const rfile = `reference-${s.name}-${width}.png`;
        const clipTarget = refClip ? rpage.locator(refClip).first() : null;
        const found = clipTarget ? await clipTarget.count() : 0;
        const tag = found ? await clipTarget.evaluate((e) => e.tagName) : '';
        if (found && tag === 'IFRAME') frameSrc = await clipTarget.getAttribute('src');
        if (refClip && refClip.startsWith('iframe') && !found && frameSrc) {
          // A phone-width page has no frame: open the frame's address at the phone width.
          const fctx = await browser.newContext({ viewport, colorScheme: 'light', deviceScaleFactor: 1 });
          const fpage = await fctx.newPage();
          await fpage.goto(new URL(frameSrc, ref).href, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => {});
          await fpage.waitForTimeout(2500);
          await fpage.evaluate((z) => { document.documentElement.style.zoom = String(z); }, s.zoom);
          await fpage.waitForTimeout(500);
          await fpage.screenshot({ path: join(out, rfile), fullPage: true });
          await fctx.close();
        } else if (found && tag === 'IFRAME') {
          // A block preview is a framed page. A shot of the frame element shows the site's sticky menu over it and
          // an unloaded body, so open the frame's own address in a page as wide as the frame, and shoot that.
          const box = await clipTarget.boundingBox();
          const src = await clipTarget.getAttribute('src');
          const fctx = await browser.newContext({ viewport: { width: Math.round(box.width), height: viewport.height }, colorScheme: 'light', deviceScaleFactor: 1 });
          const fpage = await fctx.newPage();
          await fpage.goto(new URL(src, ref).href, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => {});
          await fpage.waitForTimeout(2500);
          await fpage.evaluate((z) => { document.documentElement.style.zoom = String(z); }, s.zoom);
          await fpage.waitForTimeout(500);
          await fpage.screenshot({ path: join(out, rfile), fullPage: true });
          await fctx.close();
        } else if (found) await clipTarget.screenshot({ path: join(out, rfile) });
        else await rpage.screenshot({ path: join(out, rfile), fullPage: true });
        shots[`reference-${s.name}-${width}`] = rfile;
        await rctx.close();
      }

      const t = spawnSync('node', [join(ROOT, '.claude/skills/taste/scripts/inspect.mjs'), '--app', '--json', '--widths', WIDTHS.join(','), ...(allow.length ? ['--allow', allow.join(',')] : []), '--storage-state', stateFile, '--out', join(out, `taste-${s.name}`), base + route], { encoding: 'utf8', maxBuffer: 256 << 20 });
      try { for (const f of JSON.parse(t.stdout).findings) taste.push({ ...f, size: s.name }); } catch {
        taste.push({ level: 'FAIL', id: 'taste-error', message: (t.stderr || t.stdout || 'no output').slice(0, 200), size: s.name });
      }
      const blocking = blockingFindings({ taste, detect, raw, allow });
      const shown = [...taste.filter((f) => f.level !== 'FAIL'), ...detect.filter((f) => f.severity === 'advisory' || f.advisory).map((f) => ({ ...f, id: f.antipattern }))];
      results.push({ size: s.name, blocking, shown });
    }
  } finally {
    await browser.close();
    rmSync(secrets, { recursive: true, force: true });
  }

  const score = critiqueScore(readCritiques(), route);
  writeFileSync(join(out, 'index.html'), proofPage({ route, ref, role, base, when: new Date().toISOString(), score, results, shots, allow }));
  const blocking = results.flatMap((r) => r.blocking);
  for (const f of blocking) console.log(`BLOCK  ${f.size}  ${f.source}: ${f.id}${f.count > 1 ? ` x${f.count}` : ''}  ${(f.message ?? f.snippet ?? f.text ?? f.value ?? '').toString().slice(0, 110)}`);
  console.log(`critique score: ${score ?? 'none saved'} (not counted)`);
  console.log(`proof page: ${join(out, 'index.html')}  ${blocking.length ? `FAIL (${blocking.length})` : 'PASS'}`);
  process.exit(blocking.length ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
