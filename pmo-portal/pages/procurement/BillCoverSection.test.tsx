import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router';
import i18next from 'i18next';
import idWords from '@/public/locales/id/dailyProfit.json';
import idRefusals from '@/public/locales/id/refusals.json';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';

const dal = vi.hoisted(() => ({
  billCovers: vi.fn(), saveBillCover: vi.fn(), removeBillCover: vi.fn(), identitiesByIds: vi.fn(),
  searchAssetPickerOptions: vi.fn(), listTypes: vi.fn(), may: vi.fn(),
}));
vi.mock('@/src/lib/repositories', async (original) => ({
  ...(await original<object>()),
  repositories: {
    procurement: { billCovers: dal.billCovers, saveBillCover: dal.saveBillCover, removeBillCover: dal.removeBillCover },
    equipment: { identitiesByIds: dal.identitiesByIds, searchAssetPickerOptions: dal.searchAssetPickerOptions },
  },
}));
vi.mock('@/src/lib/repositories/purchaseTypes', () => ({ purchaseTypeRepository: { list: dal.listTypes } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => dal.may }));

import { BillCoverSections, type BillCoverPurchase } from './BillCoverSection';

const words = i18next.createInstance();
void words.init({ lng: 'id', fallbackLng: 'id', ns: ['dailyProfit', 'refusals'], resources: { id: { dailyProfit: idWords, refusals: idRefusals } }, interpolation: { escapeValue: false } });

const bill = (over: object = {}) => ({ id: 'bill-1', vi_number: 'INV-3302', reference_number: null, amount: 25_800_000, voided_at: null, erp_cancelled_at: null, erp_docstatus: null, ...over });
const purchase = (over: object = {}) => ({ id: 'po-1', po_number: 'PO-3017', purchase_type_id: 'rent', rental_from: '2026-10-01', rental_to: '2026-10-31', items: [], invoices: [bill()], ...over }) as unknown as BillCoverPurchase;
const cover = (over: object = {}) => ({ id: 'c1', invoiceId: 'bill-1', assetCode: 'CR-25', assetName: 'Crane 25 t', groupKey: 'machines_monthly', assetId: 'crane', coverFrom: '2026-10-01', coverTo: '2026-10-31', check: false, ...over });
/** What the database answers for a bill: its days, and the lines of the purchase that are fuel. */
const answer = (covers: object[], fuelLineIds: string[] = []) => ({ covers, fuelLineIds });
const fuelPurchase = (over: object = {}) => purchase({ purchase_type_id: null, rental_from: null, rental_to: null, items: [{ id: 'line-1', stock_item_id: 'diesel', name: 'Solar', quantity: 4200 }, { id: 'line-2', stock_item_id: 'cement', name: 'Semen', quantity: 2 }], ...over });
const show = (p = purchase(), canWrite = true) =>
  render(<QueryClientTestProvider><I18nextProvider i18n={words}><MemoryRouter><BillCoverSections purchase={p} canWrite={canWrite} /></MemoryRouter></I18nextProvider></QueryClientTestProvider>);
const section = () => screen.findByRole('region', { name: 'Hari yang ditagih' });
const pickMachine = async (user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, name: RegExp) => {
  await user.click(within(dialog).getByRole('combobox', { name: /Mesin/ }));
  await user.click(await screen.findByRole('option', { name }, { timeout: 5000 }));
};
const setDate = async (user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, label: RegExp, value: string) => {
  const field = within(dialog).getByRole('textbox', { name: label });
  await user.clear(field);
  await user.type(field, value);
  await user.tab();
};

beforeEach(() => {
  vi.resetAllMocks();
  const machines = [{ id: 'crane', code: 'CR-25', name: 'Crane 25 t' }, { id: 'genset', code: 'GS-02', name: 'Genset' }];
  dal.billCovers.mockResolvedValue(answer([]));
  dal.saveBillCover.mockResolvedValue(undefined);
  dal.removeBillCover.mockResolvedValue(undefined);
  dal.identitiesByIds.mockImplementation(async (ids: string[]) => machines.filter((m) => ids.includes(m.id)));
  dal.searchAssetPickerOptions.mockResolvedValue({ rows: machines, hasMore: false });
  dal.listTypes.mockResolvedValue([{ id: 'rent', name: 'Rental', nameId: 'Sewa', isRental: true }, { id: 'goods', name: 'Goods', nameId: 'Barang', isRental: false }]);
  dal.may.mockReturnValue(true);
});

