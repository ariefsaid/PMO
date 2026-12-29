import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import ProjectFormModal from './ProjectFormModal';

vi.mock('@/src/hooks/useProjectClassificationOptions', () => ({ useProjectClassificationOptions: () => ({ data: { serviceLines: [], sectors: [] }, isError: false }) }));
vi.mock('@/src/hooks/useProjectNumberProposal', () => ({ useProjectNumberProposal: () => ({ status: 'success', number: 'PMO-TEST-1325', error: null }) }));
vi.mock('@/src/hooks/useOrgTaxDefault', () => ({ useOrgTaxDefault: () => undefined, useTaxTreatmentPreselect: () => undefined }));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => ({ data: { currency: 'USD', timezone: 'UTC' } }) }));
vi.mock('@/src/hooks/useCompanies', () => ({ useCompanyOptions: () => ({ data: [{ id: 'c1', name: 'Client Legal', type: 'Client' }], isError: false }) }));
vi.mock('@/src/hooks/useProjects', () => ({
  useClientCompanies: () => ({ data: [{ id: 'c1', name: 'Client Legal', type: 'Client' }], isError: false }),
  useProjectManagers: () => ({ data: [], isError: false }),
}));

import { AppError } from '@/src/lib/appError';

// #3797 REQ-01/REQ-02 for the project header form.
const initial = { id: 'p1', name: 'Contractual delivery', short_name: 'Old label', code: null, client_id: 'c1', project_manager_id: null };

describe('ProjectFormModal — older copy', () => {
  it('sends the project it opened with the save', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<ProjectFormModal mode="editHeader" initial={initial} onClose={vi.fn()} onError={vi.fn()} onSave={onSave} />);
    await userEvent.click(screen.getByRole('button', { name: 'Save project' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][2]).toEqual(initial);
  });

  it('a refused older copy says the record changed, keeps the typed alias and offers Reload', async () => {
    const onSave = vi.fn().mockRejectedValue(new AppError('SAV_CHANGED: this record changed since it was opened', 'SAV02'));
    const onClose = vi.fn();
    render(<ProjectFormModal mode="editHeader" initial={initial} onClose={onClose} onError={vi.fn()} onSave={onSave} />);
    const alias = screen.getByLabelText('Short name');
    await userEvent.clear(alias);
    await userEvent.type(alias, 'New label');
    await userEvent.click(screen.getByRole('button', { name: 'Save project' }));
    expect(await screen.findAllByText(/changed since you opened it/i)).not.toHaveLength(0);
    expect(screen.getByRole('button', { name: /reload/i })).toBeInTheDocument();
    expect(screen.getByLabelText('Short name')).toHaveValue('New label');
    expect(onClose).not.toHaveBeenCalled();
  });
});
