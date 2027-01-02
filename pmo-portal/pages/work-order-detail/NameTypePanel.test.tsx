/** #3952: the short name and the type after issue: one panel, one dialog, every refusal kept in the dialog. */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import enWo from '../../public/locales/en/workOrders.json';
import idWo from '../../public/locales/id/workOrders.json';
import enCommon from '../../public/locales/en/common.json';
import idCommon from '../../public/locales/id/common.json';
import { AuthContext } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AppError } from '@/src/lib/appError';
import { optionNames, pickOption } from '@/src/test/pickCombobox';

const repo = vi.hoisted(() => ({ get: vi.fn(), setTypeShortName: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { workOrder: repo } }));
const types = vi.hoisted(() => vi.fn());
vi.mock('@/src/lib/repositories/workOrderLists', () => ({ workOrderListRepository: { list: async () => [], types } }));
vi.mock('@/src/lib/db/dsrStockIssue', () => ({ getDsrStockSettings: async () => ({ enabled: false }), listSiteLocations: async () => [] }));
const gate = vi.hoisted(() => ({ asked: [] as string[], edit: true }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (action: string, entity: string) => { gate.asked.push(`${entity}.${action}`); return gate.edit; } }));

import { SiteLocationSection } from './SiteLocationSection';
import { useWorkOrder } from '@/src/hooks/useWorkOrderRecord';

const FAB = { id: 't-fab', label: 'Fabrication', archived_at: null, active: true };
const CIVIL = { id: 't-civil', label: 'Civil works', archived_at: null, active: true };
const OLD = { id: 't-old', label: 'Retired type', archived_at: '2026-01-01T00:00:00Z', active: false };

interface Row { short_name: string | null; work_order_type_id: string | null; type_label: string | null; status?: string }
const NONE: Row = { short_name: null, work_order_type_id: null, type_label: null };
const BOTH: Row = { short_name: 'Jetty fab', work_order_type_id: 't-fab', type_label: 'Fabrication' };
const ARCHIVED: Row = { short_name: 'Jetty fab', work_order_type_id: 't-old', type_label: 'Retired type' };

/** The page's own wiring: the panel and the header both show the one record read. */
const Page: React.FC = () => {
  const row = useWorkOrder('w1').data as (Row & { wo_number: string }) | undefined;
  if (!row) return null;
  return <>
    <header>{row.short_name} / {row.type_label}</header>
    <SiteLocationSection workOrderId="w1" projectId="p1" siteWarehouseId={null} status={row.status}
      nameType={{ woNumber: row.wo_number, shortName: row.short_name, typeId: row.work_order_type_id, typeLabel: row.type_label }} />
  </>;
};

let stored: Row;
const open = async (row: Row, lng: 'en' | 'id' = 'en') => {
  stored = row;
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({ lng, fallbackLng: 'en', defaultNS: 'common', ns: ['common', 'workOrders'], resources: { en: { common: enCommon, workOrders: enWo }, id: { common: idCommon, workOrders: idWo } }, interpolation: { escapeValue: false } });
  const view = render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45_000 } } })}>
        <AuthContext.Provider value={{ currentUser: { id: 'u1', org_id: 'o1' } } as never}>
          <ToastProvider><MemoryRouter><Page /></MemoryRouter></ToastProvider>
        </AuthContext.Provider>
      </QueryClientProvider>
    </I18nextProvider>,
  );
  await screen.findByRole('banner');
  await waitFor(() => expect(types).toHaveBeenCalled());
  return view;
};
const panel = () => screen.findByRole('region', { name: 'Short name and type' });
const valueOf = async (label: string) => within(await panel()).getByText(label, { selector: 'dt' }).nextElementSibling as HTMLElement;
const openDialog = async (button = /: Short name$/) => {
  await userEvent.click(await screen.findByRole('button', { name: button }));
  return screen.findByRole('dialog');
};
const nameBox = () => within(screen.getByRole('dialog')).getByRole('textbox');
const typeBox = () => within(screen.getByRole('dialog')).getByRole('combobox');
const save = (name = 'Save') => within(screen.getByRole('dialog')).getByRole('button', { name });
const rename = async (value: string) => { await userEvent.clear(nameBox()); await userEvent.type(nameBox(), value); };

beforeEach(() => {
  gate.edit = true; gate.asked.length = 0;
  types.mockReset().mockResolvedValue([CIVIL, FAB, OLD]);
  repo.get.mockReset().mockImplementation(async () => ({ id: 'w1', project_id: 'p1', wo_number: 'WO-0007', status: 'Issued', ...stored }));
  repo.setTypeShortName.mockReset().mockImplementation(async (_id: string, v: { shortName?: string | null; workOrderTypeId?: string | null }) => {
    const all = [CIVIL, FAB, OLD];
    stored = {
      ...stored,
      ...('shortName' in v ? { short_name: v.shortName ?? null } : {}),
      ...('workOrderTypeId' in v ? { work_order_type_id: v.workOrderTypeId ?? null, type_label: all.find((e) => e.id === v.workOrderTypeId)?.label ?? null } : {}),
    };
  });
});

