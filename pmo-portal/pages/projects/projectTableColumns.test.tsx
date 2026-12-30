import { describe, expect, it, vi } from 'vitest';
import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { TFunction } from 'i18next';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import { figureAgreementFixture } from '@/src/test/fixtures/figureAgreement';
import { DataTable, type CardLines } from '@/src/components/templates/table';
import { formatCurrency } from '@/src/lib/format';
import en from '@/public/locales/en/projects.json';
import id from '@/public/locales/id/projects.json';
import { projectTableColumns } from './projectTableColumns';

/** #design-1115 round 3: the Project cell's clauses and the Contract column's shared tax basis. */
const t = ((_key: string, fallback: string, values?: Record<string, unknown>) =>
  fallback.replace(/\{\{(\w+)\}\}/gu, (_m, name: string) => String(values?.[name] ?? ''))) as unknown as TFunction;
const project = {
  ...figureAgreementFixture.projects.primary,
  pmo_project_number: 'PRJ-26-0002',
  client: { id: 'company-figure-client', name: 'Cascade Foods Processing' },
  end_client: { id: 'company-end', name: 'Harbour Authority' },
} as unknown as ProjectWithRefs;
const columnsFor = (rows: ProjectWithRefs[], onOpen = vi.fn(), onPrefetch = vi.fn()) => projectTableColumns({
  filtered: rows, deliverySummary: {}, deliveryPending: false, deliveryError: false,
  projectMoney: {}, moneyPending: false, moneyError: false, canViewMoney: true,
  viewerId: null, isAtRiskActual: () => false, onOpen, onPrefetch, t,
});

/** Reads the shipped projects locale file, so a legend is proved in the words people see. */
const localeT = (messages: object) => ((key: string, fallback: string, values?: Record<string, unknown>) => {
  const found = key.startsWith('projects:')
    ? key.slice('projects:'.length).split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], messages)
    : undefined;
  return (typeof found === 'string' ? found : fallback).replace(/\{\{(\w+)\}\}/gu, (_m, name: string) => String(values?.[name] ?? ''));
}) as unknown as TFunction;

