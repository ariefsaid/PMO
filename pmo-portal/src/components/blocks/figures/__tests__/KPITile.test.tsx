import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { KPIRow, KPITile } from '../KPITile';
import { moneyTileValue } from '@/src/components/dashboard/dashMoney';

describe('KPITile', () => {

  it('lets a narrow band caption wrap without overlapping its figure', () => {
    render(<KPIRow band><KPITile tone="blue" label="Owed" value="$1.15M" caption="tax included" testId="owed" /></KPIRow>);
    const tile = screen.getByTestId('owed');
    const line = tile.querySelector('[data-band-value-line]')!;
    expect(line).toHaveClass('flex-wrap', 'sm:flex-nowrap', 'whitespace-normal');
    expect(within(tile).getByText('$1.15M').closest('[data-band-figure]')).toHaveClass('shrink-0');
    expect(line).toContainElement(within(tile).getByText('tax included'));
  });

  it('keeps fewer than four dashboard figures at four-column cell width', () => {
    const { rerender } = render(<KPIRow dashboardCount={1} aria-label="Figures"><KPITile tone="blue" label="One" value="1" /></KPIRow>);
    expect(screen.getByRole('region', { name: 'Figures' })).toHaveClass('grid-cols-1', 'w-full', 'sm:w-1/2', 'min-[900px]:w-1/4');
    rerender(<KPIRow dashboardCount={2} aria-label="Figures"><KPITile tone="blue" label="One" value="1" /><KPITile tone="blue" label="Two" value="2" /></KPIRow>);
    expect(screen.getByRole('region', { name: 'Figures' })).toHaveClass('min-[900px]:w-1/2', 'sm:grid-cols-2');
    rerender(<KPIRow dashboardCount={3} aria-label="Figures"><KPITile tone="blue" label="One" value="1" /></KPIRow>);
    expect(screen.getByRole('region', { name: 'Figures' })).toHaveClass('grid-cols-1', 'min-[640px]:max-[899px]:grid-cols-2', 'min-[900px]:grid-cols-3', 'min-[900px]:w-3/4');
  });

  it('can place a band caption below the value without losing the value or its action', () => {
    render(<KPIRow band stackCaptions aria-label="Figures"><KPITile tone="blue" label="Earned" value="$12.4M" caption="This month $0" footerContent={<button>Details</button>} testId="earned" /></KPIRow>);
    const tile = screen.getByTestId('earned');
    const valueLine = tile.querySelector('[data-band-value-line]')!;
    expect(valueLine).toContainElement(within(tile).getByText('$12.4M'));
    expect(valueLine).not.toContainElement(within(tile).getByText('This month $0'));
    const action = within(tile).getByRole('button', { name: 'Details' });
    expect(action).toBeInTheDocument();
    expect(valueLine).not.toContainElement(action);
  });

  it('keeps the coloured icon in a joined standalone figure strip', () => {
    const { container } = render(<KPIRow band framed aria-label="Figures"><KPITile icon="dollar" tone="red" label="Margin" value="$1" /></KPIRow>);
    expect(screen.getByRole('region', { name: 'Figures' })).toHaveClass('border');
    expect(container.querySelector('span.grid')).toHaveClass('bg-hl-figure-danger-ink');
  });

  it('opens the figure explanation without following the tile link', async () => {
    render(<MemoryRouter><KPITile tone="blue" label="Pipeline" value="$1" to="/projects" help="Weighted opportunities." /></MemoryRouter>);
    await userEvent.click(screen.getByRole('button', { name: /help: pipeline/i }));
    expect(await screen.findByText('Weighted opportunities.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Pipeline' })).toHaveAttribute('href', '/projects');
  });

  it('shows the sublabel under the label and retains the footer fact', () => {
    const { container } = render(<KPITile icon="doc" tone="blue" label="Contract on hand" sublabel="excl. tax" value="$1M" caption="225 with a signed contract" />);
    const label = screen.getByText('Contract on hand');
    const sublabel = screen.getByText('excl. tax');
    expect(sublabel.parentElement).toBe(label.parentElement);
    expect(sublabel).toHaveClass('text-muted-foreground');
    expect(container.querySelector('[data-kpi-footer]')).toHaveTextContent('225 with a signed contract');
  });

  it('shows supplied comparison, trend and supporting facts without inventing them', () => {
    const { container, rerender } = render(<KPITile icon="dollar" tone="green" label="Revenue" value="$100" caption="This month" delta={{ dir: 'up', text: '+5%' }} trend={[2, 4, 3]} facts={[{ label: 'Plan', value: '$90' }, { label: 'Last month', value: '$95' }]} />);
    expect(screen.getByText('This month')).toBeInTheDocument();
    expect(screen.getByText('+5%')).toBeInTheDocument();
    expect(container.querySelector('polyline')).toHaveAttribute('points', '0,18 50,2 100,10');
    expect(screen.getByText('$90')).toBeInTheDocument();
    expect(screen.getByText('$95')).toBeInTheDocument();
    const figureArea = container.querySelector('[data-kpi-figure]');
    const footer = container.querySelector('[data-kpi-footer]');
    expect(figureArea).not.toHaveClass('border');
    expect(footer).toHaveClass('border-t');
    expect(footer).toContainElement(screen.getByText('This month'));
    expect(footer).toContainElement(screen.getByText('$90'));
    expect(footer).toContainElement(screen.getByText('$95'));
    rerender(<KPITile icon="dollar" tone="green" label="Revenue" value="$100" />);
    expect(container.querySelector('polyline')).toBeNull();
    expect(screen.queryByText('$90')).not.toBeInTheDocument();
  });

  it('puts other currencies and the existing caption together in the footer while preserving exact amounts', () => {
    const money = moneyTileValue([{ currency: 'USD', amount: 1200000 }, { currency: 'IDR', amount: 273123456 }], 'USD')!;
    const { container } = render(<KPITile icon="doc" tone="blue" label="Contract" value={money.primaryValue} exactValue={money.primaryExact} facts={money.footerFacts} caption="225 with a signed contract" />);
    const footer = container.querySelector('[data-kpi-footer]') as HTMLElement;
    expect(footer).toHaveTextContent('+ IDR 273M');
    expect(footer).toHaveTextContent('225 with a signed contract');
    expect(within(footer).getByText('+ IDR 273M').getAttribute('title')).toMatch(/IDR\s+273,123,456/);
    expect(within(footer).getByText('+ IDR 273,123,456', { selector: '.sr-only' })).toBeInTheDocument();
  });

  it('AC-RD-MONEY-001: shows the short figure; the exact amount is the hover title and the screen-reader text, read once', () => {
    render(<KPITile icon="dollar" tone="blue" label="Pipeline" value="$1.2M" exactValue="$1,200,000" />);
    const figure = screen.getByText('$1.2M');
    expect(figure).toHaveAttribute('aria-hidden', 'true');
    // A7: the title sits on the aria-hidden span, so assistive tech never reads the exact amount twice.
    expect(figure).toHaveAttribute('title', '$1,200,000');
    expect(document.querySelectorAll('[title]')).toHaveLength(1);
    expect(screen.getByText('$1,200,000', { selector: '.sr-only' })).toBeInTheDocument();
  });

  it('AC-MONEY-DISPLAY: omits an unknown amount and shows its reason in plain text', () => {
    render(
      <MemoryRouter>
        <KPITile icon="dollar" tone="blue" label="Pipeline" value="Not available yet" unavailableReason="No active budget" to="/x" linkLabel="Open x" />
      </MemoryRouter>,
    );
    const reason = screen.getByRole('status');
    expect(reason).toHaveTextContent('No active budget');
    expect(screen.queryByText('—')).not.toBeInTheDocument();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'No active budget' })).not.toBeInTheDocument();
    expect(screen.queryByText('Not available yet')).not.toBeInTheDocument();
    // Never nested inside the tile's drill link (no interactive-in-interactive).
    expect(reason.closest('a')).toBeNull();
  });

  it('RD-077: the help "?" is not dimmed below the 3:1 non-text contrast floor', () => {
    render(<KPITile icon="dollar" tone="blue" label="Pipeline" value="$1.2M" help="About" helpLabel="About this metric" />);
    expect(screen.getByRole('button', { name: /About this metric/ }).className).not.toMatch(/opacity-/);
  });

  it('renders label + tabular value', () => {
    render(<KPITile icon="dollar" tone="blue" label="Pipeline value" value="$4.2M" />);
    expect(screen.getByText('Pipeline value')).toBeInTheDocument();
    const v = screen.getByText('$4.2M');
    expect(v.className).toContain('tabular');
  });

  it('captionWrap: the caption is shown in full, wrapped, with no title-only text (a phone has no hover)', () => {
    const note = '2 contracts with no value, not in the total';
    render(<KPITile icon="dollar" tone="blue" label="Left to bill" value="$1M" caption={note} captionWrap />);
    const el = screen.getByText(note);
    expect(el).not.toHaveClass('truncate');
    expect(el).toHaveClass('break-words');
    expect(el).not.toHaveAttribute('title');
  });

  it('shows a solid tone icon square even inside a row', () => {
    const { container } = render(<KPIRow><KPITile icon="dollar" tone="red" label="Margin" value="$1" /></KPIRow>);
    const chip = container.querySelector('span.grid') as HTMLElement;
    expect(chip).toHaveClass('size-8', 'rounded-md', 'bg-hl-figure-danger-ink', 'text-card');
    expect(chip.querySelector('svg')).toBeInTheDocument();
  });

  it('negative value turns destructive', () => {
    render(<KPITile icon="dollar" tone="red" label="Margin" value="-$120K" negative />);
    expect(screen.getByText('-$120K').className).toContain('text-destructive');
  });

  it('shows a directional delta beside the figure without hiding the caption', () => {
    const { rerender } = render(<KPITile icon="up" tone="green" label="x" value="1" caption="vs last month" vs="old" delta={{ dir: 'up', text: '+12%' }} />);
    expect(screen.getByText('vs last month')).toBeInTheDocument();
    expect(screen.queryByText('old')).not.toBeInTheDocument();
    expect(screen.getByText('+12%')).toHaveClass('text-success-text');
    rerender(<KPITile icon="up" tone="green" label="x" value="1" delta={{ dir: 'down', text: '-12%' }} />);
    expect(screen.getByText('-12%')).toHaveClass('text-destructive-text');
    rerender(<KPITile icon="up" tone="green" label="x" value="1" delta={{ dir: 'neutral', text: '0%' }} />);
    expect(screen.getByText('0%')).toHaveClass('text-muted-foreground');
  });

  it('uses the tone surface and an accessible progress bar with caption when tinted', () => {
    render(<KPIRow><KPITile icon="dollar" tone="blue" label="Budget" value="$1M" tint progress={{ value: 40, caption: '40% spent' }} testId="budget" /></KPIRow>);
    expect(screen.getByTestId('budget')).toHaveClass('bg-hl-figure-info');
    expect(screen.getByRole('progressbar', { name: '40% spent' })).toHaveAttribute('aria-valuenow', '40');
    expect(screen.getByText('40% spent')).toBeInTheDocument();
  });

  it('keeps a normal tile untinted and does not invent a progress bar', () => {
    render(<KPITile icon="dollar" tone="blue" label="Budget" value="$1M" testId="budget" />);
    expect(screen.getByTestId('budget')).toHaveClass('bg-card');
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('shows comparison and progress on linked tiles and hides them when data is unavailable', () => {
    const { rerender } = render(<MemoryRouter><KPITile icon="dollar" tone="green" label="Budget" value="$1M" to="/budget" tint delta={{ dir: 'up', text: '+5%' }} progress={{ value: 50, caption: 'Half spent' }} /></MemoryRouter>);
    expect(screen.getByText('+5%')).toHaveClass('text-success-text');
    expect(screen.getByRole('progressbar', { name: 'Half spent' })).toHaveAttribute('aria-valuenow', '50');
    rerender(<MemoryRouter><KPITile icon="dollar" tone="green" label="Budget" value={null} to="/budget" tint delta={{ dir: 'up', text: '+5%' }} progress={{ value: 50, caption: 'Half spent' }} /></MemoryRouter>);
    expect(screen.queryByText('+5%')).not.toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('help is a native keyboard-focusable button with an accessible name', () => {
    render(<KPITile icon="dollar" tone="blue" label="x" value="1" help="Weighted by stage" />);
    expect(screen.getByRole('button', { name: /help/i })).toBeInTheDocument();
  });

  it('loading renders a skeleton tile', () => {
    render(<KPITile icon="dollar" tone="blue" label="x" value="" loading />);
    expect(screen.getByTestId('kpi-skeleton')).toBeInTheDocument();
  });

  // ── Link variant (Wave-5 N15: tile shortcut + independent help) ───────────
  describe('link variant (to=)', () => {
    it('keeps the destination link as the tile doorway', () => {
      render(
        <MemoryRouter>
          <KPITile
            icon="check"
            tone="amber"
            label="Awaiting your approval"
            value="3"
            to="/approvals"
            linkLabel="Awaiting your approval: 3 items"
            testId="approval-tile"
          />
        </MemoryRouter>,
      );
      const tile = screen.getByTestId('approval-tile');
      const link = within(tile).getByRole('link', { name: 'Awaiting your approval: 3 items' });
      expect(link).toHaveAttribute('href', '/approvals');
      expect(tile).toHaveTextContent('3');
    });

    it('AC-986-003: linked help is independently keyboard/touch reachable and never navigates', async () => {
      const user = userEvent.setup();
      function CurrentPath() {
        const location = useLocation();
        return <output data-testid="current-path">{location.pathname}</output>;
      }

      render(
        <MemoryRouter initialEntries={['/']}>
          <CurrentPath />
          <KPITile
            icon="check"
            tone="amber"
            label="Awaiting your approval"
            value="3"
            to="/approvals"
            linkLabel="Approval destination"
            help="Items waiting on your decision"
            helpLabel="Approval help"
            testId="approval-tile"
          />
        </MemoryRouter>,
      );

      const tile = screen.getByTestId('approval-tile');
      const link = within(tile).getByRole('link', { name: 'Approval destination' });
      const help = within(tile).getByRole('button', { name: 'Approval help: Awaiting your approval' });
      expect(link).toHaveAttribute('href', '/approvals');
      expect(link.contains(help)).toBe(false);
      expect(help).toHaveClass('touch-target');

      await user.tab();
      expect(link).toHaveFocus();
      await user.tab();
      expect(help).toHaveFocus();
      await user.keyboard('{Enter}');
      expect(await screen.findByText('Items waiting on your decision')).toBeVisible();
      expect(screen.getByTestId('current-path')).toHaveTextContent('/');
      await user.click(help);
      expect(screen.getByTestId('current-path')).toHaveTextContent('/');

      await user.click(link);
      expect(screen.getByTestId('current-path')).toHaveTextContent('/approvals');
    });

    it('non-link tile is a div (no router needed)', () => {
      render(<KPITile icon="dollar" tone="blue" label="Pipeline" value="$1" />);
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
    });
  });

  it('2249: an equivalent reads the owner format as ONE unbreakable unit, rate phrase included', () => {
    render(<KPITile icon="dollar" tone="blue" label="Budget" value="$1" caption="≈ IDR 1,623,456 (using IDR 18,500 rate)" captionWrap />);
    const unit = screen.getByText('≈ IDR 1,623,456 (using IDR 18,500 rate)');
    expect(unit.className).toContain('whitespace-nowrap');
    // The sentence is in the page once (not a hidden copy plus drawn pieces), and never split into pieces.
    expect(screen.getAllByText(/IDR 1,623,456/)).toHaveLength(1);
    expect(screen.queryByText('(using IDR 18,500 rate)')).toBeNull();
  });
});
