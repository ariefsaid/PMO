/**
 * Tests for the user-guide index generator (AC-ACG-031, FR-ACG-050/052).
 *
 * The index is what `find` answers "how do I…" questions from, so the properties that matter are:
 * every page yields one chunk per second-level section in each language it has; a page's role hint
 * rides along; editing one page cannot touch another page's chunks; and a committed index that has
 * drifted fails `--check`. No database, no network.
 *
 * Run: node --test scripts/gen-guide-index.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parsePage, parseReadmeTerms, buildGuide, renderGuideModule, readGuideDir, MAX_CHUNK_CHARS } from './gen-guide-index.mjs';

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(scriptsDir, 'gen-guide-index.mjs');

const PAGE = `# Request materials

When a work order needs material, raise a material request.

**Who can do this:** any member of the organisation can raise and send a request.

## Steps

1. Open **Material requests** and choose **New request**.
2. Pick the **Project**, then the **Work order**.

## What the result looks like

The request moves through its statuses.

---

## Bahasa Indonesia

# Mengajukan permintaan material

**Siapa yang bisa melakukannya:** semua anggota organisasi dapat membuat permintaan.

## Langkah-langkah

1. Buka **Permintaan material** dan pilih **Permintaan baru**.

## Hasilnya seperti apa

Permintaan berpindah status.
`;

const ENGLISH_ONLY = `# Fiscal calendar

The month your financial year starts.

**Who can do this:** Admin.

## Set the month

Open Administration and choose the first month.
`;

const OTHER_PAGE = `# Three-way match

Vendor bills are checked against the order and the receipt.

**Who can do this:** Finance.

## Check a bill

Open the bill and compare the three figures.
`;

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'guide-index-'));
}

test('a page with both languages yields chunks in both', () => {
  const res = parsePage(PAGE, 'material-requests/request-materials.md');
  assert.equal(res.title, 'Request materials');
  assert.match(res.roles, /any member of the organisation/);
  const langs = new Set(res.chunks.map((c) => c.lang));
  assert.deepEqual([...langs].sort(), ['en', 'id']);
  const en = res.chunks.filter((c) => c.lang === 'en');
  const id = res.chunks.filter((c) => c.lang === 'id');
  assert.ok(en.length >= 2, `expected the English sections, got ${en.map((c) => c.section)}`);
  assert.ok(id.length >= 2, `expected the Bahasa sections, got ${id.map((c) => c.section)}`);
  const steps = en.find((c) => c.section === 'Steps');
  assert.ok(steps, 'the ## Steps section is a chunk');
  assert.match(steps.text, /choose \*\*New request\*\*/);
  assert.equal(steps.page, 'material-requests/request-materials.md');
  assert.equal(steps.title, 'Request materials');
  assert.match(steps.roles, /any member of the organisation/);
  assert.equal(steps.id, 'material-requests/request-materials.md#steps:en');
  // Pairing: the Bahasa chunk of the same section keeps the English slug, so a lookup by
  // `<page>#<slug>` finds both languages of one section.
  const idSteps = id.find((c) => c.section === 'Langkah-langkah');
  assert.ok(idSteps, 'the Bahasa section is a chunk');
  assert.equal(idSteps.id, 'material-requests/request-materials.md#steps:id');
  assert.match(idSteps.text, /Permintaan baru/);
  // The Bahasa title and role line never leak into a chunk's body.
  for (const c of id) assert.doesNotMatch(c.text, /Siapa yang bisa melakukannya/);
});

test('a page without a Bahasa half yields English chunks only', () => {
  const res = parsePage(ENGLISH_ONLY, 'office/fiscal-calendar.md');
  assert.deepEqual([...new Set(res.chunks.map((c) => c.lang))], ['en']);
  assert.ok(res.chunks.some((c) => c.section === 'Set the month'));
});

