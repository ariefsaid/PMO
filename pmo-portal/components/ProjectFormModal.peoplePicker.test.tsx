import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { AuthContext, type AuthContextValue } from '@/src/auth/AuthContext';
import ProjectFormModal from './ProjectFormModal';

vi.mock('@/src/hooks/useProjectClassificationOptions', () => ({ useProjectClassificationOptions: () => ({ data: { serviceLines: [], sectors: [] }, isError: false }) }));
vi.mock('@/src/hooks/useProjectNumberProposal', () => ({ useProjectNumberProposal: () => ({ status: 'success', number: 'PMO-TEST-1325', error: null }) }));
vi.mock('@/src/hooks/useOrgTaxDefault', () => ({ useOrgTaxDefault: () => undefined, useTaxTreatmentPreselect: () => undefined }));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => ({ data: { currency: 'USD', timezone: 'UTC' } }) }));
vi.mock('@/src/hooks/useCompanies', () => ({ useCompanyOptions: () => ({ data: [{ id: 'c1', name: 'Client Legal', type: 'Client' }], isError: false }) }));

const h = vi.hoisted(() => ({
  managers: [
    { id: 'm-eli', full_name: 'Eli Active', role: 'Project Manager', status: 'active' },
    { id: 'm-gus', full_name: 'Gus Gone', role: 'Project Manager', status: 'disabled' },
    { id: 'm-gina', full_name: 'Gina Left', role: 'Project Manager', status: 'disabled' },
    { id: 'm-new', full_name: '', email: 'new.pm@example.test', role: 'Project Manager', status: 'active' },
  ] as Array<{ id: string; full_name: string; email?: string; role: string; status: string }>,
}));
vi.mock('@/src/hooks/useProjects', () => ({
  useClientCompanies: () => ({ data: [{ id: 'c1', name: 'Client Legal', type: 'Client' }], isError: false }),
  useProjectManagers: () => ({ data: h.managers, isError: false }),
}));

const renderForm = (props: Partial<React.ComponentProps<typeof ProjectFormModal>> = {}) =>
  render(<ProjectFormModal mode="create" onClose={vi.fn()} onError={vi.fn()} onSubmit={vi.fn().mockResolvedValue(undefined)} onSave={vi.fn().mockResolvedValue(undefined)} {...props} />);

async function optionLabelsOf(comboboxName: string): Promise<string> {
  await userEvent.click(screen.getByRole('combobox', { name: comboboxName }));
  const listbox = await screen.findByRole('listbox');
  const labels = within(listbox).getAllByRole('option').map((o) => o.textContent ?? '').join(' | ');
  await userEvent.type(screen.getByRole('combobox', { name: comboboxName }), '{esc}');
  return labels;
}

/** #3404: the project manager and deputy pickers follow the assignment rule — a person who has left is
 *  never offered, but one already named on the project stays visible, marked inactive. */
describe('ProjectFormModal manager pickers (#3404)', () => {
  it('the project manager picker does not offer a person who has left', async () => {
    renderForm();
    const options = await optionLabelsOf('Project manager');
    expect(options).toContain('Eli Active');
    expect(options).not.toContain('Gus Gone');
    expect(options).not.toContain('Gina Left');
  });

  it('the project manager picker keeps a current left manager visible, marked inactive', async () => {
    renderForm({
      mode: 'editHeader',
      initial: { id: 'p1', name: 'Contractual delivery', code: null, client_id: 'c1', project_manager_id: 'm-gina', pmName: 'Gina Left' },
    });
    const options = await optionLabelsOf('Project manager');
    expect(options).toContain('Gina Left');
    expect(options).toContain('Inactive');
    expect(options).not.toContain('Gus Gone');
  });

  it('the deputy picker does not offer a person who has left, and keeps a named one marked inactive', async () => {
    renderForm({
      mode: 'editHeader',
      initial: { id: 'p1', name: 'Contractual delivery', code: null, client_id: 'c1', project_manager_id: 'm-eli', deputy_manager_id: 'm-gina' },
    });
    const options = await optionLabelsOf('Deputy manager');
    expect(options).toContain('Eli Active');
    expect(options).not.toContain('Gus Gone');
    expect(options).toContain('Gina Left');
    expect(options).toContain('Inactive');
  });
});

describe('ProjectFormModal manager picker finds a newly invited manager (#3486)', () => {
  it.each([
    { managerId: 'm-new', pmName: '', label: 'new.pm@example.test', kind: 'historical' },
    { managerId: 'm-eli', pmName: 'Eli Active', label: 'Eli Active', kind: 'named' },
  ])('shows the saved $kind manager in the closed picker on reopen and retains the id', async ({ managerId, pmName, label }) => {
    const auth = { role: 'Admin', currentUser: { id: 'admin', role: 'Admin', built_in_role: null } } as AuthContextValue;
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <AuthContext.Provider value={auth}>
        <ProjectFormModal mode="editHeader" onClose={vi.fn()} onError={vi.fn()} onSave={onSave}
          initial={{ id: 'p1', name: 'Contractual delivery', code: null, client_id: 'c1', project_manager_id: managerId, pmName }} />
      </AuthContext.Provider>,
    );

    const picker = screen.getByRole('combobox', { name: 'Project manager' });
    expect(picker).toHaveAttribute('aria-expanded', 'false');
    expect(picker).toHaveTextContent(label);
    await userEvent.click(screen.getByRole('button', { name: 'Save project' }));
    expect(onSave).toHaveBeenCalledWith('p1', expect.objectContaining({ project_manager_id: managerId }), expect.objectContaining({ id: 'p1' }));
  });

  it('labels a nameless manager by email and finds them by an email search', async () => {
    renderForm();
    await userEvent.click(screen.getByRole('combobox', { name: 'Project manager' }));
    await userEvent.type(await screen.findByRole('combobox', { name: /^search /i }), 'new.pm@');
    expect(await screen.findByRole('option', { name: /new\.pm@example\.test/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Eli Active/ })).toBeNull();
  });
  it('finds a named manager by email too', async () => {
    h.managers[0] = { ...h.managers[0], email: 'eli@example.test' };
    renderForm();
    await userEvent.click(screen.getByRole('combobox', { name: 'Project manager' }));
    await userEvent.type(await screen.findByRole('combobox', { name: /^search /i }), 'eli@example');
    expect(await screen.findByRole('option', { name: /Eli Active/ })).toBeInTheDocument();
  });
});
