import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { budget } = vi.hoisted(() => ({
  budget: {
    findImportTargetDraft: vi.fn(),
    findImportedLine: vi.fn(),
    createVersion: vi.fn(),
    createLineItem: vi.fn(),
    importLine: vi.fn(),
  },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { budget } }));

import { makeBudgetImportDescriptor, computeBudgetLineImportKey, BUDGET_CATEGORIES } from '../budgetDescriptor';
import { setOrgTerms } from '@/src/lib/i18n/orgTerms';
import { IMPORT_SKIPPED } from '../types';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';

const EN_LOCALE = { locale: 'en', numberLocale: 'en-US', timezone: 'UTC' };
const ID_LOCALE = { locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' };

const projects = [
  { id: 'prj-1', name: 'Apollo' },
  { id: 'prj-2', name: 'Borealis' },
];

/** A raw mapped-cell record as `useImportWizard` hands one to `toInput`. */
function cells(over: Partial<Record<string, string>> = {}) {
  return {
    projectId: 'Apollo',
    category: 'Labor',
    budgetedAmount: '1000',
    description: 'Site crew',
    fiscalYear: '2026',
    importKey: '',
    ...over,
  } as Record<string, string>;
}

describe('makeBudgetImportDescriptor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    budget.findImportTargetDraft.mockResolvedValue(null);
    budget.findImportedLine.mockResolvedValue(null);
    budget.createVersion.mockResolvedValue({ id: 'ver-new' });
    budget.importLine.mockReset().mockResolvedValue({ outcome: 'created', line_id: 'line-new' });
    setActiveLocale(EN_LOCALE);
  });
  afterEach(() => {
    vi.useRealTimers();
    resetActiveLocale();
  });

  const make = () => makeBudgetImportDescriptor(projects, 'batch-1');

  it('AC-TVC-001: the app budget import accepts Travel & accommodation and Vehicle', () => {
    const validate = make().fields.find((field) => field.key === 'category')!.validate;
    expect(BUDGET_CATEGORIES.slice(8)).toEqual(['Travel & accommodation', 'Vehicle']);
    expect(validate('Travel & accommodation')).toBeNull();
    expect(validate(' Vehicle ')).toBeNull();
    expect(validate('Travel')).not.toBeNull();
  });

  it('AC-CAT-003: accepts and imports the eighth category without changing the seven existing values', async () => {
    // 0366 (#1326) appends two more; this test still owns #804's claim: the first eight, in order.
    expect(BUDGET_CATEGORIES.slice(0, 8)).toEqual([
      'Labor', 'Materials', 'Subcontractors', 'Equipment', 'Permits & Fees', 'Overheads', 'Contingency', 'Special expenses',
    ]);
    const d = make();
    expect(d.fields.find((field) => field.key === 'category')!.validate(' Special expenses ')).toBeNull();
    await d.create(d.toInput(cells({ category: ' Special expenses ', budgetedAmount: '25000.30' })));
    expect(budget.importLine).toHaveBeenCalledWith(expect.objectContaining({ versionId: 'ver-new', item: expect.objectContaining({ category: 'Special expenses', budgeted_amount: 25000.30 }), batchId: 'batch-1', importedAt: expect.any(String), v2Key: expect.any(String) }));
  });


  // ── the two exclusions that are the point of the ticket ──────────────────────────────────────

  it('AC-BIMP-003: exposes no status field, and never sends one', async () => {
    const d = make();
    expect(d.fields.map((f) => f.key)).not.toContain('status');
    await d.create(d.toInput(cells()));
    expect(budget.createVersion).toHaveBeenCalledTimes(1);
    // The version payload is (projectId, name, provenance) — status is not among the arguments at
    // all, so a Draft is achieved by omission and activation stays behind activate_budget_version.
    const [, name, provenance] = budget.createVersion.mock.calls[0];
    expect(name).toBe('Imported');
    expect(provenance).toEqual({ importBatchId: 'batch-1', importedAt: expect.any(String) });
    expect(provenance).not.toHaveProperty('status');
    // #1472 FR-014: an import is a historic ANNUAL record — it names per_year explicitly, so a
    // UI default change can never silently reinterpret an imported version's mode.
    expect(budget.createVersion.mock.calls[0][3]).toBe('per_year');
    expect(JSON.stringify(budget.importLine.mock.calls[0])).not.toMatch(/status/i);
  });

  it('AC-BIMP-004: exposes no actual_amount field, and never sends one', async () => {
    // Freeze the clock at ms = 999 to guard against substring false positives (#1285)
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-21T12:00:00.999Z'));
    try {
      const d = make();
      expect(d.fields.map((f) => f.key)).not.toContain('actual_amount');
      expect(d.fields.map((f) => f.key)).not.toContain('actualAmount');
      // A sheet that HAS the column still cannot reach actual_amount: unmapped cells are ignored.
      await d.create(d.toInput({ ...cells(), actual_amount: '999' }));
      const [callArg] = budget.importLine.mock.calls[0];
      const { item } = callArg;
      expect(item).not.toHaveProperty('actual_amount');
      expect(item).not.toHaveProperty('actualAmount');
      expect(callArg).not.toHaveProperty('actual_amount');
      expect(callArg).not.toHaveProperty('actualAmount');
      expect(item.budgeted_amount).toBe(1000);
      expect(JSON.stringify(item)).not.toMatch(/999/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('never sends currency — 0187 stamp_currency owns it (FR-BIMP-006)', async () => {
    const d = make();
    expect(d.fields.map((f) => f.key)).not.toContain('currency');
    await d.create(d.toInput(cells()));
    expect(JSON.stringify(budget.createVersion.mock.calls[0])).not.toMatch(/currency/i);
  });

  // ── match-or-create ──────────────────────────────────────────────────────────────────────────

  it('AC-BIMP-001: two rows for one project create ONE version and TWO line items', async () => {
    const d = make();
    await d.create(d.toInput(cells({ description: 'Crew A' })));
    await d.create(d.toInput(cells({ description: 'Crew B' })));
    expect(budget.createVersion).toHaveBeenCalledTimes(1);
    expect(budget.importLine).toHaveBeenCalledTimes(2);
    expect(budget.importLine.mock.calls.every((c) => c[0].versionId === 'ver-new')).toBe(true);
  });

  it('AC-BIMP-002: an existing Draft is attached to — no second version', async () => {
    budget.findImportTargetDraft.mockResolvedValue({ id: 'ver-existing' });
    const d = make();
    await d.create(d.toInput(cells()));
    expect(budget.createVersion).not.toHaveBeenCalled();
    expect(budget.importLine.mock.calls[0][0].versionId).toBe('ver-existing');
  });

  it('AC-BIMP-007: no Draft (the only version is Active) → a NEW Draft, and the lines land IN it', async () => {
    // findImportTargetDraft filters on status='Draft', so an Active-only project answers null.
    budget.findImportTargetDraft.mockResolvedValue(null);
    // The lines were imported before, into the version that is now Active — the skip probe is
    // scoped to the NEW version, so it does not find them and they are written again.
    budget.findImportedLine.mockResolvedValue(null);
    const d = make();
    await d.create(d.toInput(cells()));
    expect(budget.createVersion).toHaveBeenCalledTimes(1);
    expect(budget.importLine).toHaveBeenCalledTimes(1);
    expect(budget.importLine.mock.calls[0][0].versionId).toBe('ver-new');
  });

  it('AC-BIMP-010: with several Drafts the repository probe picks the target — one call per project', async () => {
    budget.findImportTargetDraft.mockResolvedValue({ id: 'ver-highest' });
    const d = make();
    await d.create(d.toInput(cells()));
    await d.create(d.toInput(cells({ description: 'second' })));
    await d.create(d.toInput(cells({ projectId: 'Borealis' })));
    // Memoized per project: two probes for two projects, not three for three rows.
    expect(budget.findImportTargetDraft).toHaveBeenCalledTimes(2);
    expect(budget.findImportTargetDraft.mock.calls.map((c) => c[0])).toEqual(['prj-1', 'prj-2']);
  });

  // ── idempotency ──────────────────────────────────────────────────────────────────────────────

  it('AC-BIMP-005: a row already imported resolves to IMPORT_SKIPPED and writes nothing', async () => {
    budget.findImportTargetDraft.mockResolvedValue({ id: 'ver-existing' });
    budget.importLine.mockResolvedValue({ outcome: 'skipped', line_id: 'line-old' });
    const d = make();
    const outcome = await d.create(d.toInput(cells()));
    expect(outcome).toBe(IMPORT_SKIPPED);
    expect(budget.importLine).toHaveBeenCalledTimes(1);
  });

  it('AC-BIMP-005: the key survives a NEW batch id — the re-run is a no-op in a later session', () => {
    const first = makeBudgetImportDescriptor(projects, 'batch-1').toInput(cells());
    const second = makeBudgetImportDescriptor(projects, 'batch-2').toInput(cells());
    expect(second.importKey).toBe(first.importKey);
  });

  it('an unexpected 23505 propagates as a failure', async () => {
    budget.importLine.mockRejectedValue({ code: '23505', message: 'duplicate key' });
    const d = make();
    await expect(d.create(d.toInput(cells()))).rejects.toMatchObject({ code: '23505' });
  });

  it('a non-duplicate error still propagates — a skip must not swallow an RLS rejection', async () => {
    budget.importLine.mockRejectedValue({ code: '42501', message: 'not authorized' });
    const d = make();
    await expect(d.create(d.toInput(cells()))).rejects.toMatchObject({ code: '42501' });
  });

  // ── keys + validation ────────────────────────────────────────────────────────────────────────

  it('FR-BIMP-011: a Reference cell IS the key; otherwise a content fingerprint', () => {
    const base = {
      project: 'Apollo', category: 'Labor', description: 'Crew',
      fiscalYear: '2026', amount: '1000', reference: '',
    };
    expect(computeBudgetLineImportKey({ ...base, reference: ' BL-7 ' })).toBe('BL-7');
    expect(computeBudgetLineImportKey(base)).toBe('fp:Apollo|Labor|Crew|2026|1000');
    // A different amount is a different line.
    expect(computeBudgetLineImportKey({ ...base, amount: '2000' })).not.toBe(
      computeBudgetLineImportKey(base),
    );
  });

  it('validates the project ref, the category enum and the amount', () => {
    const d = make();
    const field = (k: string) => d.fields.find((f) => f.key === k)!;
    expect(field('projectId').validate('Apollo')).toBeNull();
    expect(field('projectId').validate('Ghost')).toMatch(/not found/i);
    expect(field('projectId').validate('')).toMatch(/required/i);
    expect(field('category').validate('Labor')).toBeNull();
    expect(field('category').validate('Snacks')).toMatch(/Labor/);
    expect(field('budgetedAmount').validate('0')).toBeNull();
    expect(field('budgetedAmount').validate('-1')).toMatch(/non-negative/i);
    expect(field('budgetedAmount').validate('')).toMatch(/non-negative/i);
  });

  it('AC-PLC-009: budget sheet values use a neutral comma-grouped dot-decimal format and reject excess scale', () => {
    const d = make();
    const field = d.fields.find((f) => f.key === 'budgetedAmount')!;
    for (const locale of [EN_LOCALE, ID_LOCALE]) {
      setActiveLocale(locale);
      expect(field.validate('1,234.56')).toBeNull();
      expect(d.toInput(cells({ budgetedAmount: '1,234.56' })).budgetedAmount).toBe(1234.56);
      expect(field.validate('1.234')).toMatch(/2 decimal|two decimal/i);
    }
  });

  it('DD-I18N-10: a formula cell\'s float noise imports as its cent value; genuine extra precision writes nothing', async () => {
    const d = make();
    const field = d.fields.find((f) => f.key === 'budgetedAmount')!;
    for (const locale of [EN_LOCALE, ID_LOCALE]) {
      setActiveLocale(locale);
      expect(field.validate('1234.5600000000002')).toBeNull();
      expect(d.toInput(cells({ budgetedAmount: '1234.5600000000002' })).budgetedAmount).toBe(1234.56);
      expect(field.validate('1234.567')).toMatch(/2 decimal|two decimal/i);
      expect(() => d.toInput(cells({ budgetedAmount: '1234.567' }))).toThrow();
    }
    await d.create(d.toInput(cells({ budgetedAmount: '1234.5600000000002' })));
    expect(budget.importLine).toHaveBeenCalledTimes(1);
    expect(budget.importLine.mock.calls[0][0].item).toMatchObject({ budgeted_amount: 1234.56 });
  });

  it('an omitted fiscal year stays NULL — PMO never invents another system’s calendar name', async () => {
    const d = make();
    await d.create(d.toInput(cells({ fiscalYear: '  ' })));
    const { item } = budget.importLine.mock.calls[0][0];
    expect(item.fiscal_year).toBeNull();
  });
});

it('renames the app prefix in a conflict without changing the imported project name', async () => {
  setOrgTerms({ en: { project: { singular: 'job', plural: 'jobs' } } });
  try {
    const d = makeBudgetImportDescriptor([{ id: 'prj-1', name: 'Project Phoenix' }], 'batch-1');
    budget.findImportTargetDraft.mockResolvedValue({ id: 'ver-existing' });
    budget.importLine.mockResolvedValue({ outcome: 'conflict', line_id: 'line-old' });
    await expect(d.create(d.toInput(cells({ projectId: 'Project Phoenix', importKey: 'fp:old' })))).rejects.toThrow('Import identity for job Project Phoenix is ambiguous');
  } finally { setOrgTerms({}); }
});

it('uses the transactional import result and reports an ambiguous row', async () => {
  const d = makeBudgetImportDescriptor(projects, 'batch-1');
  budget.findImportTargetDraft.mockResolvedValue({ id: 'ver-existing' });
  budget.importLine.mockResolvedValue({ outcome: 'conflict', line_id: 'line-old' });
  await expect(d.create(d.toInput(cells({ importKey: 'fp:old' })))).rejects.toThrow(/Apollo.*line-old/);
  expect(budget.importLine).toHaveBeenCalled();
});

it('rejects amounts outside the database numeric range at validation', () => {
  const field = makeBudgetImportDescriptor(projects, 'batch').fields.find((f) => f.key === 'budgetedAmount')!;
  expect(field.validate('1,000,000,000,000')).not.toBeNull();
});

it('sends normalized identities and original legacy bytes to the authority', async () => {
  const d = makeBudgetImportDescriptor(projects, 'batch-1');
  budget.findImportTargetDraft.mockResolvedValue({ id: 'ver-existing' });
  budget.importLine.mockResolvedValue({ outcome: 'created', line_id: 'one' });
  await d.create(d.toInput(cells({ budgetedAmount: '1,000.00', description: ' A|"B ' })));
  await d.create(d.toInput(cells({ budgetedAmount: '1000', description: ' A|"B ' })));
  const [first, second] = budget.importLine.mock.calls.map(([arg]) => arg);
  expect(first.v2Key).toBe(second.v2Key);
  expect(first.legacyKey).toBe('fp:Apollo|Labor|A|"B|2026|1,000.00');
  expect(first.legacyKey).not.toBe(second.legacyKey);
  expect(first.item).toEqual({ category: 'Labor', description: 'A|"B', budgeted_amount: 1000, fiscal_year: '2026' });
  expect(budget.findImportedLine).not.toHaveBeenCalled();
  expect(budget.createLineItem).not.toHaveBeenCalled();
});

it('preserves distinct references and reports the authority skip after a content edit', async () => {
  const d = makeBudgetImportDescriptor(projects, 'batch-1');
  budget.findImportTargetDraft.mockResolvedValue({ id: 'ver-existing' });
  budget.importLine.mockResolvedValueOnce({ outcome: 'created', line_id: 'one' })
    .mockResolvedValueOnce({ outcome: 'skipped', line_id: 'one' })
    .mockResolvedValueOnce({ outcome: 'created', line_id: 'two' });
  await d.create(d.toInput(cells({ importKey: 'R', description: 'before' })));
  expect(await d.create(d.toInput(cells({ importKey: 'R', description: 'after' })))).toBe(IMPORT_SKIPPED);
  await d.create(d.toInput(cells({ importKey: 'R2', description: 'after' })));
  const args = budget.importLine.mock.calls.map(([arg]) => arg);
  expect(args[0].v2Key).toBe(args[1].v2Key);
  expect(args[2].v2Key).not.toBe(args[1].v2Key);
});

it('keeps a new-looking historical reference as an opaque legacy candidate and reports conflict', async () => {
  const d = makeBudgetImportDescriptor(projects, 'batch-1');
  budget.findImportTargetDraft.mockResolvedValue({ id: 'ver-existing' });
  budget.importLine.mockResolvedValue({ outcome: 'conflict', line_id: 'old-line' });
  const input = d.toInput(cells({ importKey: 'bimp2:["r","old"]' }));
  await expect(d.create(input)).rejects.toThrow(/Apollo.*old-line/);
  expect(budget.importLine).toHaveBeenCalledWith(expect.objectContaining({
    legacyKey: 'bimp2:["r","old"]',
    v2Key: 'bimp2:["r","bimp2:[\\"r\\",\\"old\\"]"]',
    hasReference: true,
  }));
});

describe('the budget import refuses a fiscal year the budget screen cannot show (REQ-16)', () => {
  const year = () => makeBudgetImportDescriptor(projects, 'batch-1').fields.find((f) => f.key === 'fiscalYear')!;
  it.each(['FY2026', '26', '2026/2027', '2026-2028', '2027-2026', '20260', 'next year'])('refuses "%s"', (raw) => {
    expect(year().validate(raw)).toMatch(/fiscal year/i);
  });
  it.each(['', ' ', '2026', '2026-2027', ' 2027 '])('accepts "%s"', (raw) => {
    expect(year().validate(raw)).toBeNull();
  });
});
