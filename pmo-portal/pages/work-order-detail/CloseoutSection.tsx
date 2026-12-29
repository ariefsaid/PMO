import React, { useContext, useState } from 'react';
import { DocumentChoice } from '@/src/components/documents/DocumentChoice';
import { AuthContext } from '@/src/auth/AuthContext';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { DateField } from '@/src/components/blocks/fields';
import { SelectField } from '@/src/components/blocks/fields';
import { Drawer } from '@/src/components/templates/Drawer';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ReasonLine } from '@/src/components/blocks/ReasonLine';
import { ListState } from '@/src/components/blocks/ListState';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { usePermission } from '@/src/auth/usePermission';
import { useCloseoutItemMutations, useWorkOrderCloser, useWorkOrderCloseoutItems } from '@/src/hooks/useCloseoutChecklist';
import type { WorkOrderCloseoutItem } from '@/src/lib/db/closeoutChecklist';
import { useBuiltInRoleName } from '@/src/hooks/useOrgRoleNames';
import { useJobRoleOptions } from '@/src/hooks/useJobRoleOptions';
import { useDocuments, useWorkOrderDocuments } from '@/src/hooks/useDocuments';
import { closeoutItemActionable, closeoutItemAgeDays, closeoutRemaining } from '@/src/lib/closeoutChecklist';
import { isChecklistItemOverdue, orgToday } from '@/src/lib/checklistDue';
import { isReadRefusal } from '@/src/lib/isReadRefusal';
import { statusLabel } from '@/src/lib/status/statusMap';
import { formatIsoDay, formatNumberExact } from '@/src/lib/format';
import { getActiveOrgTimezone } from '@/src/lib/locale/activeLocale';

/**
 * The work order's close-out checklist (#2593, FR-WCO-010..013, 020): the organisation's ordered list as it stood when this
 * work order was issued, each item needing an attached document. The database decides (dependency, document, dates, who may
 * record) and refuses to close the work order while a required item is open. Nothing shows for a work order that has no checklist.
 * The item names are the organisation's own data: this component knows none of them.
 * A targeted item shows its due day (the database's `due_on`, #2800); past the organisation's day and not done it reads as
 * overdue. Nothing here works out a due day of its own.
 */
export interface CloseoutSectionProps {
  workOrderId: string;
  projectId: string;
  /** Items change only while the work order is Issued. */
  status: string;
  /** The organisation's calendar day; the server re-checks dates on its own calendar. */
  today?: string;
  footer?: React.ReactNode;
}

const REFUSALS: Record<string, [string, string]> = {
  'item-blocked': ['refusal.blocked', 'Complete the item this one waits for first.'],
  'item-document-missing': ['refusal.documentMissing', 'Attach a document before marking this item done.'],
  'item-date-invalid': ['refusal.dateInvalid', 'Use a date that is not in the future and not before this item started or the item it waits for.'],
  'item-document-invalid': ['refusal.documentInvalid', "Choose an issued or approved document with a file from this work order's project."],
  'item-already-done': ['refusal.alreadyDone', 'This item is already done.'],
  'work-order-not-issued': ['refusal.notIssued', 'Items can be recorded only while the work order is issued.'],
};

