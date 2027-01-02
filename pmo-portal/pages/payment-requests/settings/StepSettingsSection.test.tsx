import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SaveEntry } from '@/src/components/admin/settingsSaveContext';

const h = vi.hoisted(() => ({ admin: true, refused: false, settings: {} as Record<string, unknown>, save: vi.fn(), people: vi.fn(), refresh: vi.fn(), entry: null as unknown, profilesAsked: vi.fn() }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.admin }));
vi.mock('@/src/components/admin/settingsSaveContext', () => ({ useSettingsSaveEntry: (entry: unknown) => { h.entry = entry; return true; } }));
vi.mock('@/src/hooks/useTasks', () => ({ useAssignableProfiles: (o: { enabled: boolean }) => { h.profilesAsked(o.enabled); return { data: o.enabled ? [
  { id: 'l', full_name: 'Lina', role: 'Finance', status: 'active' }, { id: 't', full_name: 'Tono', role: 'Finance', status: 'active' }, { id: 'x', full_name: 'Ina', role: 'Finance', status: 'disabled' },
  { id: 'e', full_name: 'Hendra', role: 'Engineer', status: 'active' }, { id: 'm', full_name: 'Mira', role: 'Project Manager', status: 'active' },
  { id: 'b', full_name: 'Bayu', role: 'Finance', built_in_role: 'billing_officer', status: 'active' }, { id: 'f', full_name: 'Fajar', role: 'Finance', built_in_role: 'field_user', status: 'active' }] : undefined, isPending: false, isError: false, refetch: vi.fn() }; } }));
vi.mock('@/src/hooks/useProcurementRecords', () => ({
  usePaymentRequestSettings: () => h.refused ? { data: undefined, isPending: false, isError: true, error: Object.assign(new Error('not authorized'), { code: '42501' }) } : { data: h.settings, isPending: false, isError: false },
  usePaymentRequestMutations: () => ({ saveSettings: { mutateAsync: h.save }, saveStepPeople: { mutateAsync: h.people }, refreshHolders: { mutateAsync: h.refresh } }),
}));
import { STEP_SETTINGS_PATH } from '../steps/stepModel';
import { StepSettingsSection } from './StepSettingsSection';
import { draw } from '../steps/testWrap';

const base = { enabled: true, erp_owned: false, documents_check_on: true, tax_check_on: true, skip_project_approval: false, fast_track_enabled: false, step_people: { documents: [{ id: 'l', name: 'Lina' }], tax: [], finance: [{ id: 't', name: 'Tono' }] } };
const row = (name: string) => within(screen.getByTestId(`step-setting-${name}`));
const entry = () => h.entry as SaveEntry;
const save = () => act(async () => { await entry().save(); });

describe('StepSettingsSection', () => {
  beforeEach(() => { vi.clearAllMocks(); h.admin = true; h.refused = false; h.settings = structuredClone(base); h.save.mockResolvedValue({}); h.refresh.mockResolvedValue({ updated: 1, stuck_request_ids: [] }); h.people.mockResolvedValue({ stuck_request_ids: [] }); });

  it('offers only active people whose role may hold a step, and saves the new list against the list that was read', async () => {
    draw(<StepSettingsSection />);
    await userEvent.click(row('documents').getByRole('button', { name: 'Add a person, Document check' }));
    await userEvent.click(row('documents').getByRole('combobox'));
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual([expect.stringContaining('Mira'), expect.stringContaining('Tono')]);
    await userEvent.click(screen.getByRole('option', { name: /Mira/ }));
    expect(entry().dirty).toBe(true);
    await save();
    expect(h.people).toHaveBeenCalledWith({ step: 'documents', userIds: ['l', 'm'], expectedUserIds: ['l'] });
    expect(h.people).toHaveBeenCalledTimes(1);
    expect(h.save).not.toHaveBeenCalled();
    expect(screen.getByText(/The holders of waiting steps were computed again/)).toBeInTheDocument();
    expect(screen.getByText('Decisions already taken do not change.')).toBeInTheDocument();
  });
  it('saves the switches together and computes the holders again', async () => {
    draw(<StepSettingsSection />);
    await userEvent.click(row('tax').getByRole('switch'));
    await userEvent.click(row('fast').getByRole('switch'));
    await save();
    expect(h.save).toHaveBeenCalledWith({ taxCheckOn: false, fastTrackEnabled: true });
    expect(h.refresh).toHaveBeenCalled();
  });
  it('refuses to skip the project approval while both checks are off', async () => {
    draw(<StepSettingsSection />);
    for (const name of ['documents', 'tax', 'skip']) await userEvent.click(row(name).getByRole('switch'));
    expect(row('skip').getByRole('alert')).toHaveTextContent('Cannot be saved yet');
    expect(entry().invalid).toBe(true);
  });
  it('in an ERP organisation the fast track is inactive with its reason', () => {
    h.settings = { ...structuredClone(base), erp_owned: true };
    draw(<StepSettingsSection />);
    expect(row('fast').getByRole('switch')).toBeDisabled();
    expect(row('fast').getByText('Not available for your ERP')).toBeInTheDocument();
  });
  it('a person whose role may not hold a step stops the save of that list until they are removed', async () => {
    h.settings = { ...structuredClone(base), step_people: { ...base.step_people, tax: [{ id: 'e', name: 'Hendra' }] } };
    draw(<StepSettingsSection />);
    expect(row('tax').getByRole('alert')).toHaveTextContent('Hendra cannot hold this step');
    expect(entry().invalid).toBe(true);
    await userEvent.click(row('tax').getByRole('button', { name: 'Remove Hendra, Tax check' }));
    expect(entry().invalid).toBe(false);
    await save();
    expect(h.people).toHaveBeenCalledWith({ step: 'tax', userIds: [], expectedUserIds: ['e'] });
  });
  it('marks an inactive person, and after the save says how many requests have no holder', async () => {
    h.settings = { ...structuredClone(base), step_people: { ...base.step_people, documents: [{ id: 'x', name: 'Ina' }, { id: 'l', name: 'Lina' }] } };
    h.people.mockResolvedValue({ stuck_request_ids: ['r1', 'r2'] });
    draw(<StepSettingsSection />);
    expect(row('documents').getByText('Inactive')).toBeInTheDocument();
    await userEvent.click(row('documents').getByRole('button', { name: 'Remove Ina, Document check' }));
    await save();
    expect(screen.getByText('2 requests wait without a holder')).toBeInTheDocument();
  });
  it('people of a check that is off are not asked for', async () => {
    draw(<StepSettingsSection />);
    await userEvent.click(row('documents').getByRole('switch'));
    expect(row('documents').queryByRole('button')).not.toBeInTheDocument();
  });
  it('another role reads names only and no list of people', () => {
    h.admin = false;
    draw(<StepSettingsSection />);
    expect(screen.getByText('Only an Admin can change this.')).toBeInTheDocument();
    expect(screen.getByText('Lina')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(h.entry).toBeNull();
    expect(h.profilesAsked).not.toHaveBeenCalledWith(true);
  });
  it('says who can change it when the database refuses the settings to this role', () => {
    h.admin = false; h.refused = true;
    draw(<StepSettingsSection />);
    expect(screen.getByText('Only an Admin can change this.')).toBeInTheDocument();
    expect(screen.queryByText(/could not be loaded/)).not.toBeInTheDocument();
  });
  it('stands at the anchor that the request page links to', () => {
    draw(<StepSettingsSection />);
    expect(document.getElementById(STEP_SETTINGS_PATH.split('#')[1])).toBeInTheDocument();
  });
});
