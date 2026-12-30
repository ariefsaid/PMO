/**
 * Issue #3709 (REQ-01..REQ-05): the New company affordance the client field already has, offered
 * beside the End customer field. The dialog knows which field opened it, so a company created
 * there becomes the end customer while the client and every typed entry stay as they were.
 */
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
  useClientCompanies: () => ({ data: [{ id: 'c1', name: 'Innovate Corp', type: 'Client' }], isError: false }),
  useProjectManagers: () => ({ data: [], isError: false }),
}));

const END_CUSTOMER_BUTTON = 'New company for the end customer';

const renderAs = (role: string) => {
  const onSubmit = vi.fn().mockResolvedValue(undefined);
  render(<AuthContext.Provider value={{ role, currentUser: { id: 'u1', org_id: 'o1' } } as never}><ToastProvider>
    <ProjectFormModal variant="page" onClose={vi.fn()} onError={vi.fn()} onSubmit={onSubmit} />
  </ToastProvider></AuthContext.Provider>);
  return onSubmit;
};

/** Type the name, pick the client and add a short name, so the "entries kept" oracle has three typed facts. */
async function fillForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/^Project name/), 'Won work');
  await user.click(screen.getByRole('combobox', { name: 'Client company' }));
  await user.click(await screen.findByRole('option', { name: /Innovate Corp/i }));
  await user.type(screen.getByLabelText(/^Short name/), 'Alias');
}

/** Open the company dialog from the End customer field and create one company. */
async function createEndCustomer(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByRole('button', { name: END_CUSTOMER_BUTTON }));
  const dialog = await screen.findByRole('dialog', { name: 'New company' });
  await user.type(within(dialog).getByLabelText(/^Company name/), name);
  await user.click(within(dialog).getByRole('button', { name: 'Create company' }));
}

describe('ProjectFormModal new company from the End customer field (#3709)', () => {
  it('REQ-01: offers New company beside the End customer field to a person who may create companies', () => {
    renderAs('Project Manager');
    const button = screen.getByRole('button', { name: END_CUSTOMER_BUTTON });
    // "Beside the End customer field": the button sits in the same block as the field it fills.
    expect(button.parentElement).toContainElement(screen.getByRole('combobox', { name: 'End customer' }));
    // The client keeps its own button in its own block.
    const clientButton = screen.getByRole('button', { name: 'New company' });
    expect(clientButton.parentElement).toContainElement(screen.getByRole('combobox', { name: 'Client company' }));
    expect(clientButton.parentElement).not.toContainElement(screen.getByRole('combobox', { name: 'End customer' }));
  });

  it('REQ-01: is not offered beside the End customer field to a person who may not create a company', () => {
    renderAs('Engineer');
    expect(screen.queryByRole('button', { name: END_CUSTOMER_BUTTON })).toBeNull();
  });

  it('REQ-02/03/04: a company created from the End customer field is selected there, and the name, short name and client are unchanged', async () => {
    createCompany.mockResolvedValue({ id: 'c-end', name: 'Asset Owner Baru', short_name: null, type: 'Client' });
    const user = userEvent.setup();
    const onSubmit = renderAs('Project Manager');
    await fillForm(user);
    await createEndCustomer(user, 'Asset Owner Baru');

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('combobox', { name: 'End customer' })).toHaveTextContent('Asset Owner Baru');
    expect(screen.getByRole('combobox', { name: 'Client company' })).toHaveTextContent('Innovate Corp');
    expect(screen.getByLabelText(/^Project name/)).toHaveValue('Won work');
    expect(screen.getByLabelText(/^Short name/)).toHaveValue('Alias');

    await user.click(screen.getByRole('button', { name: 'Create project' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      client_id: 'c1',
      end_client_id: 'c-end',
      name: 'Won work',
      short_name: 'Alias',
    })));
  });

  it('REQ-04: closing the dialog without creating keeps every entry', async () => {
    const user = userEvent.setup();
    renderAs('Project Manager');
    await fillForm(user);
    await user.click(screen.getByRole('button', { name: END_CUSTOMER_BUTTON }));
    const dialog = await screen.findByRole('dialog', { name: 'New company' });
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByLabelText(/^Project name/)).toHaveValue('Won work');
    expect(screen.getByLabelText(/^Short name/)).toHaveValue('Alias');
    expect(screen.getByRole('combobox', { name: 'Client company' })).toHaveTextContent('Innovate Corp');
    expect(screen.getByRole('combobox', { name: 'End customer' })).not.toHaveTextContent('Asset Owner Baru');
  });

  it('REQ-05: a refused save keeps the dialog open with the reason and keeps the project entries', async () => {
    createCompany.mockRejectedValue(new Error('The company save was refused'));
    const user = userEvent.setup();
    renderAs('Project Manager');
    await fillForm(user);
    await createEndCustomer(user, 'Refused Co');

    const saveError = await screen.findByTestId('entity-modal-save-error');
    expect(screen.getByRole('dialog', { name: 'New company' })).toBeInTheDocument();
    expect(saveError).toHaveTextContent('The company save was refused');
    // Nothing was created, so the end customer stays empty and the form keeps its entries. The
    // open modal hides the page from the accessibility tree, so the fields are read with hidden: true.
    expect(screen.getByRole('combobox', { name: 'End customer', hidden: true })).not.toHaveTextContent('Refused Co');
    expect(screen.getByRole('textbox', { name: /^Project name/, hidden: true })).toHaveValue('Won work');
    expect(screen.getByRole('combobox', { name: 'Client company', hidden: true })).toHaveTextContent('Innovate Corp');
  });
});
