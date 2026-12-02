import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { KPIRow, KPITile, KPITileError } from '../KPITile';

describe('KPITile', () => {
  it('AC-IXD-DASH-W5-C2A: only a drillable (link) tile carries the hover-lift affordance; a plain tile is static (design-review I1)', () => {
    const { rerender } = render(
      <MemoryRouter>
        <KPITile icon="dollar" tone="blue" label="At risk" value="3" testId="kpi-x" to="/projects?filter=at-risk" linkLabel="Open at-risk" />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('kpi-x').className).toContain('hover:shadow-');
    rerender(
      <MemoryRouter>
        <KPITile icon="dollar" tone="blue" label="On-hand margin" value="12%" testId="kpi-x" />
      </MemoryRouter>,
    );
    // plain tile: no hover-lift (no false affordance)
    expect(screen.getByTestId('kpi-x').className).not.toContain('hover:shadow-');
  });

  it('layout rule 15: the figure is one unbreakable line, plain tile and link tile alike', () => {
    render(
      <MemoryRouter>
        <KPITile icon="dollar" tone="blue" label="Plain" value="US$1.000.000" />
        <KPITile icon="dollar" tone="blue" label="Linked" value="US$2.000.000" to="/x" />
      </MemoryRouter>,
    );
    for (const text of ['US$1.000.000', 'US$2.000.000']) {
      const box = screen.getByText(text).closest('.tabular') as HTMLElement;
      expect(box.className).toContain('whitespace-nowrap');
      expect(box.className).not.toMatch(/break-(words|all)/);
    }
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

  it('AC-RD-GEOM-001 (unit): the figure box can shrink inside the card, and the number stays on one line (rule 15)', () => {
    render(<KPITile icon="dollar" tone="blue" label="Pipeline" value="$1.2M" exactValue="$1,200,000" />);
    const box = screen.getByText('$1.2M').parentElement!;
    expect(box.className).toContain('min-w-0');
    expect(box.className).toContain('whitespace-nowrap');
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

  it('uses the key-figure weight for values and medium foreground labels', () => {
    render(<KPITile icon="dollar" tone="blue" label="Pipeline value" value="$4.2M" caption="Last 30 days" />);
    expect(screen.getByText('Pipeline value')).toHaveClass('font-medium', 'text-foreground');
    expect(screen.getByText('$4.2M')).toHaveClass('text-metric', 'font-semibold', 'tabular');
    expect(screen.getByText('Last 30 days')).toHaveClass('text-control', 'text-muted-foreground');
  });

  it('captionWrap: the caption is shown in full, wrapped, with no title-only text (a phone has no hover)', () => {
    const note = '2 contracts with no value, not in the total';
    render(<KPITile icon="dollar" tone="blue" label="Left to bill" value="$1M" caption={note} captionWrap />);
    const el = screen.getByText(note);
    expect(el).not.toHaveClass('truncate');
    expect(el).toHaveClass('break-words');
    expect(el).not.toHaveAttribute('title');
  });

  it('a plain caption stays one truncated line', () => {
    render(<KPITile icon="dollar" tone="blue" label="x" value="1" caption="Last 30 days" />);
    expect(screen.getByText('Last 30 days')).toHaveClass('truncate');
  });

  it('negative value turns destructive', () => {
    render(<KPITile icon="dollar" tone="red" label="Margin" value="-$120K" negative />);
    expect(screen.getByText('-$120K').className).toContain('text-destructive');
  });

  it('one caption: caption wins, and the deprecated vs / delta text fall back to it', () => {
    const { rerender } = render(<KPITile icon="up" tone="green" label="x" value="1" caption="vs last month" vs="old" delta={{ dir: 'up', text: '+12%' }} />);
    expect(screen.getByText('vs last month')).toBeInTheDocument();
    expect(screen.queryByText('old')).not.toBeInTheDocument();
    expect(screen.queryByText('+12%')).not.toBeInTheDocument();
    rerender(<KPITile icon="up" tone="green" label="x" value="1" delta={{ dir: 'up', text: '+12%' }} />);
    expect(screen.getByText('+12%')).toBeInTheDocument();
    expect(screen.queryByTestId('kpi-delta')).not.toBeInTheDocument();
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
      expect(screen.getByRole('tooltip')).toHaveTextContent('Items waiting on your decision');

      await user.keyboard('{Enter}');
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

  it('AC-W6-H1: KPITone no longer accepts cyan (off-palette literal removed)', () => {
    // @ts-expect-error cyan is no longer a member of KPITone
    render(<KPITile icon="folder" tone="cyan" label="x" value="1" />);
  });

  it('2249: a label can be kept on one line (a money-card label never wraps)', () => {
    render(<KPITile icon="down" tone="green" label="Left after open orders" value="IDR 1" nowrapLabel />);
    expect(screen.getByText('Left after open orders').className).toContain('whitespace-nowrap');
    expect(screen.getByText('Left after open orders').className).not.toContain('break-words');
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

describe('KPIRow variant="well"', () => {
  it('keeps each tile a named figure group and its link, and a failed tile keeps its label with Retry', async () => {
    const retry = vi.fn();
    render(
      <MemoryRouter>
        <KPIRow variant="well" layout="band" aria-label="Company figures">
          <KPITile icon="invoices" tone="blue" label="Invoiced" value="$9.49M" caption="Year to date" to="/finance/receivables" linkLabel="Open invoiced" />
          <KPITileError label="Collected" caption="Year to date" onRetry={retry} />
        </KPIRow>
      </MemoryRouter>,
    );
    const row = screen.getByRole('region', { name: 'Company figures' });
    expect(within(row).getByRole('link', { name: 'Open invoiced' })).toHaveAttribute('href', '/finance/receivables');
    expect(within(row).getByText('$9.49M')).toBeInTheDocument();
    expect(within(row).getByText('Collected')).toBeInTheDocument();
    await userEvent.click(within(row).getByRole('button', { name: /retry/i }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
