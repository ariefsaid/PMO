import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { KanbanCardSurface, KanbanColumn } from '../Kanban';

describe('KanbanColumn drop state', () => {
  it('keeps card actions inside the shared normal and drag surfaces', () => {
    render(<><KanbanCardSurface data-testid="normal"><button>Open task</button></KanbanCardSurface><KanbanCardSurface overlay data-testid="overlay">Task being moved</KanbanCardSurface></>);
    expect(screen.getByTestId('normal')).toContainElement(screen.getByRole('button', { name: 'Open task' }));
    expect(screen.getByTestId('overlay')).toHaveClass('shadow-lg');
  });
  it('AC-DND-012: shows a non-colour cue for allowed and blocked drop states', () => {
    const { rerender } = render(<KanbanColumn title="Tender" count={0} dropState="allowed" />);
    expect(screen.getByText('Drop to move here')).toBeInTheDocument();
    rerender(<KanbanColumn title="Tender" count={0} dropState="blocked" />);
    expect(screen.getByText("Can't move here")).toBeInTheDocument();
    rerender(<KanbanColumn title="Tender" count={0} dropState="target" />);
    expect(screen.getByText('Drop to move here')).toBeInTheDocument();
    expect(screen.getByText('Tender').closest('[data-drop-state]')).toHaveAttribute('data-drop-state', 'target');
    rerender(<KanbanColumn title="Tender" count={0} />);
    expect(screen.queryByText("Can't move here")).toBeNull();
  });
});
