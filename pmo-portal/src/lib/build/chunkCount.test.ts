import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * #3428: a cold open costs the renderer loader, module-map and compile work per JS FILE, however small
 * (2-3 s at 2x CPU on /finance, pushing first reads past their 5 s checks). Merging the startup graph took
 * the build from 758 files to MEASURED_JS_CHUNKS and a cold /login from 142 files to 13. This ratchet
 * keeps the count from creeping back: the cap is the measured build plus room for a few new lazy screens.
 * Lower it when the build gets smaller; raising it needs a reason in the PR.
 * 26 Dec (#3757): no CI step ran this file on a build, so the count grew to 937 unseen. The page groups took it to 822.
 * 29 Dec (#3617): new code had taken it back to 832. Joining the files a page always loads together (loadedTogether.ts) took it to 820.
 * What a page loads matters more than this total (pageFiles.test.ts). CI now runs both files after its build.
 * Needs a build (dist/); CI's verify job builds first. Skipped only when dist/ is absent.
 */
const assets = resolve(__dirname, '../../../dist/assets');
const MEASURED_JS_CHUNKS = 820;
const MAX_JS_CHUNKS = 830;

describe.skipIf(!existsSync(assets))('build chunk count', () => {
  const js = () => readdirSync(assets).filter((file) => file.endsWith('.js'));
  it(`#3428 emits no more than ${MAX_JS_CHUNKS} JS chunks (937 before #3757, ${MEASURED_JS_CHUNKS} on 29 Dec)`, () => {
    expect(js().length).toBeGreaterThan(0);
    expect(js().length).toBeLessThanOrEqual(MAX_JS_CHUNKS);
  });
  it('#3428 merges the app startup graph into one chunk the entry preloads', () => {
    expect(js().filter((file) => file.startsWith('app-startup'))).toHaveLength(1);
  });
});
