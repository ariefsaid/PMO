import type { DailySalesColumnDef, DailySalesMoneyReadable, DailySalesPageAnswer, DailySalesRow, DailySalesRowBase, DailySalesTotalsAnswer } from './contract';

/**
 * Sample answers of `daily_sales_page` and `daily_sales_totals`, one per state of the approved pictures. Unit tests
 * render the page from them, and the database part can compare its output with them. Names are invented.
 */
export const SAMPLE_PROJECT_A = { id: 'p-a', name: 'Pabrik Timur Tahap 2' };
export const SAMPLE_PROJECT_B = { id: 'p-b', name: 'Jembatan Selatan' };

export const SAMPLE_COLUMNS: DailySalesColumnDef[] = [
  { id: 'col-weld', label: 'Weld diameter (inch)', kind: 'number', options: [], sort_order: 1 },
  { id: 'col-sub', label: 'Sub item', kind: 'text', options: [], sort_order: 2 },
];

type RowOver = Partial<DailySalesRowBase> & Pick<DailySalesRowBase, 'report_id' | 'position' | 'work_date'>;

const base = (over: RowOver): DailySalesRowBase => ({
  line_id: `${over.report_id}-l${over.position}`, status: 'validated', correction_waiting: false,
  project_id: SAMPLE_PROJECT_A.id, project_name: SAMPLE_PROJECT_A.name, work_order_id: 'wo-1', work_order_label: 'Jalur pipa blok A',
  foreman_name: 'Rudi Hartono', crew_name: null, start_time: null, end_time: null,
  contract_item_name: 'Fabrikasi pipa baja', contract_item_code: 'FAB-01', stage_label: null, description: null,
  sub_area: null, scope_of_work: null, remark: null, reported_quantity: 34, quantity: 34, unit: 'm', removed: false,
  // A key for every active column definition, null when empty.
  extra: { 'col-weld': null, 'col-sub': null }, hours: null, note: null, ...over,
});

/** Money form 3: the caller reads this project. All five keys, always; a missing value is an explicit null. */
export const readable = (over: RowOver & Partial<DailySalesMoneyReadable>): DailySalesRow => ({
  ...base(over), rate: 1_250_000, revenue: 25_500_000, no_rate: false, stage_weight_pct: null, currency: 'IDR',
  ...(over as Partial<DailySalesMoneyReadable>),
});
/** Money form 2: the caller reads revenue on some projects, not this one. `money_hidden` and no other money key. */
export const hiddenMoney = (over: RowOver): DailySalesRow => ({
  ...base({ project_id: SAMPLE_PROJECT_B.id, project_name: SAMPLE_PROJECT_B.name, work_order_id: 'wo-2', work_order_label: 'Pondasi tiang C', foreman_name: 'Dewa Putra', ...over }),
  money_hidden: true,
});
/** Money form 1: the caller reads revenue on no project. No money key. */
export const noMoney = (over: RowOver): DailySalesRow => base(over);

const figure = (lines_all: number, lines_readable: number, amount: number) => ({ lines_all, lines_readable, amounts: [{ currency: 'IDR', amount, lines: lines_readable }] });

