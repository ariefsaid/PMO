import { AutoPagedDataTable as DataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import React, { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { listCountText } from '@/src/lib/ui/listCount';
import { useTranslation } from 'react-i18next';
import { cn } from '@/src/lib/ui/cn';
import { ListPage } from '@/src/components/templates/ListPage';
import { Button } from '@/src/components/blocks/ActionButton';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { FollowUpTaskButton } from '@/src/components/tasks/FollowUpTaskButton';
import { openTaskPath } from '@/src/components/tasks/recordPaths';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useExpiringDocuments, useSubjectDocuments } from '@/src/hooks/useDocumentExpiry';
import { formatDay } from '@/src/lib/format';
import { ExpiryDocumentForm } from './ExpiryDocumentsCard';
import type { ExpiringDocumentRow } from '@/src/lib/db/documentExpiry';
import RecordRenewalAction from './RecordRenewalAction';
import { ListFilterChips, type ListFilterDef } from '@/pages/lists/ListFilterChips';

import { type Column } from '@/src/components/templates/table';

const DAY_MS = 86_400_000;
/** The default end date of a follow-up task: the expiry date, or today when the document has already expired.
 *  Today comes from the row's own days left, so it is the organisation's day and no second clock is read. */
const taskEndDate = (d: ExpiringDocumentRow): string =>
  d.days_left < 0 ? new Date(Date.parse(`${d.expires_on}T00:00:00Z`) - d.days_left * DAY_MS).toISOString().slice(0, 10) : d.expires_on;

/** The loading panel sits below a long list. Plain focus would scroll the list to its end while the form opens on top. */
const focusInPlace = (el: HTMLButtonElement | null) => el?.focus({ preventScroll: true });

/** Loads the whole record of the expiring document, then opens the renew form on it. */
const RenewDocument: React.FC<{ row: ExpiringDocumentRow; onClose: () => void }> = ({ row, onClose }) => {
  const { t } = useTranslation();
  const docs = useSubjectDocuments(row.subject_kind, row.subject_id);
  const doc = (docs.data ?? []).find((d) => d.id === row.id);
  // Retry repeats only this document read. The error panel stays mounted while the retry runs, so focus stays on Retry;
  // a second press during the run sends nothing.
  const [retrying, setRetrying] = useState(false);
  const inFlight = useRef(false);
  const retry = () => {
    if (inFlight.current || docs.isFetching) return;
    inFlight.current = true;
    setRetrying(true);
    void Promise.resolve(docs.refetch()).finally(() => { inFlight.current = false; setRetrying(false); });
  };
  // Closing the renewal unmounts this view, so a late success cannot reopen the form.
  const back = <Button autoFocus={!docs.isPending} ref={docs.isPending ? focusInPlace : undefined} variant="outline" size="sm" onClick={onClose}>{t('equipment:expiryEdit.backToList', 'Back to list')}</Button>;
  if (docs.isError || retrying) return (
    <div className="space-y-3">
      <ListState variant="error" title={t("common:ui.errorBoundary.title", "Something went wrong")} onRetry={retry}
        retrying={retrying || docs.isFetching} />
      {back}
    </div>
  );
  if (docs.isPending) return <div className="space-y-3"><ListState variant="loading" />{back}</div>;
  if (!doc) return <div className="space-y-3"><ListState variant="empty" title={t("equipment:expiry.recordNotFound", "Record not found")} />{back}</div>;
  return <ExpiryDocumentForm kind={row.subject_kind} subjectId={row.subject_id} subjectName={row.subject_name} doc={doc} renew onClose={onClose} />;
};

/** Expiring documents (#2527): everything for people and equipment that expires in the next 30 days, plus what already has.
 *  RLS decides the rows (medical status is Admin-only and carries a status, never results). Someone who may edit renews on the
 *  full form; a person's direct manager (who may not edit) records a renewal date from the row, and the database decides who may. */
const ExpiringDocumentsPage: React.FC = () => {
  const { t } = useTranslation();
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const mayRenew = (d: ExpiringDocumentRow) => may('edit', 'expiryDocument', { record: { kind: d.subject_kind, viewOnly: realRole !== effectiveRole } });
  const opener = useRef<HTMLButtonElement | null>(null);
  const [renewing, setRenewing] = useState<ExpiringDocumentRow | null>(null);
  const { data, isPending, isError, refetch } = useExpiringDocuments();
  const [params, setParams] = useSearchParams();
  const requestedKind = params.get('kind');
  const kind = requestedKind === 'person' || requestedKind === 'equipment' ? requestedKind : '';
  const place = params.get('place') ?? '';
  const allRows = data ?? [];
  const rows = allRows.filter((row) => (!kind || row.subject_kind === kind) && (!place || row.location_note === place));
  // The distinct locations of the loaded rows. A chosen place stays offered so its chip can always be removed.
  const places = [...new Set([...allRows.map((row) => row.location_note).filter((p): p is string => Boolean(p)), ...(place ? [place] : [])])].sort((a, b) => a.localeCompare(b));
  const filterDefs: ListFilterDef[] = [{
    key: 'kind', label: t('equipment:expiry.filterSubject', 'Subject'), kind: 'select',
    options: [
      { value: 'person', label: t('equipment:expiry.kindPerson', 'Person') },
      { value: 'equipment', label: t('equipment:expiry.kindEquipment', 'Equipment') },
    ],
  }, ...(places.length > 0 ? [{
    key: 'place', label: t('equipment:expiry.location', 'Kept at'), kind: 'select' as const,
    options: places.map((p) => ({ value: p, label: p })),
  }] : [])];

  const recordPath = (d: ExpiringDocumentRow) => d.subject_kind === 'person' ? `/equipment/people/${d.subject_id}` : `/equipment/assets/${d.subject_id}`;
  // The single most urgent row of the screen carries the exception colour; the rest state their age in plain text.
  const mostUrgent = rows.reduce<ExpiringDocumentRow | null>((worst, d) => (worst === null || d.days_left < worst.days_left ? d : worst), null);
  const columns: Column<ExpiringDocumentRow>[] = [
    { key: 'subject', header: t('equipment:expiry.subject', 'Person / equipment'), kind: 'primary', rowHeader: true, maxSize: 240,
      cell: (d) => <Link className="font-semibold text-primary-text underline-offset-2 hover:underline" to={recordPath(d)}
        aria-label={t('equipment:expiry.openRecord', 'Open the record of {{name}}', { name: d.subject_name })}>{d.subject_name}</Link>,
      // The kind first, then where the paper is kept. A long place with no spaces breaks inside the cell.
      secondaryCell: (d) => <span className="block min-w-0 break-words [overflow-wrap:anywhere]">
        <span className="block">{d.subject_kind === 'person' ? t('equipment:expiry.kindPerson', 'Person') : t('equipment:expiry.kindEquipment', 'Equipment')}</span>
        {d.location_note ? <span className="block">{t('equipment:expiry.keptAt', 'Kept at: {{location}}', { location: d.location_note })}</span> : null}
      </span> },
    { key: 'type', header: t('equipment:expiry.type', 'Document'), minSize: 100, maxSize: 160,
      cell: (d) => <span className="flex flex-col">
        <span>{d.type_name}</span>
        {d.is_medical && d.medical_status
          ? <span className="text-muted-foreground">{d.medical_status === 'fit' ? t('equipment:expiry.medical.fit', 'Fit') : t('equipment:expiry.medical.unfit', 'Unfit')}</span>
          : d.number ? <span className="record-id text-muted-foreground">{d.number}</span> : null}
      </span> },
    { key: 'expires', header: t('equipment:expiry.expires', 'Expires'), cell: (d) => <span className="whitespace-nowrap">{formatDay(d.expires_on)}</span> },
    { key: 'left', header: t('equipment:expiry.left', 'Days left'), minSize: 100, maxSize: 150, colClassName: 'text-right',
      cell: (d) => <span className={cn('tabular-nums', d.id === mostUrgent?.id && 'text-destructive-text')}>
        {d.days_left < 0 ? t('equipment:expiry.expired', 'Expired {{count}} days ago', { count: -d.days_left }) : d.days_left}</span> },
    // Not drawn: the location is a line in the person cell. The column stays on the list for an export of it.
    { key: 'where', header: t('equipment:expiry.location', 'Kept at'), exportOnly: true, sortable: false, cell: () => null, exportValue: (d) => d.location_note ?? '' },
    { key: 'task', header: t('equipment:expiry.task', 'Task'), minSize: 100, maxSize: 180,
      cell: (d) => d.task_id
        ? <Link to={openTaskPath({ id: d.task_id })} className="flex flex-col gap-0.5 no-underline"
            aria-label={t('equipment:expiry.openTask', 'Open task: {{name}}', { name: d.task_name ?? '' })}>
            <span><StatusPill record="task" state={d.task_status ?? 'To Do'} /></span>
            {/* The dot stays with the assignee (no-break space), and the date stays whole, so a line never starts with the dot. */}
            <span className="text-muted-foreground">{d.task_assignee_name}{d.task_assignee_name && d.task_end_date ? '\u00A0· ' : ''}{d.task_end_date && <span className="whitespace-nowrap">{formatDay(d.task_end_date)}</span>}</span>
          </Link>
        : <FollowUpTaskButton type="expiry_document" recordId={d.id} projectId={null} lookup={false}
            // A task is readable by more people than a restricted document, so its name carries neither the type nor the person.
            defaultName={d.is_medical
              ? t('equipment:expiry.taskNameRestricted', 'Renew a restricted document')
              : t('equipment:expiry.taskName', 'Renew {{type}} · {{subject}}', { type: d.type_name, subject: d.subject_name })}
            choose={{ endDate: taskEndDate(d) }}
            actionLabel={t('equipment:expiry.createTask', 'Create task')}
            actionAriaLabel={t('equipment:expiry.createTaskLabel', 'Create task to renew {{type}} of {{name}}', { type: d.type_name, name: d.subject_name })} /> },
    { key: 'actions', kind: 'actions', header: <span className="sr-only">{t('equipment:expiryEdit.actions', 'Actions')}</span>,
      cell: (d) => mayRenew(d)
        ? <Button variant="outline" size="sm" aria-label={t('equipment:expiry.renewLabel', 'Renew {{type}} of {{name}}', { type: d.type_name, name: d.subject_name })} onClick={(e) => { opener.current = e.currentTarget; setRenewing(d); }}>{t('equipment:expiryEdit.renew', 'Renew')}</Button>
        : d.subject_kind === 'person' && !d.is_medical
          ? <RecordRenewalAction doc={{ id: d.id, subject_name: d.subject_name, type_name: d.type_name, expires_on: d.expires_on }} />
          : null },
  ];
  const expiredCount = rows.filter((d) => d.days_left < 0).length;
  const groupName = (key: string) => key === 'expired'
    ? <span className="inline-flex items-center gap-2">{t('equipment:expiry.groupExpired', 'Expired')}<StatusPill variant="overdue">{expiredCount}</StatusPill></span>
    : <span className="inline-flex items-center gap-2">{t('equipment:expiry.groupDue', 'Due in 30 days')}<span className="font-normal text-muted-foreground">{rows.length - expiredCount}</span></span>;

  return (
    <ListPage title={t('equipment:expiry.title', 'Expiring documents')} count={isPending || isError ? undefined : rows.length}
      toolbarCount={isPending || isError ? undefined : listCountText(t, { shown: rows.length, total: allRows.length, noun: t('equipment:expiry.countNoun', { count: allRows.length, defaultValue_one: 'document', defaultValue_other: 'documents' }) })}
      filterBuilder={<ListFilterChips defs={filterDefs} values={{ kind, place }} onChange={(next) => setParams((current) => {
        const updated = new URLSearchParams(current);
        if (next.kind) updated.set('kind', next.kind); else updated.delete('kind');
        if (next.place) updated.set('place', next.place); else updated.delete('place');
        return updated;
      }, { replace: true })} />}>
      {isPending && <ListState variant="loading" shape="table" rows={4} />}
      {!isPending && isError && (
        <ListState variant="error" title={t('equipment:expiry.error', 'Expiring documents could not be loaded.')}
          sub={t('equipment:expiry.errorSub', 'The request failed. Check your connection and try again.')}
          onRetry={() => void refetch()} retryLabel={t('equipment:usage.retry', 'Retry')} />
      )}
      {!isPending && !isError && (
        <DataTable<ExpiringDocumentRow> rows={[...rows].sort((x, y) => x.days_left - y.days_left)} columns={columns} rowKey={(d) => d.id} tableId="expiring-documents-table"
          accessibleName={t('equipment:expiry.title', 'Expiring documents')}
          state={rows.length === 0 ? 'empty' : undefined}
          recordName={t('equipment:expiry.recordName', 'documents')}
          emptyTitle={t('equipment:expiry.empty', 'Nothing expires in the next 30 days')}
          emptySub={t('equipment:expiry.emptySub', 'Documents for people and equipment show here as they come due.')}
          filteredEmpty={(kind || place) && allRows.length > 0 ? { onClearFilters: () => setParams((current) => { const updated = new URLSearchParams(current); updated.delete('kind'); updated.delete('place'); return updated; }, { replace: true }) } : undefined}
          groupBy={(d) => (d.days_left < 0 ? 'expired' : 'due')} groupLabel={groupName} />
      )}
      {renewing && <RenewDocument key={renewing.id} row={renewing} onClose={() => {
        setRenewing(null);
        if (opener.current?.isConnected) opener.current.focus();
        opener.current = null;
      }} />}
    </ListPage>
  );
};
export default ExpiringDocumentsPage;
