import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';

const h = vi.hoisted(() => ({
  profiles: {
    data: [
      { id: 'p1', full_name: 'Sari Surveyor', role: 'Engineer', built_in_role: 'quantity_surveyor', status: 'active' },
      { id: 'p2', full_name: 'Budi Boss', role: 'Project Manager', built_in_role: null, status: 'active' },
      { id: 'p3', full_name: 'Gone Gus', role: 'Engineer', built_in_role: null, status: 'disabled' },
    ],
    isPending: false,
    isError: false,
  },
}));
vi.mock('@/src/hooks/useTasks', () => ({ useAssignableProfiles: () => h.profiles }));

import ActionItemModal from './ActionItemModal';

describe('ActionItemModal assignee picker names people by job role (#3193)', () => {
  it('shows the role name, falls back to the access level, and finds a person by role name', async () => {
    const user = userEvent.setup();
    render(<ActionItemModal initialName="Order rebar" projectName="Tower A" onClose={vi.fn()} onCreate={vi.fn()} onError={vi.fn()} />);
    await user.click(screen.getByRole('combobox', { name: 'Owner' }));
    expect(await screen.findByText('Quantity Surveyor')).toBeInTheDocument();
    expect(screen.getByText('Project Manager')).toBeInTheDocument();
    expect(screen.queryByText('Engineer')).not.toBeInTheDocument();
    await user.type(screen.getByRole('combobox', { name: /search/i }), 'quantity');
    expect(screen.getByRole('option', { name: /Sari Surveyor/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Budi Boss/ })).not.toBeInTheDocument();
  });

  it('#3404 does not offer a person who has left to own the action', async () => {
    const user = userEvent.setup();
    render(<ActionItemModal initialName="Order rebar" projectName="Tower A" onClose={vi.fn()} onCreate={vi.fn()} onError={vi.fn()} />);
    await user.click(screen.getByRole('combobox', { name: 'Owner' }));
    expect(await screen.findByRole('option', { name: /Sari Surveyor/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Gone Gus/ })).not.toBeInTheDocument();
  });
});
