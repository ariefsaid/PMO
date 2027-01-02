/**
 * #3243 — a cold open of Administration › Accounting setup fetched 169 JS chunks: the shell imported
 * every section's settings components statically, so one section paid the whole app's chunk graph
 * (users, people, crews, projects, work orders, journals, Odoo, recharts…). Each section's panel must
 * be its own dynamic import, and the URL must start it beside the shell, so one section loads only its
 * own chunks and a cold open is one waterfall step, not two.
 *
 * This guard reads the sources: a statically imported panel, a section with no loader, or a route rule
 * that does not start the panel are the regressions.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { SECTION_LABEL_DEFAULTS } from '../admin/sectionLabels';
import { SECTION_PANELS } from '../admin/panels';
import { preloadForPath } from '../../routePreload';

const source = (file: string) => readFileSync(path.join(process.cwd(), file), 'utf8');
const shell = () => source('pages/Administration.tsx');
const registry = () => source('pages/admin/panels/index.ts');

/** Every section the shell declares, from the one place that lists them all. */
const SECTIONS = Object.keys(SECTION_LABEL_DEFAULTS);

describe('Administration shell chunk split (#3243)', () => {
  it('imports no section panel statically', () => {
    // The shell's own small parts stay static; a section's settings panel is the regression.
    // Every relative import of the shell is one of its own small parts; a page component (section panel)
    // must never be one of them.
    const SHELL_PARTS = ['./admin/AccountingHelp', './admin/sectionLabels', './admin/panels', './admin/panels/types'];
    const statics = [...shell().matchAll(/^import [^;]*?from '(\.[^']*)';/gm)].map((match) => match[1]);
    expect(statics.filter((file) => !SHELL_PARTS.includes(file)), 'the shell must not statically import a section panel').toEqual([]);
  });

  it('maps every section to its own dynamic panel loader', () => {
    const mapped = [...registry().matchAll(/(?:^|\s)['"]?([a-z-]+)['"]?: lazyWithPreload\(\(\) => import\('\.\/[^']+'\)(?:\.then\(\(m\) => \(\{ default: m\.\w+ \}\)\))?\)/gm)].map((match) => match[1]);
    expect(new Set(mapped), 'every section has exactly one loader').toEqual(new Set(SECTIONS));
  });

  it.each([
    ['/administration/accounting', 'accounting'],
    ['/administration/scheduled-reports', 'scheduled-reports'],
  ] as const)('preloads the matching panel for %s', (url, section) => {
    const panel = vi.spyOn(SECTION_PANELS[section], 'preload').mockResolvedValue({ default: () => null });
    try {
      preloadForPath(url);
      expect(panel).toHaveBeenCalledOnce();
    } finally {
      panel.mockRestore();
    }
  });

  it('starts the panel on nav hover or focus', () => {
    // Intent starts the panel once the first content is shown (useDeferredRoutePreload), never before it.
    expect(shell()).toMatch(/const preloadSection = \(section: AdministrationSection\) => \{ void SECTION_PANELS\[section\]\.preload\(\); \};/);
    expect(shell()).toMatch(/useDeferredRoutePreload\(preloadSection, useAfterFirstData\(\)\)/);
    expect(shell()).toMatch(/onPointerOver=\{\(\) => entry\.preload && preloadOnIntent\(entry\.preload\)\}/);
    expect(shell()).toMatch(/onFocus=\{\(\) => entry\.preload && preloadOnIntent\(entry\.preload\)\}/);
  });
});
