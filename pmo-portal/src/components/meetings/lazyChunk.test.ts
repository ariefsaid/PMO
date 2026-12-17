import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const root = resolve(__dirname, '../../..');
const EDITOR_FILES = ['MinutesEditor', 'minutesSchema', 'minutesDictionary', 'ActionItemView'].map((n) => `src/components/meetings/${n}`);

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    if (e === 'node_modules' || e === 'dist' || e === 'e2e' || e.startsWith('.')) continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(tsx?|css)$/.test(e) && !/\.(test|spec)\.tsx?$/.test(e) && !/\.d\.ts$/.test(e)) out.push(p);
  }
  return out;
}
const files = walk(join(root, 'src')).concat(walk(join(root, 'pages')), [join(root, 'App.tsx')]);
const rel = (f: string) => relative(root, f).replace(/\\/g, '/');

describe('the BlockNote editor stays out of the initial bundle (FR-MTG-026)', () => {
  it('AC-MTG-024 only the editor module family imports @blocknote/*', () => {
    const offenders = files
      .filter((f) => /@blocknote\//.test(readFileSync(f, 'utf8')))
      .map(rel)
      .filter((f) => !f.startsWith('src/components/meetings/'));
    expect(offenders).toEqual([]);
  });

  it('AC-MTG-024 nothing imports the editor module family statically — the route reaches it via import()', () => {
    const offenders: string[] = [];
    for (const f of files) {
      const modulePath = rel(f).replace(/\.(tsx?|css)$/, '');
      if (EDITOR_FILES.includes(modulePath)) continue;
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(/^import\s+(?!type\b)[^;]*?from\s+['"]([^'"]+)['"]/gms)) {
        if (EDITOR_FILES.some((e) => m[1].replace('@/', '') === e || m[1].endsWith(e.split('/').pop()!))) {
          offenders.push(`${rel(f)} → ${m[1]}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('keeps the recovery UI off the startup graph and shares one preload with the meeting routes', () => {
    const router = readFileSync(join(root, 'routePreload.ts'), 'utf8');
    const entry = router.match(/import \{ preloadMinutesEditor \} from ['"]@\/(.+?)['"]/);
    expect(entry).not.toBeNull();
    const preload = readFileSync(join(root, entry![1] + '.ts'), 'utf8');
    expect(preload).not.toMatch(/MinutesSlot|editorRetryUrl|createMinutesSlot/);
    expect(preload).toMatch(/import\('\.\/MinutesEditor'\)/);
    const chunk = readFileSync(join(root, 'src/components/meetings/minutesEditorChunk.ts'), 'utf8');
    expect(chunk).toContain(`from './${entry![1].split('/').pop()}'`);
    expect(chunk).toMatch(/preloadMinutesEditor\(/);
  });

  it('AC-MTG-024 MeetingDetail reaches the editor through the shared lazy chunk module — never a static import', () => {
    const detail = readFileSync(join(root, 'pages/MeetingDetail.tsx'), 'utf8');
    const minutes = readFileSync(join(root, 'src/components/meetings/MeetingMinutes.tsx'), 'utf8');
    const create = readFileSync(join(root, 'pages/MeetingCreate.tsx'), 'utf8');
    expect(detail).toMatch(/import MeetingMinutes[^;]*from ['"]@\/src\/components\/meetings\/MeetingMinutes['"]/);
    for (const page of [minutes, create]) {
      expect(page).toMatch(/import \{ MinutesEditor \} from ['"]@\/src\/components\/meetings\/minutesEditorChunk['"]/);
    }
  });
});
