import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';

// The Bahasa catalogue is not loaded in jsdom: give the placeholders' fixed translator one shipped Bahasa word.
vi.mock('react-i18next', async (orig) => {
  const actual = await orig<typeof import('react-i18next')>();
  return {
    ...actual,
    useTranslation: (...args: Parameters<typeof actual.useTranslation>) => {
      const r = actual.useTranslation(...args);
      return { ...r, i18n: { ...r.i18n, loadLanguages: async () => {}, getFixedT: () => (k: string, d: string) => (String(k).endsWith('project.negotiation') ? 'Negosiasi' : d) } };
    },
  };
});

const permissions = vi.hoisted(() => ({ manage: true }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => permissions.manage }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'o1' } }) }));
const saveMock = vi.fn().mockResolvedValue(undefined);
vi.mock('@/src/lib/db/stageNames', async (orig) => ({
  ...(await orig<typeof import('@/src/lib/db/stageNames')>()),
  listStageNames: vi.fn().mockResolvedValue([
    'Leads', 'Quotation Submitted', 'PQ Submitted', 'Tender Submitted', 'Negotiation', 'Won, Pending KoM',
    'Ongoing Project', 'On Hold', 'Close Out', 'Loss Tender', 'Declined', 'Internal Project',
  ].map((status) => ({ status, label_en: status === 'Negotiation' ? 'Closing' : null, label_id: null }))),
  saveStageName: (...a: unknown[]) => saveMock(...a),
}));

import OrgStageNames from './OrgStageNames';
import type { StageNameRow } from '@/src/lib/status/orgStageNames';

const wrap = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { client, ...render(<QueryClientProvider client={client}><ToastProvider><OrgStageNames /></ToastProvider></QueryClientProvider>) };
};

