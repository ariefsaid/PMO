import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import {
  TOLERANCE,
  pickPng,
  findPortalPackage,
  regionBounds,
  changedPercent,
  regionGrid,
  sizeReport,
  composeSideBySide,
  writeSideBySide,
  decideExit,
} from './ux-diff.mjs';

const require = createRequire(fileURLToPath(new URL('../pmo-portal/package.json', import.meta.url)));
const PNG = pickPng(require('playwright-core/lib/utilsBundle'));
const SCRIPT = fileURLToPath(new URL('./ux-diff.mjs', import.meta.url));

// -- fixtures --------------------------------------------------------------

function png(width, height, fill = () => [10, 20, 30, 255]) {
  const p = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = fill(x, y);
      const i = (y * width + x) * 4;
      p.data[i] = r; p.data[i + 1] = g; p.data[i + 2] = b; p.data[i + 3] = a;
    }
  }
  return p;
}

function withTmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ux-diff-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function save(p, dir, name) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, PNG.sync.write(p));
  return file;
}

function runCli(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
}

function pixel(img, x, y) {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
}

// -- pure helpers -----------------------------------------------------------

test('pickPng: a utilsBundle without the PNG export fails with the upgrade notice', () => {
  assert.throws(() => pickPng({}), /no longer exports PNG/);
  assert.equal(pickPng({ PNG }), PNG);
});

test('changedPercent: identical images change 0%', () => {
  const a = png(10, 10);
  const r = changedPercent(a, a);
  assert.equal(r.percent, 0);
  assert.equal(r.changedPixels, 0);
  assert.equal(r.totalPixels, 100);
  assert.equal(r.sharedWidth, 10);
  assert.equal(r.sharedHeight, 10);
});

test('changedPercent: images differing everywhere change 100%', () => {
  const before = png(8, 8, () => [0, 0, 0, 255]);
  const after = png(8, 8, () => [255, 255, 255, 255]);
  assert.equal(changedPercent(before, after).percent, 100);
});

test(`changedPercent: a per-channel difference of ${TOLERANCE} is noise, ${TOLERANCE + 1} is change`, () => {
  const before = png(2, 1, () => [100, 100, 100, 255]);
  const afterSame = png(2, 1, () => [100 + TOLERANCE, 100, 100, 255]);
  assert.equal(changedPercent(before, afterSame).changedPixels, 0);
  const afterDiff = png(2, 1, () => [100 + TOLERANCE + 1, 100, 100, 255]);
  assert.equal(changedPercent(before, afterDiff).changedPixels, 2);
});

test('changedPercent: an alpha-only difference counts as changed', () => {
  const before = png(1, 1, () => [50, 50, 50, 255]);
  const after = png(1, 1, () => [50, 50, 50, 0]);
  assert.equal(changedPercent(before, after).changedPixels, 1);
});

test('changedPercent: images of different sizes compare over the shared top-left area only', () => {
  // before is wider than after; the extra right-hand band differs but lies outside the shared area.
  const before = png(20, 10, (x) => (x >= 10 ? [255, 0, 0, 255] : [0, 0, 0, 255]));
  const after = png(10, 10, () => [0, 0, 0, 255]);
  const r = changedPercent(before, after);
  assert.equal(r.sharedWidth, 10);
  assert.equal(r.sharedHeight, 10);
  assert.equal(r.totalPixels, 100);
  assert.equal(r.changedPixels, 0);
});

test('regionBounds: splits n pixels in 3 contiguous parts covering everything once', () => {
  assert.deepEqual(regionBounds(9), [[0, 3], [3, 6], [6, 9]]);
  assert.deepEqual(regionBounds(10), [[0, 3], [3, 7], [7, 10]]);
  assert.deepEqual(regionBounds(5), [[0, 2], [2, 3], [3, 5]]);
});

test('regionGrid: only the region holding the changed pixels reports 100%', () => {
  // 9x9 shared area: regions are exact thirds. Change the centre region (3..6, 3..6).
  const before = png(9, 9);
  const after = png(9, 9, (x, y) => (x >= 3 && x < 6 && y >= 3 && y < 6 ? [200, 200, 200, 255] : [10, 20, 30, 255]));
  const regions = regionGrid(before, after);
  assert.equal(regions.length, 9);
  const centre = regions.find(r => r.row === 1 && r.col === 1);
  assert.equal(centre.percent, 100);
  for (const r of regions) {
    if (r !== centre) assert.equal(r.percent, 0, `region ${r.row},${r.col} should be unchanged`);
  }
});

test('regionGrid: region pixel counts sum to the shared total', () => {
  const before = png(10, 5);
  const after = png(10, 5);
  const regions = regionGrid(before, after);
  const sum = regions.reduce((n, r) => n + r.totalPixels, 0);
  assert.equal(sum, 50);
  assert.deepEqual(regions.map(r => r.totalPixels), [6, 8, 6, 3, 4, 3, 6, 8, 6]); // rows 2/1/2 x cols 3/4/3
});

