/**
 * Create-from-record (#2587, FR-RLT-008, AC-RLT-015): on a purchase, expense claim or material request, one action
 * makes a task that follows the record. When an open task already follows it, the action opens that task instead and
 * never offers a second. The database refuses a second one anyway (migration 1070); this is the explanation.
 */
import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { TextField, DateField, Combobox, type ComboboxOption } from '@/src/components/blocks/fields';
import { FormGrid } from '@/src/components/blocks/form';
import { useAssignableProfiles } from '@/src/hooks/useTasks';
import { personOption } from '@/src/lib/personLabel';
import { Button } from '@/src/components/blocks/ActionButton';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { useOptionalToast } from '@/src/components/blocks/Toast';
import { useAuth } from '@/src/auth/useAuth';
import { usePermission } from '@/src/auth/usePermission';
import { repositories } from '@/src/lib/repositories';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { invalidateTaskProjections } from '@/src/hooks/taskQueryKeys';
import { openTaskPath } from './recordPaths';
import type { RecordLinkType } from '@/src/lib/db/tasks';

const COLUMN: Record<RecordLinkType, 'procurement_id' | 'expense_claim_id' | 'material_request_id' | 'expiry_document_id'> = {
  procurement: 'procurement_id',
  expense_claim: 'expense_claim_id',
  material_request: 'material_request_id',
  expiry_document: 'expiry_document_id',
};

interface Props {
  type: RecordLinkType;
  recordId: string;
  /** The record's own project (null for a project-less one): the task is created in it. */
  projectId?: string | null;
  /** Suggested task name, e.g. the record's number. */
  defaultName: string;
  /** The record is in an end state: a task cannot be linked to a finished record, so offer nothing new. */
  finished?: boolean;
  /** Let a host place the same permitted action in its own menu. */
  renderAction?: (action: { label: string; onSelect: () => void } | null) => React.ReactNode;
  /** false: the host already knows there is no open task (its own list carries it), so no read per record is made. */
  lookup?: boolean;
  /** Adds the assignee (default: the signed-in person) and end date fields to the dialog, with this end date preset. */
  choose?: { endDate: string | null };
  /** The visible words and the screen-reader name of the one-click button. */
  actionLabel?: string;
  actionAriaLabel?: string;
}

/** The assignee picker. It mounts only while the dialog is open, so the people read happens on demand. */
const AssigneeField: React.FC<{ value: string; onChange: (id: string) => void }> = ({ value, onChange }) => {
  const { t } = useTranslation('tasks');
  const profiles = useAssignableProfiles();
  const { currentUser } = useAuth();
  const options: ComboboxOption[] = (profiles.data ?? [])
    .filter((p) => p.status !== 'disabled' || p.id === value)
    .map(personOption);
  return (
    <Combobox searchSurface="person-picker" module="tasks"
      label={t('linkedRecord.followUp.assigneeLabel', 'Assigned to')}
      value={value || null}
      selectedOption={options.find((o) => o.value === value)
        // The preset person is known before the people list loads, so the field never reads "Unassigned" for them.
        ?? (currentUser && currentUser.id === value ? personOption(currentUser) : null)}
      loadOptions={async () => options}
      statusOverride={profiles.isPending ? 'loading' : profiles.isError ? 'error' : undefined}
      onRetry={() => void profiles.refetch()}
      clearable
      onClear={() => onChange('')}
      onChange={(v) => onChange(v)}
      placeholder={t('linkedRecord.followUp.unassigned', 'Unassigned')}
      searchPlaceholder={t('linkedRecord.followUp.searchPeople', 'Search people…')}
      noun="person"
    />
  );
};

