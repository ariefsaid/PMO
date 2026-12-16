import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { type SubmitError } from '@/src/components/blocks/form';
import { Combobox, type ComboboxOption } from '@/src/components/blocks/fields';
import { useToast } from '@/src/components/blocks/Toast';
import { cn } from '@/src/lib/ui/cn';
import { useApplyTaskTemplate, useTaskTemplate, useTemplatePickerSearch, useTemplateProjectRecord, useTemplateRecordSearch } from '@/src/hooks/useTaskTemplates';
import { useAssignableProfiles } from '@/src/hooks/useTasks';
import { useOrgId } from '@/src/hooks/useOrgId';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { previewTemplate, type TaskTemplateSummary, type TemplateRecord, type TemplateRecordType } from '@/src/lib/db/taskTemplates';
import { formatIsoDay } from '@/src/lib/format';
import { recordTypeLabel } from '@/src/lib/taskTemplateLabels';

type DialogProps = { projectId: string; onClose: () => void };

function TemplateRecordPicker({ projectId, recordType, value, onChoose }: {
  projectId: string;
  recordType: Exclude<TemplateRecordType, 'project'>;
  value: TemplateRecord | null;
  onChoose: (record: TemplateRecord) => void;
}) {
  const { t } = useTranslation(['tasks', 'project']);
  const records = useTemplateRecordSearch(projectId, recordType);
  const toOption = (row: TemplateRecord): ComboboxOption => {
    if (!row.claim) return { value: row.id, label: row.label };
    const kind = row.claim.kind === 'down_payment'
      ? t('project:projectDetail.billing.claims.kind.downPayment', 'Down payment')
      : t('project:projectDetail.billing.claims.kind.progress', 'Progress');
    const time = row.claim.createdAt.slice(11, 19);
    return { value: row.id, label: `${kind} · ${formatIsoDay(row.label)} · ${time} UTC` };
  };
  const options = records.rows.map(toOption);

  return (
    <Combobox searchSurface="task-template-record-picker" module="tasks"
      id="ttpl-apply-record"
      label={recordTypeLabel(t, recordType)}
      required
      value={value?.id ?? null}
      selectedOption={value ? toOption(value) : null}
      onChange={(id) => {
        const row = records.rows.find((r) => r.id === id);
        if (row) onChoose(row);
      }}
      placeholder={t('templates.chooseRecord', 'Choose one')}
      emptyMessage={(query) => query ? undefined : t('templates.noRecords', 'None on this project')}
      searchPlaceholder={recordType === 'claim' ? t('templates.searchClaims', 'Search by date (YYYY-MM-DD)…')
        : t('templates.searchRecords', 'Search by number or title…')}
      noun={t('templates.recordNoun', 'record')}
      nounPlural={t('templates.recordsNoun', 'records')}
      serverSearch={{
        options,
        status: records.status,
        onQueryChange: records.onQueryChange,
        onOpenChange: records.onOpenChange,
        onRetry: records.onRetry,
        hasMore: records.hasMore,
        onLoadMore: records.onLoadMore,
        moreLabel: t('templates.moreRecords', 'Show more records'),
        announcement: records.status === 'ready' ? t('templates.foundRecords', { count: options.length, defaultValue_one: '{{count}} record found', defaultValue_other: '{{count}} records found' }) : undefined,
      }}
    />
  );
}

/**
 * Tasks tab › Create › Create from template (#3194, FR-TTPL-051): pick an active template, the record it is about when it is
 * not this project, see what will be created, then create it. Both pickers search their source on the server a bounded
 * page at a time (#3551), so a template or record beyond the first page stays reachable by its name, number or day. The
 * preview is display only; apply_task_template decides owners, dates and who may apply, and the toast reports its counts.
 */
