import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

test('moves only form frame imports and preserves mixed mock factories, twice', () => {
  const root = mkdtempSync(join(tmpdir(), 'formframe-'));
  try {
    mkdirSync(join(root, 'pmo-portal'), { recursive: true });
    const file = join(root, 'pmo-portal', 'example.test.tsx');
    writeFileSync(file, `import { Button, FormGrid as Grid, type FormGridProps } from '@/src/components/ui';\nimport type { UseEntityForm } from '@/src/components/ui';\nvi.mock('@/src/components/ui', async (original) => ({ ...await original(), Button: fakeButton, FormGrid: (props) => fakeGrid(props, 1), useEntityForm }));\n`);
    const run = () => spawnSync(process.execPath, ['scripts/part-moves/m07-formframe.mjs', '--root', root], { encoding: 'utf8' });
    const first = run();
    assert.equal(first.status, 0, first.stderr);
    const output = readFileSync(file, 'utf8');
    assert.match(output, /import \{ Button \} from '@\/src\/components\/ui'/);
    assert.match(output, /FormGrid as Grid/);
    assert.match(output, /type FormGridProps/);
    assert.match(output, /import type \{ UseEntityForm \} from '@\/src\/components\/blocks\/form'/);
    assert.match(output, /vi\.mock\('@\/src\/components\/blocks\/form'/);
    assert.match(output, /Button: fakeButton/);
    assert.match(output, /FormGrid: \(props\) => fakeGrid\(props, 1\)/);
    assert.match(output.split("vi.mock('@/src/components/blocks/form'")[1], /useEntityForm/);
    assert.equal(run().status, 0);
    assert.equal(readFileSync(file, 'utf8'), output);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
