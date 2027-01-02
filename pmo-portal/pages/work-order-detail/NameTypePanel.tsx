import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { ConfirmDialog } from '@/src/components/blocks/dialogs/ConfirmDialog';
import { Icon } from '@/src/components/blocks/Icon';
import { ReasonLine } from '@/src/components/blocks/ReasonLine';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { useToast } from '@/src/components/blocks/Toast';
import { SHORT_NAME_MAX, WorkOrderNameTypeFields } from '@/src/components/WorkOrderListsProvider';
import { usePermission } from '@/src/auth/usePermission';
import { useWorkOrderLists, WORK_ORDER_LISTS_KEY } from '@/src/hooks/useWorkOrderLists';
import { useWorkOrderMutations } from '@/src/hooks/useWorkOrders';
import { parseRefusal } from '@/src/lib/refusals';
import { PlacementRow } from './PlacementRow';

export interface NameTypeValues {
  woNumber: string | null;
  shortName: string | null;
  typeId: string | null;
  typeLabel: string | null;
}
interface NameTypePanelProps extends NameTypeValues { workOrderId: string; projectId: string }

type Field = 'shortName' | 'type';
/** Why the last save was refused: the type was archived meanwhile, the right is gone, or it did not arrive. */
type Failure = 'archived' | 'denied' | 'failed';

const NAME_ID = 'wo-name-type-short-name';
const TYPE_ID = 'wo-name-type-type';
const ALERT_ID = 'wo-name-type-alert';

const failureOf = (err: unknown): Failure => {
  if (parseRefusal(err)?.code === 'WO_TYPE_ARCHIVED') return 'archived';
  return (err as { code?: unknown } | null)?.code === '42501' ? 'denied' : 'failed';
};

const NameTypeDialog: React.FC<NameTypePanelProps & { focus: Field; onClose: () => void }> = ({ workOrderId, projectId, focus, onClose, ...current }) => {
  const { t } = useTranslation('workOrders');
  const toast = useToast();
  const qc = useQueryClient();
  const { setNameType } = useWorkOrderMutations(projectId);
  const { types = [], liveTypes = [] } = useWorkOrderLists();
  // What the person opened. A change somebody else saves meanwhile must not turn an untouched field into a change.
  const [saved] = useState(current);
  const [shortName, setShortName] = useState(saved.shortName ?? '');
  const [typeId, setTypeId] = useState(saved.typeId);
  const [attempted, setAttempted] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const sending = useRef(false);
  const alert = useRef<HTMLDivElement>(null);
  const saving = setNameType.isPending;

  const name = shortName.trim();
  const length = [...name].length; // characters, as the database counts them
  const tooLong = attempted && length > SHORT_NAME_MAX;
  const change = {
    ...(shortName !== (saved.shortName ?? '') && (name || null) !== (saved.shortName ?? null) ? { shortName: name || null } : {}),
    ...(typeId !== saved.typeId ? { workOrderTypeId: typeId } : {}),
  };
  const changed = Object.keys(change).length > 0;

  const archivedWord = t('nameType.archived', 'Archived');
  const chosen = types.find((entry) => entry.id === typeId);
  const chosenLabel = chosen?.label ?? (typeId === saved.typeId ? saved.typeLabel : null);
  // The type the work order already names stays on offer, first, for as long as it is the chosen one.
  const keepsOwnType = typeId !== null && typeId === saved.typeId && !liveTypes.some((entry) => entry.id === typeId);
  const options = [
    ...(keepsOwnType ? [{ value: typeId, label: chosenLabel ?? '', ...(chosen?.archived_at ? { badges: [archivedWord], neutralBadges: true } : {}) }] : []),
    ...liveTypes.map((entry) => ({ value: entry.id, label: entry.label })),
  ];

  // The save button was off while saving, so the keyboard starts again at the reason.
  useEffect(() => { if (failure) alert.current?.focus(); }, [failure]);

  const focusName = () => document.getElementById(NAME_ID)?.focus();
  const save = async () => {
    if (sending.current || failure === 'denied' || !changed) return;
    if (length > SHORT_NAME_MAX) { setAttempted(true); focusName(); return; }
    sending.current = true;
    setFailure(null);
    try {
      await setNameType.mutateAsync({ id: workOrderId, ...change });
      toast.toast(t('nameType.saved', 'Short name and type saved'), undefined, 'success');
      onClose();
    } catch (err) {
      const why = failureOf(err);
      if (why === 'archived') void qc.invalidateQueries({ queryKey: [WORK_ORDER_LISTS_KEY] });
      setFailure(why);
    } finally {
      sending.current = false;
    }
  };

  const message = tooLong
    ? {
      title: t('nameType.cannotSave', 'Cannot save yet'),
      rest: <><a href={`#${NAME_ID}`} className="font-medium underline underline-offset-4" onClick={(e) => { e.preventDefault(); focusName(); }}>{t('nameType.shortName', 'Short name')}</a>{' '}{t('nameType.atMost', 'at most {{max}} characters', { max: SHORT_NAME_MAX })}</>,
    }
    : failure === 'archived'
      ? { title: t('nameType.typeArchived', 'This type is archived.'), rest: t('nameType.typeArchivedRest', 'Choose another type. Nothing has changed.') }
      : failure === 'denied'
        ? { title: t('nameType.denied', 'You can no longer change this.'), rest: t('nameType.deniedRest', 'Ask an Admin or project manager. Nothing has changed.') }
        : failure === 'failed'
          ? { title: t('nameType.failed', 'Could not save.'), rest: t('nameType.failedRest', 'Nothing has changed. Check the connection and try again.') }
          : null;

  return (
    <ConfirmDialog
      open
      plainSheetOnMobile
      title={t('nameType.dialogTitle', 'Change short name and type')}
      confirmLabel={saving ? t('nameType.saving', 'Saving…') : failure === 'failed' ? t('nameType.tryAgain', 'Try again') : t('nameType.save', 'Save')}
      confirmDisabled={!changed || failure === 'denied'}
      loading={saving}
      initialFocus={() => document.getElementById(focus === 'type' ? TYPE_ID : NAME_ID) ?? document.getElementById(NAME_ID)}
      onConfirm={() => void save()}
      onCancel={onClose}
      description={
        <form noValidate className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          {saved.woNumber && <p className="text-muted-foreground">{t('nameType.number', 'Work order {{number}}', { number: saved.woNumber })}</p>}
          {message && (
            <StatusNotice ref={alert} id={ALERT_ID} role="alert" tabIndex={-1} tone="error" layout="row" className="text-control">
              <Icon name="alert" aria-hidden className="mt-0.5 size-4 shrink-0" />
              <div className="min-w-0"><strong className="font-semibold">{message.title}</strong>{' '}<span className="block">{message.rest}</span></div>
            </StatusNotice>
          )}
          <WorkOrderNameTypeFields
            disabled={saving}
            words={{
              shortName: t('nameType.shortName', 'Short name'),
              helper: t('nameType.helper', 'Short name up to {{max}} characters.', { max: SHORT_NAME_MAX }),
              type: t('nameType.type', 'Type'),
              noType: t('nameType.noType', 'No type'),
            }}
            shortName={{
              id: NAME_ID, value: shortName, onChange: setShortName,
              error: tooLong ? t('nameType.tooLong', 'Short name has at most {{max}} characters (now {{now}}).', { max: SHORT_NAME_MAX, now: length }) : undefined,
            }}
            type={liveTypes.length > 0 || typeId !== null ? {
              id: TYPE_ID, value: typeId ?? '', options,
              selected: typeId !== null ? { value: typeId, label: chosenLabel ?? '' } : null,
              valueTag: chosen?.archived_at ? <StatusBadge>{archivedWord}</StatusBadge> : undefined,
              onChange: (value) => { setTypeId(value || null); setFailure((why) => (why === 'archived' ? null : why)); },
              // The alert above carries the words; the field is marked and points at them.
              ...(failure === 'archived' ? { error: t('nameType.typeArchived', 'This type is archived.'), errorId: ALERT_ID } : {}),
            } : undefined}
          />
          <p className="text-muted-foreground">{t('nameType.note', 'Value, dates and billing do not change. The change goes to History.')}</p>
          {/* The visible Save sits in the dialog's own bar; this one lets Enter in the name save too. */}
          <button type="submit" hidden />
        </form>
      }
    />
  );
};

