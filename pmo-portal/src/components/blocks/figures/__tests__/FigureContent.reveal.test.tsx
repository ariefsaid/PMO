import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { cardFigure } from '@/src/lib/format';
import { ListFigureBand } from '@/src/components/templates/ListFigureBand';
import { FigureContent, KPITile } from '../index';

const SHORT = 'IDR 97.3B';
const FULL = 'IDR 97,271,964,000';

describe('a short money figure shows its full amount (#3849)', () => {
  it('names the full amount and shows it on hover', () => {
    render(<p><FigureContent value={SHORT} exactValue={FULL} /></p>);
    expect(screen.getByText(SHORT)).toHaveAttribute('title', FULL);
    expect(screen.getByText(SHORT)).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText(FULL)).toHaveClass('sr-only');
  });

  it('shows the full amount on keyboard focus and closes on Escape', async () => {
    render(<p><FigureContent value={SHORT} exactValue={FULL} /></p>);
    await userEvent.tab();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(FULL);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('shows the full amount on a tap and closes on a tap elsewhere', async () => {
    render(<><p><FigureContent value={SHORT} exactValue={FULL} /></p><p>elsewhere</p></>);
    await userEvent.pointer({ keys: '[TouchA]', target: screen.getByText(SHORT) });
    expect(await screen.findByRole('tooltip')).toHaveTextContent(FULL);
    await userEvent.pointer({ keys: '[TouchA]', target: screen.getByText('elsewhere') });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('adds no tab stop when the short figure is already the full amount', () => {
    const { container } = render(<p><FigureContent value="$450" exactValue="$450" /></p>);
    expect(container.querySelector('[tabindex]')).toBeNull();
    expect(screen.getByText('$450')).toBeInTheDocument();
  });

  it('a linked tile keeps one tab stop, and focus on the link shows the full amount', async () => {
    render(<MemoryRouter><KPITile tone="blue" label="Unpaid" value={SHORT} exactValue={FULL} to="/x" /></MemoryRouter>);
    const link = screen.getByRole('link', { name: 'Unpaid' });
    expect(screen.getByText(SHORT).closest('[tabindex]')).toBeNull();
    await userEvent.tab();
    expect(link).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(FULL);
  });

  it('a linked tile shows the full amount when a mouse rests on it, although the link covers the figure', async () => {
    render(<MemoryRouter><KPITile tone="blue" label="Unpaid" value={SHORT} exactValue={FULL} to="/x" /></MemoryRouter>);
    const link = screen.getByRole('link', { name: 'Unpaid' });
    await userEvent.hover(link);
    expect(await screen.findByRole('tooltip', undefined, { timeout: 2000 })).toHaveTextContent(FULL);
    await userEvent.unhover(link);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('a filter cell keeps one tab stop, shows the full amount on focus and names it', async () => {
    render(<ListFigureBand items={[{ key: 'a', label: 'Exposed', value: SHORT, exactValue: FULL, onClick: () => {}, ariaLabel: 'Exposed only' }]} />);
    const cell = screen.getByRole('button', { name: `Exposed only ${FULL}` });
    expect(cell.querySelector('[tabindex]')).toBeNull();
    await userEvent.tab();
    await userEvent.tab();
    expect(cell).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(FULL);
  });
});

describe('cardFigure', () => {
  it('gives the short figure and the full amount behind it', () => {
    expect(cardFigure(97_271_964_000, 'IDR')).toEqual({ value: expect.stringMatching(/97[.,]3/), exactValue: expect.stringMatching(/97[.,]271[.,]964[.,]000/) });
    expect(cardFigure(null, 'IDR')).toEqual({ value: null });
  });
});
