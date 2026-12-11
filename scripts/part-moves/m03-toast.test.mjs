import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

test('moves owned imports and toast mocks without changing other imports, twice safely', () => {
  const root = mkdtempSync(join(tmpdir(), 'toast-move-'));
  try {
    mkdirSync(join(root, 'pmo-portal'), { recursive: true });
    const file = join(root, 'pmo-portal', 'example.tsx');
    writeFileSync(file, "import { Button, useToast as notify, type ToastKind } from '@/src/components/ui';\nimport type { ToastKind as Kind } from '@/src/components/ui/Toast';\nvi.mock('@/src/components/ui', async (orig) => ({ ...(await orig<typeof import('@/src/components/ui')>()), useToast: () => ({ toast: fn }) }));\n");
    const script = resolve('scripts/part-moves/m03-toast.mjs');
    const run = () => spawnSync(process.execPath, [script, '--root', root], { encoding: 'utf8' });
    const first = run();
    assert.equal(first.status, 0, first.stderr);
    const output = readFileSync(file, 'utf8');
    assert.match(output, /import \{ Button \} from '@\/src\/components\/ui';/);
    assert.match(output, /useToast as notify/);
    assert.match(output, /type ToastKind/);
    assert.match(output, /vi\.mock\('@\/src\/components\/blocks\/Toast'/);
    assert.equal(run().status, 0);
    assert.equal(readFileSync(file, 'utf8'), output);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('keeps the other lines of a multiline import intact', () => {
  const root = mkdtempSync(join(tmpdir(), 'toast-move-lines-'));
  try {
    mkdirSync(join(root, 'pmo-portal'), { recursive: true });
    const file = join(root, 'pmo-portal', 'example.tsx');
    writeFileSync(file, "import {\n  Button,\n  useToast,\n  Icon,\n} from '@/src/components/ui';\n");
    const run = spawnSync(process.execPath, [resolve('scripts/part-moves/m03-toast.mjs'), '--root', root], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    assert.match(readFileSync(file, 'utf8'), /import \{\n {2}Button,\n {2}Icon,\n\} from '@\/src\/components\/ui';/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('keeps unrelated mock exports on the barrel', () => {
  const root = mkdtempSync(join(tmpdir(), 'toast-move-mock-'));
  try {
    mkdirSync(join(root, 'pmo-portal'), { recursive: true });
    const file = join(root, 'pmo-portal', 'example.test.tsx');
    writeFileSync(file, "vi.mock('@/src/components/ui', async (orig) => ({ ...await orig(), ProgressBar: () => null, useToast: () => ({ toast: spy }) }));\n");
    const run = spawnSync(process.execPath, [resolve('scripts/part-moves/m03-toast.mjs'), '--root', root], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    const output = readFileSync(file, 'utf8');
    assert.match(output, /vi\.mock\('@\/src\/components\/ui'/);
    assert.match(output, /vi\.mock\('@\/src\/components\/blocks\/Toast'/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('leaves access policy code untouched while moving screen imports', () => {
  const root = mkdtempSync(join(tmpdir(), 'toast-move-permission-'));
  try {
    mkdirSync(join(root, 'pmo-portal', 'pages', 'admin'), { recursive: true });
    const file = join(root, 'pmo-portal', 'pages', 'admin', 'SpendApprovers.tsx');
    const before = "import { useToast } from '@/src/components/ui';\n";
    writeFileSync(file, before);
    mkdirSync(join(root, 'pmo-portal', 'src', 'auth'), { recursive: true });
    const policy = join(root, 'pmo-portal', 'src', 'auth', 'policy.ts');
    writeFileSync(policy, before);
    const run = spawnSync(process.execPath, [resolve('scripts/part-moves/m03-toast.mjs'), '--root', root], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    assert.match(readFileSync(file, 'utf8'), /components\/blocks\/Toast/);
    assert.equal(readFileSync(policy, 'utf8'), before);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
