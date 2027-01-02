import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import BudgetBoard, { type BudgetBoardProps, type BudgetBoardRow } from './BudgetBoard';

const row = (over: Partial<BudgetBoardRow>): BudgetBoardRow => ({
  id: 'labour', name: 'Labour', openable: true, budget: 100, budgetText: 'Rp 100', spent: 40, spentText: 'Rp 40',
  committed: 0, committedText: 'Rp 0', left: 60, leftText: 'Rp 60', used: 40, status: null, lines: [], menu: [], ...over,
});
const props: BudgetBoardProps = {
  title: 'Budget', unit: null, tiles: [], view: 'actual', onViewChange: vi.fn(), forecastAvailable: false,
  versions: [{ id: 'v1', label: 'v1' }], versionId: 'v1', onVersionChange: vi.fn(),
  rows: [row({}), row({ id: 'plant', name: 'Plant', left: -5, leftText: '-Rp 5' })], totals: null,
  sources: { budget: '', spent: '', committed: '', left: '', used: '', totalLeft: '', totalUsed: '' },
  selected: new Set(), onSelectedChange: vi.fn(), onOpenRow: vi.fn(), onExport: vi.fn(), onExportSelected: vi.fn(),
};

afterEach(() => vi.unstubAllGlobals());

describe('BudgetBoard on a phone', () => {
  it('starts the amount left after spending on the edge of its label', () => {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() }));
    render(<MemoryRouter><BudgetBoard {...props} /></MemoryRouter>);
    const labels = screen.getAllByText('Left after spending').filter((node) => node.tagName === 'DT');
    expect(labels).toHaveLength(2);
    for (const label of labels) {
      const amount = within(label.parentElement!).getByText(/Rp/);
      // The highlight's 6px inset hangs outside the text edge, with or without the warning fill.
      expect(amount).toHaveClass('px-1.5', '-ml-1.5');
    }
  });

  it('#2426 wraps a long category name instead of cutting it', () => {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() }));
    render(<MemoryRouter><BudgetBoard {...props} rows={[row({ name: 'Perjalanan & akomodasi' }), row({ id: 'rest', name: 'Not split by category', openable: false })]} /></MemoryRouter>);
    for (const name of ['Perjalanan & akomodasi', 'Not split by category']) {
      expect(screen.getByText(name)).toHaveClass('break-words');
      expect(screen.getByText(name)).not.toHaveClass('truncate');
    }
  });

  it('names the hours that the spent amount leaves out, only when there are any', () => {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() }));
    render(<MemoryRouter><BudgetBoard {...props} rows={[row({ spentNote: '12 hours without a rate, not counted' }), row({ id: 'plant', name: 'Plant' })]} /></MemoryRouter>);
    expect(screen.getAllByText('12 hours without a rate, not counted')).toHaveLength(1);
  });
});
