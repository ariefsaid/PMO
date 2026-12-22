import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { AttentionProject } from '@/src/lib/db/dashboard';
import { ProjectHealthTable } from './ProjectHealthTable';

const project = (over: Partial<AttentionProject> = {}) => ({
  id: 'p1', name: 'River project', short_name: null, client_name: null, contract_value: 2_000_000, currency: 'USD', budget: 1_500_000, spent: 900_000,
  actual_complete: true, actual_currency: 'USD', budget_currency: 'USD', status: 'Won, Pending KoM', attention_signals: 1, overdue_items: 1, overdue_tasks: 0,
  overdue_milestones: 1, overdue_invoices: 0, waiting_approvals: 0, over_budget: false, budget_used_ratio: 0.6, ...over,
}) as AttentionProject;

describe('ProjectHealthTable status column', () => {
  it('gives the Status column room for the wrapped pill and lets the pill shrink to its cell', () => {
    render(<MemoryRouter><ProjectHealthTable rows={[project()]} delivery={{ p1: 10 }} /></MemoryRouter>);
    const header = screen.getByRole('columnheader', { name: /Status/ });
    expect(Number.parseInt(header.style.width, 10)).toBeGreaterThanOrEqual(150);
    const pill = screen.getByText('Won, pending kickoff').closest('[title]') ?? screen.getByText('Won, pending kickoff').parentElement!;
    expect(pill.className).toContain('max-w-full');
    expect(pill.className).toContain('min-w-0');
    expect(pill.className).toContain('whitespace-normal');
  });

  it('the director table (no Contract column) fits the two-thirds card at 1440px, so the Status column is never pushed past the card edge', () => {
    render(<MemoryRouter><ProjectHealthTable showContract={false} rows={[project()]} delivery={{ p1: 10 }} /></MemoryRouter>);
    const widths = screen.getAllByRole('columnheader').map((header) => Number.parseInt(header.style.width, 10));
    // About 740px is the card at a 1440px window beside the 264px sidebar and the one third waiting column.
    expect(widths.reduce((sum, width) => sum + width, 0)).toBeLessThanOrEqual(740);
    const status = screen.getByRole('columnheader', { name: /Status/ });
    expect(Number.parseInt(status.style.width, 10)).toBeGreaterThanOrEqual(150);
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