describe('the days of a bill', () => {
  it('is absent only after a successful answer says the purchase has no fuel', async () => {
    const { unmount } = show(fuelPurchase({ purchase_type_id: 'goods' }));
    await waitFor(() => expect(dal.billCovers).toHaveBeenCalledWith('po-1'));
    await waitFor(() => expect(screen.queryByText('Hari yang ditagih')).not.toBeInTheDocument());
    unmount();
    dal.billCovers.mockRejectedValue(Object.assign(new Error('DP_ROLE: no right'), { code: '42501' }));
    show(fuelPurchase());
    await waitFor(() => expect(dal.billCovers).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/akses|permission|access/i)).toBeInTheDocument();
  });

  it('shows a refusal while the purchase type is still loading', async () => {
    dal.listTypes.mockReturnValue(new Promise(() => {}));
    dal.billCovers.mockRejectedValue(Object.assign(new Error('DP_ROLE: no right'), { code: '42501' }));
    show(fuelPurchase({ purchase_type_id: 'goods' }));
    expect(await screen.findByText(/akses|permission|access/i)).toBeInTheDocument();
  });

  it('reads all bills once and does not fetch machine names', async () => {
    dal.billCovers.mockResolvedValue(answer([cover(), cover({ id: 'c2', invoiceId: 'bill-2', assetId: 'genset', assetCode: 'GS-02', assetName: 'Genset' })]));
    show(purchase({ invoices: [bill(), bill({ id: 'bill-2', vi_number: 'INV-3303' })] }));
    expect(await screen.findByText('Genset')).toBeInTheDocument();
    expect(screen.getByText('Crane 25 t')).toBeInTheDocument();
    const sections = screen.getAllByRole('region', { name: 'Hari yang ditagih' });
    expect(within(sections[0]).getByText('Crane 25 t')).toBeInTheDocument();
    expect(within(sections[0]).queryByText('Genset')).not.toBeInTheDocument();
    expect(within(sections[1]).getByText('Genset')).toBeInTheDocument();
    expect(dal.billCovers).toHaveBeenCalledTimes(1);
    expect(dal.billCovers).toHaveBeenCalledWith('po-1');
    expect(dal.identitiesByIds).not.toHaveBeenCalled();
  });

  it('shows retry for a failed fuel read', async () => {
    dal.billCovers.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(answer([]));
    const user = userEvent.setup();
    show(fuelPurchase());
    await user.click(await screen.findByRole('button', { name: /Coba lagi|Retry/ }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Hari yang ditagih' })).not.toBeInTheDocument());
  });

  it('asks nothing for a purchase without a type and without stock items, or without a live bill', () => {
    show(purchase({ purchase_type_id: null, rental_from: null, rental_to: null, items: [{ stock_item_id: null, name: 'Jasa', quantity: 1 }] }));
    show(purchase({ invoices: [bill({ voided_at: '2026-11-03' }), bill({ erp_docstatus: 2 }), bill({ amount: null })] }));
    expect(dal.billCovers).not.toHaveBeenCalled();
  });

  it('lists a row for each machine with its days, and says what the days do', async () => {
    dal.billCovers.mockResolvedValue(answer([cover(), cover({ id: 'c2', groupKey: 'machines_day_hour', assetId: 'genset', assetCode: 'GS-02', assetName: 'Genset', coverTo: '2026-10-15' })]));
    show();
    const area = await section();
    expect(await within(area).findByText('Crane 25 t')).toBeInTheDocument();
    expect(await within(area).findByText('Genset')).toBeInTheDocument();
    expect(within(area).getByText('31 hari')).toBeInTheDocument();
    expect(within(area).getByText('15 hari')).toBeInTheDocument();
    expect(within(area).getByText('Sewa bulanan')).toBeInTheDocument();
    expect(within(area).getByText('Satu tagihan, satu baris untuk tiap mesin.')).toBeInTheDocument();
    expect(within(area).getByRole('button', { name: 'Tambah mesin' })).toBeInTheDocument();
  });

  it('fills the dates from the rental period and saves the machine as a new row', async () => {
    const user = userEvent.setup();
    show();
    const area = await section();
    expect(await within(area).findByText('Belum ada hari yang ditagih')).toBeInTheDocument();
    expect(within(area).getByText(/Biaya belum lengkap/)).toBeInTheDocument();
    await user.click(within(area).getByRole('button', { name: /^Isi hari, 1 O[kc]t.* sampai 31 O[kc]t/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Diisi dari periode sewa pembelian')).toBeInTheDocument();
    expect(within(dialog).getByText('INV-3302 · PO-3017')).toBeInTheDocument();
    await pickMachine(user, dialog, /Crane/);
    dal.billCovers.mockResolvedValue(answer([cover()]));
    await user.click(within(dialog).getByRole('button', { name: 'Simpan hari' }));
    await waitFor(() => expect(dal.saveBillCover).toHaveBeenCalledWith({ invoiceId: 'bill-1', id: null, assetId: 'crane', coverFrom: '2026-10-01', coverTo: '2026-10-31' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await within(area).findByText('31 hari')).toBeInTheDocument();
  });

  it('refuses a last day before the first day and offers the first allowed day in one tap', async () => {
    const user = userEvent.setup();
    show();
    await user.click(await within(await section()).findByRole('button', { name: /^Isi hari/ }));
    const dialog = await screen.findByRole('dialog');
    await pickMachine(user, dialog, /Crane/);
    await setDate(user, dialog, /Dari/, '20 Oct 2026');
    await setDate(user, dialog, /Sampai/, '12 Oct 2026');
    await user.click(within(dialog).getByRole('button', { name: 'Simpan hari' }));
    expect(within(dialog).getByText(/Tanggal sampai sebelum tanggal dari. Paling awal 20 O[kc]t/)).toBeInTheDocument();
    expect(dal.saveBillCover).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: /^Pakai 20 O[kc]t/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Simpan hari' }));
    await waitFor(() => expect(dal.saveBillCover).toHaveBeenCalledWith(expect.objectContaining({ coverFrom: '2026-10-20', coverTo: '2026-10-20' })));
  });

  it('refuses a second row for one machine and opens the row that it has', async () => {
    dal.billCovers.mockResolvedValue(answer([cover({ coverTo: '2026-10-10' })]));
    const user = userEvent.setup();
    show();
    await user.click(await within(await section()).findByRole('button', { name: 'Tambah mesin' }));
    const dialog = await screen.findByRole('dialog');
    await pickMachine(user, dialog, /Crane/);
    await user.click(within(dialog).getByRole('button', { name: 'Simpan hari' }));
    expect(await within(dialog).findByText(/Crane 25 t sudah punya hari untuk tagihan ini/)).toBeInTheDocument();
    expect(dal.saveBillCover).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Ubah barisnya' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Simpan hari' }));
    await waitFor(() => expect(dal.saveBillCover).toHaveBeenCalledWith(expect.objectContaining({ id: 'c1', assetId: 'crane', coverTo: '2026-10-10' })));
  });

  it('removes a row after a confirmation', async () => {
    dal.billCovers.mockResolvedValue(answer([cover()]));
    const user = userEvent.setup();
    show();
    await user.click(await within(await section()).findByRole('button', { name: /Crane|Tindakan|actions/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Hapus hari' }));
    expect(dal.removeBillCover).not.toHaveBeenCalled();
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Hapus hari' }));
    await waitFor(() => expect(dal.removeBillCover).toHaveBeenCalledWith('c1'));
  });

  it('focus stays in the section after the first days are saved and after the last ones are removed', async () => {
    const user = userEvent.setup();
    show();
    const area = await section();
    await user.click(await within(area).findByRole('button', { name: /^Isi hari/ }));
    const dialog = await screen.findByRole('dialog');
    await pickMachine(user, dialog, /Crane/);
    dal.billCovers.mockResolvedValue(answer([cover()]));
    await user.click(within(dialog).getByRole('button', { name: 'Simpan hari' }));
    await waitFor(() => expect(within(area).getByRole('button', { name: 'Tambah mesin' })).toHaveFocus());
    dal.billCovers.mockResolvedValue(answer([]));
    await user.click(within(area).getByRole('button', { name: /Crane|Tindakan|actions/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Hapus hari' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Hapus hari' }));
    await waitFor(() => expect(within(area).getByRole('button', { name: /^Isi hari/ })).toHaveFocus());
  });

  it('keeps the window open and says why when the database refuses', async () => {
    dal.saveBillCover.mockRejectedValue(Object.assign(new Error('DP_PERIOD: too long'), { code: '22023' }));
    const user = userEvent.setup();
    show();
    await user.click(await within(await section()).findByRole('button', { name: /^Isi hari/ }));
    const dialog = await screen.findByRole('dialog');
    await pickMachine(user, dialog, /Crane/);
    await user.click(within(dialog).getByRole('button', { name: 'Simpan hari' }));
    expect(await within(dialog).findByText(idRefusals.DP_PERIOD)).toBeInTheDocument();
  });

  it('shows a reader without the right the rows with a lock and no action', async () => {
    dal.billCovers.mockResolvedValue(answer([cover()]));
    show(purchase(), false);
    const area = await section();
    expect(await within(area).findByText('Crane 25 t')).toBeInTheDocument();
    expect(within(area).getByText('Hari yang ditagih. Anda tidak bisa mengubahnya.')).toBeInTheDocument();
    expect(within(area).getByRole('img', { name: 'Hanya baca' })).toBeInTheDocument();
    expect(within(area).queryByRole('button')).not.toBeInTheDocument();
  });

  it('tells a reader without the right that an empty bill waits, with no button', async () => {
    show(purchase(), false);
    const area = await section();
    expect(await within(area).findByText(/Anda tidak bisa mengisinya/)).toBeInTheDocument();
    expect(within(area).queryByRole('button')).not.toBeInTheDocument();
  });

  it('names the machine of an hourly rental check, keeps its days read only and links to the checks', async () => {
    dal.billCovers.mockResolvedValue(answer([cover(), cover({ id: 'k1', groupKey: 'machines_day_hour', assetId: 'genset', assetCode: 'GS-02', assetName: 'Genset', coverFrom: '2026-10-01', coverTo: '2026-10-15', check: true })]));
    const user = userEvent.setup();
    show();
    const area = await section();
    const check = (await within(area).findByText('Genset')).closest('tr') as HTMLElement;
    expect(within(check).getByText('Dari pemeriksaan sewa per jam')).toBeInTheDocument();
    expect(within(check).getByText('15 hari')).toBeInTheDocument();
    expect(within(check).getByRole('img', { name: 'Hanya baca' })).toBeInTheDocument();
    expect(within(check).queryByRole('button')).not.toBeInTheDocument();
    expect(within(area).getByRole('link', { name: 'Buka pemeriksaan sewa' })).toHaveAttribute('href', '/equipment/availability');
    // another machine of the same bill can still be added, with the days of the purchase
    await user.click(within(area).getByRole('button', { name: 'Tambah mesin' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('gives no link to the checks to a person who may not open them', async () => {
    dal.may.mockReturnValue(false);
    dal.billCovers.mockResolvedValue(answer([cover({ check: true })]));
    show();
    expect(await within(await section()).findByText('Hari dari pemeriksaan sewa per jam diubah di pemeriksaan itu.')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('says that another person saved these days meanwhile, and reads them again', async () => {
    dal.saveBillCover.mockRejectedValue(Object.assign(new Error('DP_STALE: this changed since the form was opened'), { code: '40001' }));
    const user = userEvent.setup();
    show();
    await user.click(await within(await section()).findByRole('button', { name: /^Isi hari/ }));
    const dialog = await screen.findByRole('dialog');
    await pickMachine(user, dialog, /Crane/);
    const reads = dal.billCovers.mock.calls.length;
    await user.click(within(dialog).getByRole('button', { name: 'Simpan hari' }));
    expect(await within(dialog).findByText(idRefusals.DP_STALE)).toBeInTheDocument();
    await waitFor(() => expect(dal.billCovers.mock.calls.length).toBeGreaterThan(reads));
  });

  it('keeps the form open when the machine has no rental terms', async () => {
    dal.saveBillCover.mockRejectedValue(Object.assign(new Error('DP_NO_TERMS: no terms'), { code: '23514' }));
    const user = userEvent.setup();
    show();
    await user.click(await within(await section()).findByRole('button', { name: /^Isi hari/ }));
    const dialog = await screen.findByRole('dialog');
    await pickMachine(user, dialog, /Crane/);
    await user.click(within(dialog).getByRole('button', { name: 'Simpan hari' }));
    expect(await within(dialog).findByText(idRefusals.DP_NO_TERMS)).toBeInTheDocument();
  });

  it('gives a fuel bill one row and the action to change its days', async () => {
    dal.billCovers.mockResolvedValue(answer([cover({ groupKey: 'fuel', assetId: null })], ['line-1']));
    const user = userEvent.setup();
    show(fuelPurchase());
    expect(await screen.findByText('BBM')).toBeInTheDocument();
    const area = await section();
    expect(within(area).getByText(/Solar/)).not.toHaveTextContent('Semen');
    await user.click(within(area).getByRole('button', { name: 'Ubah hari' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('combobox', { name: /Mesin/ })).not.toBeInTheDocument();
    await setDate(user, dialog, /Sampai/, '15 Oct 2026');
    await user.click(within(dialog).getByRole('button', { name: 'Simpan hari' }));
    await waitFor(() => expect(dal.saveBillCover).toHaveBeenCalledWith({ invoiceId: 'bill-1', id: 'c1', groupKey: 'fuel', assetId: null, coverFrom: '2026-10-01', coverTo: '2026-10-15' }));
  });

  it('says that the days could not be read, and never that none are entered', async () => {
    dal.billCovers.mockRejectedValue(new Error('offline'));
    show();
    expect(await screen.findByRole('button', { name: /Coba lagi|Retry/ })).toBeInTheDocument();
    expect(screen.queryByText('Belum ada hari yang ditagih')).not.toBeInTheDocument();
  });
});
