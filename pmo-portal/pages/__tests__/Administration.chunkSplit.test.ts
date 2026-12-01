/**
 * #3243 — a cold open of Administration › Accounting setup fetched 169 JS chunks: the shell imported
 * every section's settings components statically, so one section paid the whole app's chunk graph
 * (users, people, crews, projects, work orders, journals, Odoo, recharts…). Each section's panel must
 * be reached through a DYNAMIC import, so opening one section loads only its own chunks.
 *
 * This guard reads the shell's source: a section panel imported statically is the regression.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const shell = () => readFileSync(path.join(process.cwd(), 'pages/Administration.tsx'), 'utf8');

/** Section ids the shell declares — the union every panel registry must cover. */
const SECTIONS = [
  'users', 'people', 'document-types', 'clearance', 'modules', 'accounting', 'projects', 'plan',
  'credits', 'exchange-rates', 'terminology', 'document-categories', 'cost-attribution',
  'scheduled-reports', 'usage', 'features', 'integrations',
];

describe('Administration shell chunk split (#3243)', () => {
  it('imports no section panel statically', () => {
    // The shell's own small parts stay static; a section's settings panel is the regression.
    const SHELL_PARTS = ['./admin/AccountingHelp', './admin/sectionLabels', './admin/settingsGroups', './admin/panels/types'];
    const statics = [...shell().matchAll(/^import [^;]*?from '(\.\/admin\/[^']*)';/gm)].map((match) => match[1]);
    expect(statics.filter((file) => !SHELL_PARTS.includes(file)), 'the shell must not statically import a section panel').toEqual([]);
  });

  it('maps every section to its own dynamic panel loader', () => {
    const source = shell();
    const loaders = [...source.matchAll(/lazyWithPreload\(\(\) => import\('\.\/admin\/panels\/[^']*'\)\)/g)];
    expect(loaders.length, 'one dynamic loader per section').toBeGreaterThanOrEqual(SECTIONS.length);
    for (const section of SECTIONS) {
      const key = section.includes('-') ? `'${section}'` : section;
      expect(source, `no panel loader for ${section}`).toContain(`${key}: lazyWithPreload(() => import('./admin/panels/`);
    }
  });
});
