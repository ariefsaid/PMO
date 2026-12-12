import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { KPITile } from '../KPITile';

describe('KPITile', () => {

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

  it('the icon chip takes the figure highlight role of its tone, never a raw colour', () => {
    const { container } = render(<KPITile icon="dollar" tone="red" label="Margin" value="$1" />);
    const chip = container.querySelector('span.grid') as HTMLElement;
    expect(chip.className).toContain('bg-hl-figure-danger');
    expect(chip.className).not.toMatch(/\b(?:bg|text)-(?:destructive|primary|success|violet)/);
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

  it('2249: an equivalent reads the owner format as ONE unbreakable unit, rate phrase included', () => {
    render(<KPITile icon="dollar" tone="blue" label="Budget" value="$1" caption="≈ IDR 1,623,456 (using IDR 18,500 rate)" captionWrap />);
    const unit = screen.getByText('≈ IDR 1,623,456 (using IDR 18,500 rate)');
    expect(unit.className).toContain('whitespace-nowrap');
    // The sentence is in the page once (not a hidden copy plus drawn pieces), and never split into pieces.
    expect(screen.getAllByText(/IDR 1,623,456/)).toHaveLength(1);
    expect(screen.queryByText('(using IDR 18,500 rate)')).toBeNull();
  });
});
