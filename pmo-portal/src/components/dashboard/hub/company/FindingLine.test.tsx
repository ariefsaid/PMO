import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { FindingLine } from './FindingLine';

const renderLine = (props: React.ComponentProps<typeof FindingLine>) => render(
  <MemoryRouter>
    <FindingLine {...props} />
    <div id="project-health" tabIndex={-1}>Project health</div>
  </MemoryRouter>,
);

const offTrack = { count: 3, atLeast: false, total: 8, worst: 'Harbor Logistics' };
const overdue = { count: 3, knownTotals: [], unknownBalances: 0, oldestDays: 123 };

describe('FindingLine ranks the exceptions (#3585)', () => {
  it('puts what waits on the executive first, then overdue invoices, then off-track projects, each with owner and age', () => {
    renderLine({ offTrack, overdue, approvals: 6, approvalsOldestDays: 32 });
    const rows = within(screen.getByTestId('home-exceptions')).getAllByRole('listitem');
    expect(rows.map((row) => within(row).getByRole('link').textContent)).toEqual([
      '6 approvals wait on you',
      '3 client invoices overdue, oldest 123 days',
      '3 of 8 active projects off track',
    ]);
    expect(rows[0]).toHaveTextContent('Start here');
    expect(rows[0]).toHaveTextContent('You decide');
    expect(rows[0]).toHaveTextContent('oldest 32 days');
    expect(rows[1]).not.toHaveTextContent('Start here');
    expect(rows[1]).toHaveTextContent('Finance follows up');
    expect(rows[2]).toHaveTextContent('Project managers act');
    expect(rows[2]).toHaveTextContent('Worst: Harbor Logistics · listed first in Project health');
  });

  it('each exception opens its scoped queue; off track opens the Project health rows on Home', () => {
    renderLine({ offTrack, overdue, approvals: 6, approvalsOldestDays: 32 });
    const list = screen.getByTestId('home-exceptions');
    expect(within(list).getByRole('link', { name: '6 approvals wait on you' })).toHaveAttribute('href', '/approvals');
    expect(within(list).getByRole('link', { name: /client invoices overdue/ })).toHaveAttribute('href', '/finance/receivables?overdue=true');
    const projects = within(list).getByRole('link', { name: '3 of 8 active projects off track' });
    expect(projects).toHaveAttribute('href', '#project-health');
    fireEvent.click(projects);
    expect(document.activeElement).toBe(document.getElementById('project-health'));
  });

  it('the first exception leads even when approvals are clear; clear facts follow unnumbered', () => {
    renderLine({ offTrack, overdue: { ...overdue, count: 0, oldestDays: null } });
    const rows = within(screen.getByTestId('home-exceptions')).getAllByRole('listitem');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('Start here');
    expect(rows[0]).toHaveTextContent('3 of 8 active projects off track');
    expect(within(screen.getByTestId('home-clear')).getByRole('link', { name: 'No client invoice overdue' })).toBeInTheDocument();
  });

  it('with nothing wrong there is no ranked list and no Start here', () => {
    renderLine({ offTrack: { ...offTrack, count: 0 }, overdue: { ...overdue, count: 0, oldestDays: null } });
    expect(screen.queryByTestId('home-exceptions')).not.toBeInTheDocument();
    expect(screen.queryByText('Start here')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'No project is off track' })).toBeInTheDocument();
  });

  it('an unknown approval age is left out, never printed as 0', () => {
    renderLine({ approvals: 2, approvalsOldestDays: null });
    const row = within(screen.getByTestId('home-exceptions')).getByRole('listitem');
    expect(row).toHaveTextContent('You decide');
    expect(row).not.toHaveTextContent(/oldest/);
  });

  it('states the ordering rule on demand', () => {
    renderLine({ offTrack, approvals: 1, approvalsOldestDays: 0 });
    expect(screen.getByText('How this is ordered')).toBeInTheDocument();
    expect(screen.getByText(/only you can clear them/)).toBeInTheDocument();
    expect(screen.getByTestId('home-exceptions')).toHaveTextContent('waiting since today');
  });

  it('when what waits on the person did not load, nothing is marked Start here and the list says the order may be incomplete', () => {
    renderLine({ offTrack, overdue, approvalsUnknown: true });
    const list = screen.getByTestId('home-exceptions');
    expect(within(list).getAllByRole('listitem')[0]).not.toHaveTextContent('Start here');
    expect(screen.getByText('What waits on you did not load, so this order may be incomplete.')).toBeInTheDocument();
  });

  // Kept from the chip-row test (1d827b839): wording, links, keyboard, failure and empty states still hold.
  it('keeps the "at least" and unchecked wording, and opens a queue by pointer and by keyboard', async () => {
    const user = userEvent.setup();
    const Where = () => <output data-testid="location">{useLocation().pathname}</output>;
    const view = (props: React.ComponentProps<typeof FindingLine>) => (
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/approvals" element={<Where />} />
          <Route path="/projects" element={<Where />} />
          <Route path="*" element={<FindingLine {...props} />} />
        </Routes>
      </MemoryRouter>
    );
    const first = render(view({ offTrack: { count: 2, atLeast: true, total: undefined, unchecked: 1 }, overdue: { ...overdue, count: 0, oldestDays: null }, approvals: 1 }));
    expect(screen.getByRole('link', { name: 'At least 2 projects off track' })).toHaveAttribute('href', '#project-health');
    expect(screen.getByRole('link', { name: 'No client invoice overdue' })).toHaveAttribute('href', '/finance/receivables?overdue=true');
    await user.click(screen.getByRole('link', { name: '1 approval waits on you' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/approvals');
    first.unmount();

    const second = render(view({ approvals: 1 }));
    screen.getByRole('link', { name: '1 approval waits on you' }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByTestId('location')).toHaveTextContent('/approvals');
    second.unmount();

    render(view({ offTrack: { count: 0, atLeast: false, total: 11, unchecked: 2 } }));
    expect(screen.getByRole('link', { name: 'No checked project is off track' })).toHaveAttribute('href', '/projects');
  });

  it('shows Summary unavailable with Retry by pointer and keyboard when a failed read has nothing to say', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(<MemoryRouter><FindingLine failed onRetry={onRetry} /></MemoryRouter>);
    expect(screen.getByRole('status')).toHaveTextContent('Summary unavailable');
    const retry = screen.getByRole('button', { name: 'Retry' });
    await user.click(retry);
    retry.focus();
    await user.keyboard('{Enter}');
    expect(onRetry).toHaveBeenCalledTimes(2);
  });

  it('renders nothing when there are no facts and no read failed', () => {
    const { container } = render(<MemoryRouter><FindingLine /></MemoryRouter>);
    expect(container).toBeEmptyDOMElement();
  });
});
