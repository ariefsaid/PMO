import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * #3428 — a cold open loads one request per chunk it touches, and the renderer pays Chrome's
 * loader, module-map and compile work for every FILE at 2x CPU however small it is. Before
 * `codeSplitting` groups, the build emitted 758 JS chunks and a cold /finance open fetched ~226 of
 * them: 2–3 s of main-thread work that pushed the page's first read past its check (12 of 54
 * journeys red on the box). The merge emits 232.
 *
 * This is the ratchet that keeps the file count from creeping back: set just above the chosen
 * build (232) with room for a few new lazy screens, far below the 758 a per-module split returns.
 * Needs a build (dist/); CI's checks job builds before running this. Skipped only when dist/ is absent.
 */
const assets = resolve(__dirname, '../../../dist/assets');
const MAX_JS_CHUNKS = 300;

describe.skipIf(!existsSync(assets))('build chunk count', () => {
  it(`#3428 emits no more than ${MAX_JS_CHUNKS} JS chunks (758 before the app-shared merge, 232 after)`, () => {
    const js = readdirSync(assets).filter((file) => file.endsWith('.js'));
    expect(js.length).toBeGreaterThan(0);
    expect(js.length).toBeLessThanOrEqual(MAX_JS_CHUNKS);
  });

  it('#3428 emits the merged app-shared chunk the journeys were measured against', () => {
    const js = readdirSync(assets).filter((file) => file.endsWith('.js'));
    expect(js.filter((file) => file.startsWith('app-shared'))).toHaveLength(1);
  });
});
