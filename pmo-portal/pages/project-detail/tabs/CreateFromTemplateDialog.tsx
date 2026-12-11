import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { type SubmitError } from '@/src/components/blocks/form';
import { SelectField } from '@/src/components/blocks/fields';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { cn } from '@/src/components/ui/cn';
import { useApplyTaskTemplate, useTaskTemplate, useTaskTemplates, useTemplateRecords } from '@/src/hooks/useTaskTemplates';
import { useAssignableProfiles } from '@/src/hooks/useTasks';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { previewTemplate } from '@/src/lib/db/taskTemplates';
import { formatIsoDay } from '@/src/lib/format';
import { recordTypeLabel } from '@/src/lib/taskTemplateLabels';

/**
 * Tasks tab › Create › Create from template (#3194, FR-TTPL-051): pick an active template, the record it is about when it is
 * not this project, see what will be created, then create it. The preview is display only; apply_task_template decides
 * owners, dates and who may apply, and the toast reports its counts.
 */
const CreateFromTemplateDialog: React.FC<{ projectId: string; onClose: () => void }> = ({ projectId, onClose }) => {
  const { t } = useTranslation('tasks');
  const { toast } = useToast();
  const today = useOrgToday();
  const templates = useTaskTemplates();
  const [templateId, setTemplateId] = useState('');
  const [chosenRecord, setChosenRecord] = useState('');
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const active = useMemo(() => (templates.data ?? []).filter((x) => !x.archivedAt), [templates.data]);
  const summary = active.find((x) => x.id === templateId) ?? null;
  const template = useTaskTemplate(templateId || null);
  const records = useTemplateRecords(projectId, summary?.recordType ?? null);
  const { data: people } = useAssignableProfiles();
  const apply = useApplyTaskTemplate(projectId);
  const isProject = summary?.recordType === 'project';
  const recordId = isProject ? projectId : chosenRecord;
  const record = (records.data ?? []).find((r) => r.id === recordId) ?? null;
  const preview = template.data && record ? previewTemplate(template.data.tasks, record, people ?? [], today) : null;
  const nameOf = (id: string) => people?.find((p) => p.id === id)?.full_name ?? '';
  const lineOf = (key: string) => (preview?.findIndex((x) => x.key === key) ?? -1) + 1;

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
        {templates.isError ? <ListState variant="error" title={t('templates.loadError', "Couldn't load the task templates")} onRetry={() => void templates.refetch()} />
          : templates.isPending ? <ListState variant="loading" rows={1} />
          : active.length === 0 ? <ListState variant="empty" title={t('templates.noneToApply', 'No task templates yet. An Admin adds them in Administration.')} />
          : (
            <SelectField id="ttpl-apply-template" label={t('templates.templateLabel', 'Template')} required value={templateId}
              onChange={(v) => { setTemplateId(v); setChosenRecord(''); }} placeholder={t('templates.chooseTemplate', 'Choose a template')}
              options={active.map((x) => ({ value: x.id, label: `${x.name} · ${recordTypeLabel(t, x.recordType)}` }))} />
          )}
        {summary && !isProject && (
          records.isError ? <ListState variant="error" title={t('templates.recordsError', "Couldn't load this project's records")} onRetry={() => void records.refetch()} />
            : (
              <SelectField id="ttpl-apply-record" label={recordTypeLabel(t, summary.recordType)} required value={chosenRecord}
                onChange={setChosenRecord} disabled={records.isPending}
                placeholder={records.data && records.data.length === 0 ? t('templates.noRecords', 'None on this project') : t('templates.chooseRecord', 'Choose one')}
                options={(records.data ?? []).map((r) => ({ value: r.id, label: r.label }))} />
            )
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
};
export default CreateFromTemplateDialog;
