import React, { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { ListPage } from '@/src/components/templates/ListPage';
import { FormGrid, useEntityForm } from '@/src/components/blocks/form';
import { Combobox, TextField, type ComboboxOption } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useEmbeddedList } from '@/pages/lists/useEmbeddedList';
import { INCIDENT_TASKS_ID, incidentTasksCollection } from '@/pages/incidentCollections';
import { DateField } from '@/src/components/blocks/fields';
import type { IncidentTaskLine } from '@/src/lib/db/incidents';

import { DataTable } from '@/src/components/templates/table';
interface FormValues {
  name: string;
  assignee_id: string | null;
  due_date: string;
}

/** Add one more task to an issue (#2677): a name, an optional person and an optional day. The database owns the permission rule. */
const AddTaskModal: React.FC<{
  assigneeOptions: ComboboxOption[];
  onSubmit: (input: { name: string; assigneeId: string | null; dueDate: string | null }) => Promise<void>;
  onClose: () => void;
}> = ({ assigneeOptions, onSubmit, onClose }) => {
  const { t } = useTranslation('incidents');
  const form = useEntityForm<FormValues>({
    initialValues: { name: '', assignee_id: null, due_date: '' },
    validate: (v) => (v.name.trim() ? {} : { name: t('tasks.nameRequired', 'Give the task a name.') }),
    idPrefix: 'incident-task-form',
    requiredFields: ['name'],
  });
  const nameField = form.fieldProps('name');
  const dueField = form.fieldProps('due_date');
  const loadAssignees = useCallback(async (): Promise<ComboboxOption[]> => assigneeOptions, [assigneeOptions]);

  return (
    <EntityFormModal
      open
      title={t('tasks.addTitle', 'Add a task')}
      submitLabel={t('tasks.add', 'Add a task')}
      onSubmit={(e) => {
        e.preventDefault();
        void form.handleSubmit(async (values) => {
          await onSubmit({ name: values.name.trim(), assigneeId: values.assignee_id, dueDate: values.due_date || null });
        });
      }}
      onClose={onClose}
      loading={form.isSubmitting}
      dirty={form.isDirty}
      submitDisabled={!form.isComplete}
      errorSummary={form.errors.name ? [{ fieldId: nameField.id, message: form.errors.name }] : undefined}
    >
      <FormGrid>
        <TextField
          id={nameField.id}
          label={t('tasks.name', 'Task')}
          required
          value={nameField.value}
          onChange={nameField.onChange}
          onBlur={nameField.onBlur}
          error={nameField.error}
          placeholder={t('tasks.namePlaceholder', 'e.g. Order the replacement part')}
          fullWidth
        />
        <Combobox searchSurface="person-picker" module="incidents"
          label={t('form.assignee', 'Person in charge')}
          noun={t('form.assigneeNoun', 'person')}
          placeholder={t('form.assigneePlaceholder', 'Optional — who must fix it…')}
          value={form.values.assignee_id}
          selectedOption={assigneeOptions.find((o) => o.value === form.values.assignee_id) ?? null}
          onChange={(v) => form.setValue('assignee_id', v || null)}
          loadOptions={loadAssignees}
          clearable
          onClear={() => form.setValue('assignee_id', null)}
        />
        <DateField
          id={dueField.id}
          label={t('tasks.due', 'Due')}
          value={dueField.value}
          onChange={dueField.onChange}
          onBlur={dueField.onBlur}
          error={dueField.error}
        />
      </FormGrid>
    </EntityFormModal>
  );
};

/**
 * The tasks of an issue (#2677). Presentational: the page passes the embedded rows and the add handler.
 * A task row row security hides shows as a plain line. A legacy issue with one task renders one line.
 */
export const IncidentTasks: React.FC<{
  lines: IncidentTaskLine[];
  assigneeOptions: ComboboxOption[];
  canAdd: boolean;
  onAdd: (input: { name: string; assigneeId: string | null; dueDate: string | null }) => Promise<void>;
  onError: (err: unknown) => void;
}> = ({ lines, assigneeOptions, canAdd, onAdd, onError }) => {
  const { t } = useTranslation('incidents');
  const [open, setOpen] = useState(false);
  const names = useMemo(() => new Map(assigneeOptions.map((o) => [o.value, o.label])), [assigneeOptions]);
  const heading = t('tasks.heading', 'Tasks');
  const list = useEmbeddedList({ id: INCIDENT_TASKS_ID, rows: lines, exportEntity: heading, ...incidentTasksCollection(t, names) });

  return (
    <div data-testid="incident-tasks">
      {/* The issue's tasks are a collection: the shared list block draws its header, search, filter,
          group, columns, export and pager; each row opens its task (#3278). */}
      <ListPage
        embedded
        title={heading}
        primaryAction={canAdd ? (
          <Button variant="outline" size="sm" data-testid="incident-add-task" onClick={() => setOpen(true)}>
            {t('tasks.add', 'Add a task')}
          </Button>
        ) : undefined}
        {...list.pageProps}
      >
        <DataTable<IncidentTaskLine> {...list.tableProps}
          rowKey={(line) => line.tasks?.id ?? `hidden-${lines.indexOf(line)}`}
          emptyTitle={t('tasks.none', 'No task yet.')}
          emptySub={canAdd ? t('tasks.noneSub', 'Add the first task for this issue.') : undefined} />
      </ListPage>
      {open && (
        <AddTaskModal
          assigneeOptions={assigneeOptions}
          onClose={() => setOpen(false)}
          onSubmit={async (input) => {
            try {
              await onAdd(input);
              setOpen(false);
            } catch (err) {
              onError(err);
            }
          }}
        />
      )}
    </div>
  );
};
