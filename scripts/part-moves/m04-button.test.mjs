import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const script = resolve('scripts/part-moves/m04-button.mjs');

test('moves only owned imports, preserves protected files, and is idempotent', () => {
  const root = mkdtempSync(join(tmpdir(), 'button-move-'));
  try {
    mkdirSync(join(root, 'pmo-portal/src/auth'), { recursive: true });
    mkdirSync(join(root, 'pmo-portal/pages'), { recursive: true });
    const page = join(root, 'pmo-portal/pages/Sample.tsx');
    const auth = join(root, 'pmo-portal/src/auth/LoginPage.tsx');
    const source = "import { Button, type IconName, ListState, Icon as Glyph } from '@/src/components/ui';\nimport type { ButtonProps } from '../src/components/ui/Button';\n";
    writeFileSync(page, source);
    writeFileSync(auth, source);
    const run = () => spawnSync(process.execPath, [script, '--root', root], { encoding: 'utf8' });
    const first = run();
    assert.equal(first.status, 0, first.stderr);
    const result = readFileSync(page, 'utf8');
    assert.match(result, /import \{ ListState \} from '@\/src\/components\/ui'/);
    assert.match(result, /Button/);
    assert.match(result, /Icon as Glyph/);
    assert.match(result, /type IconName/);
    assert.doesNotMatch(result, /components\/ui\/Button/);
    assert.equal(readFileSync(auth, 'utf8'), source);
    assert.equal(run().status, 0);
    assert.equal(readFileSync(page, 'utf8'), result);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('moves a direct module mock and keeps the barrel mock for other parts', () => {
  const root = mkdtempSync(join(tmpdir(), 'button-mock-'));
  try {
    mkdirSync(join(root, 'pmo-portal/pages'), { recursive: true });
    const page = join(root, 'pmo-portal/pages/Sample.test.tsx');
    writeFileSync(page, "vi.mock('@/src/components/ui/Button', async (original) => original<typeof import('@/src/components/ui/Button')>());\nvi.mock('@/src/components/ui', async (original) => ({ ...(await original()), ListState: () => null }));\n");
    const result = spawnSync(process.execPath, [script, '--root', root], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const text = readFileSync(page, 'utf8');
    assert.match(text, /vi\.mock\('@\/src\/components\/blocks\/ActionButton'/);
    assert.match(text, /vi\.mock\('@\/src\/components\/ui'/);
    assert.match(text, /ListState/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('duplicates a Button barrel mock for the new module without changing the other mock', () => {
  const root = mkdtempSync(join(tmpdir(), 'button-mock-barrel-'));
  try {
    mkdirSync(join(root, 'pmo-portal/pages'), { recursive: true });
    const file = join(root, 'pmo-portal/pages/Sample.test.tsx');
    const original = "vi.mock('@/src/components/ui', async (importOriginal) => {\n  const actual = await importOriginal<typeof import('@/src/components/ui')>();\n  const ButtonWithVariant = actual.Button;\n  return { ...actual, Button: ButtonWithVariant };\n});\n";
    writeFileSync(file, original);
    const run = () => spawnSync(process.execPath, [script, '--root', root], { encoding: 'utf8' });
    assert.equal(run().status, 0);
    const output = readFileSync(file, 'utf8');
    assert.ok(output.includes(original.trim()));
    assert.match(output, /vi\.mock\('@\/src\/components\/blocks\/ActionButton'/);
    assert.equal(run().status, 0);
    assert.equal(readFileSync(file, 'utf8'), output);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('moves Button mocks in money-related test files', () => {
  const root = mkdtempSync(join(tmpdir(), 'button-money-mock-'));
  try {
    mkdirSync(join(root, 'pmo-portal/pages/imprest'), { recursive: true });
    const file = join(root, 'pmo-portal/pages/imprest/PlansSection.test.tsx');
    const original = "vi.mock('@/src/components/ui', async (importOriginal) => {\n  const actual = await importOriginal<typeof import('@/src/components/ui')>();\n  const ButtonWithVariant = actual.Button;\n  return { ...actual, Button: ButtonWithVariant };\n});\n";
    writeFileSync(file, original);
    const directMock = join(root, 'pmo-portal/pages/imprest/Float.test.tsx');
    writeFileSync(directMock, "vi.mock('@/src/components/ui/Button', async () => ({}));\n");
    const result = spawnSync(process.execPath, [script, '--root', root], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const output = readFileSync(file, 'utf8');
    assert.match(output, /vi\.mock\('@\/src\/components\/blocks\/ActionButton'/);
    assert.match(readFileSync(directMock, 'utf8'), /vi\.mock\('@\/src\/components\/blocks\/ActionButton'/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