/** An Executive: every row readable (picture ds-main). */
export const SAMPLE_PAGE_SOME: DailySalesPageAnswer = {
  money_access: 'some', project_count: 1, columns: SAMPLE_COLUMNS,
  rows: [
    readable({ report_id: 'r1', position: 1, work_date: '2026-10-31', stage_label: 'Las', stage_weight_pct: 60, extra: { 'col-weld': 6 } })  /* rate before the weight, revenue 34 x 1,250,000 x 60% */,
    readable({ report_id: 'r1', position: 2, work_date: '2026-10-31', contract_item_name: null, description: 'Bantu bongkar material', quantity: null, reported_quantity: null, unit: null, rate: null, revenue: 0, stage_weight_pct: null }),
    readable({ report_id: 'r2', position: 1, work_date: '2026-10-31', status: 'waiting_check', foreman_name: 'Anton Prasetya', contract_item_name: 'Las sambungan pipa', quantity: 18, reported_quantity: 18, unit: 'titik', rate: 650_000, revenue: 11_700_000 }),
    readable({ report_id: 'r2', position: 2, work_date: '2026-10-31', status: 'waiting_check', foreman_name: 'Anton Prasetya', contract_item_name: null, description: 'Pasang klem tambahan jalur 3', quantity: 12, reported_quantity: 12, unit: 'bh', rate: null, revenue: null }),
    readable({ report_id: 'r3', position: 1, work_date: '2026-10-30', correction_waiting: true, contract_item_name: 'Pasang pipa di rak', quantity: 42, reported_quantity: 42, rate: 480_000, revenue: 20_160_000 }),
    readable({ report_id: 'r3', position: 2, work_date: '2026-10-30', foreman_name: 'Anton Prasetya', contract_item_name: 'Uji tekan jalur 2', quantity: 1, reported_quantity: 1, unit: 'paket', rate: null, revenue: null, no_rate: true }),
    readable({ report_id: 'r4', position: 1, work_date: '2026-10-30', status: 'submitted', foreman_name: 'Joko Susilo', contract_item_name: 'Pasang penyangga pipa', quantity: 320.5, reported_quantity: 330, unit: 'kg', rate: 28_500, revenue: 9_134_250 }),
    readable({ report_id: 'r5', position: 0, work_date: '2026-10-30', status: 'returned', line_id: null, foreman_name: 'Rudi Hartono', contract_item_name: null, quantity: null, reported_quantity: null, unit: null, rate: null, revenue: null, stage_weight_pct: null, hours: 4, note: 'Hujan lebat', start_time: '07:00', end_time: '11:00' }),
  ],
  next_cursor: { work_date: '2026-10-30', report_id: 'r5', position: 0 },
  days: [
    { work_date: '2026-10-31', lines_all: 4, lines_hidden: 0, lines_readable: 4, validated: [{ currency: 'IDR', amount: 25_500_000, lines: 2 }], in_process: [{ currency: 'IDR', amount: 11_700_000, lines: 2 }] },
    { work_date: '2026-10-30', lines_all: 4, lines_hidden: 0, lines_readable: 4, validated: [{ currency: 'IDR', amount: 20_160_000, lines: 2 }], in_process: [{ currency: 'IDR', amount: 9_134_250, lines: 2 }] },
  ],
  lines_all: 214,
};

export const SAMPLE_TOTALS_SOME: DailySalesTotalsAnswer = {
  money_access: 'some', lines_all: 214, lines_readable: 214, lines_hidden: 0,
  validated: figure(186, 186, 1_284_650_000), in_process: figure(28, 28, 164_200_000),
  no_rate_lines: 3, not_checked_lines: 11,
  status_counts: { waiting_check: 11, submitted: 12, returned: 5, validated: 186 },
};

/** Two currencies (picture ds-states). */
export const SAMPLE_TOTALS_TWO_CURRENCIES: DailySalesTotalsAnswer = {
  ...SAMPLE_TOTALS_SOME, lines_all: 231, lines_readable: 231,
  validated: { lines_all: 195, lines_readable: 195, amounts: [{ currency: 'IDR', amount: 1_284_650_000, lines: 186 }, { currency: 'USD', amount: 5_300, lines: 9 }] },
  in_process: { lines_all: 36, lines_readable: 36, amounts: [{ currency: 'IDR', amount: 164_200_000, lines: 28 }, { currency: 'USD', amount: 1_150, lines: 8 }] },
};

