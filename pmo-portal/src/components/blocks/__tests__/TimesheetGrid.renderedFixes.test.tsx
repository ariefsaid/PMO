import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import commonEn from '../../../../public/locales/en/common.json';
import timesheetsEn from '../../../../public/locales/en/timesheets.json';
import commonId from '../../../../public/locales/id/common.json';
import timesheetsId from '../../../../public/locales/id/timesheets.json';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { TimesheetGrid, type TimesheetDay, type TimesheetGridRow } from '../TimesheetGrid';

function mockViewport(isDesktop: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockImplementation((query: string) => ({
      matches: isDesktop,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

afterEach(() => {
  resetActiveLocale();
  vi.unstubAllGlobals();
});

const enDays: TimesheetDay[] = [
  { label: 'Mon', dateNum: '6', weekend: false, longLabel: 'Monday, 6 Jan' },
  { label: 'Tue', dateNum: '7', weekend: false, longLabel: 'Tuesday, 7 Jan' },
  { label: 'Wed', dateNum: '8', weekend: false, longLabel: 'Wednesday, 8 Jan' },
  { label: 'Thu', dateNum: '9', weekend: false, longLabel: 'Thursday, 9 Jan' },
  { label: 'Fri', dateNum: '10', weekend: false, longLabel: 'Friday, 10 Jan' },
  { label: 'Sat', dateNum: '11', weekend: true, longLabel: 'Saturday, 11 Jan' },
  { label: 'Sun', dateNum: '12', weekend: true, longLabel: 'Sunday, 12 Jan' },
];

const sampleRows: TimesheetGridRow[] = [
  {
    id: 'p1:wo1:',
    projectId: 'p1',
    project: 'MHPMD Package 2',
    code: 'PRJ-26-0001',
    workOrderNumber: 'WO-2611270001',
    workOrderTitle: 'Production Header Line Petani',
    workOrderLabel: 'WO-2611270001 · Production Header Line Petani',
    hours: [2, 0, 0, 0, 0, 0, 0],
  },
  {
    id: 'p1:wo2:civil',
    projectId: 'p1',
    project: 'MHPMD Package 2',
    code: 'PRJ-26-0001',
    workOrderNumber: 'WO-2611270005',
    workOrderTitle: 'Blanket Piling and Civil Works',
    workOrderLabel: 'WO-2611270005 · Blanket Piling and Civil Works',
    disciplineLabel: 'Civil',
    hours: [3, 0, 0, 0, 0, 0, 0],
  },
];

async function makeI18n(locale: 'en' | 'id') {
  setActiveLocale({ locale, numberLocale: locale === 'id' ? 'id-ID' : 'en-US', timezone: 'UTC' });
  const inst = i18next.createInstance();
  await inst.init({
    lng: locale,
    fallbackLng: false,
    defaultNS: 'common',
    resources: {
      en: { common: commonEn, timesheets: timesheetsEn, workOrderCost: { discipline: 'Discipline' } },
      id: { common: commonId, timesheets: timesheetsId, workOrderCost: { discipline: 'Disiplin' } },
    },
  });
  return inst;
}

describe('MP 7.10–7.12 TimesheetGrid rendered visual regressions', () => {
  it('VD-01, VD-02, VD-11, VD-15: phone day view styles selected day without primary fill, shows day summary, inline unit suffix inside right-aligned 44px input, inline discipline + row total, and token destructive error', async () => {
    mockViewport(false);
    const i18n = await makeI18n('en');
    render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>
          <TimesheetGrid
            days={enDays}
            rows={sampleRows}
            editable
            hideMobileWeekTotal
            rawHours={{ 'p1:wo1:': ['25', '', '', '', '', '', ''], 'p1:wo2:civil': ['3', '', '', '', '', '', ''] }}
            invalidCells={new Set(['p1:wo1::0'])}
          />
        </MemoryRouter>
      </I18nextProvider>,
    );

    // VD-01: selected day tile uses border-foreground bg-card, NEVER bg-primary
    const activeDay = screen.getByTestId('tsgrid-day-0');
    expect(activeDay.className).not.toContain('bg-primary');
    expect(activeDay.className).toContain('border-foreground');
    expect(activeDay.className).toContain('bg-card');

    // VD-11: selected-day summary line below strip with unit
    expect(screen.getByTestId('tsgrid-selected-day-summary')).toHaveTextContent('Monday, 6 Jan · 5 hours');

    // VD-02 & VD-07: compact 2-column card, no orphan em-dash, inline discipline + "This week N hours"
    const firstCard = screen.getByTestId('tsgrid-row-p1:wo1:');
    expect(firstCard.textContent).not.toContain('—');
    expect(within(firstCard).getByText('No discipline')).toBeInTheDocument();
    expect(within(firstCard).getByTestId('tsgrid-row-total-p1:wo1:')).toHaveTextContent('This week 2 hours');

    const secondCard = screen.getByTestId('tsgrid-row-p1:wo2:civil');
    expect(within(secondCard).getByText('Civil')).toBeInTheDocument();
    expect(within(secondCard).getByTestId('tsgrid-row-total-p1:wo2:civil')).toHaveTextContent('This week 3 hours');

    // VD-11: hour input is right-aligned, 44px high (h-11), with read-only "hours" suffix inside its relative wrapper
    const firstInput = within(firstCard).getByRole('textbox');
    expect(firstInput.className).toContain('text-right');
    expect(firstInput.className).toContain('h-11');
    const unitSuffix = firstInput.parentElement?.parentElement?.querySelector('[data-testid="tsgrid-input-unit"]')
      ?? firstCard.querySelector('[data-testid="tsgrid-input-unit"]');
    expect(unitSuffix).not.toBeNull();
    expect(unitSuffix).toHaveTextContent('hours');

    // VD-15: invalid cell alert uses semantic token class text-destructive-text with NO inline style.color
    const alert = within(firstCard).getByRole('alert');
    expect(alert.className).toContain('text-destructive-text');
    expect(alert.getAttribute('style')).toBeNull();
  });

  it('VD-04, VD-07, VD-08, VD-09, VD-13, VD-15: desktop grid has unsortable headers, explicit hour units, trailing trash column, badge/No discipline, full-cell weekend tint, overflow-only fade mask, and token alert colour', async () => {
    mockViewport(true);
    const i18n = await makeI18n('en');
    render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>
          <TimesheetGrid
            days={enDays}
            rows={sampleRows}
            editable
            rawHours={{ 'p1:wo1:': ['25', '', '', '', '', '', ''], 'p1:wo2:civil': ['3', '', '', '', '', '', ''] }}
            invalidCells={new Set(['p1:wo1::0'])}
          />
        </MemoryRouter>
      </I18nextProvider>,
    );

    // VD-09: no sort chevrons or aria-sort on any column header
    expect(screen.queryAllByTestId('sort-cue')).toHaveLength(0);
    for (const th of screen.getAllByRole('columnheader')) {
      expect(th).not.toHaveAttribute('aria-sort');
    }

    // VD-04 & VD-08: column names and explicit hour units in header and footer
    expect(screen.getByRole('columnheader', { name: 'Work order and project' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Total (hours)' })).toBeInTheDocument();
    expect(screen.getByText('Daily total (hours)')).toBeInTheDocument();

    // VD-08: delete button is in its own trailing column after Total, NOT inside the first column
    const deleteButtons = screen.getAllByRole('button', { name: /Delete MHPMD Package 2 row/i });
    expect(deleteButtons).toHaveLength(2);
    const firstRowCells = deleteButtons[0].closest('tr')!.querySelectorAll('td');
    const lastCell = firstRowCells[firstRowCells.length - 1];
    expect(lastCell.contains(deleteButtons[0])).toBe(true);
    expect(firstRowCells[0].contains(deleteButtons[0])).toBe(false);

    // VD-07: unassigned discipline shows "No discipline", never "—"; assigned shows Civil badge
    expect(screen.getByText('No discipline')).toBeInTheDocument();
    expect(screen.getByText('Civil')).toBeInTheDocument();

    // VD-13: weekend th, td, and tfoot td carry bg-secondary/60 on the cell itself, and non-overflowing scrollport has no mask-image
    const satHeader = screen.getByRole('columnheader', { name: /Sat/ });
    expect(satHeader.className).toContain('bg-secondary/60');
    const footerCells = document.querySelectorAll('tfoot td');
    // Columns: project(0), discipline(1), Mon..Fri(2..6), Sat(7), Sun(8), Total(9), Delete(10)
    expect(footerCells[7].className).toContain('bg-secondary/60');
    expect(footerCells[8].className).toContain('bg-secondary/60');
    expect(screen.getByTestId('tsgrid-scroll').className).not.toContain('mask-image');

    // VD-15: invalid desktop alert uses text-destructive-text with no inline color
    const alert = screen.getByRole('alert');
    expect(alert.className).toContain('text-destructive-text');
    expect(alert.getAttribute('style')).toBeNull();
  });

  it('localizes Indonesian units, headers, discipline fallback, and phone day view per approved target', async () => {
    mockViewport(false);
    const i18n = await makeI18n('id');
    const idDays: TimesheetDay[] = [
      { label: 'Sen', dateNum: '14', weekend: false, longLabel: 'Senin, 14 Des' },
      { label: 'Sel', dateNum: '15', weekend: false, longLabel: 'Selasa, 15 Des' },
      { label: 'Rab', dateNum: '16', weekend: false, longLabel: 'Rabu, 16 Des' },
      { label: 'Kam', dateNum: '17', weekend: false, longLabel: 'Kamis, 17 Des' },
      { label: 'Jum', dateNum: '18', weekend: false, longLabel: 'Jumat, 18 Des' },
      { label: 'Sab', dateNum: '19', weekend: true, longLabel: 'Sabtu, 19 Des' },
      { label: 'Min', dateNum: '20', weekend: true, longLabel: 'Minggu, 20 Des' },
    ];
    const { unmount } = render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>
          <TimesheetGrid days={idDays} rows={sampleRows} editable hideMobileWeekTotal />
        </MemoryRouter>
      </I18nextProvider>,
    );
    expect(screen.getByTestId('tsgrid-selected-day-summary')).toHaveTextContent('Senin, 14 Des · 5 jam');
    expect(screen.getByText('Tanpa disiplin')).toBeInTheDocument();
    expect(screen.getByTestId('tsgrid-row-total-p1:wo1:')).toHaveTextContent('Minggu ini 2 jam');
    unmount();

    mockViewport(true);
    render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>
          <TimesheetGrid days={idDays} rows={sampleRows} editable />
        </MemoryRouter>
      </I18nextProvider>,
    );
    expect(screen.getByRole('columnheader', { name: 'SPK dan proyek' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Total (jam)' })).toBeInTheDocument();
    expect(screen.getByText('Total harian (jam)')).toBeInTheDocument();
  });
});

describe('TimesheetGrid note label (#2440)', () => {
  it.each(['en', 'id'] as const)('lays the note text over its own field, never over the label (%s)', async (locale) => {
    mockViewport(true);
    const i18n = await makeI18n(locale);
    render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>
          <TimesheetGrid days={enDays} rows={[sampleRows[0]]} notes={{ [sampleRows[0].id]: 'Inverter commissioning' }} editable onNoteChange={vi.fn()} />
        </MemoryRouter>
      </I18nextProvider>,
    );
    const field = screen.getByDisplayValue('Inverter commissioning');
    const label = screen.getByText(locale === 'id' ? 'Catatan:' : 'Note:');
    const overlay = screen.getByText('Inverter commissioning', { selector: '[aria-hidden="true"]' });
    // The text is placed from the box that holds the field, so a longer label moves both.
    expect(overlay.parentElement).toHaveClass('relative');
    expect(overlay.parentElement).toContainElement(field);
    expect(overlay.parentElement).not.toContainElement(label);
    expect(overlay).toHaveClass('start-0');
  });
});