describe('Administration › stage names (#2906)', () => {
  beforeEach(() => { permissions.manage = true; saveMock.mockReset(); saveMock.mockResolvedValue(undefined); });

  it('AC-STG-009: an Admin sees the twelve stages under the four groups', async () => {
    wrap();
    for (const group of ['Pipeline', 'On hand', 'Lost', 'Internal']) {
      expect(await screen.findByRole('heading', { name: group })).toBeInTheDocument();
    }
    expect(screen.getAllByTestId(/^stage-name-row-/)).toHaveLength(12);
  });

  it('lists the pipeline stages in pipeline order: Quotation before PQ', async () => {
    wrap();
    await screen.findByTestId('stage-name-row-Leads');
    const keys = screen.getAllByTestId(/^stage-name-row-/).map((r) => r.getAttribute('data-testid')!.replace('stage-name-row-', ''));
    expect(keys.slice(0, 5)).toEqual(['Leads', 'Quotation Submitted', 'PQ Submitted', 'Tender Submitted', 'Negotiation']);
    expect(keys).toHaveLength(12);
  });

  it('AC-STG-009: someone who may not manage stages sees no card', () => {
    permissions.manage = false;
    wrap();
    expect(screen.queryByTestId(/^stage-name-row-/)).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Sales and project stages' })).toBeNull();
  });

  it('AC-STG-006: one Save writes every changed name and leaves unchanged rows alone', async () => {
    wrap();
    const tender = await screen.findByTestId('stage-name-row-Tender Submitted');
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    await userEvent.type(within(tender).getByLabelText('Tender submitted, English name'), 'Bid sent');
    await userEvent.type(within(screen.getByTestId('stage-name-row-Leads')).getByLabelText('Leads, Bahasa Indonesia name'), 'Calon');
    expect(save).toBeEnabled();
    await userEvent.click(save);
    expect(saveMock).toHaveBeenCalledTimes(2);
    // Only the word that this person changed is sent (#2989).
    expect(saveMock).toHaveBeenCalledWith('Tender Submitted', { en: 'Bid sent' });
    expect(saveMock).toHaveBeenCalledWith('Leads', { id: 'Calon' });
  });

  it('keeps a colleague\'s word: a refetch shows it, and saving the other language does not send it (#2989)', async () => {
    const { client } = wrap();
    const leads = await screen.findByTestId('stage-name-row-Leads');
    const bahasa = within(leads).getByLabelText('Leads, Bahasa Indonesia name');
    await userEvent.type(within(leads).getByLabelText('Leads, English name'), 'Prospect');
    act(() => client.setQueriesData<StageNameRow[]>({ queryKey: ['org-stage-names'] }, (rows) =>
      rows?.map((r) => (r.status === 'Leads' ? { ...r, label_id: 'Prospek' } : r))));
    await waitFor(() => expect(bahasa).toHaveValue('Prospek'));
    expect(within(leads).getByLabelText('Leads, English name')).toHaveValue('Prospect');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(saveMock).toHaveBeenCalledTimes(1);
    expect(saveMock).toHaveBeenCalledWith('Leads', { en: 'Prospect' });
  });

  it('a word typed back to its saved value is not a change, also after a colleague renames it (#2989)', async () => {
    const { client } = wrap();
    const row = await screen.findByTestId('stage-name-row-Negotiation');
    const english = within(row).getByLabelText('Negotiation, English name');
    await userEvent.type(english, 'X');
    await userEvent.type(english, '{Backspace}');
    act(() => client.setQueriesData<StageNameRow[]>({ queryKey: ['org-stage-names'] }, (rows) =>
      rows?.map((r) => (r.status === 'Negotiation' ? { ...r, label_en: 'Final talks' } : r))));
    await waitFor(() => expect(english).toHaveValue('Final talks'));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('AC-STG-006: a name another stage shows is refused on its row and nothing is saved', async () => {
    wrap();
    const leads = await screen.findByTestId('stage-name-row-Leads');
    await userEvent.type(within(leads).getByLabelText('Leads, English name'), 'closing');
    await userEvent.type(within(screen.getByTestId('stage-name-row-Tender Submitted')).getByLabelText('Tender submitted, English name'), 'Bid sent');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await within(leads).findByText('Another stage already has this name')).toBeInTheDocument();
    expect(saveMock).not.toHaveBeenCalled();
  });

  it('a row the database refuses shows its own refusal; the other rows still save', async () => {
    saveMock.mockImplementation(async (status: string) => { if (status === 'Leads') throw new Error('not authorized'); });
    wrap();
    await userEvent.type(await within(await screen.findByTestId('stage-name-row-Leads')).findByLabelText('Leads, English name'), 'Prospect');
    await userEvent.type(within(screen.getByTestId('stage-name-row-Tender Submitted')).getByLabelText('Tender submitted, English name'), 'Bid sent');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(2));
    expect(await screen.findByTestId('stage-name-error-Leads')).toBeInTheDocument();
    expect(screen.queryByTestId('stage-name-error-Tender Submitted')).toBeNull();
  });

  it('AC-STG-006: in Bahasa an unnamed stage counts under its shipped Bahasa name when checking for a duplicate', async () => {
    wrap();
    const leads = await screen.findByTestId('stage-name-row-Leads');
    await userEvent.type(within(leads).getByLabelText('Leads, Bahasa Indonesia name'), 'negosiasi');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await within(leads).findByText('Another stage already has this name')).toBeInTheDocument();
    expect(saveMock).not.toHaveBeenCalled();
  });

  it('one header row names the columns; inputs show the shipped name as placeholder', async () => {
    wrap();
    await screen.findByTestId('stage-name-row-Leads');
    expect(screen.getAllByText('English')).toHaveLength(1);
    expect(screen.getAllByText('Bahasa Indonesia')).toHaveLength(1);
    expect(screen.getByLabelText('Tender submitted, English name')).toHaveAttribute('placeholder', 'Tender submitted');
  });

  it('there is exactly one filled Save and no per-row Save or Reset', async () => {
    wrap();
    await screen.findByTestId('stage-name-row-Leads');
    expect(screen.getAllByRole('button', { name: 'Save' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Reset' })).toBeNull();
  });
});
