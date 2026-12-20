import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { WaitsOnYou } from '../DashParts';

describe('WaitsOnYou rows', () => {
  it('JOB-T3 shows answered rows while another source is pending', () => {
    render(<MemoryRouter><WaitsOnYou pending rows={[{ id: 'billing', count: 1, label: 'billing step', href: '/projects', tone: 'warn' }]} onRetry={() => {}} /></MemoryRouter>);
    expect(screen.getByRole('link', { name: '1 billing step' })).toBeInTheDocument();
    expect(screen.queryByText('Nothing waits on you.')).toBeNull();
  });

  it('each row reads as its count and what it counts, and opens the place where it is done', () => {
    render(
      <MemoryRouter>
        <WaitsOnYou rows={[
          { id: 'approvals', count: 14, label: 'approvals to review', href: '/approvals', tone: 'warn' },
          { id: 'late', count: 2, label: 'tasks overdue', href: '/my-tasks', tone: 'lost', detail: 'Oldest 9d' },
        ]} onRetry={() => {}} />
      </MemoryRouter>,
    );

    const block = screen.getByTestId('waits-on-you');
    expect(within(block).getByRole('link', { name: /14 approvals to review/ })).toHaveAttribute('href', '/approvals');
    expect(within(block).getByRole('link', { name: /2 tasks overdue\s*Oldest 9d/ })).toHaveAttribute('href', '/my-tasks');
  });

  it('the badge says it counts every item waiting in all, apart from the approvals link beside it', () => {
    render(
      <MemoryRouter>
        <WaitsOnYou count={10} linkCount={3} rows={[{ id: 'late', count: 7, label: 'client invoices overdue', href: '/finance/receivables?overdue=true', tone: 'lost' }]}
          actions={<a href="/approvals">All 3 approvals</a>} onRetry={() => {}} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Waits on you' })).toBeVisible();
    const badge = screen.getByTestId('waits-count');
    expect(badge).toHaveTextContent('10 items in all');
    expect(screen.getByRole('link', { name: 'All 3 approvals' })).toBeInTheDocument();
  });

  it('shows no badge when every item waiting is an approval the header link already counts', () => {
    render(
      <MemoryRouter>
        <WaitsOnYou count={3} linkCount={3} rows={[]} lead={<li>Safety Equipment &amp; PPE</li>}
          actions={<a href="/approvals">All 3 approvals</a>} onRetry={() => {}} />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId('waits-count')).toBeNull();
    expect(screen.getByRole('link', { name: 'All 3 approvals' })).toBeInTheDocument();
  });
});

describe('WaitsOnYou groups: decisions and follow-up work (#3568, #3569)', () => {
  const lead = (<><li><a href="/approvals/1">Purchase order PO-1</a></li><li><a href="/approvals/2">Expense claim from Ana</a></li></>);
  const work = [
    { id: 'overdue-invoices', count: 7, label: 'client invoices overdue', href: '/finance/receivables?overdue=true', tone: 'lost' as const },
    { id: 'ready-to-bill', count: 1, label: 'work order still to invoice', href: '/work-orders', tone: 'warn' as const },
  ];
  const mine = [{ id: 'my-overdue-tasks', count: 2, label: 'tasks overdue', href: '/my-tasks', tone: 'lost' as const }];
  const mixed = (extra: Record<string, unknown> = {}) => render(
    <MemoryRouter><WaitsOnYou lead={lead} linkCount={2} count={12} rows={[...mine, ...work]} actions={<a href="/approvals">All 2 approvals</a>} onRetry={() => {}} {...extra} /></MemoryRouter>,
  );

  it('splits decisions from follow-up with parallel labels, counts each group and explains why the total is larger than the approvals', () => {
    mixed();
    const block = screen.getByTestId('waits-on-you');
    expect(within(block).getByRole('tab', { name: /To decide\s*2/ })).toHaveAttribute('aria-selected', 'true');
    expect(within(block).getByRole('tab', { name: /Follow-up work\s*8/ })).toHaveAttribute('aria-selected', 'false');
    expect(within(block).getByTestId('waits-count')).toHaveTextContent('12 entries in total');
    expect(within(block).getByTestId('waits-breakdown')).toHaveTextContent('2 to decide · 8 follow-up · 2 your own');
    // the overlap rule is one click away, never a paragraph the glance has to read
    expect(within(block).getByTestId('waits-howcounted')).toHaveTextContent('A record that fits two lists is one entry in each.');
    // The approval items and the header link stay reachable; the follow-up rows wait behind their tab; personal tasks are always listed.
    expect(within(block).getByRole('link', { name: 'Purchase order PO-1' })).toHaveAttribute('href', '/approvals/1');
    expect(within(block).getByRole('link', { name: 'All 2 approvals' })).toHaveAttribute('href', '/approvals');
    expect(within(block).queryByRole('link', { name: /client invoices overdue/ })).toBeNull();
    const own = within(block).getByRole('region', { name: 'Your own tasks' });
    expect(within(own).getByRole('link', { name: /2 tasks overdue/ })).toHaveAttribute('href', '/my-tasks');
  });

  it('moves between the groups by keyboard: arrows move focus, Enter selects, and every follow-up link opens its queue', async () => {
    const user = userEvent.setup();
    mixed();
    const decide = screen.getByRole('tab', { name: /To decide/ });
    decide.focus();
    await user.keyboard('{ArrowRight}');
    const follow = screen.getByRole('tab', { name: /Follow-up work/ });
    expect(follow).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(follow).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('link', { name: /7 client invoices overdue/ })).toHaveAttribute('href', '/finance/receivables?overdue=true');
    expect(screen.getByRole('link', { name: /1 work order still to invoice/ })).toHaveAttribute('href', '/work-orders');
    expect(screen.queryByRole('link', { name: 'Purchase order PO-1' })).toBeNull();
    expect(follow.className).toMatch(/min-h-11/);
  });

  it('with one group only there are no tabs: a sparse queue is one compact list', () => {
    render(<MemoryRouter><WaitsOnYou rows={work} onRetry={() => {}} /></MemoryRouter>);
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getByRole('link', { name: /7 client invoices overdue/ })).toBeInTheDocument();
    expect(screen.getByTestId('waits-on-you').className).not.toMatch(/\bh-full\b/);
  });

  it('shows the plain empty line when nothing waits', () => {
    render(<MemoryRouter><WaitsOnYou rows={[]} onRetry={() => {}} /></MemoryRouter>);
    expect(screen.getByText('Nothing waits on you.')).toBeInTheDocument();
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('does not present a final total while a contributing read is incomplete: groups and header show lower bounds', () => {
    mixed({ queueComplete: false });
    expect(screen.getByTestId('waits-count')).toHaveTextContent('12+at least 12');
    expect(screen.getByRole('tab', { name: /To decide.*at least 2/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Follow-up work.*at least 8/ })).toBeInTheDocument();
    expect(screen.getByTestId('waits-breakdown')).toHaveTextContent('Some sources are still loading or unavailable, so these counts may rise.');
  });

  it('an unknown follow-up count (a row whose number is not known) shows no number and no total', () => {
    render(<MemoryRouter><WaitsOnYou lead={lead} linkCount={2} count={9} rows={[{ id: 'x', count: 'At least 3', label: 'projects at risk', href: '/projects', tone: 'warn' }]} onRetry={() => {}} /></MemoryRouter>);
    expect(screen.queryByTestId('waits-count')).toBeNull();
    expect(screen.getByRole('tab', { name: /Follow-up work.*not available/ })).toBeInTheDocument();
  });

  it('while a read is pending or failed the groups give way to the loading or retry state', async () => {
    const retry = vi.fn();
    const { rerender } = render(<MemoryRouter><WaitsOnYou lead={lead} linkCount={2} count={12} rows={work} pending queueComplete={false} onRetry={retry} /></MemoryRouter>);
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getByTestId('waits-count')).toHaveTextContent('12+at least 12');
    rerender(<MemoryRouter><WaitsOnYou lead={lead} linkCount={2} count={12} rows={work} error queueComplete={false} onRetry={retry} /></MemoryRouter>);
    expect(screen.queryByRole('tab')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(retry).toHaveBeenCalled();
  });
});