test('office pages name their role in a `## Who can do this` section, which is not itself a chunk', () => {
  const page = `# Fiscal calendar

## What this is for

The month your financial year starts.

## Who can do this

- **Set the start month**: Admin, and only when the organisation reads no accounting system.

## Steps

1. Open the setting.
`;
  const res = parsePage(page, 'office/fiscal-calendar.md');
  assert.match(res.roles, /Set the start month\*\*: Admin/);
  assert.deepEqual(res.chunks.map((c) => c.section), ['What this is for', 'Steps']);
});

test('every shipped user-guide page yields titled chunks with a role hint', () => {
  const guideDir = new URL('../docs/user-guide/', import.meta.url).pathname;
  const { pages, readme } = readGuideDir(guideDir);
  // Count the pages on disk independently of the generator's walk (the guide grows with every release).
  const onDisk = fs.readdirSync(guideDir, { recursive: true }).filter((f) => f.endsWith('.md') && f !== 'README.md');
  assert.ok(onDisk.length >= 22);
  assert.equal(Object.keys(pages).length, onDisk.length, 'all non-README pages are indexed');
  assert.ok(readme.length > 0);
  const guide = buildGuide(pages, readme);
  assert.ok(guide.chunks.length > 100);
  for (const chunk of guide.chunks) {
    assert.ok(chunk.title.length > 0, `chunk ${chunk.id} has a title`);
    assert.ok(chunk.roles.length > 0, `chunk ${chunk.id} carries the page's role hint`);
    assert.ok(chunk.text.length > 0 && chunk.text.length <= MAX_CHUNK_CHARS, `chunk ${chunk.id} has a body`);
    assert.ok(chunk.page.endsWith('.md') && !chunk.page.startsWith('README'), `chunk ${chunk.id} names its page`);
  }
  // Both languages of one section share the slug, so a lookup can pair them.
  const en = guide.chunks.find((c) => c.lang === 'en' && c.page === 'material-requests/request-materials.md' && c.section === 'Steps');
  const id = guide.chunks.find((c) => c.lang === 'id' && c.id.replace(/:id$/, '') === en.id.replace(/:en$/, ''));
  assert.ok(id, 'the Bahasa Steps section pairs with the English one');
});

test('every chunk body is capped at the documented length', () => {
  const long = `# Long page\n\n**Who can do this:** Admin.\n\n## Long section\n\n${'word '.repeat(2000)}`;
  const res = parsePage(long, 'x/long.md');
  const section = res.chunks.find((c) => c.section === 'Long section');
  assert.equal(section.text.length, MAX_CHUNK_CHARS);
});

test('editing one page changes only that page’s chunks', () => {
  const before = buildGuide({
    'material-requests/request-materials.md': PAGE,
    'office/three-way-match.md': OTHER_PAGE,
  });
  const edited = buildGuide({
    'material-requests/request-materials.md': PAGE.replace('The request moves through its statuses.', 'The request moves through its statuses in order.'),
    'office/three-way-match.md': OTHER_PAGE,
  });
  const otherBefore = before.chunks.filter((c) => c.page === 'office/three-way-match.md');
  const otherAfter = edited.chunks.filter((c) => c.page === 'office/three-way-match.md');
  assert.deepEqual(otherAfter, otherBefore);
  const changedBefore = before.chunks.filter((c) => c.page === 'material-requests/request-materials.md');
  const changedAfter = edited.chunks.filter((c) => c.page === 'material-requests/request-materials.md');
  assert.notDeepEqual(changedAfter, changedBefore);
  assert.equal(changedAfter.length, changedBefore.length);
});

test('pages are ordered by path, so the output does not depend on walk order', () => {
  const a = buildGuide({ 'b/two.md': OTHER_PAGE, 'a/one.md': ENGLISH_ONLY });
  const b = buildGuide({ 'a/one.md': ENGLISH_ONLY, 'b/two.md': OTHER_PAGE });
  assert.deepEqual(a, b);
  assert.deepEqual([...new Set(a.chunks.map((c) => c.page))], ['a/one.md', 'b/two.md']);
});

