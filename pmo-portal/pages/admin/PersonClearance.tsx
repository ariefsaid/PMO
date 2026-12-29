import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { RecordHeader } from '@/src/components/templates/RecordHeader';
import { RecordShell } from '@/src/components/templates/RecordShell';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { FormGrid, type SubmitError } from '@/src/components/blocks/form';
import { DateField, SelectField, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill, type StatusVariant } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { SelectionActionBar } from '@/src/components/blocks/SelectionActionBar';
import { MobileActionBar } from '@/src/components/templates/MobileActionBar';
import { FileInput } from '@/src/components/blocks/FileInput';
import { CanWrite, usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { ExpiryDocumentForm } from '@/pages/equipment/ExpiryDocumentsCard';
import { useDocumentTypes, usePerson } from '@/src/hooks/useDocumentExpiry';
import { clearanceFileUrl, useClearanceStateMutations, usePersonChecklist, usePersonClearanceDue, usePersonClearanceSummary } from '@/src/hooks/useClearance';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { safeTrack, trackJobStarted } from '@/src/lib/analytics';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { clearanceDueByItem } from '@/src/lib/checklistDue';
import { formatCalendarDayInTimeZone, formatIsoDay } from '@/src/lib/format';
import { EXPIRY_ATTACHMENT_ACCEPT } from '@/src/lib/db/documentExpiry';
import { getActiveOrgTimezone } from '@/src/lib/locale/activeLocale';
import type { ClearanceState, PersonChecklistRow } from '@/src/lib/repositories/clearance';

const STATE_VARIANT: Record<ClearanceState, StatusVariant> = { done: 'won', expiring: 'warn', expired: 'overdue', missing: 'neutral', waiting: 'warn' };
/** A row the checklist can record in bulk: its own dates (not a document's), and not already done (#3159). */
const isOpen = (r: PersonChecklistRow) => !r.document_type_id && (r.state === 'missing' || r.state === 'waiting' || r.state === 'expired');
const today = () => formatCalendarDayInTimeZone(new Date(), getActiveOrgTimezone());

/** Record or correct one item: done (a date, optional expiry), or waiting (an expected date or a reason); the client's reference and a proof file. */
const StateForm: React.FC<{ personId: string; row: PersonChecklistRow; onClose: () => void; onRemove?: () => void }> = ({ personId, row, onClose, onRemove }) => {
  const { t } = useTranslation('administration');
  const { toast } = useToast();
  const { save, upload } = useClearanceStateMutations(personId);
  const [status, setStatus] = useState<'done' | 'waiting'>(row.state === 'waiting' ? 'waiting' : 'done');
  // The date done starts as today on the organisation calendar; an existing record keeps its own.
  const [doneOn, setDoneOn] = useState(row.done_on ?? today());
  const [expiresOn, setExpiresOn] = useState(row.expires_on ?? '');
  const [expectedOn, setExpectedOn] = useState(row.expected_on ?? '');
  const [note, setNote] = useState(row.note ?? '');
  const [reference, setReference] = useState(row.reference ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [doneError, setDoneError] = useState<string>();
  const [expiryError, setExpiryError] = useState<string>();
  const [waitError, setWaitError] = useState<string>();
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const waiting = status === 'waiting';

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setDoneError(undefined); setExpiryError(undefined); setWaitError(undefined);
    if (waiting && !expectedOn && !note.trim()) { setWaitError(t('clearance.person.errWaiting', 'Give an expected date or a reason')); return; }
    if (!waiting && !doneOn) { setDoneError(t('clearance.person.errDone', 'Enter the date it was done')); return; }
    if (!waiting && expiresOn && expiresOn < doneOn) { setExpiryError(t('clearance.person.errExpiry', 'The expiry date cannot be before the date done')); return; }
    (async () => {
      const filePath = file ? await upload.mutateAsync(file) : row.file_path;
      await save.mutateAsync({ itemId: row.item_id, input: {
        done_on: waiting ? null : doneOn, expires_on: waiting ? null : expiresOn || null, note: note.trim() || null,
        expected_on: waiting ? expectedOn || null : null, reference: reference.trim() || null, file_path: filePath,
      } });
    })()
      .then(() => { toast(t('clearance.person.saved', 'Saved'), undefined, 'success'); onClose(); })
      .catch((err: unknown) => { const c = classifyMutationError(err); setSubmitError({ headline: c.headline, detail: c.detail }); });
  };

  return (
    <EntityFormModal open title={row.name} submitLabel={t('clearance.person.save', 'Save')} onSubmit={submit} onClose={onClose}
      loading={save.isPending || upload.isPending} dirty submitError={submitError}>
      <FormGrid>
        <SelectField label={t('clearance.person.status', 'Status')} value={status} onChange={(v) => setStatus(v === 'waiting' ? 'waiting' : 'done')}
          options={[{ value: 'done', label: t('clearance.state.done', 'Done') }, { value: 'waiting', label: t('clearance.state.waiting', 'Waiting') }]} />
        {waiting
          ? <DateField label={t('clearance.person.expectedOn', 'Expected on')} value={expectedOn} onChange={setExpectedOn} error={waitError} />
          : <>
              <DateField label={t('clearance.person.doneOn', 'Date done')} required value={doneOn} onChange={setDoneOn} error={doneError} />
              <DateField label={t('clearance.person.expiresOn', 'Expires on (optional)')} value={expiresOn} onChange={setExpiresOn} error={expiryError} />
            </>}
        <TextField id="clearance-reference" label={t('clearance.person.reference', 'Client reference (optional)')} value={reference} onChange={setReference} maxLength={100} />
        <TextField id="clearance-note" label={t('clearance.person.note', 'Note (optional)')} value={note} onChange={setNote} maxLength={200}
          helper={t('clearance.person.noteHelp', 'Keep it short. Do not record medical detail here.')} />
        <div className="col-span-full">
          <label htmlFor="clearance-file" className="mb-1 block text-sm font-medium">{t('clearance.person.file', 'Proof file')}</label>
          <FileInput id="clearance-file" accept={EXPIRY_ATTACHMENT_ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <p className="mt-1 text-sm text-muted-foreground">
            {row.file_path && !file ? t('clearance.person.fileKeep', 'A file is attached. Choose another to replace it.') : t('clearance.person.fileHelp', 'PDF or image, up to 5 MB.')}
          </p>
        </div>
      </FormGrid>
      {onRemove && (
        <div className="mt-4 border-t border-border pt-3">
          <Button variant="ghost" type="button" onClick={onRemove}>{t('clearance.person.remove', 'Remove')}</Button>
        </div>
      )}
    </EntityFormModal>
  );
};

/** One dialog for several items: the same date done, expiry and note on each (#3159). */
const BulkForm: React.FC<{ personId: string; itemIds: string[]; onClose: (saved: boolean) => void }> = ({ personId, itemIds, onClose }) => {
  const { t } = useTranslation('administration');
  const { toast } = useToast();
  const { saveMany } = useClearanceStateMutations(personId);
  const [doneOn, setDoneOn] = useState(today());
  const [expiresOn, setExpiresOn] = useState('');
  const [note, setNote] = useState('');
  const [doneError, setDoneError] = useState<string>();
  const [expiryError, setExpiryError] = useState<string>();
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null); setDoneError(undefined); setExpiryError(undefined);
    if (!doneOn) { setDoneError(t('clearance.person.errDone', 'Enter the date it was done')); return; }
    if (expiresOn && expiresOn < doneOn) { setExpiryError(t('clearance.person.errExpiry', 'The expiry date cannot be before the date done')); return; }
    saveMany.mutateAsync({ itemIds, input: { done_on: doneOn, expires_on: expiresOn || null, note: note.trim() || null, expected_on: null } })
      .then(() => { toast(t('clearance.person.saved', 'Saved'), undefined, 'success'); onClose(true); })
      .catch((err: unknown) => { const c = classifyMutationError(err); setSubmitError({ headline: c.headline, detail: c.detail }); });
  };

  return (
    <EntityFormModal open title={t('clearance.person.recordMany', 'Record {{count}} items', { count: itemIds.length })} submitLabel={t('clearance.person.save', 'Save')}
      onSubmit={submit} onClose={() => onClose(false)} loading={saveMany.isPending} dirty submitError={submitError}>
      <FormGrid>
        <DateField label={t('clearance.person.doneOn', 'Date done')} required value={doneOn} onChange={setDoneOn} error={doneError} />
        <DateField label={t('clearance.person.expiresOn', 'Expires on (optional)')} value={expiresOn} onChange={setExpiresOn} error={expiryError} />
        <TextField id="clearance-bulk-note" label={t('clearance.person.note', 'Note (optional)')} value={note} onChange={setNote} maxLength={200}
          helper={t('clearance.person.noteHelp', 'Keep it short. Do not record medical detail here.')} />
      </FormGrid>
    </EntityFormModal>
  );
};

