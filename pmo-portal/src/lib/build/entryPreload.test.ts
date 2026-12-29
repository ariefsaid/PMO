import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

// perf/vendor-chunk M2: pins the POINT of the lazy panel + shim split. Needs a build (dist/);
// CI's verify job builds first. Skipped locally only when dist/ is absent.
const html = resolve(__dirname, '../../../dist/index.html');
describe.skipIf(!existsSync(html))('entry modulepreload list', () => {
  it('#2972 #3041 keeps initial scripts at the measured initial-script budget (1.46 MB after the #3428 startup merge; was 1.61)', () => {
    const assets = new Set([...readFileSync(html, 'utf8').matchAll(/(?:href|src)="([^"]+\.js)"/g)].map((m) => m[1]));
    expect(assets.size).toBeGreaterThan(0);
    const bytes = [...assets].reduce((sum, asset) => sum + statSync(resolve(html, '..', asset.replace(/^\//, ''))).size, 0);
    expect(bytes).toBeLessThanOrEqual(1_460_000);
  });
  it('does not preload recharts, markdown or the viewspec compiler', () => {
    const preloads = [...readFileSync(html, 'utf8').matchAll(/<link rel="modulepreload"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
    expect(preloads.length).toBeGreaterThan(0);
    for (const bad of [/vendor-recharts/, /markdown/i, /compiler/, /\/AssistantPanel-/, /\/pmoNativeRuntime-/]) {
      expect(preloads.filter((p) => bad.test(p)), String(bad)).toEqual([]);
    }
  });
  // CI builds as production does. The rule itself is proven in componentGallery.test.ts.
  it('#2494 holds no route and no code of the component gallery', () => {
    const assets = resolve(html, '../assets');
    const scripts = readdirSync(assets).filter((name) => name.endsWith('.js'));
    expect(scripts.length).toBeGreaterThan(0);
    expect(scripts.filter((name) => /component-?gallery/i.test(name + readFileSync(resolve(assets, name), 'utf8')))).toEqual([]);
  });
});
