import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../');
const checker = join(repoRoot, 'scripts/check-design-guidance.mjs');
const checkedFiles = [
  'CLAUDE.md',
  'AGENTS.md',
  'GEMINI.md',
  'PRODUCT.md',
  'docs/README.md',
  'DESIGN.md',
  'docs/ux/screen-rules.md',
  'docs/ux/screen-workflow.md',
  'docs/ux/evidence-check.md',
  'docs/ux/field-bindings.md',
  'docs/ux/record-selection.md',
  'docs/ui-catalog.md',
  '.claude/skill-overrides/restructure/SKILL.md',
  '.claude/skill-overrides/restructure/references/compose.md',
  '.claude/skill-overrides/restructure/references/craft.md',
  '.claude/skill-overrides/restructure/references/checks.md',
  '.claude/skill-overrides/chief-of-staff/ux-delivery.md',
  'pmo-portal/index.css',
];

function runChecker(root: string) {
  return spawnSync(process.execPath, [checker, '--root', root], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

describe('design guidance', () => {
  it('keeps the project pointers, canonical sources and screen workflow in agreement', () => {
    const result = runChecker(repoRoot);
    expect(result.status, result.stderr || result.stdout).toBe(0);
  });

  it('rejects only a retired instruction after the complete fixture passes', () => {
    const fixtureRoot = mkdtempSync(join(tmpdir(), 'design-guidance-'));

    try {
      for (const relativePath of checkedFiles) {
        const destination = join(fixtureRoot, relativePath);
        mkdirSync(dirname(destination), { recursive: true });
        cpSync(join(repoRoot, relativePath), destination);
      }

      const baseline = runChecker(fixtureRoot);
      expect(baseline.status, baseline.stderr || baseline.stdout).toBe(0);
      expect(baseline.stdout).toMatch(/Design guidance links and authority checks passed/);

      const instructionsPath = join(fixtureRoot, 'CLAUDE.md');
      writeFileSync(
        instructionsPath,
        `${readFileSync(instructionsPath, 'utf8')}\nRetired rule: repair in small moves.\n`,
      );

      const result = runChecker(fixtureRoot);
      expect(result.status).not.toBe(0);
      expect(result.stdout).toBe('');
      expect(result.stderr.trim().split(/\r?\n/)).toEqual([
        'Design guidance check failed: obsolete guidance is present: /repair in small moves/i',
      ]);
    } finally {
      rmSync(fixtureRoot, { recursive: true, force: true });
    }
  });
});
