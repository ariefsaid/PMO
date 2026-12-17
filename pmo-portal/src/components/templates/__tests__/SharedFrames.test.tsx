import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ListFigureBand, ListFigureBandFrame, FigureBandPanel, ListFigureBandComposition } from '../ListFigureBand';
import { figureBandColumns } from '../figureBandColumns';
import { ToolbarPanel, ToolbarRow } from '../ToolbarRow';
import { SettingsContentFrame } from '../SettingsContentFrame';
import { FigureDetailsGrid } from '../FigureDetailsGrid';

describe('shared frames', () => {
  it('frames a custom ordered figure band without losing its label or cells', () => {
    render(<ListFigureBandFrame as="ol" framed aria-label="Contract"><li>Amount</li></ListFigureBandFrame>);
    expect(screen.getByRole('list', { name: 'Contract' })).toHaveClass('rounded-md', 'border', 'border-border');
    expect(screen.getByText('Amount')).toBeInTheDocument();
  });
  it('offers the same frame for ordinary figure bands', () => {
    render(<ListFigureBand framed items={[{ key: 'a', label: 'Total', value: '5' }]} />);
    expect(screen.getByTestId('list-figure-band')).toHaveClass('rounded-md', 'border', 'border-border');
  });
  it('keeps a toolbar and figure row inside one clipped frame', () => {
    render(<FigureBandPanel><ToolbarRow variant="filters"><button>Filter</button></ToolbarRow><div>Figures</div></FigureBandPanel>);
    const panel = screen.getByText('Figures').parentElement;
    expect(panel).toHaveClass('overflow-hidden', 'rounded-card', 'border', 'bg-card');
    expect(screen.getByRole('button', { name: 'Filter' }).parentElement).toHaveClass('border-b', 'p-3');
  });
  it('keeps the stacked toolbar layout for tabs', () => {
    render(<ToolbarRow variant="tabs"><button>Units</button></ToolbarRow>);
    expect(screen.getByRole('button', { name: 'Units' }).parentElement).toHaveClass('flex-col', 'border-b', 'px-4', 'py-2');
  });
  it('shares a figure grid between adjacent groups', () => {
    render(<ListFigureBandComposition><span>First</span><span>Second</span></ListFigureBandComposition>);
    expect(screen.getByTestId('list-page-figure-cards')).toHaveClass('grid', 'grid-cols-2');
  });
  it('keeps the toolbar card clipped and the settings content optionally framed', () => {
    const { rerender } = render(<ToolbarPanel><span>Tabs</span></ToolbarPanel>);
    expect(screen.getByText('Tabs').parentElement).toHaveClass('overflow-hidden', 'bg-card', 'py-0');
    rerender(<SettingsContentFrame framed><span>Setting</span></SettingsContentFrame>);
    expect(screen.getByText('Setting').parentElement).toHaveClass('rounded-card', 'border', 'bg-card', 'p-4');
  });
  it('lays out named figure details with their original spacing', () => {
    const { rerender } = render(<FigureDetailsGrid variant="receipt"><div>Paid</div></FigureDetailsGrid>);
    expect(screen.getByText('Paid').parentElement).toHaveClass('mb-6', 'grid-cols-2', 'sm:grid-cols-4');
    rerender(<FigureDetailsGrid variant="cascade" aria-label="Contract to payment"><div>Paid</div></FigureDetailsGrid>);
    expect(screen.getByLabelText('Contract to payment')).toHaveClass('@lg:grid-cols-4', 'gap-y-5');
  });

  it('chooses figure band columns so no cell is left empty', () => {
    expect(figureBandColumns(3)).toEqual({ columns: 3, lastSpan: 1 });
    expect(figureBandColumns(4)).toEqual({ columns: 4, lastSpan: 1 });
    expect(figureBandColumns(5)).toEqual({ columns: 3, lastSpan: 2 });
    expect(figureBandColumns(6)).toEqual({ columns: 3, lastSpan: 1 });
    expect(figureBandColumns(7)).toEqual({ columns: 4, lastSpan: 2 });
    for (let count = 1; count <= 24; count += 1) {
      const { columns, lastSpan } = figureBandColumns(count);
      expect(count + lastSpan - 1).toBe(Math.ceil(count / columns) * columns);
    }
  });
  it('sets the band columns from the cells it holds, looking through wrappers that take no box', () => {
    render(<ListFigureBandComposition><div style={{ display: 'contents' }}><span>A</span><span>B</span><span>C</span></div><div style={{ display: 'contents' }}><span>D</span><span>E</span><span>F</span></div></ListFigureBandComposition>);
    const band = screen.getByTestId('list-page-figure-cards');
    expect(band.style.getPropertyValue('--band-cols')).toBe('3');
    expect(band).toHaveClass('lg:grid-cols-[repeat(var(--band-cols),minmax(0,1fr))]!');
    expect(screen.getByText('F')).toHaveAttribute('data-band-last');
  });
});