const CloseoutBody: React.FC<CloseoutSectionProps> = ({ workOrderId, projectId, status, footer, today = orgToday(new Date(), getActiveOrgTimezone()) }) => {
  const { t } = useTranslation('closeout');
  const may = usePermission();
  const roleName = useBuiltInRoleName();
  const { realRole, effectiveRole } = useEffectiveRole();
  const viewOnly = realRole !== effectiveRole;
  const query = useWorkOrderCloseoutItems(workOrderId);
  const closer = useWorkOrderCloser(workOrderId, status === 'Closed');
  const { attachDocument, completeItem, assignOwner } = useCloseoutItemMutations(workOrderId);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [doneOn, setDoneOn] = useState(today);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  // The rows name their attached documents from a read by id; the whole register is read when an item's drawer opens.
  const attachedIds = (query.data ?? []).flatMap((i) => (i.documentId ? [i.documentId] : []));
  const named = useWorkOrderDocuments(projectId, workOrderId, attachedIds, attachedIds.length > 0);
  const fullRegister = useDocuments(projectId, openId !== null);
  const documents = { data: fullRegister.data ?? named.data };

  const ownerOptions = useJobRoleOptions(t('admin.noOwner', 'No owner job role'));
  const title = t('title', 'Close-out checklist');
  if (isReadRefusal(query.error)) return <RecordSection title={title}><ListState variant="refused" quiet section={title} /></RecordSection>;
  if (query.isError) {
    return <RecordSection title={title}>
      <ListState variant="error" title={t('loadError', 'The close-out checklist could not be loaded.')} onRetry={() => void query.refetch()} />
    </RecordSection>;
  }
  const items = query.data;
  if (!items || items.length === 0) return footer ? <RecordSection title={title}>{footer}</RecordSection> : null;

  // An item's owner job role (2040) also records it; the rest follows the role rule.
  const canRecord = (item: { ownerJobRole?: string | null }) => !viewOnly && status === 'Issued' && may('transition', 'closeoutItem', { record: { owner_job_role: item.ownerJobRole } });
  const remaining = closeoutRemaining(items);
  const eligible = (documents.data ?? []).filter((d) => (d.status === 'Issued' || d.status === 'Approved') && Boolean(d.file_path));
  const titleOf = (id: string) => (documents.data ?? []).find((d) => d.id === id)?.title ?? t('document', 'Document');
  // #3143: the one item this row waits for, by name; position no longer holds anything back.
  const blockerOf = (item: WorkOrderCloseoutItem) => (item.dependsOnId ? items.find((i) => i.id === item.dependsOnId) ?? null : null);

  const explain = (err: unknown) => {
    const code = (err as { code?: string } | null)?.code ?? '';
    const known = REFUSALS[code];
    setRefusal(known ? t(known[0], known[1]) : t('refusal.generic', 'The item could not be saved. Try again.'));
  };
  const attach = async (itemId: string) => {
    const documentId = picked[itemId];
    if (!documentId) return;
    setRefusal(null);
    try { await attachDocument.mutateAsync({ itemId, documentId }); } catch (err) { explain(err); }
  };
  const complete = async (itemId: string) => {
    setRefusal(null);
    try { await completeItem.mutateAsync({ itemId, doneOn }); setOpenId(null); } catch (err) { explain(err); }
  };

  // Walk F12-2: the picker offers any issued project document; this names where those documents live and opens it.
  const register = items.some(canRecord)
    ? <Link to={`/projects/${encodeURIComponent(projectId)}/documents`} className="text-control font-medium text-primary-text hover:underline" data-testid="closeout-documents-link">{t('projectDocuments', 'Project documents')}</Link>
    : undefined;
  return <RecordSection title={title} actions={register}>
    <p className="text-control text-muted-foreground" data-testid="closeout-summary">
      {status === 'Closed'
        ? (closer.data?.closedAt
          ? t('closedBy', 'Closed {{date}} by {{name}}.', { date: formatIsoDay(closer.data.closedAt.slice(0, 10)), name: closer.data.closedByName ?? '—' })
          : t('closed', 'This work order is closed.'))
        : remaining > 0
        ? t('remaining', 'Required items not done: {{count}}. This work order closes only when every required item is done.', { count: remaining })
        : t('complete', 'Every required item is done. This work order can be closed.')}
    </p>
    {status !== 'Issued' && items.some((item) => !item.doneOn) && <ReasonLine className="mt-2" data-testid="closeout-not-issued">{t('notIssued', 'Items are completed while the work order is Issued. It is {{status}} now.', { status: statusLabel('workOrder', status, t) })}</ReasonLine>}
    {refusal && !openId && <p role="alert" className="mt-2 text-control text-destructive">{refusal}</p>}
    <ol aria-label={title} className="mt-3 divide-y divide-border" data-testid="closeout-items">
      {items.map((item, index) => {
        const age = closeoutItemAgeDays(item, today);
        const isCurrent = closeoutItemActionable(items, index);
        const blocker = !item.doneOn && !isCurrent ? blockerOf(item) : null;
        const overdue = isChecklistItemOverdue({ dueOn: item.dueOn, done: item.doneOn !== null }, today);
        const canOwner = !viewOnly && !item.doneOn && status === 'Issued' && may('edit', 'closeoutChecklist');
        const canAttach = canRecord(item) && !item.doneOn && !item.documentId;
        const canDone = isCurrent && canRecord(item) && Boolean(item.documentId);
        const hasButton = canOwner || canAttach || canDone;
        // The one item that waits for somebody says who, when it is not this person (#3845).
        const saysWho = isCurrent && !hasButton && !canRecord(item) && !viewOnly && status === 'Issued';
        const isOpen = openId === item.id;
        // The row is for scanning (which item, how old, due, done, its document); what changes it opens on the right.
        return <li key={item.id} aria-label={item.name} className="py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">
              <span className="mr-2 tabular-nums text-muted-foreground">{formatNumberExact(item.position)}</span>{item.name}
              <span className="ml-2 text-control font-normal text-muted-foreground">{item.required ? t('required', 'required') : t('optional', 'optional')}</span>
            </span>
            <span className="flex items-center gap-2 text-control">
              {age !== null && <span className="tabular-nums text-muted-foreground">{t('age', '{{count}} days', { count: age })}</span>}
              {item.dueOn !== null && (overdue
                ? <span data-testid={`closeout-overdue-${item.id}`} className="font-semibold text-warning-foreground">
                    {t('overdue', 'Overdue · due {{date}}', { date: formatIsoDay(item.dueOn) })}
                  </span>
                : !item.doneOn && <span data-testid={`closeout-due-${item.id}`} className="text-muted-foreground">
                    {t('due', 'Due {{date}}', { date: formatIsoDay(item.dueOn) })}
                  </span>)}
              <StatusPill variant={item.doneOn ? 'won' : isCurrent ? 'progress' : 'neutral'} wrap={false}>
                {item.doneOn
                  ? t('done', 'Done {{date}}', { date: formatIsoDay(item.doneOn) })
                  : isCurrent ? t('current', 'Current') : t('waiting', 'Waiting')}
              </StatusPill>
              {blocker && <span data-testid={`closeout-blocked-${item.id}`} className="text-muted-foreground">
                {t('waitsFor', 'Waits for {{item}}', { item: blocker.name })}
              </span>}
              {hasButton && <Button variant={canDone ? 'primary' : 'outline'} size="sm" aria-haspopup="dialog"
                aria-label={t('updateNamed', 'Update {{item}}', { item: item.name })} onClick={() => { setRefusal(null); setOpenId(item.id); }}>{t('update', 'Update')}</Button>}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-control">
            {item.documentId
              ? <Link to={`/projects/${encodeURIComponent(projectId)}/documents?open=${encodeURIComponent(item.documentId)}`}
                  className="font-medium text-primary-text hover:underline">{titleOf(item.documentId)}</Link>
              : <span className="text-muted-foreground">{t('notAttached', 'No document attached')}</span>}
            {item.doneOn && item.doneByName && <span className="text-muted-foreground">{t('doneBy', 'Marked done by {{name}}', { name: item.doneByName })}</span>}
          </div>
          {saysWho && <ReasonLine className="mt-1" data-testid={`closeout-who-${item.id}`}>{item.ownerJobRole
            ? t('rowWho', 'Only {{role}}, Finance, an Admin or the project manager completes this item.', { role: roleName(item.ownerJobRole) })
            : t('rowWhoNoOwner', 'Only Finance, an Admin or the project manager completes this item.')}</ReasonLine>}
          {isOpen && <Drawer open title={item.name} onClose={() => setOpenId(null)}>
            <div className="flex flex-col gap-5">
              <p className="text-control text-muted-foreground">{item.doneOn ? t('done', 'Done {{date}}', { date: formatIsoDay(item.doneOn) }) : isCurrent ? t('current', 'Current') : t('waitsFor', 'Waits for {{item}}', { item: blocker?.name ?? t('waiting', 'Waiting') })} · {item.required ? t('required', 'required') : t('optional', 'optional')}</p>
              {canOwner && <SelectField label={t('admin.owner', 'Owner job role')} value={item.ownerJobRole ?? ''} options={ownerOptions}
                onChange={(ownerRole) => { setRefusal(null); void assignOwner.mutateAsync({ itemId: item.id, ownerRole }).catch(explain); }} />}
              {item.documentId
                ? <Link to={`/projects/${encodeURIComponent(projectId)}/documents?open=${encodeURIComponent(item.documentId)}`}
                    className="text-control font-medium text-primary-text hover:underline">{titleOf(item.documentId)}</Link>
                : canAttach && <span className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-end">
                    <DocumentChoice
                      label={t('projectDocuments', 'Project documents')}
                      placeholder={t('pick', 'Choose a project document')}
                      value={picked[item.id] ?? ''}
                      onChange={(v) => setPicked((p) => ({ ...p, [item.id]: v }))}
                      documents={eligible} className="min-w-0 flex-1" />
                    <Button variant="outline" size="sm" disabled={!picked[item.id] || attachDocument.isPending}
                      aria-label={t('attachTo', 'Attach to {{item}}', { item: item.name })}
                      onClick={() => void attach(item.id)}>{t('attach', 'Attach')}</Button>
                  </span>}
              {isCurrent && canRecord(item) && <div className="flex flex-col gap-3 border-t border-border pt-4">
                {!item.documentId && <p className="text-control text-muted-foreground">{t('refusal.documentMissing', 'Attach a document before marking this item done.')}</p>}
                <DateField label={t('doneOn', 'Done on')} value={doneOn} max={today} onChange={setDoneOn} />
                <div><Button variant="primary" size="sm" disabled={completeItem.isPending || !item.documentId}
                  aria-label={t('markDoneNamed', 'Mark {{item}} done', { item: item.name })}
                  onClick={() => void complete(item.id)}>{t('markDone', 'Mark done')}</Button></div>
              </div>}
              {refusal && <p role="alert" className="text-control text-destructive">{refusal}</p>}
            </div>
          </Drawer>}
        </li>;
      })}
    </ol>
    {footer}
  </RecordSection>;
};

/**
 * Renders nothing outside the auth and query providers (the page's own read-only tests mount it bare), and nothing when
 * the work order has no checklist: an organisation without a list sees the record page exactly as before.
 */
export const CloseoutSection: React.FC<CloseoutSectionProps> = (props) => {
  const auth = useContext(AuthContext);
  if (!auth) return null;
  return <CloseoutBody {...props} />;
};

export default CloseoutSection;
