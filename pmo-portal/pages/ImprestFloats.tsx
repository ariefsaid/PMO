import React, { useCallback, useMemo, useState } from 'react';
import { personOption } from '@/src/lib/personLabel';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { parsePageParam, useClampPage } from '@/src/hooks/usePageParam';
import { useDebouncedUrlFilters } from '@/src/hooks/useDebouncedUrlFilters';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { ListPage } from '@/src/components/templates/ListPage';
import { Card } from '@/src/components/blocks/Card';
import { FormGrid, useEntityForm, type SubmitError } from '@/src/components/blocks/form';
import { Combobox, NumberField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { ExportAllButton } from '@/src/components/export';
import { CanWrite, usePermission } from '@/src/auth/usePermission';
import { isMissingImprestLimit } from '@/src/lib/imprestRefusal';
import { useImprestFloatPages, useImprestPositions, useEstablishFloat } from '@/src/hooks/useImprest';
import { useGoverningCurrency } from '@/src/hooks/useGoverningCurrency';
import { useProjectPickerOptions } from '@/src/hooks/useProjects';
import { useUsers } from '@/src/hooks/useUsers';
import { FLOAT_PAGE_SIZE, getPositions, listAllFloats, type ImprestFloatListRow, type ImprestPosition } from '@/src/lib/db/imprest';
import { booksState, toCents } from '@/src/lib/imprest/imprestRules';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { formatCurrency, parseMoneyInputAtScale } from '@/src/lib/format';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { offerablePeople } from '@/src/lib/assignablePeople';
import { ListFilterChips } from './lists/ListFilterChips';
import { IMPREST_FLOATS_LIST_ID } from './my-work/imprestFloatsList';

/** The batched position read refuses more than 200 floats. */
const POSITION_EXPORT_GROUP = 200;

import { DataTable, useColumnVisibility, type Column } from '@/src/components/templates/table';
import { usePageSize } from '@/src/hooks/usePageSize';
type FloatListRow = ImprestFloatListRow & { position?: ImprestPosition | null };
type Figure = 'cash_book' | 'advances_out' | 'receipts_waiting' | 'gap' | 'count';

/** One figure of one float's position, read from the page's single batched position request (#2106). A failed or
 *  pending read shows text, never a zero (money-path primer). */
const PositionFigure: React.FC<{ position: ImprestPosition | undefined; isPending: boolean; isError: boolean; currency: string; figure: Figure }> = ({
  position: data, isPending, isError, currency, figure,
}) => {
  const { t } = useTranslation();
  if (isPending) return <span className="text-muted-foreground">…</span>;
  if (isError || !data) return <span className="text-muted-foreground" title={t('imprest:list.positionUnavailable', 'Unavailable')}>—</span>;
  if (figure === 'count') {
    if (data.last_count_variance == null) return null;
    const result = toCents(data.last_count_variance) !== 0
      ? <span className="whitespace-nowrap text-destructive-text" role="status">
        {t('imprest:position.varianceFlag', 'Count differs')} <span className="tabular-nums">({formatCurrency(Number(data.last_count_variance), currency)})</span>
      </span>
      : <span className="text-muted-foreground">{t('imprest:list.countOk', 'Matched')}</span>;
    return <span className="block text-muted-foreground">{t('imprest:position.lastCountColumn', 'Last count')}: {result}</span>;
  }
  if (figure === 'gap') {
    // Measured against funded cash: an unfunded or enlarged float is waiting for funding, not out of balance.
    const books = booksState(data);
    if (books.kind === 'broken') {
      return <span className="whitespace-nowrap text-destructive-text" role="status">
        {t('imprest:position.gapFlag', 'Books do not balance')} <span className="tabular-nums">({formatCurrency(books.short, currency)})</span>
      </span>;
    }
    if (books.kind === 'unfunded') return <span className="whitespace-nowrap text-muted-foreground">{t('imprest:position.notFunded', 'Not funded yet')}</span>;
    if (books.kind === 'topUp') {
      return <span className="whitespace-nowrap text-muted-foreground">{t('imprest:position.topUp', 'Top-up due {{amount}}', { amount: formatCurrency(books.due, currency) })}</span>;
    }
    return <span className="tabular-nums">{formatCurrency(0, currency)}</span>;
  }
  const value = data[figure];
  return <span className="tabular-nums">{formatCurrency(Number(value), currency)}</span>;
};

/** Establish a float: Admin/Finance. The RPC re-checks the custodian's eligibility; the picker only narrows the choice (UX). */
const EstablishFloatModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const navigate = useNavigate();
  const establish = useEstablishFloat();
  // The establishing RPC stamps the organisation's default currency, so that is the limit's unit; never a guessed fallback.
  const governing = useGoverningCurrency({});
  const currency = governing.status === 'ready' ? governing.currency : undefined;
  const { data: projects } = useProjectPickerOptions();
  const { data: users, isPending: usersPending, isError: usersError, refetch: refetchUsers } = useUsers();
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const form = useEntityForm({
    initialValues: { projectId: '', custodianId: '', amount: '' },
    idPrefix: 'imprest-establish',
    requiredFields: ['projectId', 'custodianId', 'amount'],
    module: 'imprest',
    validate: (v) => {
      const errors: Partial<Record<'projectId' | 'custodianId' | 'amount', string>> = {};
      const amount = parseMoneyInputAtScale(v.amount, 2);
      if (amount === null || !(amount > 0)) errors.amount = t('imprest:establish.errors.amount', 'Enter an amount greater than zero.');
      return errors;
    },
  });
  const projectOptions = useMemo(() => (projects ?? []).map((p) => ({ value: p.id, label: projectDisplayName(p) })), [projects]);
  // Finance members, plus the chosen project's manager (the server's eligibility rule, DD-IMP-7).
  const managerId = (projects ?? []).find((p) => p.id === form.values.projectId)?.project_manager_id ?? null;
  const custodianOptions = useMemo(
    () => offerablePeople(users ?? []).filter((u) => u.role === 'Finance' || (managerId !== null && u.id === managerId)).map((u) => personOption(u)),
    [users, managerId],
  );
  const projectField = form.fieldProps('projectId');
  const custodianField = form.fieldProps('custodianId');
  const amountField = form.fieldProps('amount');
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    void form.handleSubmit(async (v) => {
      try {
        const floatId = await establish.mutateAsync({ projectId: v.projectId, custodianId: v.custodianId, amount: parseMoneyInputAtScale(v.amount, 2) ?? 0 });
        toast(t('imprest:establish.toast', 'Site cash set up'), undefined, 'success');
        onClose();
        navigate(`/imprest/${floatId}`);
      } catch (err) {
        const known = isMissingImprestLimit(err);
        const c = classifyMutationError(err);
        setSubmitError(known ? { ...c, detail: t('imprest:establish.needsLimit', 'Site cash cannot be set up yet: the organisation has no site cash limit. An Admin sets it in Administration, Spend approvals, Purchase rules.') } : c);
      }
    });
  };
  return (
    <EntityFormModal open title={t('imprest:establish.title', 'Set up site cash')}
      submitLabel={t('imprest:establish.submit', 'Set up site cash')} onSubmit={submit} onClose={onClose}
      loading={form.isSubmitting} dirty={form.isDirty} submitDisabled={!form.isComplete} submitError={submitError}>
      <FormGrid>
        <Combobox searchSurface="project-picker" module="imprest" id={projectField.id} label={t('imprest:establish.project', 'Project')} required noun={t('imprest:establish.projectNoun', 'project')}
          value={projectField.value || null} selectedOption={projectOptions.find((o) => o.value === projectField.value) ?? null}
          loadOptions={() => Promise.resolve(projectOptions)}
          onChange={(value) => { form.setValues({ projectId: value, custodianId: '' }); }} error={projectField.error} />
        <Combobox searchSurface="person-picker" module="imprest" id={custodianField.id} label={t('imprest:establish.custodian', 'Custodian')} required noun={t('imprest:establish.custodianNoun', 'custodian')}
          value={custodianField.value || null} selectedOption={custodianOptions.find((o) => o.value === custodianField.value) ?? null}
          disabled={!form.values.projectId}
          helper={!form.values.projectId ? t('imprest:establish.chooseProjectFirst', 'Choose a project to see eligible custodians.') : undefined}
          statusOverride={usersPending ? 'loading' : usersError ? 'error' : undefined}
          onRetry={() => void refetchUsers()}
          emptyMessage={(query) => query ? undefined : t('imprest:establish.noEligibleCustodians', 'No eligible custodians: add a Finance user or assign a project manager.')}
          loadOptions={() => Promise.resolve(custodianOptions)}
          onChange={(value) => form.setValue('custodianId', value)} error={custodianField.error} />
        <NumberField label={t('imprest:establish.amount', 'Limit')} required inputMode="decimal" prefix={currency} {...amountField} />
      </FormGrid>
    </EntityFormModal>
  );
};

