import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { useAuth } from '@/src/auth/useAuth';
import { usePermission } from '@/src/auth/usePermission';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { Button } from '@/src/components/blocks/ActionButton';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListPage } from '@/src/components/templates/ListPage';
import { DataTable, type Column } from '@/src/components/templates/table';
import { useColumnVisibility } from '@/src/components/templates/table/useColumnVisibility';
import { usePageSize } from '@/src/hooks/usePageSize';
import { usePaymentRequests } from '@/src/hooks/useProcurementRecords';
import { useUrlFilters } from '@/src/hooks/useUrlFilters';
import { daysOverdue, formatCurrency, formatDay, formatList } from '@/src/lib/format';
import { ListFilterChips } from '@/pages/lists/ListFilterChips';
import type { PaymentRequestHandling, PaymentRequestListFilter, PaymentRequestListGroup, PaymentRequestListRow, PaymentRequestStatus } from '@/src/lib/paymentRequests/contract';
import { ReferenceImport } from './imports/ReferenceImport';
import { PausedNotice } from './PausedNotice';
import { groupOfRequest, orderRequests, requestBadge, stepBadge, waitingSince, type ListGroup } from './requestState';
import { ExportPeriod } from './slots/ExportPeriod';

const VIEWS: readonly PaymentRequestListGroup[] = ['all', 'mine', 'waiting_for_me', 'returned', 'done'];
const HANDLINGS: readonly PaymentRequestHandling[] = ['normal', 'urgent', 'fast_track'];
const STATUSES: readonly PaymentRequestStatus[] = ['draft', 'waiting', 'returned', 'approved', 'rejected', 'cancelled', 'imported'];
const FILTER_KEYS = ['view', 'q', 'project', 'supplier', 'requester', 'handling', 'status', 'group', 'page'] as const;
const oneOf = <T extends string>(all: readonly T[], value: string): T | undefined => all.find((v) => v === value);
const PAGE_SIZE = 25;