test('the README words become terms in the language the README writes them', () => {
  const readme = `# PMO user guide

## Words this guide uses

The guides use the app's default terms:

- **Project** — the contract or job the work belongs to.
- **Work order** — an ordered package of work inside a project.
`;
  const terms = parseReadmeTerms(readme);
  assert.equal(terms.length, 2);
  assert.deepEqual(terms.map((t) => t.key), ['project', 'work_order']);
  assert.equal(terms[0].lang, 'en');
  assert.match(terms[0].text, /the contract or job the work belongs to/);
});

test('the rendered module is deterministic, typed by the catalog types, and holds no value import', () => {
  const one = renderGuideModule(buildGuide({ 'a/one.md': ENGLISH_ONLY }));
  const two = renderGuideModule(buildGuide({ 'a/one.md': ENGLISH_ONLY }));
  assert.equal(one, two);
  const valueImports = one.split('\n').filter((l) => /^\s*import\s+(?!type\b)/.test(l));
  assert.deepEqual(valueImports, [], 'the generated module must import types only (no cycles)');
  assert.match(one, /export const GUIDE: readonly GuideChunk\[\]/);
});

test('--write then --check passes, and a page edit makes --check fail', () => {
  const dir = tmpDir();
  const guides = path.join(dir, 'guide');
  fs.mkdirSync(path.join(guides, 'office'), { recursive: true });
  fs.writeFileSync(path.join(guides, 'one.md'), ENGLISH_ONLY);
  fs.writeFileSync(path.join(guides, 'README.md'), '# Guide\n\n## Words this guide uses\n\n- **Project** — the job.\n');
  const out = path.join(dir, 'guide.generated.ts');

  const write = spawnSync(process.execPath, [script, '--guides', guides, '--out', out], { encoding: 'utf8' });
  assert.equal(write.status, 0, write.stderr);
  assert.ok(fs.existsSync(out));

  const checkOk = spawnSync(process.execPath, [script, '--check', '--guides', guides, '--out', out], { encoding: 'utf8' });
  assert.equal(checkOk.status, 0, checkOk.stderr);

  fs.writeFileSync(path.join(guides, 'one.md'), ENGLISH_ONLY.replace('Open Administration', 'Open **Administration**'));
  const checkStale = spawnSync(process.execPath, [script, '--check', '--guides', guides, '--out', out], { encoding: 'utf8' });
  assert.equal(checkStale.status, 1, 'a drifted index must fail --check');
  assert.match(checkStale.stderr + checkStale.stdout, /out of date|differs/i);
});

test('a page is tagged with its folder’s plan key and its read roles; other pages stay untagged', async () => {
  const { planKeyFor, PAGE_READ_ROLES, PAGE_PLAN_KEYS } = await import('./gen-guide-index.mjs');
  assert.equal(planKeyFor('stock/site-stock-and-transfers.md'), 'stock');
  assert.equal(planKeyFor('office/three-way-match.md'), 'procurement_full');
  assert.equal(planKeyFor('equipment/equipment-daily-status.md'), undefined);
  const stock = parsePage(PAGE, 'stock/x.md').chunks;
  assert.ok(stock.length > 0 && stock.every((c) => c.planKey === 'stock'));
  assert.ok(parsePage(PAGE, 'material-requests/x.md').chunks.every((c) => c.planKey === undefined && c.readRoles === undefined));
  const rolePage = parsePage(PAGE, 'office/plan-vs-actual.md').chunks;
  assert.deepEqual(rolePage[0].readRoles, PAGE_READ_ROLES['office/plan-vs-actual.md']);
  // every mapped page exists, so a rename cannot silently drop its tag
  const { pages } = readGuideDir(path.join(scriptsDir, '..', 'docs', 'user-guide'));
  for (const page of [...Object.keys(PAGE_READ_ROLES), ...Object.keys(PAGE_PLAN_KEYS)]) assert.ok(page in pages, `${page} exists`);
});