function TemplateDialog({ projectId, onClose }: DialogProps) {
  const { t } = useTranslation('tasks');
  const { toast } = useToast();
  const today = useOrgToday();
  const [chosenTemplate, setChosenTemplate] = useState<TaskTemplateSummary | null>(null);
  const [chosenRecord, setChosenRecord] = useState<TemplateRecord | null>(null);
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const templates = useTemplatePickerSearch();
  const templateOptions: ComboboxOption[] = useMemo(
    () => templates.rows.map((x) => ({ value: x.id, label: `${x.name} · ${recordTypeLabel(t, x.recordType)}` })),
    [templates.rows, t],
  );
  const templateId = chosenTemplate?.id ?? null;
  const template = useTaskTemplate(templateId);
  const isProject = chosenTemplate?.recordType === 'project';
  const projectRecord = useTemplateProjectRecord(projectId, isProject);
  const { data: people } = useAssignableProfiles();
  const apply = useApplyTaskTemplate(projectId);
  const recordId = isProject ? projectId : chosenRecord?.id;
  const record = isProject ? projectRecord.data : chosenRecord;
  const preview = template.data && record ? previewTemplate(template.data.tasks, record, people ?? [], today) : null;
  const nameOf = (id: string) => people?.find((p) => p.id === id)?.full_name ?? '';
  const lineOf = (key: string) => (preview?.findIndex((x) => x.key === key) ?? -1) + 1;

  const pickTemplate = (id: string) => {
    const row = templates.rows.find((x) => x.id === id);
    if (!row || id === templateId) return;
    setChosenTemplate(row);
    setChosenRecord(null);
    setSubmitError(null);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!templateId || !recordId) return;
    setSubmitError(null);
    try {
      const r = await apply.mutateAsync({ templateId, recordId });
      toast(t('templates.created', 'Created {{group}}: {{count}} tasks', { group: r.groupName, count: r.tasks }),
        [r.needsOwner ? t('templates.createdNeedsOwner', '{{count}} need an owner', { count: r.needsOwner }) : '',
          r.noDates ? t('templates.createdNoDates', '{{count}} have no dates', { count: r.noDates }) : ''].filter(Boolean).join(' · ') || undefined,
        'success');
      onClose();
    } catch (err) {
      const c = classifyMutationError(err);
      setSubmitError({ headline: c.rawDetail.startsWith('TTPL_') ? t('templates.applyRefused', 'No tasks were created') : c.headline, detail: c.detail });
    }
  };

  return (
    <EntityFormModal open width="lg" title={t('templates.applyTitle', 'Create from template')}
      submitLabel={t('templates.applySubmit', 'Create tasks')} cancelLabel={t('templates.cancel', 'Cancel')}
      onSubmit={(e) => void submit(e)} onClose={onClose} loading={apply.isPending} submitError={submitError}
      submitDisabled={!templateId || !recordId} dirty={Boolean(templateId)}>
      <div className="space-y-4">
        <Combobox searchSurface="task-template-picker" module="tasks"
          id="ttpl-apply-template"
          label={t('templates.templateLabel', 'Template')}
          required
          value={templateId}
          selectedOption={chosenTemplate ? { value: chosenTemplate.id, label: `${chosenTemplate.name} · ${recordTypeLabel(t, chosenTemplate.recordType)}` } : null}
          onChange={pickTemplate}
          placeholder={t('templates.chooseTemplate', 'Choose a template')}
          searchPlaceholder={t('templates.searchTemplates', 'Search templates…')}
          noun={t('templates.templateNoun', 'template')}
          nounPlural={t('templates.templatesNoun', 'templates')}
          emptyMessage={(query) => query ? undefined : t('templates.noneToApply', 'No task templates yet. An Admin adds them in Administration.')}
          serverSearch={{
            options: templateOptions,
            status: templates.status,
            onQueryChange: templates.onQueryChange,
            onOpenChange: templates.onOpenChange,
            onRetry: templates.onRetry,
            hasMore: templates.hasMore,
            onLoadMore: templates.onLoadMore,
            moreLabel: t('templates.moreTemplates', 'Show more templates'),
            announcement: templates.status === 'ready' ? t('templates.foundTemplates', { count: templateOptions.length, defaultValue_one: '{{count}} template found', defaultValue_other: '{{count}} templates found' }) : undefined,
          }}
        />
        {chosenTemplate && chosenTemplate.recordType !== 'project' && (
          <TemplateRecordPicker
            key={chosenTemplate.id}
            projectId={projectId}
            recordType={chosenTemplate.recordType}
            value={chosenRecord}
            onChoose={setChosenRecord}
          />
        )}
        {preview && (
          <section aria-labelledby="ttpl-preview-heading">
            <h3 id="ttpl-preview-heading" className="mb-3 text-control font-semibold">{t('templates.previewTitle', 'Will create')}</h3>
            <ol className="divide-y divide-border rounded-[var(--radius-control)] border border-border">
              {preview.map((task, i) => (
                <li key={task.key} className={cn('flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3 py-2 text-control', task.parentKey && 'pl-8')}>
                  <span className="min-w-0">
                    <span className="mr-2 tabular-nums text-muted-foreground">{i + 1}</span>{task.name}
                    {task.dependsOn.length > 0 && <span className="ml-2 text-muted-foreground">{t('templates.afterLines', 'after {{lines}}', { lines: task.dependsOn.map(lineOf).sort((a, b) => a - b).join(', ') })}</span>}
                  </span>
                  <span className="flex gap-4 text-muted-foreground">
                    <span>{task.ownerId ? <span className="text-foreground">{nameOf(task.ownerId)}</span> : t('templates.needsOwner', 'Needs an owner')}</span>
                    <span className="tabular-nums">{task.start && task.due ? `${formatIsoDay(task.start)} – ${formatIsoDay(task.due)}` : t('templates.noDate', 'No date')}</span>
                  </span>
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>
    </EntityFormModal>
  );
}

export default function CreateFromTemplateDialog(props: DialogProps) {
  const orgId = useOrgId();
  return <TemplateDialog key={JSON.stringify([orgId, props.projectId])} {...props} />;
}