describe('the panel', () => {
  it('shows both values with Change, and asks the one named right', async () => {
    await open(BOTH);
    expect(await valueOf('Short name')).toHaveTextContent('Jetty fab');
    expect(await valueOf('Type')).toHaveTextContent('Fabrication');
    expect(within(await panel()).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Change: Short name', 'Change: Type']);
    expect(gate.asked).toContain('workOrderNameType.edit');
    expect(types).toHaveBeenCalledTimes(1);
  });

  it('says Not set and offers Set up when neither is set', async () => {
    await open(NONE);
    await waitFor(async () => expect(within(await panel()).getAllByRole('term').map((e) => e.textContent)).toEqual(['Short name', 'Type']));
    expect(await valueOf('Short name')).toHaveTextContent('Not set');
    expect(await valueOf('Type')).toHaveTextContent('Not set');
    expect(within(await panel()).getAllByRole('button').map((b) => b.textContent)).toEqual(['Set up', 'Set up']);
  });

  it.each(['Issued', 'Closed', 'Cancelled'])('offers the same links on a work order that is %s', async (status) => {
    await open({ ...BOTH, status });
    expect(within(await panel()).getAllByRole('button')).toHaveLength(2);
  });

  it('leaves out the type while the organisation has no live type, in the panel and in the dialog', async () => {
    types.mockResolvedValue([OLD]);
    await open({ ...NONE, short_name: 'Jetty fab' });
    const dialog = await openDialog();
    expect(within(dialog).queryByRole('combobox')).toBeNull();
    expect(screen.queryByText('Type', { selector: 'dt' })).toBeNull();
  });

  it('keeps the type row when the work order names a type, also without any live type', async () => {
    types.mockResolvedValue([OLD]);
    await open(ARCHIVED);
    expect(await valueOf('Type')).toHaveTextContent('Retired type');
  });

  it('marks an archived type that is still in use', async () => {
    await open(ARCHIVED);
    await waitFor(async () => expect(within(await valueOf('Type')).getByText('Archived')).toBeInTheDocument());
  });

  it('shows the values and the reason to a person who may not change them, with no link', async () => {
    gate.edit = false;
    await open(BOTH);
    expect(await valueOf('Short name')).toHaveTextContent('Jetty fab');
    expect(within(await panel()).getByText('Only an Admin, Executive, Project Manager, Finance member or site engineer changes the short name and type.')).toBeInTheDocument();
    expect(within(await panel()).queryByRole('button')).toBeNull();
    expect(within(await panel()).queryByRole('link')).toBeNull();
  });

  it('is absent for that person when nothing is set and the organisation has no types', async () => {
    gate.edit = false;
    types.mockResolvedValue([]);
    const view = await open(NONE);
    await waitFor(() => expect(types.mock.results[0]?.type).toBe('return'));
    expect(screen.queryByRole('region')).toBeNull();
    expect(view.container).not.toHaveTextContent('Only an Admin');
  });

  it('says it in Indonesian', async () => {
    gate.edit = false;
    await open(NONE, 'id');
    const region = await screen.findByRole('region', { name: 'Nama singkat dan jenis' });
    expect(region).toHaveTextContent('Nama singkatBelum diatur');
    expect(region).toHaveTextContent('JenisBelum diatur');
    expect(region).toHaveTextContent('Hanya Admin, Eksekutif, Manajer Proyek, Finance dan insinyur lapangan yang mengubah nama singkat dan jenis.');
  });
});

describe('the dialog', () => {
  it('names the work order and what does not change', async () => {
    await open(BOTH);
    const dialog = await openDialog();
    expect(dialog).toHaveAccessibleName('Change short name and type');
    expect(dialog).toHaveTextContent('Work order WO-0007');
    expect(dialog).toHaveTextContent('Short name up to 40 characters.');
    expect(dialog).toHaveTextContent('Value, dates and billing do not change. The change goes to History.');
  });

  it('opens on the field whose link was chosen', async () => {
    await open(BOTH);
    await openDialog(/: Short name$/);
    await waitFor(() => expect(nameBox()).toHaveFocus());
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await openDialog(/: Type$/);
    await waitFor(() => expect(typeBox()).toHaveFocus());
  });

  it('keeps Save off until a value differs; spaces around the name are no difference', async () => {
    await open(BOTH);
    await openDialog();
    expect(save()).toBeDisabled();
    await userEvent.type(nameBox(), '  ');
    expect(save()).toBeDisabled();
    await userEvent.type(nameBox(), 'x');
    expect(save()).toBeEnabled();
    await rename('Jetty fab');
    expect(save()).toBeDisabled();
  });

  it.each([
    ['the short name', async () => { await rename(' Tank farm '); }, { shortName: 'Tank farm' }],
    ['the type', async () => { await pickOption(typeBox(), 'Civil works'); }, { workOrderTypeId: 't-civil' }],
    ['both', async () => { await rename('Tank farm'); await pickOption(typeBox(), 'Civil works'); }, { shortName: 'Tank farm', workOrderTypeId: 't-civil' }],
    ['an emptied short name', async () => { await userEvent.clear(nameBox()); }, { shortName: null }],
  ])('sends only what changed, in one call: %s', async (_case, change, sent) => {
    await open(BOTH);
    await openDialog();
    await change();
    await userEvent.click(save());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(repo.setTypeShortName.mock.calls).toEqual([['w1', sent]]);
  });

  it('leaves an untouched boundary-whitespace name out of a type-only save', async () => {
    await open({ ...BOTH, short_name: '\u00a0Bay\u00a0' });
    await openDialog();
    expect(save()).toBeDisabled();
    stored = { ...stored, short_name: 'Another name' };
    await pickOption(typeBox(), 'Civil works');
    await userEvent.click(save());
    await waitFor(() => expect(repo.setTypeShortName.mock.calls).toEqual([['w1', { workOrderTypeId: 't-civil' }]]));
    expect(stored.short_name).toBe('Another name');
  });

  it('sends null when a boundary-whitespace name is cleared', async () => {
    await open({ ...BOTH, short_name: '\u00a0Bay\u00a0' });
    await openDialog();
    await userEvent.clear(nameBox());
    await userEvent.click(save());
    await waitFor(() => expect(repo.setTypeShortName.mock.calls).toEqual([['w1', { shortName: null }]]));
  });

  it('clears the type', async () => {
    await open(BOTH);
    const dialog = await openDialog();
    await userEvent.click(within(dialog).getByRole('button', { name: /clear/i }));
    expect(typeBox()).toHaveTextContent('No type');
    await userEvent.click(save());
    await waitFor(() => expect(repo.setTypeShortName.mock.calls).toEqual([['w1', { workOrderTypeId: null }]]));
  });

  it('closes, says it is saved, and the panel and the header show the new values', async () => {
    await open(NONE);
    await waitFor(async () => expect(await valueOf('Type')).toBeInTheDocument());
    await openDialog();
    await rename('Tank farm');
    await pickOption(typeBox(), 'Civil works');
    await userEvent.click(save());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('banner')).toHaveTextContent('Tank farm / Civil works');
    expect(await valueOf('Short name')).toHaveTextContent('Tank farm');
    expect(await valueOf('Type')).toHaveTextContent('Civil works');
    expect(screen.getAllByText('Short name and type saved').length).toBeGreaterThan(0);
  });

  it('a fast second click sends one call; the fields and Save are off while it saves', async () => {
    let finish = () => {};
    repo.setTypeShortName.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
    await open(BOTH);
    await openDialog();
    await rename('Tank farm');
    const button = save();
    button.click(); button.click();
    await waitFor(() => expect(save('Saving…')).toBeDisabled());
    expect(nameBox()).toBeDisabled();
    expect(typeBox()).toBeDisabled();
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: /clear/i })).toBeNull();
    expect(repo.setTypeShortName).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('Enter in the short name saves', async () => {
    await open(BOTH);
    await openDialog();
    await rename('Tank farm{Enter}');
    await waitFor(() => expect(repo.setTypeShortName).toHaveBeenCalledTimes(1));
  });

  it('offers the archived type first and marked, keeps it on a change of the name, and not again once it was left', async () => {
    await open(ARCHIVED);
    await openDialog();
    expect(within(screen.getByRole('dialog')).getByText('Archived')).toBeInTheDocument();
    expect(await optionNames(typeBox())).toEqual([expect.stringMatching(/^Retired type.*Archived$/), 'Civil works', 'Fabrication']);
    await userEvent.click(typeBox());
    const archivedOption = await screen.findByRole('option', { name: /Retired type/ });
    expect(archivedOption).toHaveAttribute('aria-selected', 'true');
    expect(within(archivedOption).getByText('Archived')).toHaveAttribute('data-slot', 'status-badge');
    expect(within(archivedOption).getByText('Archived')).toHaveAttribute('data-tone', 'neutral');
    await userEvent.click(screen.getByRole('option', { name: 'Fabrication' }));
    expect(await optionNames(typeBox())).toEqual(['Civil works', 'Fabrication']);
  });

  it('a change of the name alone leaves the archived type alone', async () => {
    await open(ARCHIVED);
    await openDialog();
    await rename('Tank farm');
    await userEvent.click(save());
    await waitFor(() => expect(repo.setTypeShortName.mock.calls).toEqual([['w1', { shortName: 'Tank farm' }]]));
  });
});

