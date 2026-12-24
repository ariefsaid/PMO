import { describe, it, expect } from 'vitest';
import * as figures from '../index';
import * as barrel from '@/src/components/ui';
import { cn } from '../cn';

/** Everything a screen can import from the figures block. A name added or removed here is a change to the public API. */
const VALUE_EXPORTS = [
  'ChartFigureLabel',
  'FIGURE_LINE_CLASS',
  'Figure',
  'FigureContent',
  'FigureFrame',
  'FigureHelpList',
  'FigureHiddenLine',
  'FigureScope',
  'FigureScopeContext',
  'KPIRow',
  'KPITile',
  'KPITileError',
  'ProgressBar',
  'StatTiles',
  'TaxBasisLabel',
  'WithheldPrice',
  'chartTheme',
  'tintStatusFill',
  'useFigureReport',
  'useFigureScope',
];

/** The old module paths, each now a one-line re-export. A path is absent once its shim is removed. */
const OLD_PATHS = [
  '@/src/components/blocks/figures/FigureContent',
  '@/src/components/blocks/figures/KPITile',
  '@/src/components/blocks/figures/FigureScope',
  '@/src/components/blocks/figures/useFigureScope',
  '@/src/components/blocks/figures/StatTiles',
  '@/src/components/blocks/figures/ProgressBar',
  '@/src/components/blocks/figures/TaxBasisLabel',
  '@/src/components/blocks/figures/WithheldPrice',
  '@/src/components/blocks/figures/chartTheme',
];

describe('figures block', () => {
  it('exports the figure parts under the names the screens already use', () => {
    expect(Object.keys(figures).sort()).toEqual(VALUE_EXPORTS);
  });

  it('hands out the same function for a conflicting class, so a class string does not change', () => {
    // The library cn drops `gap-1.5` here. The figure parts never merged classes, and a part move changes no render.
    expect(cn('gap-1.5', 'gap-2', false, undefined, ['px-3', { hidden: true }])).toBe('gap-1.5 gap-2 px-3 hidden');
  });

  it('an old path hands out the part itself, never a second copy', async () => {
    // Two copies of the scope context would make a tile miss its page's scope without any error.
    const same = (old: Record<string, unknown>, label: string) => {
      for (const [name, value] of Object.entries(figures)) {
        if (name in old) expect(old[name], `${label} exports ${name}`).toBe(value);
      }
    };
    same(barrel, 'the barrel');
    for (const path of OLD_PATHS) {
      const old = (await import(path).catch(() => null)) as Record<string, unknown> | null;
      if (old) same(old, path);
    }
  });
});
