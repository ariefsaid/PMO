import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build, type Rollup } from 'vite';
import { describe, expect, it } from 'vitest';
import { componentGallery, includesComponentGallery } from './componentGallery';

const ROOT = resolve(__dirname, '../../..');
const PREVIEW = { CF_PAGES: '1', CF_PAGES_BRANCH: 'dev' };

/** Text that only the gallery holds: its address, its component and its own wording. */
const wording = JSON.parse(readFileSync(resolve(ROOT, 'src/gallery/locales/en.json'), 'utf8')) as { intro: string; longText: string };
const TRACES = ['component-gallery', 'ComponentGallery', wording.intro, wording.longText];

/** Builds the real App.tsx. Everything it imports stays outside the bundle except the gallery's own files, so this takes seconds. */
async function buildApp(env: NodeJS.ProcessEnv): Promise<string> {
  const result = await build({
    root: ROOT,
    configFile: false,
    envFile: false,
    logLevel: 'silent',
    mode: 'production',
    plugins: [componentGallery(env)],
    build: {
      write: false,
      minify: false,
      rollupOptions: {
        input: resolve(ROOT, 'App.tsx'),
        preserveEntrySignatures: 'strict',
        external: (id: string) => !id.endsWith('App.tsx') && !id.includes('gallery/') && !/^\.\/(parts|locales|sample|galleryTypes)/.test(id),
      },
    },
  });
  const outputs = (Array.isArray(result) ? result : [result]) as Rollup.RollupOutput[];
  return outputs.flatMap((one) => one.output).map((file) => `${file.fileName}\n${file.type === 'chunk' ? file.code : ''}`).join('\n');
}

describe('component gallery build rule (#2494)', () => {
  it('is in the development server and in a preview build', () => {
    expect(includesComponentGallery('serve', {})).toBe(true);
    expect(includesComponentGallery('build', PREVIEW)).toBe(true);
    expect(includesComponentGallery('build', { COMPONENT_GALLERY: '1' })).toBe(true);
  });

  it('is in no production build, whatever else is set', () => {
    expect(includesComponentGallery('build', {})).toBe(false);
    expect(includesComponentGallery('build', { CF_PAGES: '1' })).toBe(false);
    for (const production of [{ CF_PAGES: '1', CF_PAGES_BRANCH: 'production' }, { VITE_APP_ENV: 'prod' }, { VITE_APP_ENV: ' Production ' }]) {
      expect(includesComponentGallery('build', { ...PREVIEW, ...production, COMPONENT_GALLERY: '1' }), JSON.stringify(production)).toBe(false);
    }
  });

  it('gives the production build no route and no code of the gallery', async () => {
    const code = await buildApp({ CF_PAGES: '1', CF_PAGES_BRANCH: 'production', VITE_APP_ENV: 'prod' });
    expect(code).toContain('/reset-password'); // the real route table was built
    for (const trace of TRACES) expect(code, trace).not.toContain(trace);
  });

  it('gives a preview build the route and the gallery in a file of its own', async () => {
    const code = await buildApp(PREVIEW);
    for (const trace of TRACES) expect(code, trace).toContain(trace);
    expect(code).toMatch(/import\(["']\.\/ComponentGallery-/);
  });
});
