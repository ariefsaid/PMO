import { describe, it, expect } from 'vitest';
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { median, pageLoadFiles } from './pageFiles';

/**
 * #3617 (F1): a first open fetches a page's own script files after the startup files. Each file costs loader, module-map
 * and compile work on a slow phone. On 20 Dec the median page pulled 30 files; the small common modules chunk brought it
 * to 24.5 in a clean build (CI). A build made beside an untracked .env.local (the test box, a developer Mac) is a different
 * build and counted 21, so measure with that file moved away. The 13 Dec target is 17. Lower the limit when the build gets smaller; raising it needs a reason in the PR.
 * Needs a build (dist/); CI runs this file after its build step with REQUIRE_BUILD set. Skipped elsewhere when dist/ is absent.
 */
// 22 to 24 Dec: 25 to 29, then 27, while screens were redesigned. A build with analytics off counts fewer, so do not use that one.
// 26 Dec (#3757): 27 to 17, the 13 Dec target. The page groups in startupGraph.ts take the build from 27 to 14.
const MAX_MEDIAN_PAGE_FILES = 17;
const dist = resolve(__dirname, '../../../dist');

describe('page load files (counter)', () => {
  it('counts a page closure beyond the files index.html loads', () => {
    const root = mkdtempSync(join(tmpdir(), 'page-files-'));
    mkdirSync(join(root, 'assets'));
    const file = (name: string, body: string) => writeFileSync(join(root, 'assets', name), body);
    writeFileSync(join(root, 'index.html'), '<script type="module" src="/assets/index-a.js"></script><link rel="modulepreload" href="/assets/app-startup-a.js">');
    file('index-a.js', 'import"./app-startup-a.js";');
    file('app-startup-a.js', '');
    file('app-routes-a.js', 'import{a}from"./app-startup-a.js";const p=()=>import(`./Home-a.js`),q=()=>import("./List-a.js");');
    file('Home-a.js', 'import{a}from"./app-startup-a.js";import{b}from"./shared-a.js";');
    file('List-a.js', 'import{b}from"./shared-a.js";import"./table-a.js";');
    file('shared-a.js', 'import{c}from"./tiny-a.js";');
    file('tiny-a.js', '');
    file('table-a.js', '');
    const counts = pageLoadFiles(root);
    expect(Object.fromEntries(counts)).toEqual({ 'Home-a.js': 3, 'List-a.js': 4 });
    expect(median([...counts.values()])).toBe(3.5);
  });
});

describe.skipIf(!existsSync(join(dist, 'index.html')) && !process.env.REQUIRE_BUILD)('page load files (build)', () => {
  it(`a lazy page fetches at most ${MAX_MEDIAN_PAGE_FILES} script files at the median (30 on 20 Dec before #3617)`, () => {
    const counts = pageLoadFiles(dist);
    expect(counts.size).toBeGreaterThan(100);
    expect(median([...counts.values()])).toBeLessThanOrEqual(MAX_MEDIAN_PAGE_FILES);
  });
});
