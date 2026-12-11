import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const script = resolve('scripts/part-moves/m05-fields.mjs');
test('moves only field imports and their mock while leaving security and money names alone, idempotently', () => {
  const root = mkdtempSync(join(tmpdir(), 'm05-fields-'));
  try {
    const pages = join(root, 'pmo-portal/pages');
    mkdirSync(pages, { recursive: true });
    const app = join(pages, 'Sample.tsx');
    const auth = join(pages, 'SignIn.tsx');
    const mock = join(pages, 'Sample.test.tsx');
    const input = "import { Button, TextField as Text, type ComboboxOption, NumberField } from \"@/src/components/ui\";\nimport type { SelectFieldProps } from \"@/src/components/ui/FormFields\";\n";
    writeFileSync(app, input);
    writeFileSync(auth, input);
    writeFileSync(mock, "vi.mock(\"@/src/components/ui\", async (original) => ({ ...await original(), TextField: Fake, Button: FakeButton }));\n");
    const run = () => spawnSync(process.execPath, [script, root], { encoding: 'utf8' });
    let result = run();
    assert.equal(result.status, 0, result.stderr);
    const out = readFileSync(app, 'utf8');
    assert.match(out, /Button, NumberField.*components\/ui/);
    assert.match(out, /TextField as Text/);
    assert.match(out, /type ComboboxOption/);
    assert.match(out, /import type \{ SelectFieldProps \} from .@\/src\/components\/blocks\/fields/);
    assert.equal(readFileSync(auth, 'utf8'), input);
    assert.match(readFileSync(mock, 'utf8'), /vi\.mock\(.@\/src\/components\/blocks\/fields/);
    result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(app, 'utf8'), out);
    assert.match(result.stdout, /0 files/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