test('sizeReport: same size says so; different size names the shared area and the deltas', () => {
  const same = sizeReport({ width: 1440, height: 900 }, { width: 1440, height: 900 });
  assert.match(same, /same size/);
  assert.match(same, /1440x900/);
  const diff = sizeReport({ width: 1440, height: 2588 }, { width: 1440, height: 2492 });
  assert.match(diff, /1440x2588/);
  assert.match(diff, /1440x2492/);
  assert.match(diff, /shared top-left 1440x2492/);
  assert.match(diff, /96 px shorter/);
  const narrow = sizeReport({ width: 500, height: 400 }, { width: 400, height: 400 });
  assert.match(narrow, /100 px narrower/);
});

test('composeSideBySide: canvas is widths summed, the taller height, before left and after right', () => {
  const before = png(4, 5, () => [10, 0, 0, 255]);
  const after = png(6, 5, () => [0, 20, 0, 255]);
  const canvas = composeSideBySide(before, after);
  assert.equal(canvas.width, 10);
  assert.equal(canvas.height, 5);
  assert.deepEqual(pixel(canvas, 0, 0), [10, 0, 0, 255]);
  assert.deepEqual(pixel(canvas, 3, 4), [10, 0, 0, 255]);
  assert.deepEqual(pixel(canvas, 4, 0), [0, 20, 0, 255]);
  assert.deepEqual(pixel(canvas, 9, 4), [0, 20, 0, 255]);
});

test('composeSideBySide: the area under a shorter image is white', () => {
  const before = png(4, 6, () => [10, 0, 0, 255]);
  const after = png(4, 4, () => [0, 20, 0, 255]);
  const canvas = composeSideBySide(before, after);
  assert.equal(canvas.width, 8);
  assert.equal(canvas.height, 6);
  assert.deepEqual(pixel(canvas, 5, 5), [255, 255, 255, 255]);
  assert.deepEqual(pixel(canvas, 5, 3), [0, 20, 0, 255]);
  assert.deepEqual(pixel(canvas, 1, 5), [10, 0, 0, 255]);
});

test('writeSideBySide: writes next to the after file as <after>-ux-diff.png and round-trips', (t) => {
  const dir = withTmp(t);
  const beforeFile = save(png(4, 4), dir, 'before.png');
  const afterFile = save(png(4, 4), dir, 'after.png');
  const before = PNG.sync.read(fs.readFileSync(beforeFile));
  const after = PNG.sync.read(fs.readFileSync(afterFile));
  const out = writeSideBySide(composeSideBySide(before, after), afterFile);
  assert.equal(out, path.join(dir, 'after-ux-diff.png'));
  const decoded = PNG.sync.read(fs.readFileSync(out));
  assert.equal(decoded.width, 8);
  assert.equal(decoded.height, 4);
});

test('decideExit: exit 1 under the minimum, 0 at or above it', () => {
  assert.equal(decideExit(9.99, 10), 1);
  assert.equal(decideExit(10, 10), 0);
  assert.equal(decideExit(0, 10), 1);
  assert.equal(decideExit(2.7, 1), 0);
});

// -- module resolution and working directory --------------------------------

test('findPortalPackage: finds pmo-portal/package.json from the script directory', () => {
  const repoRoot = path.resolve(path.dirname(SCRIPT), '..');
  assert.equal(findPortalPackage(path.dirname(SCRIPT)), path.join(repoRoot, 'pmo-portal', 'package.json'));
});

test('findPortalPackage: walks up from nested directories to the nearest pmo-portal', (t) => {
  const outer = withTmp(t);
  const inner = path.join(outer, 'deep', 'deeper');
  fs.mkdirSync(inner, { recursive: true });
  fs.mkdirSync(path.join(outer, 'pmo-portal'));
  fs.writeFileSync(path.join(outer, 'pmo-portal', 'package.json'), '{}');
  assert.equal(findPortalPackage(inner), path.join(outer, 'pmo-portal', 'package.json'));
});

test('findPortalPackage: returns null when nothing above the start has pmo-portal', (t) => {
  const dir = withTmp(t);
  assert.equal(findPortalPackage(dir), null);
});

