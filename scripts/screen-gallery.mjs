#!/usr/bin/env node
/**
 * One page for the owner to judge redesigned screens: reference, before and after side by side, with
 * the list of what the reference shows. It refuses a screen folder that lacks any of the four files,
 * so a redesign cannot reach the owner without its reference and its list.
 *
 * A screen's proof lives in the main checkout: docs/private/look-proof/<screen>/
 *   reference.png (owner-approved target)  before.png  after.png  promise.md  audit.md   (after-390.png is optional)
 * Run: node scripts/screen-gallery.mjs [screen ...]   → docs/private/look-proof/gallery.html
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// audit.md holds the impeccable audit of the after screen (its five scores and the findings left open).
const NEED = ['reference.png', 'before.png', 'after.png', 'promise.md', 'audit.md', 'evidence.json'];
/** The files a screen folder still lacks. */
export const missing = (present) => NEED.filter((f) => !present.includes(f));

if (process.argv.includes('--self-test')) {
  const eq = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) { console.error(`screen-gallery self-test: ${what}: ${JSON.stringify(a)}`); process.exit(1); } };
  eq(missing(NEED), [], 'complete');
  eq(missing(['after.png', 'before.png']), ['reference.png', 'promise.md', 'audit.md', 'evidence.json'], 'no reference, no list, no audit, no evidence');
  console.log('screen-gallery self-test: ok');
  process.exit(0);
}

// The private folder is untracked, so it exists only in the main checkout.
const main = execFileSync('git', ['worktree', 'list', '--porcelain'], { encoding: 'utf8' }).split('\n')[0].replace(/^worktree /, '');
const root = process.env.LOOK_PROOF_DIR ?? join(main, 'docs/private/look-proof');
const asked = process.argv.slice(2);
const screens = (asked.length ? asked : readdirSync(root).filter((d) => statSync(join(root, d)).isDirectory() && existsSync(join(root, d, 'after.png')))).sort();
if (!screens.length) { console.error(`screen-gallery: no screen folder with an after.png under ${root}`); process.exit(1); }

const bad = screens.map((s) => [s, missing(existsSync(join(root, s)) ? readdirSync(join(root, s)) : [])]).filter(([, m]) => m.length);
if (bad.length) {
  for (const [s, m] of bad) console.error(`screen-gallery: ${s} lacks ${m.join(', ')}`);
  console.error('A redesign is shown with its reference, its before, its after, its list and its audit (see docs/ux/screen-workflow.md).');
  process.exit(1);
}

// evidence.json is checked by the evidence validator (docs/ux/evidence-check.md): a redesign cannot be shown without it.
for (const s of screens) {
  try { execFileSync('node', [join(dirname(fileURLToPath(import.meta.url)), 'check-ux-evidence.mjs'), join(root, s, 'evidence.json')], { stdio: ['ignore', 'ignore', 'inherit'] }); } catch { console.error(`screen-gallery: ${s} has incomplete or stale UX evidence.`); process.exit(1); }
}

const esc = (t) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const html = `<!doctype html><meta charset="utf-8"><title>Screens to judge</title>
<style>body{font:14px/1.5 system-ui;margin:24px;color:#18181b;background:#f4f4f5}section{background:#fff;border:1px solid #e4e4e7;border-radius:12px;padding:16px;margin:0 0 24px}
h2{margin:0 0 12px;font-size:18px}.row{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}figure{margin:0}figcaption{font-weight:600;margin:0 0 4px}
img{width:100%;border:1px solid #e4e4e7;border-radius:8px}pre{white-space:pre-wrap;background:#fafafa;border-radius:8px;padding:12px;margin:12px 0 0}.phone{max-width:240px;margin-top:12px}</style>
<h1>Screens to judge (${screens.length})</h1>
${screens.map((s) => `<section><h2>${esc(s)}</h2><div class="row">${['reference', 'before', 'after'].map((k) => `<figure><figcaption>${k}</figcaption><a href="${s}/${k}.png"><img src="${s}/${k}.png" alt="${s} ${k}"></a></figure>`).join('')}</div>
${existsSync(join(root, s, 'after-390.png')) ? `<figure class="phone"><figcaption>after, phone</figcaption><img src="${s}/after-390.png" alt="${s} phone"></figure>` : ''}
<pre>${esc(readFileSync(join(root, s, 'promise.md'), 'utf8'))}</pre>
<pre>${esc(readFileSync(join(root, s, 'audit.md'), 'utf8'))}</pre></section>`).join('\n')}`;
writeFileSync(join(root, 'gallery.html'), html);
console.log(`${join(root, 'gallery.html')}  ${screens.length} screen(s): ${screens.join(', ')}`);