/** #3952: the short name and the type of a work order, at every status. They are changed here and not in the draft form once it is issued. */
export const NameTypePanel: React.FC<NameTypePanelProps> = (props) => {
  const { shortName, typeId, typeLabel } = props;
  const { t } = useTranslation('workOrders');
  const mayEdit = usePermission()('edit', 'workOrderNameType');
  const { types = [], liveTypes = [] } = useWorkOrderLists();
  const [editing, setEditing] = useState<Field | null>(null);
  const showType = liveTypes.length > 0 || Boolean(typeId);
  if (!mayEdit && !shortName && !showType) return null;
  const notSet = t('scope.notSet', 'Not set');
  const link = (field: Field, set: boolean) => (mayEdit
    ? { onOpen: () => setEditing(field), linkText: set ? t('scope.change', 'Change') : t('scope.setUp', 'Set up') } : {});
  return (
    <div className="not-last:mb-[var(--space-panel-gap)]">
      <RecordSection title={t('nameType.title', 'Short name and type')} data-testid="wo-name-type">
        <dl className="text-control">
          <PlacementRow inline label={t('nameType.shortName', 'Short name')} {...link('shortName', Boolean(shortName))}>{shortName || notSet}</PlacementRow>
          {showType && <PlacementRow inline label={t('nameType.type', 'Type')} {...link('type', Boolean(typeId))}>
            {typeId ? <span className="flex flex-wrap items-center gap-x-2">
              {typeLabel}
              {types.find((entry) => entry.id === typeId)?.archived_at && <StatusBadge>{t('nameType.archived', 'Archived')}</StatusBadge>}
            </span> : notSet}
          </PlacementRow>}
        </dl>
        {!mayEdit && <div className="-mx-[var(--space-content-inset)] mt-3 border-t border-border px-[var(--space-content-inset)] pt-3">
          <ReasonLine>{t('nameType.readOnly', 'Only an Admin, Executive, Project Manager, Finance member or site engineer changes the short name and type.')}</ReasonLine>
        </div>}
      </RecordSection>
      {editing && <NameTypeDialog {...props} focus={editing} onClose={() => setEditing(null)} />}
    </div>
  );
};
