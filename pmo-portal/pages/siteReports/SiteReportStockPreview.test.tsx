import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import i18n from 'i18next';
import { MemoryRouter } from 'react-router';
import { SiteReportStockPreviewView } from './SiteReportStock';
import type { StockPreviewResult } from './stockPreview';

vi.mock('@/src/hooks/useDsrStockIssue', () => ({ useDsrStockStatus: () => ({ data: null }) }));

async function setup(lng: 'en' | 'id') {
  const inst = i18n.createInstance();
  const en = (await import('../../public/locales/en/siteReport.json')).default;
  const id = (await import('../../public/locales/id/siteReport.json')).default;
  await inst.init({ lng, fallbackLng: 'en', ns: ['siteReport'], defaultNS: 'siteReport', resources: { en: { siteReport: en }, id: { siteReport: id } }, interpolation: { escapeValue: false } });
  return inst;
}

const blocked = (o: Partial<StockPreviewResult['blocked'][number]>) => ({
  consumableId: 'c1', position: 1, itemCode: 'ROD', itemName: 'Welding rod', quantity: '5', unit: 'pc',
  reason: 'no_work_item' as const, shortBy: null, ...o,
});

const renderView = (inst: Awaited<ReturnType<typeof setup>>, preview: StockPreviewResult) =>
  render(<MemoryRouter><I18nextProvider i18n={inst}><SiteReportStockPreviewView preview={preview} workOrderId="wo9" /></I18nextProvider></MemoryRouter>);

describe('SiteReportStockPreviewView', () => {
  it('distinguishes report validation from stock deduction and names each line prerequisite in English', async () => {
    const inst = await setup('en');
    const preview: StockPreviewResult = {
      location: 'Site one', readyCount: 0, projectNotActive: false,
      blocked: [
        blocked({ consumableId: 'c1', reason: 'no_work_item' }),
        blocked({ consumableId: 'c2', itemCode: 'FLG', itemName: 'Flange', reason: 'project_not_ongoing' }),
        blocked({ consumableId: 'c3', itemCode: 'CEM', itemName: 'Cement', reason: 'short', shortBy: '2' }),
        blocked({ consumableId: 'c4', itemCode: 'PIP', itemName: 'Pipe', reason: 'no_location' }),
      ],
    };
    renderView(inst, preview);
    const stock = screen.getByTestId('dsr-stock');
    expect(stock.textContent).toContain('Report validation and stock deduction are separate');
    expect(stock.textContent).toContain('Validating this report still succeeds');
    const warning = screen.getByTestId('dsr-stock-preview');
    expect(warning.textContent).toContain('4 material lines will not post a stock issue');
    expect(warning.textContent).toContain('no linked BOQ line (contract item)');
    expect(warning.textContent).toContain('Link this material to a contract item (BOQ line)');
    expect(warning.textContent).toContain('the project is not Ongoing or is archived');
    expect(warning.textContent).toContain('Set the project to Ongoing');
    expect(warning.textContent).toContain('short by 2 at Site one');
    expect(warning.textContent).toContain('Receive or transfer at least 2 pc to Site one');
    expect(warning.textContent).toContain('no site location on the work order');
    expect(screen.getByTestId('dsr-stock-set-location')).toHaveAttribute('href', '/work-orders/wo9#site-location');
    expect(stock.textContent).not.toMatch(/\$|Rp|USD|IDR/);
  });

  it('reads the same prerequisites in Bahasa Indonesia', async () => {
    const inst = await setup('id');
    const preview: StockPreviewResult = {
      location: 'Site one', readyCount: 0, projectNotActive: false,
      blocked: [
        blocked({ consumableId: 'c1', reason: 'no_work_item' }),
        blocked({ consumableId: 'c2', itemCode: 'FLG', itemName: 'Flange', reason: 'project_not_ongoing' }),
        blocked({ consumableId: 'c3', itemCode: 'CEM', itemName: 'Cement', reason: 'short', shortBy: '2' }),
      ],
    };
    renderView(inst, preview);
    const warning = screen.getByTestId('dsr-stock-preview');
    expect(screen.getByTestId('dsr-stock').textContent).toContain('Validasi laporan dan pengurangan stok adalah dua hal terpisah');
    expect(warning.textContent).toContain('3 baris material tidak akan dikeluarkan dari stok saat laporan ini divalidasi');
    expect(warning.textContent).toContain('belum ada baris BOQ (butir kontrak)');
    expect(warning.textContent).toContain('Tautkan material ini ke butir kontrak (baris BOQ)');
    expect(warning.textContent).toContain('proyek tidak berstatus Berjalan (Ongoing) atau sudah diarsipkan');
    expect(warning.textContent).toContain('Ubah status proyek menjadi Berjalan (Ongoing)');
    expect(warning.textContent).toContain('kurang 2 di Site one');
    expect(warning.textContent).toContain('Terima atau transfer setidaknya 2 pc ke Site one');
  });

  it('says when all material lines meet the stock rules', async () => {
    const inst = await setup('en');
    renderView(inst, { location: 'Site one', readyCount: 1, blocked: [], projectNotActive: false });
    expect(screen.getByTestId('dsr-stock-preview-ready').textContent).toContain('All material lines meet the stock rules');
    expect(screen.queryByTestId('dsr-stock-preview')).toBeNull();
  });

  it('states the project prerequisite even when a line has an earlier blocker', async () => {
    const inst = await setup('en');
    renderView(inst, {
      location: null, readyCount: 0, projectNotActive: true,
      blocked: [blocked({ reason: 'no_location' })],
    });
    expect(screen.getByTestId('dsr-stock-preview-project').textContent).toContain('the project is not Ongoing or is archived');
    expect(screen.getByTestId('dsr-stock-preview-project').textContent).toContain('Set the project to Ongoing');
  });
});
