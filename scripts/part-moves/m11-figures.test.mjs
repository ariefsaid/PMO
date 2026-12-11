import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const script = resolve('scripts/part-moves/m11-figures.test.mjs', '..', 'm11-figures.mjs');
const FIGURES = '@/src/components/blocks/figures';

/** A small repo with every form an old figure import takes. Paths are relative to pmo-portal/. */
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'figures-move-'));
  const put = (path, text) => {
    mkdirSync(join(root, 'pmo-portal', path, '..'), { recursive: true });
    writeFileSync(join(root, 'pmo-portal', path), text);
  };
  put('pages/Mixed.tsx', "import { Button, TaxBasisLabel, type StatTile, ListState } from '@/src/components/ui';\nexport const Mixed = () => null;\n");
  put('pages/Own.tsx', "import { chartTheme, tintStatusFill } from '@/src/components/ui/chartTheme';\nimport type { StatTile } from '@/src/components/ui';\nimport { WithheldPrice } from \"@/src/components/ui/WithheldPrice\"\nexport const axis = chartTheme.axis;\n");
  put('pages/Kpi.tsx', "import { Button, KPITile, type KPITone, KPIRow } from '@/src/components/ui';\nimport type { KPITone as Tone } from '@/src/components/ui/KPITile.types.ts';\n");
  put('pages/Many.tsx', "import {\n  Card,\n  StatTiles,\n  type StatTile,\n  ListState,\n} from '@/src/components/ui';\nimport { ProgressBar, type ProgressTone } from '@/src/components/ui/ProgressBar';\n");
  put('src/components/ui/ListPage.tsx', "import { StatTiles } from './StatTiles';\nexport const ListPage = StatTiles;\n");
  put('src/components/ui/Funnel.tsx', "import { chartTheme } from './chartTheme';\nexport const Funnel = chartTheme;\n");
  put('src/components/ui/__tests__/composites.test.tsx', "import { StatTiles } from '../StatTiles';\nimport { Other } from '../Other';\n");
  put('src/components/ui/KPITile.tsx', "import { FigureContent, FIGURE_LINE_CLASS } from './FigureContent';\nimport { useFigureReport, type HiddenFigure } from './useFigureScope';\n");
  put('src/lib/viewspec/registry.ts', "import type { ProgressTone } from '@/src/components/ui/ProgressBar.types.ts';\nimport type { Other } from '@/src/lib/other';\n");
  put('pages/__tests__/Spread.test.tsx', "import { Button } from '@/src/components/ui';\nvi.mock('@/src/components/ui', async (orig) => ({ ...(await orig()), useToast: () => ({ toast: vi.fn() }) }));\n");
  put('pages/__tests__/Split.test.tsx', "vi.mock('@/src/components/ui', () => ({ TaxBasisLabel: () => <i />, Button: FakeButton }));\nvi.mock('@/src/components/ui/FigureScope', () => ({ FigureScope: Noop }));\n");
  put('pages/__tests__/Odd.test.tsx', "vi.mock('@/src/components/ui', () => buildMocks(TaxBasisLabel));\n");
  put('src/components/ui/index.ts', "export { chartTheme } from './chartTheme';\n");
  put('src/components/ui/chartTheme.ts', "export * from '@/src/components/blocks/figures/chartTheme';\n");
  put('src/auth/LoginPage.tsx', "import { TaxBasisLabel } from '@/src/components/ui';\n");
  put('src/components/other/ProgressBar.tsx', "import { ProgressBar } from './ProgressBar';\n");
  return root;
}

