// The browser-test bundle cache must never serve a bundle that was built with other settings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./e2e-build-cache.sh', import.meta.url));

test('a bundle built without the component gallery is not reused for a run that asks for it, nor the other way round', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'e2e-build-cache-'));
  try {
    const bin = path.join(dir, 'bin');
    mkdirSync(bin);
    // Stand-ins: one fixed commit, and a build that writes down the gallery setting and counts itself.
    writeFileSync(path.join(bin, 'git'), '#!/bin/sh\necho fixed-commit\n');
    writeFileSync(path.join(bin, 'npx'), '#!/bin/sh\necho build >> builds\nmkdir -p "$4"\necho "gallery=$COMPONENT_GALLERY" > "$4/bundle"\n');
    for (const name of ['git', 'npx']) chmodSync(path.join(bin, name), 0o755);

    const bundle = (gallery) => {
      const env = { PATH: `${bin}:${process.env.PATH}`, TMPDIR: dir, E2E_BUILD_CACHE: '1' };
      if (gallery) env.COMPONENT_GALLERY = gallery;
      execFileSync('bash', [SCRIPT, 'dist'], { cwd: dir, env });
      return readFileSync(path.join(dir, 'dist', 'bundle'), 'utf8').trim();
    };

    assert.equal(bundle(), 'gallery=');
    assert.equal(bundle('1'), 'gallery=1');
    assert.equal(bundle(), 'gallery=');
    assert.equal(bundle('1'), 'gallery=1');
    assert.equal(readFileSync(path.join(dir, 'builds'), 'utf8'), 'build\nbuild\n', 'the same settings reuse their bundle');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