/** A long heading takes two lines, so the last column stays on a 1440 screen in Indonesian. */
const wrapHeading = '[&_[id^=datatable-header-label]]:whitespace-normal';

/** Site cash — one row per float with its derived position (FR-IMP-070). Reads are RLS-scoped; the list is bounded. */
const ImprestFloatsPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { values, setFilters, search: searchInput, setSearch } = useDebouncedUrlFilters(['page', 'q', 'project', 'custodian'], { page: '' });
  const search = values.q ?? '';
  const projectId = values.project;
  const custodianId = values.custodian;
  const page = parsePageParam(values.page);
  const [pageSize, setPageSize] = usePageSize(FLOAT_PAGE_SIZE);
  const setPage = useCallback((next: number, options?: { replace?: boolean }) => setFilters({ page: next > 1 ? String(next) : '' }, options), [setFilters]);
  const projectsQuery = useProjectPickerOptions();
  const projectOptions = useMemo(() => (projectsQuery.data ?? []).map((project) => ({ value: project.id, label: projectDisplayName(project) })), [projectsQuery.data]);
  const custodiansQuery = useUsers();
  const custodianOptions = useMemo(() => (custodiansQuery.data ?? [])
    .map((person) => personOption(person))
    .sort((a, b) => a.label.localeCompare(b.label)), [custodiansQuery.data]);
  const filters = useMemo(() => ({
    ...(search.trim() ? { search: search.trim() } : {}),
    ...(projectId ? { projectId } : {}),
    ...(custodianId ? { custodianId } : {}),
  }), [search, projectId, custodianId]);
  const { data, total, isPending, isError, refetch } = useImprestFloatPages(page, filters, pageSize === FLOAT_PAGE_SIZE ? undefined : pageSize);
  useClampPage(page, total, pageSize, setPage);
  const listFailed = isError || !data;
  const [establishOpen, setEstablishOpen] = useState(false);
  const may = usePermission();
  const rows = useMemo(() => data?.rows ?? [], [data]);
  // #2106: ONE position read for the page. Five money cells per row share the row's position, so a per-row query
  // meant one ledger aggregate per float.
  const floatIds = useMemo(() => rows.map((r) => r.id), [rows]);
  const positions = useImprestPositions(floatIds);
  const figure = useCallback((r: FloatListRow, which: Figure) => (
    <PositionFigure position={positions.byId.get(r.id)} isPending={positions.isPending} isError={positions.isError}
      currency={r.currency} figure={which} />
  ), [positions.byId, positions.isPending, positions.isError]);
  const columns = useMemo<Column<FloatListRow>[]>(() => [
    { key: 'project', header: t('imprest:list.columns.project', 'Project'), kind: 'primary', rowHeader: true,
      cell: (r) => <span className="font-semibold text-primary-text">{r.project?.name ?? '—'}</span>,
      exportValue: (r) => r.project?.name ?? '', sortValue: (r) => r.project?.name },
    { key: 'custodian', header: t('imprest:list.columns.custodian', 'Custodian'), cell: (r) => r.custodian?.full_name ?? '—',
      exportValue: (r) => r.custodian?.full_name ?? '', sortValue: (r) => r.custodian?.full_name },
    { key: 'count', header: t('imprest:position.lastCountColumn', 'Last count'), colClassName: wrapHeading, sortable: false,
      cell: (r) => figure(r, 'count'),
      exportValue: (r) => r.position?.last_count_variance == null ? '' : Number(r.position.last_count_variance) },
    { key: 'float', header: t('imprest:position.float', 'Limit'), align: 'num', kind: 'money',
      cell: (r) => <span className="tabular-nums">{formatCurrency(Number(r.float_amount), r.currency)}</span>, exportValue: (r) => Number(r.float_amount), sortValue: (r) => Number(r.float_amount) },
    { key: 'cash', header: t('imprest:position.cash', 'Cash in hand'), align: 'num', kind: 'money', sortable: false,
      cell: (r) => figure(r, 'cash_book'),
      exportValue: (r) => r.position ? Number(r.position.cash_book) : '' },
    { key: 'advances', header: t('imprest:position.advancesOut', 'Advances given'), colClassName: wrapHeading, align: 'num', kind: 'money', sortable: false,
      cell: (r) => figure(r, 'advances_out'),
      exportValue: (r) => r.position ? Number(r.position.advances_out) : '' },
    { key: 'receipts', header: t('imprest:position.receiptsWaiting', 'Receipts waiting'), colClassName: wrapHeading, align: 'num', kind: 'money', sortable: false,
      cell: (r) => figure(r, 'receipts_waiting'),
      exportValue: (r) => r.position ? Number(r.position.receipts_waiting) : '' },
    { key: 'gap', header: t('imprest:position.gap', 'Still needed'), align: 'num', kind: 'money', sortable: false,
      cell: (r) => figure(r, 'gap'),
      exportValue: (r) => {
        if (!r.position) return '';
        const state = booksState(r.position);
        return state.kind === 'balanced' ? 0 : state.kind === 'broken' ? state.short : state.due;
      } },
    { key: 'currency', header: t('imprest:position.currency', 'Currency'), exportOnly: true, cell: () => null,
      exportValue: (r) => r.currency, sortable: false },
    { key: 'position_status', header: t('imprest:position.status', 'Position status'), exportOnly: true, cell: () => null,
      exportValue: (r) => r.position ? booksState(r.position).kind : '', sortable: false },
    { key: 'created_at', header: t('imprest:list.columns.created', 'Created'), exportOnly: true, cell: () => null,
      exportValue: (r) => r.created_at, sortValue: (r) => r.created_at, sortable: false },
  ], [t, figure]);
  const columnVisibility = useColumnVisibility(IMPREST_FLOATS_LIST_ID, columns);
  const [groupBy, setGroupBy] = useState<'none' | 'project' | 'custodian'>('project');
  const groupOptions = [
    { value: 'none', label: t('ui:listPage.noGrouping', 'No grouping') },
    { value: 'project', label: t('imprest:list.columns.project', 'Project') },
    { value: 'custodian', label: t('imprest:list.columns.custodian', 'Custodian') },
  ];
  const exportMenu = <ExportAllButton
    fetchRows={async () => {
      const all = await listAllFloats(filters);
      // The batched read takes at most 200 floats. A failed read, or a float missing from an answer, ends the export: no file with blank figures.
      const groups = Array.from({ length: Math.ceil(all.length / POSITION_EXPORT_GROUP) }, (_, i) => all.slice(i * POSITION_EXPORT_GROUP, (i + 1) * POSITION_EXPORT_GROUP));
      const answers = await Promise.all(groups.map((group) => getPositions(group.map((row) => row.id))));
      const byId = new Map(answers.flat().map((position) => [position.float_id, position]));
      return all.map((row) => {
        const position = byId.get(row.id);
        if (!position) throw new Error('A site cash position was not returned');
        return { ...row, position };
      });
    }}
    columns={columns}
    hasRows={(total ?? rows.length) > 0}
    entity={t('imprest:list.title', 'Site cash')}
  />;
  return (
    <ListPage
      title={t('imprest:list.title', 'Site cash')}
      count={total ?? (data ? rows.length : undefined)}
      primaryAction={<CanWrite entity="imprestFloat" action="create">
        <Button variant="primary" onClick={() => setEstablishOpen(true)}>
          <Icon name="plus" />
          {t('imprest:establish.submit', 'Set up site cash')}
        </Button>
      </CanWrite>}
      searchConfig={{
        value: searchInput,
        onChange: setSearch,
        placeholder: t('imprest:list.searchPlaceholder', 'Search site cash…'),
        ariaLabel: t('imprest:list.search', 'Search site cash'),
        searchSurface: 'imprest-floats-list',
        module: 'imprest',
        resultCount: total,
      }}
      filterBuilder={
        <>
          <ListFilterChips
            defs={[
              { key: 'project', label: t('imprest:list.columns.project', 'Project'), kind: 'select', options: projectOptions.map((option) => ({ ...option, disabled: projectsQuery.isPending || projectsQuery.isError })) },
              { key: 'custodian', label: t('imprest:list.columns.custodian', 'Custodian'), kind: 'select', options: custodianOptions.map((option) => ({ ...option, disabled: custodiansQuery.isPending || custodiansQuery.isError })) },
            ]}
            values={{ ...(projectId ? { project: projectId } : {}), ...(custodianId ? { custodian: custodianId } : {}) }}
            onChange={(next) => setFilters({ project: next.project ?? '', custodian: next.custodian ?? '', page: '' })}
          />
          {projectsQuery.isError && <ListState quiet variant="error" title={t('imprest:list.projectFilterError', 'Project filters could not be loaded.')} onRetry={() => void projectsQuery.refetch()} />}
          {custodiansQuery.isError && <ListState quiet variant="error" title={t('imprest:list.custodianFilterError', 'Custodian filters could not be loaded.')} onRetry={() => void custodiansQuery.refetch()} />}
        </>
      }
      groupConfig={{
        label: t('ui:listPage.groupBy', 'Group by'),
        value: groupBy,
        onChange: (value) => setGroupBy(value as typeof groupBy),
        options: groupOptions,
      }}
      columnsConfig={columnVisibility.columnsConfig}
      showing={!isPending && !listFailed ? { shown: rows.length, total: total ?? rows.length } : undefined}
      exportImport={{ label: t('ui:table.export', 'Export'), content: exportMenu }}
    >
      {/* One announcement for the page: each pending money cell shows only "…" (#2087). */}
      <span role="status" className="sr-only">{rows.length > 0 && positions.isPending ? t('imprest:list.positionsLoading', 'Loading cash figures…') : ''}</span>
      {isPending && <ListState variant="loading" shape="table" rows={4} />}
      {!isPending && listFailed && (
        <ListState variant="error" title={t('imprest:list.error', 'Site cash could not be loaded.')}
          sub={t('imprest:list.errorSub', 'The request failed. Check your connection and try again.')} onRetry={() => void refetch()} />
      )}
      {!isPending && !listFailed && data && (
        <>
          {/* No column headers over an empty list: one line saying what is absent, plus the one fix. */}
          {rows.length === 0 ? (
            <Card clip>
              <ListState variant="empty"
                title={t('imprest:list.empty', 'No site cash yet')}
                action={may('create', 'imprestFloat') && !search.trim() && !projectId && !custodianId ? { label: t('imprest:establish.submit', 'Set up site cash'), onClick: () => setEstablishOpen(true), create: true } : undefined} />
            </Card>
          ) : (
            <DataTable<FloatListRow> rows={rows} columns={columns} rowKey={(r) => r.id}
              onActivate={(r) => navigate(`/imprest/${r.id}`)}
              rowHref={(r) => `/imprest/${r.id}`}
              rowLabel={(r) => t('imprest:list.rowLabel', 'Open {{project}}', { project: r.project?.name ?? '' })}
              tableId="imprest-floats-table"
              hiddenColumns={columnVisibility.hiddenColumns}
              groupBy={groupBy === 'none' ? undefined : (row) => groupBy === 'project' ? row.project?.name ?? '—' : row.custodian?.full_name ?? '—'}
              groupHeaderSpan
              defaultSort={{ key: 'created_at', dir: 'desc' }}
              total={total}
              pagination={{ page, pageSize, onPageChange: setPage, onPageSizeChange: setPageSize }} />
          )}
        </>
      )}
      {establishOpen && <EstablishFloatModal onClose={() => setEstablishOpen(false)} />}
    </ListPage>
  );
};
export default ImprestFloatsPage;