describe('refusals stay in the dialog', () => {
  const LONG = 'x'.repeat(46);

  it.each([
    ['en', 'Save', 'Cannot save yet', 'Short name', 'at most 40 characters', 'Short name has at most 40 characters (now 46).'],
    ['id', 'Simpan', 'Belum bisa disimpan', 'Nama singkat', 'paling banyak 40 karakter', 'Nama singkat paling banyak 40 karakter (kini 46).'],
  ] as const)('a name that is too long is not sent (%s)', async (lng, saveWord, title, link, limit, underField) => {
    await open(BOTH, lng);
    await openDialog(/: (Short name|Nama singkat)$/);
    await rename(LONG);
    await userEvent.click(save(saveWord));
    const alert = within(screen.getByRole('dialog')).getAllByRole('alert').find((e) => e.textContent?.includes(title))!;
    expect(alert).toHaveTextContent(`${title} ${link} ${limit}`);
    expect(nameBox()).toHaveAccessibleDescription(underField);
    expect(nameBox()).toHaveAttribute('aria-invalid', 'true');
    expect(repo.setTypeShortName).not.toHaveBeenCalled();
    typeBox().focus();
    await userEvent.click(within(alert).getByRole('link', { name: link }));
    expect(nameBox()).toHaveFocus();
  });

  const refusal = { archived: new AppError('WO_TYPE_ARCHIVED: the work order type is archived', '23514'), denied: new AppError('only an Admin may', '42501'), network: new AppError('TypeError: Failed to fetch') };
  const refused = async (lng: 'en' | 'id', why: keyof typeof refusal) => {
    repo.setTypeShortName.mockRejectedValue(refusal[why]);
    await open(BOTH, lng);
    await openDialog(/: (Short name|Nama singkat)$/);
    await rename('Tank farm');
    await pickOption(typeBox(), 'Civil works');
    if (why === 'archived') types.mockResolvedValue([{ ...CIVIL, archived_at: '2026-02-01T00:00:00Z' }, FAB, OLD]);
    await userEvent.click(save(lng === 'en' ? 'Save' : 'Simpan'));
    return within(screen.getByRole('dialog')).findByRole('alert');
  };

  it.each([
    ['en', 'This type is archived. Choose another type. Nothing has changed.'],
    ['id', 'Jenis ini sudah diarsipkan. Pilih jenis lain. Belum ada yang berubah.'],
  ] as const)('a type archived while the dialog was open (%s)', async (lng, words) => {
    const alert = await refused(lng, 'archived');
    expect(alert.textContent?.replace(/\s+/g, ' ').trim()).toBe(words);
    expect(typeBox()).toHaveAttribute('aria-invalid', 'true');
    expect(nameBox()).toHaveValue('Tank farm');
    // The refused type is no longer offered, and another choice lifts the mark.
    await waitFor(() => expect(within(screen.getByRole('dialog')).getByText(lng === 'en' ? 'Archived' : 'Diarsipkan', { selector: '[data-slot="status-badge"]' })).toBeInTheDocument());
    expect(await optionNames(typeBox())).toEqual(['Fabrication']);
    await pickOption(typeBox(), 'Fabrication');
    expect(typeBox()).not.toHaveAttribute('aria-invalid', 'true');
    expect(within(screen.getByRole('dialog')).queryByRole('alert')).toBeNull();
  });

  it.each([
    ['en', 'Save', 'You can no longer change this. Ask an Admin or project manager. Nothing has changed.'],
    ['id', 'Simpan', 'Anda tidak lagi boleh mengubah ini. Minta Admin atau manajer proyek. Belum ada yang berubah.'],
  ] as const)('a right removed while the dialog was open (%s)', async (lng, saveWord, words) => {
    const alert = await refused(lng, 'denied');
    expect(alert.textContent?.replace(/\s+/g, ' ').trim()).toBe(words);
    await userEvent.type(nameBox(), ' 2');
    expect(save(saveWord)).toBeDisabled();
  });

  it.each([
    ['en', 'Try again', 'Could not save. Nothing has changed. Check the connection and try again.'],
    ['id', 'Coba lagi', 'Tidak bisa menyimpan. Belum ada yang berubah. Periksa sambungan, lalu coba lagi.'],
  ] as const)('a network or server failure (%s)', async (lng, again, words) => {
    const alert = await refused(lng, 'network');
    expect(alert.textContent?.replace(/\s+/g, ' ').trim()).toBe(words);
    expect(alert).toHaveFocus();
    expect(nameBox()).toHaveValue('Tank farm');
    repo.setTypeShortName.mockResolvedValue(undefined);
    await userEvent.click(save(again));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(repo.setTypeShortName).toHaveBeenCalledTimes(2);
  });
});
