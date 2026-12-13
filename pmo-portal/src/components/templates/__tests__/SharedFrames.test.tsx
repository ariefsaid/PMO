import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ListFigureBand, ListFigureBandFrame, FigureBandPanel, ListFigureBandComposition } from '../ListFigureBand';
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
    expect(screen.getByRole('button', { name: 'Units' }).parentElement).toHaveClass('flex-col', 'border-b', 'px-3', 'py-2');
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
});
