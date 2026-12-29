import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { AuthContext } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import ProjectFormModal from './ProjectFormModal';

const createCompany = vi.hoisted(() => vi.fn());
vi.mock('@/src/hooks/useProjectClassificationOptions', () => ({ useProjectClassificationOptions: () => ({ data: { serviceLines: [], sectors: [] }, isError: false }) }));
vi.mock('@/src/hooks/useProjectNumberProposal', () => ({ useProjectNumberProposal: () => ({ status: 'success', number: 'PMO-TEST-15', error: null }) }));
vi.mock('@/src/hooks/useOrgTaxDefault', () => ({ useOrgTaxDefault: () => undefined, useTaxTreatmentPreselect: () => undefined }));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => ({ data: { currency: 'USD', timezone: 'UTC' } }) }));
vi.mock('@/src/hooks/useDomainOwnershipMode', () => ({ useDomainOwnershipMode: () => ({ mode: 'pmo' }) }));
vi.mock('@/src/hooks/useCompanies', () => ({
  useCompanyOptions: () => ({ data: [], isError: false }),
  useCompanyMutations: () => ({ create: { mutateAsync: createCompany }, pendingPush: { status: 'idle' } }),
}));
vi.mock('@/src/hooks/useProjects', () => ({
  useClientCompanies: () => ({ data: [], isError: false }),
  useProjectManagers: () => ({ data: [], isError: false }),
}));

const renderAs = (role: string) => {
  const onSubmit = vi.fn().mockResolvedValue(undefined);
  render(<AuthContext.Provider value={{ role, currentUser: { id: 'u1', org_id: 'o1' } } as never}><ToastProvider>
    <ProjectFormModal variant="page" onClose={vi.fn()} onError={vi.fn()} onSubmit={onSubmit} />
  </ToastProvider></AuthContext.Provider>);
  return onSubmit;
};

describe('ProjectFormModal new company (QA PMO-015)', () => {
  it('creates a client over the form, keeps the typed fields, selects the client and does not submit the project', async () => {
    createCompany.mockResolvedValue({ id: 'c-new', name: 'AJO Baru', short_name: null, type: 'Client' });
    const onSubmit = renderAs('Project Manager');
    await userEvent.type(screen.getByLabelText(/^Project name/), 'Won work');
    await userEvent.click(screen.getByRole('button', { name: 'New company' }));
    const dialog = await screen.findByRole('dialog', { name: 'New company' });
    await userEvent.type(within(dialog).getByLabelText(/^Company name/), 'AJO Baru');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create company' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/^Project name/)).toHaveValue('Won work');
    expect(screen.getByRole('combobox', { name: 'Client company' })).toHaveTextContent('AJO Baru');
    await userEvent.click(screen.getByRole('button', { name: 'Create project' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ client_id: 'c-new', name: 'Won work' })));
  });

  it('is not offered to a person who may not create a company', () => {
    renderAs('Engineer');
    expect(screen.queryByRole('button', { name: 'New company' })).toBeNull();
  });
});