/** One person's cleared-for-site checklist (#2707). The state and the cleared answer come from the database. */
export default function PersonClearance() {
  const { t } = useTranslation('administration');
  const navigate = useNavigate();
  const clearancePath = useLocation().pathname.startsWith('/administration/') ? '/administration/clearance' : '/clearance';
  const { personId = '' } = useParams();
  const { toast } = useToast();
  const enabled = useOrgSwitch('clearance');
  const person = usePerson(personId);
  const checklist = usePersonChecklist(personId, enabled.data === true);
  // Only this person's rows: the summary waits for the switch like the checklist (a switched-off page shows neither).
  const summary = usePersonClearanceSummary(personId, enabled.data === true);
  // The due day and the overdue answer are the database's (#2800, `person_clearance_due`), for this person only; opened
  // from the people list, its batch is reused.
  const due = usePersonClearanceDue(personId, enabled.data === true);
  const dueByItem = useMemo(() => clearanceDueByItem(due.data ?? [], personId), [due.data, personId]);
  const { clear } = useClearanceStateMutations(personId);
  const [editing, setEditing] = useState<PersonChecklistRow | null>(null);
  const [clearing, setClearing] = useState<PersonChecklistRow | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState(false);
  const [addingType, setAddingType] = useState<string | null>(null);
  const wide = useIsDesktop(640);
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  // Whether a missing document can be added here depends on its type: a medical one needs the medical right (#3856).
  const types = useDocumentTypes('person', (checklist.data ?? []).some((r) => r.document_type_id && !r.expires_on));
  const mayAddDocument = (typeId: string) => {
    const type = types.data?.find((x) => x.id === typeId);
    return Boolean(type) && may('create', 'expiryDocument', { record: { kind: 'person', medical: type?.is_medical, viewOnly: realRole !== effectiveRole } });
  };
  const openFile = (path: string) => clearanceFileUrl(path)
    .then((url) => { window.open(url, '_blank', 'noopener'); })
    .catch((err: unknown) => { const c = classifyMutationError(err); toast(c.headline, c.detail, 'error'); });

  const stateLabel: Record<ClearanceState, string> = {
    done: t('clearance.state.done', 'Done'),
    expiring: t('clearance.state.expiring', 'Expiring soon'),
    expired: t('clearance.state.expired', 'Expired'),
    missing: t('clearance.state.missing', 'Not done'),
    waiting: t('clearance.state.waiting', 'Waiting'),
  };

  if (enabled.isPending || person.isPending) return <ListState variant="loading" rows={3} />;
  if (enabled.isError || person.isError) return <ListState variant="error" title={t('clearance.person.loadError', 'This checklist could not be loaded.')} onRetry={() => { void enabled.refetch(); void person.refetch(); }} />;
  if (!enabled.data) return <ListState variant="empty" title={t('clearance.off.title', 'The clearance checklist is not turned on')} sub={t('clearance.off.sub', 'An Admin can turn it on under Modules, in People and crews.')} />;
  if (!person.data) return <ListState variant="empty" title={t('clearance.person.notFound', 'This person was not found')} sub={t('clearance.person.notFoundSub', 'They may have been archived, or you may not have access.')} />;

  const cleared = summary.data?.find((s) => s.person_id === personId)?.cleared === true;
  const sectionLabel = t('clearance.person.heading', 'Cleared-for-site checklist');
  const openIds = (checklist.data ?? []).filter(isOpen).map((r) => r.item_id);
  const pickedIds = openIds.filter((id) => picked.has(id));
  const togglePick = (id: string, on: boolean) => setPicked((prev) => { const next = new Set(prev); if (on) next.add(id); else next.delete(id); return next; });
  const recordSelected = <Button size="sm" className="max-sm:min-h-11" onClick={() => setBulk(true)}>{t('clearance.person.recordSelected', 'Record {{count}} selected', { count: pickedIds.length })}</Button>;
  return (
    // #3279: the same record anatomy as every other record — a trail read from data, the header
    // band, and (rule 10) no tab bar while the checklist is the record's only section.
    <RecordShell
      parentInBreadcrumb
      trail={[{ label: t('clearance.navLabel', 'Clearance'), href: clearancePath }, { label: person.data.code || person.data.name }]}
      header={(
        <RecordHeader name={person.data.name}
          status={summary.isError ? <ListState variant="error" title={t('administration:orgSwitch.loadError', 'This setting could not be loaded.')} onRetry={() => void summary.refetch()} /> : summary.isPending ? <ListState variant="loading" rows={1} /> : <StatusPill variant={cleared ? 'won' : 'warn'}>{cleared ? t('clearance.cleared', 'Cleared') : t('clearance.notCleared', 'Not cleared')}</StatusPill>}
          meta={!wide && checklist.data?.length ? t('clearance.person.progress', '{{done}} of {{count}} done', { done: checklist.data.filter((r) => r.state === 'done' || r.state === 'expiring').length, count: checklist.data.length }) : undefined} />
      )}
      items={[{ value: 'checklist', label: sectionLabel }]}
      value="checklist"
      onChange={() => undefined}
      ariaLabel={sectionLabel}
      idBase={`clearance-${personId}`}
      back={{ label: t('clearance.navLabel', 'Clearance'), onBack: () => navigate(clearancePath), testId: 'clearance-back' }}
    >
      <RecordSection title={sectionLabel} headingId="clearance-checklist-heading" className="mt-4">
        {checklist.isError || due.isError ? <ListState variant="error" title={t('clearance.person.loadError', 'This checklist could not be loaded.')} onRetry={() => { void checklist.refetch(); void due.refetch(); }} />
          : checklist.isPending ? <ListState variant="loading" rows={4} />
          : checklist.data.length === 0 ? (
            <ListState variant="empty" title={t('clearance.person.emptyTitle', 'No checklist items yet')}
              sub={t('clearance.person.emptySub', 'An Admin lists what a person needs under Clearance; the items then appear here.')} />
          ) : (
            <>
            {openIds.length > 1 && (
              <CanWrite action="edit" entity="personClearance">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <Checkbox checked={pickedIds.length === 0 ? false : pickedIds.length === openIds.length ? true : 'mixed'}
                    onChange={(on) => setPicked(on ? new Set(openIds) : new Set())} label={t('clearance.person.selectAll', 'Select all open items')}>
                    {t('clearance.person.selectAll', 'Select all open items')}
                  </Checkbox>
                  {pickedIds.length > 0 && (wide ? recordSelected : createPortal(
                    <MobileActionBar dock="phone">
                      <SelectionActionBar label={t('clearance.person.selectedCount', '{{total}} selected', { total: pickedIds.length })} summary={t('clearance.person.selectedCount', '{{total}} selected', { total: pickedIds.length })}>{recordSelected}</SelectionActionBar>
                    </MobileActionBar>, document.body))}
                </div>
              </CanWrite>
            )}
            <ul className="divide-y divide-border">
              {checklist.data.map((row) => {
                const itemDue = dueByItem.get(row.item_id);
                const hasRecord = Boolean(row.done_on) || row.state === 'waiting';
                return (
                <li key={row.item_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  {isOpen(row) && openIds.length > 1 && (
                    <CanWrite action="edit" entity="personClearance">
                      <Checkbox checked={picked.has(row.item_id)} onChange={(on) => togglePick(row.item_id, on)} label={t('clearance.person.select', 'Select {{name}}', { name: row.name })} />
                    </CanWrite>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="break-words font-medium">{row.name}{!row.is_required && <span className="ml-2 text-control font-normal text-muted-foreground">{t('clearance.items.optionalTag', 'Optional')}</span>}</p>
                    {row.document_type_id && (
                      <p className="text-control text-muted-foreground">
                        {row.expires_on
                          ? t('clearance.person.fromDocument', 'From the {{type}} document', { type: row.document_type_name ?? '' })
                          : t('clearance.person.noDocument', 'No {{type}} document yet.', { type: row.document_type_name ?? '' })}
                      </p>
                    )}
                    {(row.done_on || (row.document_type_id && row.expires_on)) && (
                      <p className="text-control text-muted-foreground">
                        {row.done_on && t('clearance.person.doneLine', 'Done {{date}}', { date: formatIsoDay(row.done_on) })}
                        {row.done_on && row.expires_on ? ' · ' : ''}
                        {row.expires_on && t('clearance.person.expiresLine', 'Expires {{date}}', { date: formatIsoDay(row.expires_on) })}
                      </p>
                    )}
                    {row.expected_on && <p className="text-control text-muted-foreground">{t('clearance.person.expectedLine', 'Expected {{date}}', { date: formatIsoDay(row.expected_on) })}</p>}
                    {row.reference && <p className="break-words text-control text-muted-foreground">{t('clearance.person.referenceLine', 'Reference {{reference}}', { reference: row.reference })}</p>}
                    {row.note && <p className="break-words text-control text-muted-foreground">{row.note}</p>}
                    {itemDue && (itemDue.overdue
                      ? <p data-testid={`clearance-overdue-${row.item_id}`} className="text-control font-semibold text-warning-foreground">
                          {t('clearance.person.overdue', 'Overdue · due {{date}}', { date: formatIsoDay(itemDue.dueOn) })}
                        </p>
                      : <p data-testid={`clearance-due-${row.item_id}`} className="text-control text-muted-foreground">
                          {t('clearance.person.due', 'Due {{date}}', { date: formatIsoDay(itemDue.dueOn) })}
                        </p>)}
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusPill variant={STATE_VARIANT[row.state]}>{stateLabel[row.state]}</StatusPill>
                    {row.file_path && (
                      <Button variant="ghost" size="sm" aria-label={t('clearance.person.openFileLabel', 'Open file {{name}}', { name: row.name })} onClick={() => void openFile(row.file_path as string)}>
                        {t('clearance.person.openFile', 'Open file')}
                      </Button>
                    )}
                    {row.document_type_id && !row.expires_on && types.isLoading ? null : row.document_type_id && !row.expires_on && mayAddDocument(row.document_type_id) ? (
                      <Button variant="outline" size="sm" aria-label={t('clearance.person.documentLabel', '{{action}} {{name}}', { action: t('clearance.person.addDocument', 'Add the document'), name: row.document_type_name ?? row.name })}
                        onClick={() => { safeTrack(() => { trackJobStarted('CF-EQ-5'); trackJobStarted('CF-HR-2'); }); setAddingType(row.document_type_id); }}>
                        {t('clearance.person.addDocument', 'Add the document')}
                      </Button>
                    ) : row.document_type_id ? (
                      <Link to={`/people/${personId}`} className="text-control underline-offset-2 hover:underline"
                        aria-label={t('clearance.person.documentLabel', '{{action}} {{name}}', { action: row.expires_on ? t('clearance.person.openDocument', 'Open the document') : t('clearance.person.addDocument', 'Add the document'), name: row.document_type_name ?? row.name })}>
                        {row.expires_on ? t('clearance.person.openDocument', 'Open the document') : t('clearance.person.addDocument', 'Add the document')}
                      </Link>
                    ) : (
                      <CanWrite action="edit" entity="personClearance">
                        <Button variant="outline" size="sm" aria-label={t('clearance.person.editLabel', '{{action}} {{name}}', { action: hasRecord ? t('clearance.person.edit', 'Edit') : t('clearance.person.record', 'Record'), name: row.name })} onClick={() => setEditing(row)}>{hasRecord ? t('clearance.person.edit', 'Edit') : t('clearance.person.record', 'Record')}</Button>
                      </CanWrite>
                    )}
                  </div>
                </li>
                );
              })}
            </ul>
            </>
          )}
      </RecordSection>
      {addingType && <ExpiryDocumentForm kind="person" subjectId={personId} subjectName={person.data.name} newTypeId={addingType} onClose={() => setAddingType(null)} />}
      {bulk && <BulkForm personId={personId} itemIds={pickedIds} onClose={(saved) => { setBulk(false); if (saved) setPicked(new Set()); }} />}
      {editing && <StateForm personId={personId} row={editing} onClose={() => setEditing(null)} onRemove={editing.done_on || editing.state === 'waiting' ? () => { setClearing(editing); setEditing(null); } : undefined} />}
      {clearing && (
        <ConfirmDialog open title={t('clearance.person.removeTitle', 'Remove this date?')}
          description={t('clearance.person.removeBody', 'The item goes back to not done for this person.')}
          confirmLabel={t('clearance.person.remove', 'Remove')} cancelLabel={t('clearance.cancel', 'Cancel')} tone="destructive"
          onCancel={() => setClearing(null)}
          onConfirm={() => {
            clear.mutateAsync(clearing.item_id)
              .then(() => toast(t('clearance.person.removed', 'Date removed'), undefined, 'success'))
              .catch((err: unknown) => toast(classifyMutationError(err).headline, undefined, 'error'))
              .finally(() => setClearing(null));
          }} />
      )}
    </RecordShell>
  );
}
