import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StickyRowHeader, StickyTableHeader, TableFrame } from '../TableFrame';

describe('TableFrame', () => {
  it('keeps a list toolbar and rows inside a top-seamed surface', () => {
    render(<TableFrame topSeam data-testid="surface"><button>Filter</button><p>Tasks</p></TableFrame>);
    expect(screen.getByTestId('surface')).toHaveClass('rounded-t-xl', 'border-t', 'bg-card');
    expect(screen.getByTestId('surface')).toContainElement(screen.getByRole('button', { name: 'Filter' }));
  });

  it('retains the content, accessible attributes and ref of a seamed list frame', () => {
    const ref = React.createRef<HTMLDivElement>();
    render(<TableFrame ref={ref} data-testid="document-rows" clip><button>Open record</button></TableFrame>);
    expect(ref.current).toBe(screen.getByTestId('document-rows'));
    expect(screen.getByTestId('document-rows')).toContainElement(screen.getByRole('button', { name: 'Open record' }));
    expect(screen.getByTestId('document-rows')).toHaveClass('rounded-b-lg', 'border', 'overflow-hidden');
  });

  it('keeps standalone table regions scrollable and keyboard focusable', () => {
    render(<TableFrame inset role="region" aria-label="Preview" tabIndex={0} className="max-h-72 overflow-auto">Rows</TableFrame>);
    const region = screen.getByRole('region', { name: 'Preview' });
    expect(region).toHaveClass('rounded-md', 'border', 'overflow-auto');
    region.focus();
    expect(region).toHaveFocus();
  });

  it('keeps a preview table and its caption together in an inset frame', () => {
    render(<TableFrame inset className="max-h-64 overflow-auto"><table><caption>Cost preview</caption><tbody><tr><td>Materials</td></tr></tbody></table></TableFrame>);
    expect(screen.getByRole('table', { name: 'Cost preview' })).toContainElement(screen.getByText('Materials'));
  });

  it('keeps row names and totals as sticky row headers', () => {
    render(<table><tbody><tr><StickyRowHeader>Labor</StickyRowHeader><td>100</td></tr></tbody><tfoot><tr><StickyRowHeader surface="muted">Total</StickyRowHeader><td>100</td></tr></tfoot></table>);
    expect(screen.getByRole('rowheader', { name: 'Labor' })).toHaveClass('sticky', 'left-0', 'bg-card');
    expect(screen.getByRole('rowheader', { name: 'Total' })).toHaveClass('sticky', 'left-0', 'bg-muted');
  });

  it('keeps review column headings in a sticky table header', () => {
    render(<table><StickyTableHeader surface="muted"><tr><th scope="col">Fiscal year</th></tr></StickyTableHeader><tbody><tr><td>2026</td></tr></tbody></table>);
    expect(screen.getByRole('columnheader', { name: 'Fiscal year' }).closest('thead')).toHaveClass('sticky', 'top-0', 'bg-muted');
  });
});
