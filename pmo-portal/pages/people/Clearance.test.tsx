import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ClearancePage from './Clearance';

const gate = vi.hoisted(() => ({ allowed: true }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => gate.allowed }));
vi.mock('@/pages/admin/Clearance', () => ({ default: () => <p>People clearance list</p>, ChecklistItemsButton: () => <button type="button">Checklist items</button> }));

describe('Clearance list frame', () => {
  it('keeps the people list in the shared frame', () => {
    gate.allowed = true;
    render(<ClearancePage />);
    expect(screen.getByText('People clearance list')).toBeInTheDocument();
    expect(screen.getByTestId('list-page-header')).toHaveClass('border-b');
  });

  it('keeps the blocked state for a reader without access', () => {
    gate.allowed = false;
    render(<ClearancePage />);
    expect(screen.queryByText('People clearance list')).not.toBeInTheDocument();
    expect(screen.getByText(/You do not have access/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Checklist items' })).not.toBeInTheDocument();
  });
});