test('cli: a copy of the script outside the repository fails with one line naming the missing path', (t) => {
  const dir = withTmp(t);
  const copy = path.join(dir, 'ux-diff.mjs');
  fs.copyFileSync(SCRIPT, copy);
  const r = spawnSync(process.execPath, [copy, 'a.png', 'b.png'], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  const errLines = r.stderr.trim().split('\n');
  assert.equal(errLines.length, 1, `expected a single error line, got:\n${r.stderr}`);
  assert.match(errLines[0], /pmo-portal\/package\.json/);
});

test('cli: runs from any working directory with input files anywhere, relative paths included', (t) => {
  const dir = withTmp(t);
  const beforeFile = save(png(30, 30), dir, 'before.png');
  const afterFile = save(png(30, 30), dir, 'after.png');
  const absoluteFromTmp = spawnSync(process.execPath, [SCRIPT, beforeFile, afterFile, '--min', '0'], { encoding: 'utf8', cwd: os.tmpdir() });
  assert.equal(absoluteFromTmp.status, 0, absoluteFromTmp.stderr);
  assert.match(absoluteFromTmp.stdout, /changed overall: 0\.00%/);
  const relativeFromFixtureDir = spawnSync(process.execPath, [SCRIPT, 'before.png', 'after.png', '--min', '0'], { encoding: 'utf8', cwd: dir });
  assert.equal(relativeFromFixtureDir.status, 0, relativeFromFixtureDir.stderr);
  assert.match(relativeFromFixtureDir.stdout, /side-by-side: .*after-ux-diff\.png/);
});

// -- CLI ---------------------------------------------------------------------

test('cli: identical pair is 0.00% changed — under the default repair floor it exits 1, with --min 0 it is above the floor', (t) => {
  const dir = withTmp(t);
  const p = png(30, 30);
  const beforeFile = save(p, dir, 'before.png');
  const afterFile = save(p, dir, 'after.png');
  const r = runCli([beforeFile, afterFile]);
  assert.equal(r.status, 1, `0.00% is under the 5% repair floor so this must exit 1, got ${r.status}\n${r.stdout}`);
  assert.match(r.stdout, /changed overall: 0\.00% of pixels \(0 of 900\)/);
  assert.match(r.stdout, /repair, not a recomposition: 0\.00% changed is under the 5% repair floor/);
  const side = path.join(dir, 'after-ux-diff.png');
  assert.ok(fs.existsSync(side), 'side-by-side should exist next to the after file');
  assert.match(r.stdout, new RegExp(`side-by-side: ${side.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  const lenient = runCli([beforeFile, afterFile, '--min', '0']);
  assert.equal(lenient.status, 0, lenient.stderr);
  assert.match(lenient.stdout, /above the repair floor: 0\.00% changed \(floor 0%\)/);
});

test('cli: 2.7% changed is under the default 5% repair floor and exits 1 as a repair', (t) => {
  const dir = withTmp(t);
  // 10000 px; change exactly 270 of them (2.70%).
  const before = png(100, 100);
  const after = png(100, 100, (x, y) => (y === 2 && x < 100 ? [250, 250, 250, 255] : (y === 5 && x < 100 ? [250, 250, 250, 255] : (y === 8 && x < 70 ? [250, 250, 250, 255] : [10, 20, 30, 255]))));
  const beforeFile = save(before, dir, 'before.png');
  const afterFile = save(after, dir, 'after.png');
  const r = runCli([beforeFile, afterFile]);
  assert.equal(r.status, 1, `expected exit 1 under the minimum, got ${r.status}\n${r.stdout}`);
  assert.match(r.stdout, /changed overall: 2\.70% of pixels \(270 of 10000\)/);
  assert.match(r.stdout, /repair, not a recomposition: 2\.70% changed is under the 5% repair floor/);
});

test('cli: --min lowers the bar and the same pair exits 0', (t) => {
  const dir = withTmp(t);
  const before = png(100, 100);
  const after = png(100, 100, (x, y) => (y === 2 && x < 100 ? [250, 250, 250, 255] : (y === 5 && x < 100 ? [250, 250, 250, 255] : (y === 8 && x < 70 ? [250, 250, 250, 255] : [10, 20, 30, 255]))));
  const r = runCli([save(before, dir, 'b.png'), save(after, dir, 'a.png'), '--min', '1']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /above the repair floor: 2\.70% changed \(floor 1%\)/);
});

test('cli: different sizes are reported with the shared area and still compared', (t) => {
  const dir = withTmp(t);
  const beforeFile = save(png(10, 20), dir, 'before.png');
  const afterFile = save(png(10, 10), dir, 'after.png');
  const r = runCli([beforeFile, afterFile]);
  assert.match(r.stdout, /shared top-left 10x10/);
  assert.match(r.stdout, /10 px shorter/);
  assert.match(r.stdout, /changed overall: 0\.00%/);
});

test('cli: the 3x3 region grid is printed under its own heading', (t) => {
  const dir = withTmp(t);
  const r = runCli([save(png(30, 30), dir, 'b.png'), save(png(30, 30), dir, 'a.png')]);
  assert.match(r.stdout, /changed by region \(3x3 grid, % changed\):/);
  const lines = r.stdout.split('\n');
  const heading = lines.findIndex(l => l.includes('changed by region'));
  const numbers = lines.slice(heading + 1, heading + 4).join(' ').match(/\d+\.\d\d/g);
  assert.equal(numbers.length, 9, 'three rows of three regional percentages');
});

test('cli: --self-test passes', () => {
  const r = runCli(['--self-test']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /self-test/);
});

test('cli: a missing file exits 2 with the path named', (t) => {
  const dir = withTmp(t);
  const r = runCli([path.join(dir, 'nope.png'), save(png(4, 4), dir, 'a.png')]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /nope\.png/);
});

test('cli: usage errors (no files, bad --min) exit 2 with a message on stderr', () => {
  assert.equal(runCli([]).status, 2);
  const badMin = runCli(['--min', 'abc', 'a.png', 'b.png']);
  assert.equal(badMin.status, 2);
  assert.match(badMin.stderr, /--min/);
});
