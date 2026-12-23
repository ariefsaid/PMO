import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { KPIRow, KPITile } from '@/src/components/blocks/figures';
import { StatTiles } from '../StatTiles';
import { FigureScope, FigureHiddenLine } from '../FigureScope';
import { useFigureReport } from '../useFigureScope';
import { PageHeader } from '@/src/components/templates/PageHeader';

const wrap = (ui: React.ReactElement) => render(<MemoryRouter><FigureScope>{ui}</FigureScope></MemoryRouter>);

const ReportedReason: React.FC = () => {
  useFigureReport([{ label: 'Receivables', reason: 'Invoice balance is unknown', link: { to: '/finance/receivables', label: 'See invoices' } }]);
  return null;
};

describe('figure tiles: unknown value hides the tile and reports to ONE page line', () => {
  it('the compact line is one short line; the figure, the reason and the fix link sit under it in the page', async () => {
    wrap(<><FigureHiddenLine compact /><ReportedReason /></>);

    const line = await screen.findByTestId('figures-hidden');
    expect(line.querySelector('summary')).toHaveTextContent(/^1 figure hidden · Why$/);
    expect(line).toHaveTextContent('1 figure hidden: Receivables. Invoice balance is unknown · See invoices');
    expect(within(line).getByRole('link', { name: 'See invoices' })).toHaveAttribute('href', '/finance/receivables');
  });

  it('KPITile with an unavailable reason renders nothing and is counted in the line, with its fix link', async () => {
    wrap(
      <>
        <PageHeader title="Dashboard" />
        <FigureHiddenLine />
        <KPIRow aria-label="figures">
          <KPITile icon="dollar" tone="blue" label="Margin" value="—" unavailableReason="accounting is not connected" hiddenLink={{ to: '/administration/accounting', label: 'Set up' }} />
          <KPITile icon="dollar" tone="blue" label="Cash" value="—" unavailableReason="accounting is not connected" hiddenLink={{ to: '/administration/accounting', label: 'Set up' }} />
          <KPITile icon="dollar" tone="blue" label="Billed" value="IDR 7.7B" />
        </KPIRow>
      </>,
    );
    expect(screen.queryByText('Margin')).not.toBeInTheDocument();
    expect(screen.queryByText('Cash')).not.toBeInTheDocument();
    expect(screen.getByText('Billed')).toBeInTheDocument();
    const line = await screen.findByTestId('figures-hidden');
    expect(line).toHaveTextContent('2 figures hidden: accounting is not connected · Set up');
    expect(within(line).getByRole('link', { name: 'Set up' })).toHaveAttribute('href', '/administration/accounting');
    expect(screen.getAllByTestId('figures-hidden')).toHaveLength(1);
  });

  it('a tile with no value (null) is unknown too; the line says "1 figure hidden"', async () => {
    wrap(<><FigureHiddenLine /><KPITile icon="dollar" tone="blue" label="Margin" value={null} unavailableReason="no budget" /></>);
    expect(await screen.findByTestId('figures-hidden')).toHaveTextContent('1 figure hidden: no budget');
  });

  it('different reasons are listed together; the line disappears when every figure has a value', async () => {
    const { rerender } = wrap(
      <><FigureHiddenLine /><KPITile icon="dollar" tone="blue" label="A" value="—" unavailableReason="no budget" /><KPITile icon="dollar" tone="blue" label="B" value="—" unavailableReason="no ledger" /></>,
    );
    expect(await screen.findByTestId('figures-hidden')).toHaveTextContent('2 figures hidden: no budget; no ledger');
    rerender(<MemoryRouter><FigureScope><FigureHiddenLine /><KPITile icon="dollar" tone="blue" label="A" value="1" /><KPITile icon="dollar" tone="blue" label="B" value="2" /></FigureScope></MemoryRouter>);
    expect(screen.queryByTestId('figures-hidden')).not.toBeInTheDocument();
    expect(screen.getByText('A')).toBeInTheDocument();
  });

  it('a loading or errored tile is not "unknown": it keeps its place', () => {
    wrap(<><KPITile icon="dollar" tone="blue" label="L" value="" loading /><KPITile icon="dollar" tone="blue" label="E" value="" error /></>);
    expect(screen.getByText('L')).toBeInTheDocument();
    expect(screen.getByText('E')).toBeInTheDocument();
    expect(screen.queryByTestId('figures-hidden')).not.toBeInTheDocument();
  });

  it('outside a FigureScope the reason still shows in place (nothing silently lost)', () => {
    render(<KPITile icon="dollar" tone="blue" label="Margin" value="—" unavailableReason="no budget" />);
    expect(screen.getByRole('status')).toHaveTextContent('no budget');
  });

  it('StatTiles drops unknown tiles inside a scope and reports them; all-unknown renders no strip', async () => {
    wrap(
      <>
        <FigureHiddenLine />
        <StatTiles columns={3} tiles={[
          { label: 'Billed', value: 'IDR 1M' },
          { label: 'Paid', value: '—', unavailableReason: 'no ledger' },
          { label: 'Due', value: 'IDR 2M', sub: 'in 5 days' },
        ]} />
        <StatTiles tiles={[{ label: 'X', value: null, unavailableReason: 'no ledger' }]} />
      </>,
    );
    expect(screen.getAllByTestId('stat-tile')).toHaveLength(2);
    expect(screen.queryByText('Paid')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('stat-tiles')).toHaveLength(1);
    expect(await screen.findByTestId('figures-hidden')).toHaveTextContent('2 figures hidden: no ledger');
  });

  it('per-tile help is not drawn; PageHeader collects it into its single "?"', async () => {
    wrap(
      <>
        <PageHeader title="Dashboard" help="Position today." />
        <KPITile icon="dollar" tone="blue" label="Cash" value="1" help="Money in the bank." />
        <KPITile icon="dollar" tone="blue" label="Billed" value="2" help="Invoiced this period." helpLabel="Billed in period" />
      </>,
    );
    const helpButtons = await screen.findAllByRole('button');
    expect(helpButtons).toHaveLength(1);
    expect(screen.queryByText('Money in the bank.')).not.toBeInTheDocument();
    await userEvent.click(helpButtons[0]);
    const list = await screen.findByTestId('figure-help-list');
    expect(list).toHaveTextContent('Cash');
    expect(list).toHaveTextContent('Money in the bank.');
    expect(list).toHaveTextContent('Billed in period');
    expect(screen.getByText('Position today.')).toBeInTheDocument();
  });

  it('a tile with help but a hidden value does not leave its help behind', async () => {
    wrap(<><PageHeader title="Dashboard" /><KPITile icon="dollar" tone="blue" label="Cash" value="—" unavailableReason="no ledger" help="Money in the bank." /></>);
    await screen.findByTestId('page-header');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('a tile shows its whole caption as text', () => {
    render(<KPITile icon="dollar" tone="blue" label="Cash" value="1" caption="7 dengan kontrak ditandatangani" />);
    expect(screen.getByText('7 dengan kontrak ditandatangani')).toBeInTheDocument();
  });
});

describe('FigureHiddenLine named: the line names the hidden figure, the reason and the fix', () => {
  it('says "1 figure hidden: Name. Reason · Fix" and leaves the default line unchanged', () => {
    const { rerender } = wrap(<><FigureHiddenLine named /><ReportedReason /></>);
    return Promise.resolve().then(async () => {
      expect(await screen.findByTestId('figures-hidden')).toHaveTextContent('1 figure hidden: Receivables. Invoice balance is unknown · See invoices');
      rerender(<MemoryRouter><FigureScope><FigureHiddenLine /><ReportedReason /></FigureScope></MemoryRouter>);
      expect(await screen.findByTestId('figures-hidden')).toHaveTextContent('1 figure hidden: Invoice balance is unknown · See invoices');
    });
  });

  it('PageHeader keeps the action beside the title when asked', () => {
    render(<PageHeader title="Reports" keepActionBeside action={<button>Export</button>} subtitleLine={<span>long</span>} />);
    expect(screen.getByTestId('page-header')).toHaveClass('sm:items-start');
  });
});

describe('FigureHiddenLine caveats: a shown figure that leaves something out', () => {
  const Caveat: React.FC<{ entries: Parameters<typeof useFigureReport>[0] }> = ({ entries }) => { useFigureReport(entries); return null; };

  it('a caveat never says hidden and carries no count', async () => {
    wrap(<><FigureHiddenLine named /><Caveat entries={[{ label: 'Invoiced in period', reason: '1 EUR invoice has no amount, not included', link: { to: '/finance/receivables', label: 'Review invoices' }, caveat: true }]} /></>);
    const line = await screen.findByTestId('figures-hidden');
    expect(line).toHaveTextContent('Invoiced in period: 1 EUR invoice has no amount, not included · Review invoices');
    expect(line.textContent).not.toMatch(/hidden|unknown|disembunyikan/i);
    expect(line.querySelector('a')).toHaveAttribute('href', '/finance/receivables');
  });

  it('names the shown tiles that share one caveat, and a caveat without a name reads as its reason alone', async () => {
    wrap(<><FigureHiddenLine named />
      <Caveat entries={[{ label: 'A', reason: 'one invoice not included', caveat: true }, { label: 'B', reason: 'one invoice not included', caveat: true }, { label: '', reason: '2 undated invoices are not included', caveat: true }]} /></>);
    const line = await screen.findByTestId('figures-hidden');
    expect(line).toHaveTextContent('A, B: one invoice not included');
    expect(line).toHaveTextContent('2 undated invoices are not included');
    expect(line.textContent).not.toContain(': 2 undated');
  });

  it('renders hidden, then unknown, then caveat', async () => {
    wrap(<><FigureHiddenLine named />
      <Caveat entries={[
        { label: 'C', reason: 'caveat reason', caveat: true },
        { label: 'U', reason: 'unknown reason', unknown: true },
        { label: 'H', reason: 'hidden reason' },
      ]} /></>);
    const text = (await screen.findByTestId('figures-hidden')).textContent ?? '';
    expect(text.indexOf('1 figure hidden: H')).toBeGreaterThanOrEqual(0);
    expect(text.indexOf('1 figure hidden: H')).toBeLessThan(text.indexOf('1 figure unknown: U'));
    expect(text.indexOf('1 figure unknown: U')).toBeLessThan(text.indexOf('C: caveat reason'));
  });

  it('entries with neither flag render as before (default) and compact names the figure', async () => {
    const { unmount } = wrap(<><FigureHiddenLine /><Caveat entries={[{ label: 'H', reason: 'no ledger', link: { to: '/x', label: 'Set up' } }]} /></>);
    expect(await screen.findByTestId('figures-hidden')).toHaveTextContent(/^1 figure hidden: no ledger · Set up$/);
    unmount();
    wrap(<><FigureHiddenLine compact /><Caveat entries={[{ label: 'H', reason: 'no ledger' }]} /></>);
    expect(await screen.findByTestId('figures-hidden')).toHaveTextContent(/1 figure hidden: H\. No ledger$/);
  });
});