test('moves only the figure names, keeps every other import, and changes nothing on a second run', () => {
  const root = fixture();
  try {
    const run = () => spawnSync(process.execPath, [script, '--root', root], { encoding: 'utf8' });
    const first = run();
    assert.equal(first.status, 0, first.stderr);
    const read = (path) => readFileSync(join(root, 'pmo-portal', path), 'utf8');

    // The other names stay on the original line. The figure names go to the folder, on the next line.
    assert.equal(read('pages/Mixed.tsx'), `import { Button, ListState } from '@/src/components/ui';\nimport { TaxBasisLabel, type StatTile } from '${FIGURES}';\nexport const Mixed = () => null;\n`);
    // A statement that holds only figure names keeps its place, its quotes and its semicolons.
    assert.equal(read('pages/Own.tsx'), `import { chartTheme, tintStatusFill } from '${FIGURES}';\nimport type { StatTile } from '${FIGURES}';\nimport { WithheldPrice } from "${FIGURES}"\nexport const axis = chartTheme.axis;\n`);
    assert.equal(read('pages/Kpi.tsx'), `import { Button } from '@/src/components/ui';\nimport { KPITile, type KPITone, KPIRow } from '${FIGURES}';\nimport type { KPITone as Tone } from '${FIGURES}/KPITile.types.ts';\n`);
    // A statement over several lines keeps its shape.
    assert.equal(
      read('pages/Many.tsx'),
      `import {\n  Card,\n  ListState,\n} from '@/src/components/ui';\nimport { StatTiles, type StatTile } from '${FIGURES}';\nimport { ProgressBar, type ProgressTone } from '${FIGURES}';\n`,
    );
    // A relative import from inside ui/ moves too.
    assert.equal(read('src/components/ui/ListPage.tsx'), `import { StatTiles } from '${FIGURES}';\nexport const ListPage = StatTiles;\n`);
    assert.equal(read('src/components/ui/Funnel.tsx'), `import { chartTheme } from '${FIGURES}';\nexport const Funnel = chartTheme;\n`);
    assert.equal(read('src/components/ui/__tests__/composites.test.tsx'), `import { StatTiles } from '${FIGURES}';\nimport { Other } from '../Other';\n`);
    assert.equal(read('src/components/ui/KPITile.tsx'), `import { FigureContent, FIGURE_LINE_CLASS } from '${FIGURES}';\nimport { useFigureReport, type HiddenFigure } from '${FIGURES}';\n`);
    // The pure type file stays its own module: Deno reads it, and Deno reads no JSX.
    assert.equal(read('src/lib/viewspec/registry.ts'), `import type { ProgressTone } from '${FIGURES}/ProgressBar.types.ts';\nimport type { Other } from '@/src/lib/other';\n`);

    // A mock that overrides a figure name keeps its factory, and a second mock covers the new module.
    const split = read('pages/__tests__/Split.test.tsx');
    assert.match(split, /^vi\.mock\('@\/src\/components\/ui', \(\) => \(\{ TaxBasisLabel: \(\) => <i \/>, Button: FakeButton \}\)\);\n/);
    assert.match(split, /vi\.mock\('@\/src\/components\/blocks\/figures', \(\) => \(\{ TaxBasisLabel: \(\) => <i \/>, Button: FakeButton \}\)\);/);
    // A mock of one old file moves to the file of the same name, so it covers what it covered before.
    assert.match(split, /\nvi\.mock\('@\/src\/components\/blocks\/figures\/FigureScope', \(\) => \(\{ FigureScope: Noop \}\)\);$/);

    // Untouched: a mock with no figure name, the barrel, a re-export file, and another module of the same name.
    assert.match(read('pages/__tests__/Spread.test.tsx'), /\{ \.\.\.\(await orig\(\)\), useToast/);
    assert.equal(read('src/components/ui/index.ts'), "export { chartTheme } from './chartTheme';\n");
    assert.equal(read('src/components/ui/chartTheme.ts'), "export * from '@/src/components/blocks/figures/chartTheme';\n");
    assert.equal(read('src/components/other/ProgressBar.tsx'), "import { ProgressBar } from './ProgressBar';\n");

    // A sign-in file is left for a person, and the run says so.
    assert.equal(read('src/auth/LoginPage.tsx'), "import { TaxBasisLabel } from '@/src/components/ui';\n");
    assert.match(first.stdout, /src\/auth\/LoginPage\.tsx/);
    // A factory the script cannot read is left alone, and the run says so.
    assert.equal(read('pages/__tests__/Odd.test.tsx'), "vi.mock('@/src/components/ui', () => buildMocks(TaxBasisLabel));\n");
    assert.match(first.stdout, /pages\/__tests__\/Odd\.test\.tsx/);
    assert.match(first.stdout, /changed \d+ files/);

    const second = run();
    assert.equal(second.status, 0, second.stderr);
    assert.match(second.stdout, /changed 0 files/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('--dry-run lists the files and writes nothing', () => {
  const root = fixture();
  try {
    const before = readFileSync(join(root, 'pmo-portal/pages/Mixed.tsx'), 'utf8');
    const result = spawnSync(process.execPath, [script, '--root', root, '--dry-run'], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /pages\/Mixed\.tsx/);
    assert.equal(readFileSync(join(root, 'pmo-portal/pages/Mixed.tsx'), 'utf8'), before);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
