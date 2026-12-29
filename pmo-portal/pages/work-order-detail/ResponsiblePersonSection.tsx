import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { SelectField } from '@/src/components/blocks/fields';
import { ReasonLine } from '@/src/components/blocks/ReasonLine';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { useResponsibleCandidates, useSetResponsiblePerson, useWorkOrderResponsiblePerson } from '@/src/hooks/useWorkOrderResponsible';
import { isReadRefusal } from '@/src/lib/isReadRefusal';
import { useRefusalLine } from '@/src/lib/refusals';
import { hasLeft, offerablePeople } from '@/src/lib/assignablePeople';

/**
 * The work order's responsible person: the site engineer the usage warning goes to (usage-warning spec FR-UW-010..012).
 * The roles the server lets set it can change it; everyone else reads it and sees who those roles are. Empty means the warning goes to the project manager.
 */
export const ResponsiblePersonSection: React.FC<{
  workOrderId: string;
  /** The value the work order's own record read already carries: no second read, and the candidate list is read only when it is needed. Left out, the section reads both itself. */
  responsiblePersonId?: string | null;
  /** The record's own embed of that person (name and status): it shows the name with no list read. */
  responsiblePerson?: { full_name: string | null; status: string } | null;
}> = ({ workOrderId, responsiblePersonId, responsiblePerson }) => {
  const { t } = useTranslation('workOrders');
  const may = usePermission();
  // The server names four roles that may set it (1860); an Engineer who may edit the order is not one of them.
  const canEdit = may('edit', 'workOrderResponsible');
  const fromRecord = responsiblePersonId !== undefined;
  const own = useWorkOrderResponsiblePerson(workOrderId, !fromRecord);
  const current = fromRecord ? { data: responsiblePersonId, isError: false, error: null, isFetching: false, refetch: () => Promise.resolve() } : own;
  // A named person the record cannot name needs the list to show their name, an editor needs it to choose from; an order with nobody named is not read until an editor opens the choice.
  const [opened, setOpened] = useState(false);
  const recordPerson = responsiblePersonId != null && responsiblePerson?.full_name ? { id: responsiblePersonId, name: responsiblePerson.full_name, status: responsiblePerson.status } : null;
  const people = useResponsibleCandidates(!fromRecord || (responsiblePersonId != null && !recordPerson) || opened);
  const set = useSetResponsiblePerson(workOrderId);
  const refusal = useRefusalLine();
  if (isReadRefusal(current.error) || isReadRefusal(people.error)) return <RecordSection title={t('responsible.title', 'Responsible person')} subline={t('recordFrame.responsible', 'The person responsible for this work order.')}><ListState variant="refused" quiet section={t('responsible.title', 'Responsible person')} /></RecordSection>;
  if (current.isError || people.isError) return <RecordSection title={t('responsible.title', 'Responsible person')} subline={t('recordFrame.responsible', 'The person responsible for this work order.')}><ListState variant="error" title={t('common:ui.listState.readError')} onRetry={() => { if (current.isError && !current.isFetching) void current.refetch(); if (people.isError && !people.isFetching) void people.refetch(); }} /></RecordSection>;
  if (current.data === undefined) return null;
  // #3404: a person who has left is never offered, but the one this work order already names stays visible, marked inactive.
  const options = people.data === undefined && recordPerson ? [recordPerson] : offerablePeople(people.data ?? [], current.data);
  const inactiveLabel = t('responsible.personInactive', 'Inactive');
  const labelOf = (o: { id: string; name: string; status: string }) => hasLeft(o) ? `${o.name} · ${inactiveLabel}` : o.name;
  const currentPerson = options.find((o) => o.id === current.data);
  // A saved person the list has not named (yet) is never "Not set" and never a raw id: say loading, or unavailable once the list has answered.
  const unresolved = current.data != null && !currentPerson;
  const unresolvedLabel = people.data === undefined ? t('responsible.loading', 'Loading the site engineer…') : t('responsible.unavailable', 'The saved site engineer is not available to show.');
  return (
    <RecordSection title={t('responsible.title', 'Responsible person')} subline={t('recordFrame.responsible', 'The person responsible for this work order.')} data-testid="wo-responsible-person">
      {canEdit ? (
        <SelectField label={t('responsible.label', 'Site engineer for this work order')} value={current.data ?? ''} disabled={set.isPending || (unresolved && people.data === undefined)} aria-busy={unresolved && people.data === undefined}
          onFocus={() => setOpened(true)} onPointerDown={() => setOpened(true)}
          onChange={(v) => set.mutate(v || null)}
          options={[{ value: '', label: t('responsible.none', 'Not set') }, ...(unresolved ? [{ value: current.data as string, label: unresolvedLabel }] : []), ...options.map((o) => ({ value: o.id, label: labelOf(o) }))]}
          helper={t('responsible.help', 'Material usage warnings for this work order go to this person. While it is not set they go to the project manager.')} />
      ) : (
        <>
          <p className="text-foreground" role={unresolved ? 'status' : undefined}>{currentPerson ? labelOf(currentPerson) : unresolved ? unresolvedLabel : t('responsible.noneReadOnly', 'Not set. Ask a project manager to name the site engineer.')}</p>
          {current.data != null && !(unresolved && people.data === undefined) && <ReasonLine className="mt-2">{t('responsible.readOnlyWho', 'Only Admin, Executive, Project Manager and Finance name the site engineer.')}</ReasonLine>}
        </>
      )}
      {set.isError && <p role="alert" className="text-destructive">{refusal(set.error)}</p>}
    </RecordSection>
  );
};
