import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

vi.mock('./PriorRequests', () => ({
  PriorRequestsToggle: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  PriorRequestsList: () => null,
}));

import { PlanFigures } from './PlanFigures';

describe('#3589 plan figures with a long unit', () => {
  it('keeps each number whole and lets the unit wrap inside its own column', () => {
    render(<MemoryRouter><PlanFigures workOrderId="w" itemId="i" unit="sheet of 2.4 m marine plywood" plan={1200} prior={850} newTotal={1290} overPlan /></MemoryRouter>);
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