/** A Project Manager of one of two projects (pictures ds-mixed and ds-mixed-phone). */
export const SAMPLE_PAGE_MIXED: DailySalesPageAnswer = {
  money_access: 'some', project_count: 2, columns: SAMPLE_COLUMNS,
  rows: [
    readable({ report_id: 'r1', position: 1, work_date: '2026-10-31', stage_label: 'Las' }),
    hiddenMoney({ report_id: 'r1', position: 2, work_date: '2026-10-31', contract_item_name: 'Bekisting kolom', quantity: 58, reported_quantity: 58, unit: 'm²' }),
    hiddenMoney({ report_id: 'r2', position: 1, work_date: '2026-10-31', status: 'waiting_check', contract_item_name: 'Cor beton K-300', quantity: 24, reported_quantity: 24, unit: 'm³' }),
  ],
  next_cursor: null,
  days: [
    { work_date: '2026-10-31', lines_all: 3, lines_hidden: 2, lines_readable: 1, validated: [{ currency: 'IDR', amount: 25_500_000, lines: 1 }], in_process: [] },
  ],
  lines_all: 3,
};

export const SAMPLE_TOTALS_MIXED: DailySalesTotalsAnswer = {
  money_access: 'some', lines_all: 186 + 28, lines_readable: 152, lines_hidden: 62,
  validated: figure(186, 137, 612_350_000), in_process: figure(28, 15, 87_400_000),
  no_rate_lines: 3, not_checked_lines: 11,
  status_counts: { waiting_check: 11, submitted: 12, returned: 5, validated: 186 },
};

/** A filter that holds only hidden projects (picture ds-mixed, "Filter hanya berisi proyek yang tidak Anda kelola"). */
export const SAMPLE_TOTALS_ONLY_HIDDEN: DailySalesTotalsAnswer = {
  money_access: 'some', lines_all: 62, lines_readable: 0, lines_hidden: 62,
  validated: { lines_all: 49, lines_readable: 0 }, in_process: { lines_all: 13, lines_readable: 0 },
  not_checked_lines: 4, status_counts: { waiting_check: 4, submitted: 5, returned: 4, validated: 49 },
};

export const SAMPLE_PAGE_ONLY_HIDDEN: DailySalesPageAnswer = {
  money_access: 'some', project_count: 1, columns: SAMPLE_COLUMNS,
  rows: [hiddenMoney({ report_id: 'r1', position: 1, work_date: '2026-10-31', contract_item_name: 'Bekisting kolom', quantity: 58, reported_quantity: 58, unit: 'm²' })],
  next_cursor: null,
  days: [{ work_date: '2026-10-31', lines_all: 1, lines_hidden: 1, lines_readable: 0 }],
  lines_all: 62,
};

/** An Engineer: quantities only (picture ds-no-money). No money key anywhere. */
export const SAMPLE_PAGE_NONE: DailySalesPageAnswer = {
  money_access: 'none', project_count: 1, columns: SAMPLE_COLUMNS,
  rows: [
    noMoney({ report_id: 'r1', position: 1, work_date: '2026-10-31', quantity: 34, reported_quantity: 36 }),
    noMoney({ report_id: 'r2', position: 1, work_date: '2026-10-31', status: 'waiting_check', foreman_name: 'Anton Prasetya', contract_item_name: 'Las sambungan pipa', quantity: 18, reported_quantity: 18, unit: 'titik' }),
  ],
  next_cursor: null,
  days: [{ work_date: '2026-10-31', lines_all: 2 }],
  lines_all: 214,
};

export const SAMPLE_TOTALS_NONE: DailySalesTotalsAnswer = {
  money_access: 'none', lines_all: 214,
  validated: { lines_all: 186 }, in_process: { lines_all: 28 },
  not_checked_lines: 11, status_counts: { waiting_check: 11, submitted: 12, returned: 5, validated: 186 },
};

export const SAMPLE_PAGE_EMPTY: DailySalesPageAnswer = { money_access: 'some', project_count: 0, columns: SAMPLE_COLUMNS, rows: [], next_cursor: null, days: [], lines_all: 0 };
export const SAMPLE_TOTALS_EMPTY: DailySalesTotalsAnswer = {
  money_access: 'some', lines_all: 0, lines_readable: 0, lines_hidden: 0,
  validated: { lines_all: 0, lines_readable: 0 }, in_process: { lines_all: 0, lines_readable: 0 },
  no_rate_lines: 0, not_checked_lines: 0, status_counts: { waiting_check: 0, submitted: 0, returned: 0, validated: 0 },
};
