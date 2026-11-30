/** #3197: the manager picker labels each person by job role, else by access level. */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ManagerFormModal } from './UserForms';
import type { UserDirectoryRow } from '@/src/lib/db/adminUsers';

const person: UserDirectoryRow = {
  id: 'u1', full_name: 'Test Person', email: 't@example.com', role: 'Engineer', built_in_role: null,
  status: 'active', org_id: 'o1', manager_id: null, manager: null,
};

describe('manager picker role label', () => {
  it('shows the job role when held, the access level otherwise', async () => {
    render(
      <ManagerFormModal user={person} loading={false} onClose={() => {}} onSubmit={vi.fn()} onRetryChoices={vi.fn()} choicesState="ready"
        choices={[
          { id: 'u2', full_name: 'Sari Gudang', role: 'Engineer', built_in_role: 'storekeeper' },
          { id: 'u3', full_name: 'Budi Plain', role: 'Engineer', built_in_role: null },
        ]} />,
    );
    await userEvent.click(screen.getByRole('combobox'));
    expect(await screen.findByText('Storekeeper')).toBeInTheDocument();
    expect(screen.getByText('Sari Gudang')).toBeInTheDocument();
    expect(screen.getByText('Budi Plain')).toBeInTheDocument();
  });
});