const FollowUpTask: React.FC<Props> = ({ type, recordId, projectId = null, defaultName, finished = false, renderAction, lookup = true, choose, actionLabel, actionAriaLabel }) => {
  const { t } = useTranslation('tasks');
  const navigate = useNavigate();
  const may = usePermission();
  const toast = useOptionalToast()?.toast;
  const qc = useQueryClient();
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [assignee, setAssignee] = useState('');
  const [endDate, setEndDate] = useState('');
  const [error, setError] = useState<{ headline: string; detail?: string } | null>(null);

  const existing = useQuery({
    queryKey: ['task-open-for-record', orgId, type, recordId],
    queryFn: () => repositories.task.findOpenForRecord(type, recordId),
    enabled: Boolean(orgId) && lookup,
  });
  const openTask = lookup ? existing.data : null;

  const create = useMutation({
    mutationFn: () => repositories.task.create({
      project_id: projectId,
      name: name.trim(),
      status: 'To Do',
      assignee_id: choose ? (assignee || null) : (currentUser?.id ?? null),
      ...(choose ? { end_date: endDate || null } : {}),
      [COLUMN[type]]: recordId,
    }),
    onSuccess: () => {
      setOpen(false);
      toast?.(t('linkedRecord.followUp.created', 'Follow-up task created.'), undefined, 'success');
      void qc.invalidateQueries({ queryKey: ['task-open-for-record', orgId, type, recordId] });
      invalidateTaskProjections(qc, orgId, projectId);
      if (type === 'expiry_document') void qc.invalidateQueries({ queryKey: ['document-expiry', orgId] });
    },
    onError: (err) => {
      const out = classifyMutationError(err, undefined, { suppressCapture: true });
      setError({ headline: out.headline, detail: out.detail });
      // A concurrent creator won: show their task instead of an error (FR-RLT-008).
      void qc.invalidateQueries({ queryKey: ['task-open-for-record', orgId, type, recordId] });
      // A second person created the task first: the list shows their task and this dialog closes.
      if (type === 'expiry_document' && (err as { code?: string }).code === '23505') {
        setOpen(false);
        void qc.invalidateQueries({ queryKey: ['document-expiry', orgId] });
      }
    },
  });

  if (!may('create', 'task')) return renderAction?.(null) ?? null;
  if (openTask) {
    if (renderAction) return renderAction({ label: t('linkedRecord.followUp.open', 'Open follow-up task'), onSelect: () => navigate(openTaskPath(openTask)) });
    return (
      <Link to={openTaskPath(openTask)} className={buttonClasses('outline', 'sm')}>
        {t('linkedRecord.followUp.open', 'Open follow-up task')}
      </Link>
    );
  }
  if (finished || (lookup && existing.isPending)) return renderAction?.(null) ?? null;
  const action = {
    label: actionLabel ?? t('linkedRecord.followUp.create', 'Create follow-up task'),
    onSelect: () => { setName(defaultName); setAssignee(currentUser?.id ?? ''); setEndDate(choose?.endDate ?? ''); setError(null); setOpen(true); },
  };

  return (
    <>
      {renderAction ? renderAction(action) : <Button size="sm" variant="outline" aria-label={actionAriaLabel} onClick={action.onSelect}>{action.label}</Button>}
      {open && (
        <EntityFormModal
          open
          title={t('linkedRecord.followUp.dialogTitle', 'Follow-up task')}
          submitLabel={t('linkedRecord.followUp.save', 'Create task')}
          cancelLabel={t('linkedRecord.followUp.cancel', 'Cancel')}
          onSubmit={(e) => { e.preventDefault(); if (name.trim()) create.mutate(); }}
          onClose={() => setOpen(false)}
          loading={create.isPending}
          submitDisabled={!name.trim()}
          submitError={error}
        >
          <FormGrid className="sm:grid-cols-1">
          <TextField
            id="follow-up-task-name"
            label={t('linkedRecord.followUp.nameLabel', 'What needs following up?')}
            required
            value={name}
            onChange={setName}
            placeholder={t('linkedRecord.followUp.namePlaceholder', 'For example: chase the supplier')}
            fullWidth
          />
          {choose && <AssigneeField value={assignee} onChange={setAssignee} />}
          {choose && (
            <DateField
              id="follow-up-task-end"
              label={t('linkedRecord.followUp.endDateLabel', 'End date')}
              value={endDate}
              onChange={setEndDate}
              fullWidth
            />
          )}
          </FormGrid>
        </EntityFormModal>
      )}
    </>
  );
};

export const FollowUpTaskButton: React.FC<Props> = FollowUpTask;
