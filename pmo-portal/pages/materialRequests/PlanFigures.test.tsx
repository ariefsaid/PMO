import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

vi.mock('./PriorRequests', () => ({
  PriorRequestsToggle: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  PriorRequestsList: () => null,
}));

import { PlanCell, PriorCell, TotalCell, PlanNotes } from './PlanFigures';

describe('#3589 plan figures with a long unit', () => {
  it('keeps each number whole and lets the unit wrap inside its own column', () => {
    render(<MemoryRouter>
      <PlanCell plan={1200} unit="sheet of 2.4 m marine plywood" />
      <PriorCell prior={850} unit="sheet of 2.4 m marine plywood" open={false} onToggle={() => {}} />
      <TotalCell newTotal={1290} unit="sheet of 2.4 m marine plywood" overPlan noPlan={false} />
    </MemoryRouter>);
    for (const id of ['mrq-plan-qty', 'mrq-prior-qty', 'mrq-new-total']) {
      const cell = screen.getByTestId(id);
      // A cell that may not wrap pushes a long unit into the next column (the overlap the baseline found).
      expect(cell.className).not.toMatch(/whitespace-nowrap/);
      expect(cell.className).toMatch(/min-w-0/);
    }
    const figures = screen.getAllByTestId('mrq-figure');
    expect(figures).toHaveLength(3);
    for (const f of figures) {
      expect(f.firstElementChild).toHaveClass('whitespace-nowrap');
      expect(f).toHaveTextContent('sheet of 2.4 m marine plywood');
    }
    expect(screen.getByText('Over plan')).toBeInTheDocument();
  });
});

describe('#3362 section row', () => {
  it('keeps the Requested before and New total labels for a screen reader and sits on the line columns', () => {
    render(<MemoryRouter><PlanNotes workOrderId="w" unit="m" section={{ label: 'Section', plan: 10, prior: 4, newTotal: 9, over: false }} /></MemoryRouter>);
    const row = screen.getByTestId('mrq-section-plan');
    expect(row).toHaveTextContent('Requested before');
    expect(row).toHaveTextContent('New total');
    // The row spans the line edge to edge and pads itself back, so its figures share the line's columns.
    expect(row.className).toMatch(/sheet-grid:-mx-4/);
    expect(row.className).toMatch(/sheet-grid:px-4/);
  });
});
