#!/usr/bin/env node
/**
 * ux-diff.mjs — visible before/after proof for a recomposed screen (issue #3338).
 *
 * Compares two PNGs (the "before" from the last released build, the "after" from the
 * recomposition) and prints the share of pixels that changed — overall and per region of
 * a 3x3 grid — writes a side-by-side PNG next to the "after" file. The number only flags:
 * at or above the repair floor (--min, default 5) the output says "above the repair floor";
 * under it the output says "repair, not a recomposition" and the script exits 1 — a person
 * judges the pair either way. Images of different sizes are compared over the shared
 * top-left area and the size difference is reported.
 *
 * Usage:
 *   node scripts/ux-diff.mjs <before.png> <after.png> [--min <percent>] [--self-test]
 *
 * Runs from any working directory with input files anywhere: pmo-portal/package.json is
 * resolved from the script's own location (walking up to the repository root), never from
 * the caller's cwd. If it is missing — e.g. the script was copied out of the repository —
 * the script prints a one-line error naming the path and exits 2.
 *
 * The PNG reader/writer comes from playwright-core's bundled pngjs
 * (playwright-core/lib/utilsBundle → PNG), resolved from pmo-portal/package.json so no new
 * dependency is added. If a playwright-core upgrade removes that export, the script fails
 * with a clear message instead of silently misbehaving.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

// A per-channel difference of this many 8-bit levels or less is rendering noise (antialiasing,
// sub-pixel text shifting), not a visible change.
export const TOLERANCE = 2;
export const DEFAULT_MIN = 5;
const GRID = 3;

export function pickPng(utilsBundle) {
  const PNG = utilsBundle && utilsBundle.PNG;
  if (typeof PNG !== 'function' || typeof PNG.sync?.read !== 'function' || typeof PNG.sync?.write !== 'function') {
    throw new Error(
      'playwright-core/lib/utilsBundle no longer exports PNG (the bundled pngjs reader/writer); ' +
      'a playwright-core upgrade likely moved or dropped it — update scripts/ux-diff.mjs to the new source.',
    );
  }
  return PNG;
}

export function findPortalPackage(startDir) {
  let dir = startDir;
  for (;;) {
    const candidate = path.join(dir, 'pmo-portal', 'package.json');
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

const PORTAL_PACKAGE = findPortalPackage(HERE);
if (!PORTAL_PACKAGE) {
  console.error(`ux-diff: pmo-portal/package.json not found at or above ${HERE} — the script needs the repository checkout; do not run a copy moved out of it`);
  process.exit(2);
}
const require = createRequire(PORTAL_PACKAGE);
const PNG = pickPng(require('playwright-core/lib/utilsBundle'));

export function loadPng(filePath) {
  let raw;
  try {
    raw = fs.readFileSync(filePath);
  } catch (err) {
    throw new Error(`cannot read ${filePath}: ${err.message}`, { cause: err });
  }
  try {
    return PNG.sync.read(raw);
  } catch (err) {
    throw new Error(`cannot decode ${filePath} as a PNG: ${err.message}`, { cause: err });
  }
}

function sharedSize(before, after) {
  const width = Math.min(before.width, after.width);
  const height = Math.min(before.height, after.height);
  if (width < 1 || height < 1) throw new Error('images share no pixels (one is empty after clamping)');
  return { width, height };
}

function countChanged(before, after, x0, x1, y0, y1, tolerance) {
  // pngjs always decodes to 4 bytes per pixel (RGBA), so rows are uniform and directly indexable.
  let changed = 0;
  for (let y = y0; y < y1; y++) {
    let i = (y * before.width + x0) * 4;
    const end = (y * before.width + x1) * 4;
    let j = (y * after.width + x0) * 4;
    while (i < end) {
      if (
        Math.abs(before.data[i] - after.data[j]) > tolerance ||
        Math.abs(before.data[i + 1] - after.data[j + 1]) > tolerance ||
        Math.abs(before.data[i + 2] - after.data[j + 2]) > tolerance ||
        Math.abs(before.data[i + 3] - after.data[j + 3]) > tolerance
      ) changed++;
      i += 4;
      j += 4;
    }
  }
  return changed;
}

export function changedPercent(before, after, tolerance = TOLERANCE) {
  const { width, height } = sharedSize(before, after);
  const changedPixels = countChanged(before, after, 0, width, 0, height, tolerance);
  const totalPixels = width * height;
  return {
    sharedWidth: width,
    sharedHeight: height,
    totalPixels,
    changedPixels,
    percent: totalPixels ? (changedPixels / totalPixels) * 100 : 0,
  };
}

export function regionBounds(n, parts = GRID) {
  const edges = [];
  for (let i = 0; i <= parts; i++) edges.push(Math.round((n * i) / parts));
  const bounds = [];
  for (let i = 0; i < parts; i++) bounds.push([edges[i], edges[i + 1]]);
  return bounds;
}

export function regionGrid(before, after, tolerance = TOLERANCE) {
  const { width, height } = sharedSize(before, after);
  const cols = regionBounds(width);
  const rows = regionBounds(height);
  const regions = [];
  rows.forEach(([y0, y1], row) => {
    cols.forEach(([x0, x1], col) => {
      const totalPixels = (y1 - y0) * (x1 - x0);
      const changedPixels = countChanged(before, after, x0, x1, y0, y1, tolerance);
      regions.push({ row, col, changedPixels, totalPixels, percent: totalPixels ? (changedPixels / totalPixels) * 100 : 0 });
    });
  });
  return regions;
}

export function sizeReport(before, after) {
  const size = (img) => `${img.width}x${img.height}`;
  const deltas = [];
  if (after.height < before.height) deltas.push(`after is ${before.height - after.height} px shorter`);
  if (after.height > before.height) deltas.push(`after is ${after.height - before.height} px taller`);
  if (after.width < before.width) deltas.push(`after is ${before.width - after.width} px narrower`);
  if (after.width > before.width) deltas.push(`after is ${after.width - before.width} px wider`);
  if (!deltas.length) {
    return `before ${size(before)}, after ${size(after)}: same size, compared in full`;
  }
  const { width, height } = sharedSize(before, after);
  return `before ${size(before)}, after ${size(after)}: compared over the shared top-left ${width}x${height} (${deltas.join('; ')})`;
}

export function composeSideBySide(before, after) {
  const width = before.width + after.width;
  const height = Math.max(before.height, after.height);
  const data = Buffer.alloc(width * height * 4, 255); // white everywhere; real pixels overwrite below
  const blit = (src, x0) => {
    for (let y = 0; y < src.height; y++) {
      const srcStart = y * src.width * 4;
      const destStart = (y * width + x0) * 4;
      src.data.copy(data, destStart, srcStart, srcStart + src.width * 4);
    }
  };
  blit(before, 0);
  blit(after, before.width);
  return { width, height, data };
}

export function writeSideBySide(canvas, afterPath) {
  const outPath = path.join(
    path.dirname(afterPath),
    `${path.basename(afterPath).replace(/\.[^.]+$/, '')}-ux-diff.png`,
  );
  fs.writeFileSync(outPath, PNG.sync.write(canvas));
  return outPath;
}

export function decideExit(percent, min) {
  return percent >= min ? 0 : 1;
}

const pct = (n) => n.toFixed(2);

export function runDiff(beforePath, afterPath, { min = DEFAULT_MIN } = {}) {
  const before = loadPng(beforePath);
  const after = loadPng(afterPath);
  const overall = changedPercent(before, after);
  const regions = regionGrid(before, after);
  const sideBySidePath = writeSideBySide(composeSideBySide(before, after), afterPath);
  const lines = [
    `ux-diff: ${beforePath} vs ${afterPath}`,
    sizeReport(before, after),
    `changed overall: ${pct(overall.percent)}% of pixels (${overall.changedPixels} of ${overall.totalPixels})`,
    `changed by region (${GRID}x${GRID} grid, % changed):`,
    ...regionRows(regions),
    `side-by-side: ${sideBySidePath}`,
    decideExit(overall.percent, min) === 0
      ? `above the repair floor: ${pct(overall.percent)}% changed (floor ${min}%)`
      : `repair, not a recomposition: ${pct(overall.percent)}% changed is under the ${min}% repair floor`,
  ];
  return { lines, percent: overall.percent, regions, sideBySidePath, exit: decideExit(overall.percent, min) };
}

function regionRows(regions) {
  const rows = [];
  for (let row = 0; row < GRID; row++) {
    const cells = regions.filter(r => r.row === row).sort((a, b) => a.col - b.col);
    rows.push('  ' + cells.map(c => pct(c.percent)).join('  '));
  }
  return rows;
}

// -- --self-test -------------------------------------------------------------

function selfTest() {
  const checks = [];
  const check = (name, fn) => {
    fn();
    checks.push(name);
  };
  const makeSolid = (w, h, [r, g, b, a]) => {
    const img = new PNG({ width: w, height: h });
    for (let i = 0; i < img.data.length; i += 4) {
      img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = a;
    }
    return img;
  };

  check('pngjs export guard fires on a bundle without PNG', () => {
    assert.throws(() => pickPng({}), /no longer exports PNG/);
  });

  check('identical images are 0% changed', () => {
    const img = makeSolid(9, 9, [10, 20, 30, 255]);
    assert.equal(changedPercent(img, img).percent, 0);
  });

  check('every pixel differing is 100% changed', () => {
    const a = makeSolid(8, 8, [0, 0, 0, 255]);
    const b = makeSolid(8, 8, [255, 255, 255, 255]);
    assert.equal(changedPercent(a, b).percent, 100);
  });

  check(`tolerance: a ${TOLERANCE}-level shift is noise, ${TOLERANCE + 1} is change`, () => {
    const a = makeSolid(2, 1, [100, 100, 100, 255]);
    const same = makeSolid(2, 1, [100 + TOLERANCE, 100, 100, 255]);
    assert.equal(changedPercent(a, same).changedPixels, 0);
    const diff = makeSolid(2, 1, [100 + TOLERANCE + 1, 100, 100, 255]);
    assert.equal(changedPercent(a, diff).changedPixels, 2);
  });

  check('different sizes compare over the shared top-left area', () => {
    const wide = makeSolid(20, 10, [0, 0, 0, 255]);
    for (let y = 0; y < 10; y++) for (let x = 10; x < 20; x++) {
      const i = (y * 20 + x) * 4;
      wide.data[i] = 255;
    }
    const after = makeSolid(10, 10, [0, 0, 0, 255]);
    const r = changedPercent(wide, after);
    assert.deepEqual([r.sharedWidth, r.sharedHeight, r.changedPixels], [10, 10, 0]);
  });

  check('region bounds cover every pixel exactly once', () => {
    for (const n of [3, 5, 9, 10, 100, 1440, 2588]) {
      const bounds = regionBounds(n);
      const sum = bounds.reduce((t, [a, b]) => t + (b - a), 0);
      assert.equal(sum, n, `bounds for ${n} cover ${sum}`);
      bounds.forEach(([a, b], i) => {
        if (i) assert.equal(a, bounds[i - 1][1], `bounds for ${n} are contiguous at part ${i}`);
        assert.ok(b > a, `bounds for ${n} part ${i} are non-empty`);
      });
    }
  });

  check('a changed block lands only in its own region', () => {
    const a = makeSolid(9, 9, [10, 20, 30, 255]);
    const b = makeSolid(9, 9, [10, 20, 30, 255]);
    for (let y = 3; y < 6; y++) for (let x = 3; x < 6; x++) {
      const i = (y * 9 + x) * 4;
      b.data[i] = 200; b.data[i + 1] = 200; b.data[i + 2] = 200;
    }
    const regions = regionGrid(a, b);
    const centre = regions.find(r => r.row === 1 && r.col === 1);
    assert.equal(centre.percent, 100);
    assert.ok(regions.filter(r => r !== centre).every(r => r.percent === 0));
  });

  check('side-by-side canvas: widths summed, taller height, white gap under the shorter image', () => {
    const tall = makeSolid(4, 6, [10, 0, 0, 255]);
    const short = makeSolid(4, 4, [0, 20, 0, 255]);
    const canvas = composeSideBySide(tall, short);
    assert.deepEqual([canvas.width, canvas.height], [8, 6]);
    const at = (x, y) => {
      const i = (y * canvas.width + x) * 4;
      return [canvas.data[i], canvas.data[i + 1], canvas.data[i + 2], canvas.data[i + 3]];
    };
    assert.deepEqual(at(0, 0), [10, 0, 0, 255]);
    assert.deepEqual(at(4, 3), [0, 20, 0, 255]);
    assert.deepEqual(at(5, 5), [255, 255, 255, 255]);
  });

  check('write/read round-trip preserves the pixels', () => {
    const img = makeSolid(5, 7, [1, 2, 3, 255]);
    const back = PNG.sync.read(PNG.sync.write(img));
    assert.deepEqual([back.width, back.height], [5, 7]);
    assert.ok(back.data.equals(img.data));
  });

  check('exit decision: under the repair floor fails, at or above passes', () => {
    assert.equal(decideExit(4.99, 5), 1);
    assert.equal(decideExit(5, 5), 0);
  });

  check('portal resolution: found from the script directory, null far outside the repository', () => {
    assert.equal(findPortalPackage(HERE), PORTAL_PACKAGE);
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'ux-diff-selftest-'));
    try {
      assert.equal(findPortalPackage(outside), null);
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  console.log(`✓ ux-diff self-test: ${checks.length}/${checks.length}`);
}

// -- CLI ---------------------------------------------------------------------

function usage() {
  return 'usage: node scripts/ux-diff.mjs <before.png> <after.png> [--min <percent>] [--self-test]';
}

function parseArgs(argv) {
  const files = [];
  let min = DEFAULT_MIN;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--min') {
      const value = Number(argv[++i]);
      if (!Number.isFinite(value) || value < 0 || value > 100) {
        throw new Error(`--min needs a number between 0 and 100, got ${argv[i] === undefined ? '(missing)' : argv[i]}`);
      }
      min = value;
    } else {
      files.push(argv[i]);
    }
  }
  if (files.length !== 2) throw new Error(usage());
  return { beforePath: files[0], afterPath: files[1], min };
}

function main(argv) {
  if (argv.includes('--self-test')) {
    selfTest();
    return 0;
  }
  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch (err) {
    console.error(`ux-diff: ${err.message}`);
    return 2;
  }
  try {
    const { lines, exit } = runDiff(parsed.beforePath, parsed.afterPath, { min: parsed.min });
    console.log(lines.join('\n'));
    return exit;
  } catch (err) {
    console.error(`ux-diff: ${err.message}`);
    return 2;
  }
}

// CLI entry point. Guarded so the functions stay importable from scripts/ux-diff.test.mjs (node --test).
const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  process.exitCode = main(process.argv.slice(2));
}