describe('Projects list columns', () => {
  describe('#3710 the same columns from the first paint', () => {
    const headers = (pending: boolean, canViewMoney: boolean) => {
      const { tableColumns } = projectTableColumns({
        filtered: [project], canViewMoney, viewerId: null, isAtRiskActual: () => false, onOpen: vi.fn(), t,
        deliverySummary: pending ? undefined : {}, deliveryPending: pending, deliveryError: false,
        // The money read never runs for a role that may not see money: it settles with no data.
        projectMoney: pending || !canViewMoney ? undefined : {}, moneyPending: pending, moneyError: false,
      });
      const view = render(<MemoryRouter><DataTable rows={[project]} columns={tableColumns} rowKey={(p) => p.id} /></MemoryRouter>);
      const names = screen.getAllByRole('columnheader').map((header) => header.textContent);
      view.unmount();
      return { names, sizes: Object.fromEntries(tableColumns.map((column) => [column.key, column.size])) };
    };

    it('keeps Progress and Budget used, at the same widths, when the figures arrive empty', () => {
      const loading = headers(true, true);
      const settled = headers(false, true);
      for (const { names } of [loading, settled]) expect(names).toEqual(expect.arrayContaining(['Progress', 'Budget used']));
      expect(settled.sizes).toEqual(loading.sizes);
    });

    it('never shows Budget used to a role that may not see money, and keeps Progress', () => {
      for (const { names } of [headers(true, false), headers(false, false)]) {
        expect(names).toContain('Progress');
        expect(names).not.toContain('Budget used');
      }
    });
  });

  describe('#2410 the legend in plain words', () => {
    const internal = { ...project, id: 'project-internal', status: 'Internal Project' } as ProjectWithRefs;
    const spent = { ledgerBasis: 'pmo', hasActiveBudget: true, activeBudgetAmount: '100', activeBudgetCurrency: project.currency,
      actuals: { currency: project.currency, total: '10', complete: true, excludesRestrictedRows: false, categories: [] },
      budgetPosition: { currency: project.currency, budgetCurrency: project.currency, spent: '10', activeBudgetAmount: '100' } };
    const note = (messages: object, rows: ProjectWithRefs[], money: object, delivery: object) => projectTableColumns({
      filtered: rows, deliverySummary: delivery as never, deliveryPending: false, deliveryError: false,
      projectMoney: money as never, moneyPending: false, moneyError: false, canViewMoney: true,
      viewerId: null, isAtRiskActual: () => false, onOpen: vi.fn(), t: localeT(messages),
    }).absenceNote;
    const other = { ...project, id: 'project-other' } as ProjectWithRefs;
    const done = { deliveryPct: 50, committedSpend: 0, budget: 100 };

    it.each([
      ['English', en, '— means no spending linked, no phases or no budget', '— means no phases', '— means internal project, no phases or no budget'],
      ['Indonesian', id, '— berarti belum ada pengeluaran, belum ada fase atau belum ada anggaran', '— berarti belum ada fase', '— berarti proyek internal, belum ada fase atau belum ada anggaran'],
    ])('names the reasons as a sentence in %s', (_language, messages, three, one, everyRowBlank) => {
      expect(note(messages, [project, other], { [other.id]: spent }, { [other.id]: done })).toBe(three);
      expect(note(messages, [project, other], { [project.id]: spent, [other.id]: spent }, { [other.id]: done })).toBe(one);
      // Progress and Budget used stay on screen when every row is blank, so the legend explains their dash too.
      expect(note(messages, [project, internal], {}, {})).toBe(everyRowBlank);
    });
  });

  const drawLines = (lines: CardLines) => render(<MemoryRouter>{lines.name}{lines.status}{lines.customer?.content}<p>{lines.value?.content}</p><p>{lines.progress?.content}</p></MemoryRouter>);

  it('#2061 the phone row names the project, its status, client, contract and progress, and leaves the rest to the record', () => {
    const { cardLines } = projectTableColumns({
      filtered: [project], deliverySummary: { [project.id]: { deliveryPct: 47.4, committedSpend: 0, budget: 100 } }, deliveryPending: false, deliveryError: false,
      projectMoney: {}, moneyPending: false, moneyError: false, canViewMoney: true, isOverBudget: () => true, lateDays: () => 12,
      isAtRiskActual: () => false, onOpen: vi.fn(), t,
    });
    drawLines(cardLines(project));
    expect(screen.getByRole('link', { name: project.name })).toBeInTheDocument();
    expect(screen.getByText('Over budget')).toBeInTheDocument();
    expect(screen.getByText('Cascade Foods Processing')).toBeInTheDocument();
    expect(screen.getByText(formatCurrency(project.contract_value, project.currency))).toBeInTheDocument();
    expect(screen.getByText('47% done')).toBeInTheDocument();
    expect(screen.queryByText(/past end date|PRJ-26-0002|Harbour Authority/u)).not.toBeInTheDocument();
  });

  it('#2061 the phone row of a role without the money view carries no value at all', () => {
    const { cardLines } = projectTableColumns({
      filtered: [project], deliverySummary: {}, deliveryPending: false, deliveryError: false,
      projectMoney: {}, moneyPending: false, moneyError: false, canViewMoney: false, isAtRiskActual: () => false, onOpen: vi.fn(), t,
    });
    expect(cardLines(project).value).toBeUndefined();
  });

  it('keeps pending health and progress visible in the phone row', () => {
    const { cardLines } = projectTableColumns({
      filtered: [project], healthPending: true, deliverySummary: {}, deliveryPending: true, deliveryError: false,
      projectMoney: {}, moneyPending: true, moneyError: false, canViewMoney: true,
      isAtRiskActual: () => false, onOpen: vi.fn(), t,
    });
    drawLines(cardLines(project));
    expect(screen.getAllByLabelText(/loading/i)).toHaveLength(2);
  });
  it('keeps columns and the spending explanation when only an off-page project has data', () => {
    const other = { ...project, id: 'project-other', currency: 'IDR' } as ProjectWithRefs;
    const common = { filtered: [project, other], deliveryPending: false, deliveryError: false,
      moneyPending: false, moneyError: false, canViewMoney: true, viewerId: null,
      isAtRiskActual: () => false, onOpen: vi.fn(), t };
    const allMoney = { [other.id]: { ledgerBasis: 'pmo', hasActiveBudget: true,
      activeBudgetAmount: '100', activeBudgetCurrency: 'IDR', actuals: { currency: 'IDR', total: '10', complete: true, excludesRestrictedRows: false, categories: [] } } } as never;
    const allDelivery = { [other.id]: { deliveryPct: 50, committedSpend: 0, budget: 100 } };
    const previous = projectTableColumns({ ...common, projectMoney: allMoney, deliverySummary: allDelivery });
    const paged = projectTableColumns({ ...common, projectMoney: {}, deliverySummary: {}, availability: {
      [other.id]: { hasBudget: true, hasBudgetUsed: false, hasDelivery: true, hasActual: true, restricted: false },
    } });
    expect(paged.visibleColumns.map((column) => column.key)).toEqual(previous.visibleColumns.map((column) => column.key));
    expect(paged.actualHiddenReason).toBe(previous.actualHiddenReason);
    expect(paged.absenceNote).toBe(previous.absenceNote);
  });
  it('puts the client on one line and the codes on the next, each line clamped, with the separator before the second code', () => {
    const projectColumn = columnsFor([project]).tableColumns.find((column) => column.key === 'project')!;
    render(<MemoryRouter>{projectColumn.secondaryCell!(project)}</MemoryRouter>);
    const number = screen.getByTitle('PRJ-26-0002');
    const code = screen.getByTitle('S01-001');
    expect(number.parentElement).toBe(code.parentElement);
    expect(number.parentElement).toHaveClass('line-clamp-1');
    expect(number.parentElement?.textContent).toMatch(/^PMO Project Number: PRJ-26-0002 ·\u00a0S01-001$/u);
    const clientLine = screen.getByText(/Harbour Authority/u).closest('.line-clamp-1')!;
    expect(clientLine).not.toBe(number.parentElement);
  });

  it('AC-CELL-FIT-001 renders the PMO number and a long code as separate pieces, so a code is never cut in the middle', () => {
    const entry = { ...project, pmo_project_number: 'PRJ-26-0033-EXTENDED-REFERENCE', code: 'CLIENTREFERENCE20261217VERYLONGCODE' } as ProjectWithRefs;
    const projectColumn = columnsFor([entry]).tableColumns.find((column) => column.key === 'project')!;
    render(<MemoryRouter>{projectColumn.secondaryCell!(entry)}</MemoryRouter>);
    const number = screen.getByTitle(entry.pmo_project_number!);
    const code = screen.getByTitle(entry.code!);
    expect(number).not.toBe(code);
    expect(number.contains(code) || code.contains(number)).toBe(false);
    for (const piece of [number, code]) {
      expect(piece.parentElement).toHaveClass('line-clamp-1');
    }
    expect(screen.getByText('PMO Project Number:')).toHaveClass('sr-only');
    expect(number).toHaveTextContent(entry.pmo_project_number!);
    expect(code).toHaveTextContent(entry.code!);
  });

  it('fits the 1440 track when the Project manager column shows, so the list never scrolls sideways', () => {
    const other = { ...project, id: 'project-other', project_manager_id: 'user-other', pm: { id: 'user-other', full_name: 'Other Manager' } } as unknown as ProjectWithRefs;
    const { tableColumns } = columnsFor([project, other]);
    expect(tableColumns.some((column) => column.key === 'pm')).toBe(true);
    // The 1440 data track: 1440 − 224 sidebar − 2 × 24 gutters − 2 border − 40 row menu = 1126 px.
    expect(tableColumns.reduce((sum, column) => sum + Math.max(column.size ?? 0, column.key === 'project' ? 200 : 0), 0)).toBeLessThanOrEqual(1068);
  });

  it('says the shared tax basis once in a note, keeps the Contract heading short, and names the basis in the export', () => {
    // With the basis in the heading, the Indonesian heading took 235 px and pushed the last column off a 1440 screen.
    const { tableColumns, exportColumns, contractBasisNote } = columnsFor([project]);
    expect(tableColumns.find((column) => column.key === 'contract')!.header).toBe('Contract');
    expect(contractBasisNote).toBe('Contract excl. PPN');
    expect(exportColumns.find((column) => column.key === 'contract')?.header).toBe('Contract (excl. PPN)');
  });

  it('gives no shared basis note when contracts differ or when the reader sees no money', () => {
    const inclusive = { ...project, id: 'project-inclusive', tax_treatment: 'inclusive' } as ProjectWithRefs;
    const mixed = columnsFor([project, inclusive]);
    expect(mixed.contractBasisNote).toBeNull();
    // A phone card names its own basis only when no note above the list does.
    const card = drawLines(mixed.cardLines(project));
    expect(card.getByText(/excl\. (PPN|tax)/i)).toBeInTheDocument();
    card.unmount();
    drawLines(columnsFor([project]).cardLines(project));
    expect(screen.queryByText(/excl\. (PPN|tax)/i)).not.toBeInTheDocument();
    expect(projectTableColumns({
      filtered: [project], deliverySummary: {}, deliveryPending: false, deliveryError: false,
      projectMoney: {}, moneyPending: false, moneyError: false, canViewMoney: false,
      viewerId: null, isAtRiskActual: () => false, onOpen: vi.fn(), t,
    }).contractBasisNote).toBeNull();
  });

  it('AC-2077 project name is a real record link while plain click preserves the existing list-return action', () => {
    const onOpen = vi.fn();
    const onPrefetch = vi.fn();
    const projectColumn = columnsFor([project], onOpen, onPrefetch).tableColumns.find((column) => column.key === 'project')!;
    const { container } = render(
      <MemoryRouter initialEntries={['/projects']}>
        <div>{projectColumn.cell(project)}</div>
        <div>{projectColumn.secondaryCell!(project)}</div>
      </MemoryRouter>,
    );

    const nameLink = container.querySelector<HTMLAnchorElement>(`a[href="/projects/${project.id}"]`)!;
    expect(nameLink).toBeInTheDocument();
    expect(nameLink).toHaveAttribute('data-list-return-focus', `projects:${project.id}`);
    expect(nameLink.querySelector('a')).toBeNull();
    expect(container.querySelector(`a[href="/companies/${project.client_id}"]`)).not.toBeNull();
    expect(nameLink.contains(container.querySelector(`a[href="/companies/${project.client_id}"]`))).toBe(false);

    fireEvent.pointerEnter(nameLink);
    fireEvent.focus(nameLink);
    expect(onPrefetch).toHaveBeenNthCalledWith(1, project.id);
    expect(onPrefetch).toHaveBeenNthCalledWith(2, project.id);

    const click = createEvent.click(nameLink, { button: 0 });
    fireEvent(nameLink, click);
    expect(click.defaultPrevented).toBe(true);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith(project);

    const modified = createEvent.click(nameLink, { button: 0, metaKey: true });
    fireEvent(nameLink, modified);
    expect(modified.defaultPrevented).toBe(false);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