/** `/payment-requests`: the requests this person may read (`usePaymentRequests`). Exported from `pages/Procurement.tsx`. */
export const PaymentRequestList: React.FC = () => {
  const { t } = useTranslation(['paymentRequests', 'ui']);
  const navigate = useNavigate();
  const me = useAuth().currentUser?.id;
  const may = usePermission();
  const canAsk = may('create', 'paymentRequest');
  // Each part of the panel asks for its own right. Without one of them the panel is empty, so it stays away.
  const filesOn = useOrgSwitch('paymentRequests').data === true;
  const maySeeFiles = filesOn && may('view', 'paymentList');
  const { values, setFilters, clear } = useUrlFilters(FILTER_KEYS);
  const set = (next: Partial<Record<(typeof FILTER_KEYS)[number], string>>) => setFilters({ page: '', ...next }, { replace: true });
  const [pageSize, setPageSize] = usePageSize(PAGE_SIZE);
  const [resetKey, setResetKey] = useState(0);

  const view = oneOf(VIEWS, values.view) ?? 'all';
  const filter: PaymentRequestListFilter = {
    ...(view !== 'all' && { group: view }), ...(values.q && { search: values.q }), ...(values.project && { project_id: values.project }), ...(values.supplier && { supplier_id: values.supplier }),
    ...(values.requester && { requester_id: values.requester }), ...(oneOf(HANDLINGS, values.handling) && { handling: oneOf(HANDLINGS, values.handling) }), ...(oneOf(STATUSES, values.status) && { status: oneOf(STATUSES, values.status) }),
  };
  const list = usePaymentRequests(filter);
  const pages = list.data?.pages;
  const rows = useMemo(() => orderRequests(pages?.flatMap((p) => p.rows) ?? [], me), [pages, me]);
  const counts = pages?.[0]?.counts;
  const filtered = Object.keys(filter).length > 0;
  const clearAll = () => { clear(); setResetKey((n) => n + 1); };

  // The choices of a filter are the people, projects and suppliers that this person has seen in the list. They need no read of their own.
  const [seen, setSeen] = useState<Record<'project' | 'supplier' | 'requester', Map<string, string>>>({ project: new Map(), supplier: new Map(), requester: new Map() });
  useEffect(() => {
    setSeen((now) => {
      const next = { project: new Map(now.project), supplier: new Map(now.supplier), requester: new Map(now.requester) };
      for (const r of rows) {
        if (r.project_id && r.project_name) next.project.set(r.project_id, r.project_name);
        if (r.supplier_id && r.supplier_name) next.supplier.set(r.supplier_id, r.supplier_name);
        if (r.requester_id && r.requester_name) next.requester.set(r.requester_id, r.requester_name);
      }
      return next;
    });
  }, [rows]);
  const choices = (kind: keyof typeof seen) => [...seen[kind]].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));

  const nameOf = (r: PaymentRequestListRow) => r.description ?? t('page.untitled', 'Request without a description');
  const stepOf = (r: PaymentRequestListRow): React.ReactNode => {
    if (r.status === 'waiting' && r.waiting.length > 0) {
      return (
        <span className="flex min-w-0 flex-col gap-1">
          {r.waiting.map((w) => {
            const badge = stepBadge(w.step, t);
            const mine = w.holders.some((h) => h.id === me);
            return (
              <span key={w.step} className="flex min-w-0 flex-col items-start">
                <StatusPill variant={badge.variant} dot>{badge.label}</StatusPill>
                <span className="max-w-full truncate text-control text-muted-foreground">{mine ? t('list.you', 'You') : w.holders.length > 0 ? formatList(w.holders.map((h) => h.name ?? '')) : t('list.noHolder', 'No other approver')}</span>
              </span>
            );
          })}
        </span>
      );
    }
    const badge = requestBadge({ status: r.status, waiting: r.waiting, paymentState: r.payment_state }, t);
    const under = r.status === 'approved' && r.payment_state !== 'paid' ? t('list.finance', 'Finance') : r.status === 'returned' ? r.requester_id === me ? t('list.you', 'You') : r.requester_name : null;
    return <span className="flex min-w-0 flex-col items-start"><StatusPill variant={badge.variant} dot>{badge.label}</StatusPill>{under && <span className="max-w-full truncate text-control text-muted-foreground">{under}</span>}</span>;
  };
  const waited = (r: PaymentRequestListRow) => {
    if (r.status !== 'waiting' && r.status !== 'returned') return null;
    return t('list.days', { count: Math.max(0, daysOverdue(waitingSince(r)) ?? 0), defaultValue_one: '{{count}} day', defaultValue_other: '{{count}} days' });
  };
  const handlingBadge = (r: PaymentRequestListRow) => r.handling !== 'normal' && <StatusPill variant="warn">{t(`handling.${r.handling}`, r.handling)}</StatusPill>;
  const under = (r: PaymentRequestListRow) => [r.supplier_name, r.number ?? r.invoice_number].filter(Boolean).join(' · ');
  const amount = (r: PaymentRequestListRow) => (r.total === null || !r.currency ? '—' : formatCurrency(Number(r.total), r.currency));

  const columns: Column<PaymentRequestListRow>[] = [
    {
      key: 'request', header: t('list.request', 'Request'), kind: 'primary', primaryTitle: nameOf,
      cell: (r) => <span className="flex min-w-0 items-center gap-2"><span className="min-w-0 truncate">{nameOf(r)}</span>{handlingBadge(r)}</span>,
      secondaryCell: (r) => under(r), exportValue: nameOf,
    },
    { key: 'project', header: t('term.project', 'Project'), cell: (r) => r.project_name ?? t('term.overhead', 'Overhead'), exportValue: (r) => r.project_name ?? '' },
    { key: 'requester', header: t('term.requester', 'Requester'), cell: (r) => r.requester_name ?? '—', exportValue: (r) => r.requester_name ?? '' },
    { key: 'step', header: t('list.step', 'Step'), cell: stepOf },
    { key: 'waiting', header: t('list.waiting', 'Waiting'), cell: (r) => waited(r) ?? '—' },
    { key: 'wanted', header: t('page.wanted', 'Wanted by'), defaultHidden: true, cell: (r) => (r.wanted_payment_date ? formatDay(r.wanted_payment_date) : '—') },
    { key: 'amount', header: t('term.amount', 'Amount'), align: 'num', cell: (r) => <span className="tabular-nums">{amount(r)}</span>, exportValue: (r) => Number(r.total ?? 0), exportType: 'number' },
  ];
  const columnVisibility = useColumnVisibility('payment-requests', columns);

  const groupMode = oneOf(['next', 'project', 'none'] as const, values.group) ?? 'next';
  const groupName = (g: ListGroup) => ({
    for_me: t('list.group.forMe', 'Waiting for you'), for_others: t('list.group.forOthers', 'Waiting for others'), returned: t('list.group.returned', 'Returned to the requester'),
    approved: t('list.group.approved', 'Approved'), draft: t('list.group.draft', 'Drafts'), closed: t('list.group.closed', 'Cancelled and rejected'),
  })[g];
  const sorted = groupMode === 'project' ? [...rows].sort((a, b) => (a.project_name ?? '').localeCompare(b.project_name ?? '')) : rows;

  const page = Math.max(1, Number(values.page) || 1);
  const lastPage = page * pageSize >= rows.length;
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = list;
  // The server answers a page of rows at a time. The next answer loads when the reader reaches the last loaded row.
  useEffect(() => { if (lastPage && hasNextPage && !isFetchingNextPage) void fetchNextPage(); }, [lastPage, hasNextPage, isFetchingNextPage, fetchNextPage]);
  const shown = sorted.slice((page - 1) * pageSize, page * pageSize);

  const urgent = rows.filter((r) => r.status === 'waiting' && r.handling === 'urgent').length;
  const forMe = counts?.waiting_for_me ?? 0;
  const finding = (key: string, text: string, next: Parameters<typeof set>[0]) => <Button key={key} type="button" variant="ghost" size="sm" className="h-auto px-0 py-0 text-control text-primary-text hover:bg-transparent hover:underline max-sm:min-h-11" onClick={() => set(next)}>{text}</Button>;
  const findings = [
    forMe > 0 && finding('me', t('list.findingMe', { count: forMe, defaultValue_one: '{{count}} waits for you', defaultValue_other: '{{count}} wait for you' }), { view: 'waiting_for_me' }),
    urgent > 0 && finding('urgent', t('list.findingUrgent', { count: urgent, defaultValue_one: '{{count}} urgent', defaultValue_other: '{{count}} urgent' }), { handling: 'urgent' }),
  ].filter(Boolean);

  const ask = t('form.title', 'Request payment');
  const viewName = (v: PaymentRequestListGroup) => ({
    all: t('list.view.all', 'All'), mine: t('list.view.mine', 'My requests'), waiting_for_me: t('list.group.forMe', 'Waiting for you'), returned: t('list.view.returned', 'Returned'), done: t('list.view.done', 'Done'),
  })[v];
  const empty = Boolean(pages) && rows.length === 0 && !filtered;
  const canCreate = canAsk && !pages?.[0]?.paused;

  return (
    <ListPage
      title={t('setting.name', 'Payment requests')}
      headerSubtitle={findings.length > 0 ? <span data-testid="request-findings" className="flex flex-wrap items-center gap-x-2">{findings.map((f, i) => <React.Fragment key={i}>{i > 0 && <span aria-hidden className="text-muted-foreground">·</span>}{f}</React.Fragment>)}</span> : undefined}
      exportImport={maySeeFiles ? { content: <><ReferenceImport /><ExportPeriod /></> } : undefined}
      primaryAction={list.isPending ? canAsk && <Button type="button" variant="primary" size="sm" disabled><Icon name="plus" />{ask}</Button> : pages && canCreate && !empty ? <Link to="/payment-requests/new" className={buttonClasses('primary', 'sm')}><Icon name="plus" />{ask}</Link> : undefined}
      banner={<PausedNotice paused={pages?.[0]?.paused ?? false} />}
      forceFrame bodyInset={false}
      viewsConfig={empty ? undefined : {
        options: VIEWS.map((v) => ({ value: v, label: viewName(v), count: counts?.[v] })), value: view, onChange: (v) => set({ view: v === 'all' ? '' : v }), ariaLabel: t('list.views', 'Choose which requests to show'), semantics: 'menu', compact: true,
      }}
      searchConfig={empty ? undefined : {
        value: values.q, onChange: (q) => set({ q }), settled: true, resetKey, placeholder: t('list.search', 'Search requests'), ariaLabel: t('list.search', 'Search requests'), searchSurface: 'payment-requests-list', module: 'procurement', resultCount: pages ? rows.length : undefined,
      }}
      filterBuilder={empty ? undefined : (
        <ListFilterChips testId="payment-request-filters"
          defs={[
            { key: 'status', label: t('list.status', 'Status'), kind: 'select', options: STATUSES.map((value) => ({ value, label: t(`status.${value}`, value) })) },
            { key: 'handling', label: t('form.handling', 'Handling'), kind: 'select', options: HANDLINGS.map((value) => ({ value, label: t(`handling.${value}`, value) })) },
            { key: 'project', label: t('term.project', 'Project'), kind: 'select', options: choices('project') },
            { key: 'supplier', label: t('term.supplier', 'Supplier'), kind: 'select', options: choices('supplier') },
            { key: 'requester', label: t('term.requester', 'Requester'), kind: 'select', options: choices('requester') },
          ]}
          values={{ status: values.status, handling: values.handling, project: values.project, supplier: values.supplier, requester: values.requester }}
          onChange={(next) => set({ status: next.status ?? '', handling: next.handling ?? '', project: next.project ?? '', supplier: next.supplier ?? '', requester: next.requester ?? '' })} />
      )}
      groupConfig={empty ? undefined : {
        label: t('list.groupBy', 'Group by'), value: groupMode, onChange: (g) => set({ group: g === 'next' ? '' : g }),
        options: [
          { value: 'next', label: t('list.groupNext', 'Group: Next step') }, { value: 'project', label: t('list.groupProject', 'Group: Project') }, { value: 'none', label: t('list.groupNone', 'Group: None') },
        ],
      }}
      columnsConfig={empty ? undefined : columnVisibility.columnsConfig}
    >
      {list.isPending ? <ListState variant="loading" shape="table" columns={6} rows={6} />
        : !pages ? <ListState variant="error" title={t('list.loadFailed', 'The requests could not be loaded')} sub={t('list.loadFailedText', 'Your filters are kept.')} onRetry={() => void list.refetch()} />
          : empty ? <ListState variant="empty" title={t('list.empty', 'No payment requests yet')} action={canCreate ? { label: ask, onClick: () => navigate('/payment-requests/new'), create: true } : undefined} actionVariant="outline" icon="invoices" />
            : (
              <DataTable<PaymentRequestListRow>
                tableId="payment-requests-table" rows={shown} columns={columns} hiddenColumns={columnVisibility.hiddenColumns} rowKey={(r) => r.id} sortable={false}
                onActivate={(r) => navigate(`/payment-requests/${r.id}`)} rowHref={(r) => `/payment-requests/${r.id}`} rowLabel={(r) => t('list.open', 'Open {{name}}', { name: nameOf(r) })}
                groupBy={groupMode === 'none' ? undefined : (r) => (groupMode === 'project' ? r.project_name ?? t('term.overhead', 'Overhead') : groupName(groupOfRequest(r, me)))}
                mobileCardTitle={(r) => <span className="flex min-w-0 items-start justify-between gap-3"><span className="min-w-0 break-words font-semibold">{nameOf(r)}</span><span className="shrink-0 tabular-nums">{amount(r)}</span></span>}
                mobileCardDetails={(r) => <span className="flex min-w-0 flex-col gap-1.5 text-control text-muted-foreground"><span className="break-words">{under(r)}</span><span className="flex flex-wrap items-start gap-2">{stepOf(r)}{handlingBadge(r)}</span>{waited(r) && <span>{t('list.waiting', 'Waiting')}: {waited(r)}</span>}</span>}
                state={rows.length === 0 ? 'empty' : undefined} emptyTitle={t('list.noMatch', 'No request matches these filters')} emptyActionVariant="outline" emptyAction={{ label: t('list.clear', 'Clear all filters'), onClick: clearAll }}
                total={filtered ? rows.length : Math.max(rows.length, counts?.all ?? 0)}
                pagination={{ page, pageSize, onPageChange: (p) => setFilters({ page: p === 1 ? '' : String(p) }), onPageSizeChange: setPageSize, disabled: isFetchingNextPage }}
              />
            )}
    </ListPage>
  );
};
