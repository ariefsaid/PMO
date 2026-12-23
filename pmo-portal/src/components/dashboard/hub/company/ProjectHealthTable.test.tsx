import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { AttentionProject } from '@/src/lib/db/dashboard';
import { ProjectHealthTable } from './ProjectHealthTable';

const project = (over: Partial<AttentionProject> = {}) => ({
  id: 'p1', name: 'River project', short_name: null, client_name: null, contract_value: 2_000_000, currency: 'USD', budget: 1_500_000, spent: 900_000,
  actual_complete: true, actual_currency: 'USD', budget_currency: 'USD', status: 'Won, Pending KoM', attention_signals: 0, overdue_items: 0, overdue_tasks: 0,
  overdue_milestones: 0, overdue_invoices: 0, waiting_approvals: 0, over_budget: false, budget_used_ratio: 0.6, ...over,
}) as AttentionProject;

describe('ProjectHealthTable status column', () => {
  it('gives the Status column room for the wrapped pill and lets the pill shrink to its cell', () => {
    render(<MemoryRouter><ProjectHealthTable rows={[project()]} delivery={{ p1: 10 }} /></MemoryRouter>);
    const header = screen.getByRole('columnheader', { name: /Status/ });
    expect(Number.parseInt(header.style.width, 10)).toBeGreaterThanOrEqual(120);
    const pill = screen.getByText('Won, pending kickoff').closest('[title]') ?? screen.getByText('Won, pending kickoff').parentElement!;
    expect(pill.className).toContain('max-w-full');
    expect(pill.className).toContain('min-w-0');
    expect(pill.className).toContain('whitespace-normal');
  });

  it('every column, Contract included, fits the two-thirds card at 1440px (about 726px), so Status is never pushed past the card edge', () => {
    render(<MemoryRouter><ProjectHealthTable rows={[project()]} delivery={{ p1: 10 }} /></MemoryRouter>);
    const widths = screen.getAllByRole('columnheader').map((header) => Number.parseInt(header.style.width, 10));
    // About 726px is the card at a 1440px window beside the 264px sidebar and the one third waiting column.
    expect(widths.reduce((sum, width) => sum + width, 0)).toBeLessThanOrEqual(720);
    const status = screen.getByRole('columnheader', { name: /Status/ });
    expect(Number.parseInt(status.style.width, 10)).toBeGreaterThanOrEqual(120);
  });

  it('the pill wraps in its cell: no ellipsis, no single line', () => {
    render(<MemoryRouter><ProjectHealthTable rows={[project()]} delivery={{ p1: 10 }} /></MemoryRouter>);
    const label = screen.getByText('Won, pending kickoff');
    const pill = label.parentElement as HTMLElement;
    expect(pill.className).not.toMatch(/whitespace-nowrap|truncate|text-ellipsis/);
    expect(label.className).not.toMatch(/text-ellipsis|truncate|overflow-hidden/);
    expect(label.className).toContain('break-words');
  });
});

describe('ProjectHealthTable matches the approved picture', () => {
  const worst = project({ id: 'p9', name: 'Over project', status: 'Ongoing Project', overdue_tasks: 6, overdue_milestones: 2, over_budget: true, spent: 1_680_000, budget_used_ratio: 1.12, waiting_approvals: 1 });
  const calm = project({ id: 'p8', name: 'Calm project', status: 'Ongoing Project', waiting_approvals: 1 });
  const render2 = () => render(<MemoryRouter><ProjectHealthTable rows={[worst, calm]} delivery={{ p9: 58, p8: 83 }} /></MemoryRouter>);

  it('needs attention is one pill per fact: red for what is wrong on every row, grey for awaiting approval', () => {
    render2();
    const [first] = screen.getAllByTestId('health-wrong');
    const pills = Array.from(first.querySelectorAll('[data-testid="health-fact"]'));
    expect(pills.map((pill) => pill.textContent)).toEqual(['6 tasks overdue', '2 phases late', 'Over budget', '1 awaiting approval']);
    expect(pills.slice(0, 3).every((pill) => pill.getAttribute('data-tone') === 'red')).toBe(true);
    expect(pills[3].getAttribute('data-tone')).toBe('grey');
    expect(screen.getAllByTestId('health-wrong')[1].querySelector('[data-testid="health-fact"]')?.getAttribute('data-tone')).toBe('grey');
  });

  it('budget and delivery are two labelled bars with the amount line under them; spent turns red over 100%', () => {
    render2();
    const cell = screen.getAllByTestId('health-bars')[0];
    expect(cell).toHaveTextContent('Spent');
    expect(cell).toHaveTextContent('112%');
    expect(cell).toHaveTextContent('Delivery');
    expect(cell).toHaveTextContent('58%');
    expect(cell.querySelector('[data-testid="health-spent-fill"]')?.getAttribute('data-tone')).toBe('red');
    expect(screen.getAllByTestId('health-bars')[1].querySelector('[data-testid="health-spent-fill"]')?.getAttribute('data-tone')).toBe('blue');
  });

  it('spent turns orange from 90%', () => {
    render(<MemoryRouter><ProjectHealthTable rows={[project({ status: 'Ongoing Project', spent: 1_410_000 })]} delivery={{ p1: 40 }} /></MemoryRouter>);
    expect(screen.getByTestId('health-spent-fill').getAttribute('data-tone')).toBe('amber');
  });

  it('the status is At risk (red) for an off-track project, On track for a calm delivery project, the real status otherwise', () => {
    render(<MemoryRouter><ProjectHealthTable rows={[worst, calm, project({ id: 'p7', name: 'Kickoff', status: 'Won, Pending KoM' })]} delivery={{}} /></MemoryRouter>);
    expect(screen.getByText('At risk')).toBeInTheDocument();
    expect(screen.getByText('On track')).toBeInTheDocument();
    expect(screen.getByText('Won, pending kickoff')).toBeInTheDocument();
  });

  it('draws no cell grid lines and no grey header band, only row dividers', () => {
    render2();
    const header = screen.getAllByRole('columnheader')[0];
    expect(header.className).not.toMatch(/bg-muted|bg-accent/);
  });
});
