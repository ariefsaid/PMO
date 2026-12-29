import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import ProjectFormModal from './ProjectFormModal';

vi.mock('@/src/hooks/useProjectClassificationOptions', () => ({ useProjectClassificationOptions: () => ({ data: { serviceLines: [], sectors: [] }, isError: false }) }));
vi.mock('@/src/hooks/useProjectNumberProposal', () => ({ useProjectNumberProposal: () => ({ status: 'success', number: 'PMO-TEST-11', error: null }) }));
vi.mock('@/src/hooks/useOrgTaxDefault', () => ({ useOrgTaxDefault: () => undefined, useTaxTreatmentPreselect: () => undefined }));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => ({ data: { currency: 'USD', timezone: 'UTC' } }) }));
vi.mock('@/src/hooks/useCompanies', () => ({ useCompanyOptions: () => ({ data: [], isError: false }) }));
vi.mock('@/src/hooks/useProjects', () => ({
  useClientCompanies: () => ({ data: [{ id: 'c1', name: 'Client Legal', type: 'Client' }], isError: false }),
  useProjectManagers: () => ({ data: [], isError: false }),
}));

const duplicateCode = () => Object.assign(new Error('duplicate key value violates unique constraint "projects_org_id_code_key"'), { code: '23505' });
const MESSAGE = 'Another project already uses the Client Project Code AJO-LEAD-1222. Enter a different code.';

describe('ProjectFormModal duplicate Client Project Code (QA PMO-011)', () => {
  it('names the field and the value on create, keeps the other inputs, and clears on edit', async () => {
    render(<ProjectFormModal mode="create" onClose={vi.fn()} onError={vi.fn()} onSubmit={vi.fn().mockRejectedValue(duplicateCode())} />);
    await userEvent.type(screen.getByLabelText(/^Project name/), 'Second project');
    await userEvent.click(screen.getByRole('combobox', { name: 'Client company' }));
    await userEvent.click(await screen.findByRole('option', { name: /Client Legal/ }));
    const code = screen.getByLabelText('Client Project Code');
    await userEvent.type(code, 'AJO-LEAD-1222');
    await userEvent.click(screen.getByRole('button', { name: 'Create project' }));

    expect(await screen.findAllByText(MESSAGE)).not.toHaveLength(0);
    expect(code).toHaveAccessibleDescription(new RegExp(MESSAGE));
    expect(screen.getByLabelText(/^Project name/)).toHaveValue('Second project');
    expect(screen.queryByText(/PMO Project Number is already in use/)).toBeNull();
    await userEvent.type(code, '-B');
    expect(screen.queryByText(MESSAGE)).toBeNull();
  });

  it('names the field and the value when editing a project', async () => {
    render(<ProjectFormModal mode="editHeader" onClose={vi.fn()} onError={vi.fn()} onSave={vi.fn().mockRejectedValue(duplicateCode())}
      initial={{ id: 'p1', name: 'Second project', code: 'AJO-LEAD-1222', client_id: 'c1', project_manager_id: null }} />);
    await userEvent.click(screen.getByRole('button', { name: 'Save project' }));
    expect(await screen.findAllByText(MESSAGE)).not.toHaveLength(0);
    expect(screen.getByLabelText('Client Project Code')).toHaveAccessibleDescription(new RegExp(MESSAGE));
  });
});

describe('ProjectFormModal value pointer (QA PMO-012)', () => {
  const edit = (status: 'Leads' | 'Ongoing Project') => render(<ProjectFormModal mode="editHeader" onClose={vi.fn()} onError={vi.fn()} onSave={vi.fn()}
    initial={{ id: 'p1', status, name: 'Second project', code: null, client_id: 'c1', project_manager_id: null }} />);

  it('says where the value and quantities of a delivery project are changed', () => {
    edit('Ongoing Project');
    expect(screen.getByText(/contract value is changed from Project actions/)).toBeInTheDocument();
  });

  it('gives no such direction on a lead, which has no Contract tab', () => {
    edit('Leads');
    expect(screen.queryByText(/contract value is changed from Project actions/)).toBeNull();
  });
});
