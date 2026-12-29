import { AdministrationActions, AdministrationTitleAddon } from '@/src/components/admin/AdministrationActions';
import { useSettingsSaveBusy, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NumberField } from '@/src/components/blocks/fields/NumberField';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { FieldError, FormGrid, type SubmitError } from '@/src/components/blocks/form';
import { SelectField, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { ListPage } from '@/src/components/templates/ListPage';
import { Menu } from '@/src/components/shadcn/menu';
import { cn } from '@/src/lib/ui/cn';
import { menuItemClass, menuPopupClass, menuPopupOrigin } from '@/src/lib/ui/menuStyles';
import { usePermission } from '@/src/auth/usePermission';
import { useJobRoleOptions } from '@/src/hooks/useJobRoleOptions';
import { useSaveTaskTemplate, useTaskTemplate, useTaskTemplates } from '@/src/hooks/useTaskTemplates';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import {
  AUTO_EVENT_FOR, MAX_TEMPLATE_TASKS, TEMPLATE_RECORD_FIELDS, TEMPLATE_RECORD_TYPES, templateProblem,
  type TaskTemplateDetail, type TaskTemplateInput, type TaskTemplateSummary, type TemplateOwner, type TemplateProblem, type TemplateRecordType, type TemplateTask,
} from '@/src/lib/db/taskTemplates';
import { autoEventLabel, recordFieldLabel, recordTypeLabel } from '@/src/lib/taskTemplateLabels';

import { type Column } from '@/src/components/templates/table';
import { AutoPagedDataTable as DataTable } from '@/src/components/templates/table/AutoPagedDataTable';
/**
 * Administration › Task templates (#3194, FR-TTPL-052): the organisation's reusable groups of tasks, each about one record
 * type, with subtasks (one level), the order between tasks, who does each and when. Admin only via
 * `can('manage', 'taskTemplate')` (UX); set_task_template / archive_task_template decide (ADR-0016).
 */
let nextKey = 0;
const freshTask = (): TemplateTask => ({ key: `new-${nextKey++}`, parentKey: null, name: '', description: null, owner: { kind: 'none' }, timing: null, dependsOn: [] });
const ownerValue = (o: TemplateOwner) => (o.kind === 'field' ? `field:${o.field}` : o.kind === 'job_role' ? `role:${o.jobRole}` : '');
const parseOwner = (v: string): TemplateOwner =>
  v.startsWith('field:') ? { kind: 'field', field: v.slice(6) } : v.startsWith('role:') ? { kind: 'job_role', jobRole: v.slice(5) } : { kind: 'none' };
const parseDays = (v: string, min: number): number | null => {
  const n = Number(v);
  return v.trim() !== '' && Number.isInteger(n) && n >= min && n <= 365 ? n : null;
};

/** Keep only owner fields and anchors the new record type has; drop a trigger it cannot carry. */
function fitToRecordType(input: TaskTemplateInput, recordType: TemplateRecordType): TaskTemplateInput {
  const fields = TEMPLATE_RECORD_FIELDS[recordType];
  return {
    ...input, recordType, autoEvent: input.autoEvent && AUTO_EVENT_FOR[recordType] === input.autoEvent ? input.autoEvent : null,
    tasks: input.tasks.map((task) => ({
      ...task,
      owner: task.owner.kind === 'field' && !fields.person.includes(task.owner.field) ? { kind: 'none' } : task.owner,
      timing: task.timing && !fields.date.includes(task.timing.anchor) ? null : task.timing,
    })),
  };
}

interface TemplateChange {
  key: string;
  before: TaskTemplateDetail | null;
  input: TaskTemplateInput | null;
  priorEdit?: TaskTemplateInput;
}

function snapshot(row: TaskTemplateDetail | undefined) {
  return row && JSON.stringify({ ...row, tasks: row.tasks.map(task => ({ ...task, dependsOn: [...task.dependsOn].sort() })) });
}

function PendingTemplate({ change, allowed, blocked, remove, undo, edit }: {
  change: TemplateChange; allowed: boolean; blocked: boolean; remove: () => void; undo: () => void; edit: () => void;
}) {
  const { t } = useTranslation(['tasks', 'administration']);
  const { before, input } = change;
  const id = before?.id ?? null;
  const current = useTaskTemplate(allowed ? id : null);
  const { save, saveIfUnchanged, archiveIfUnchanged } = useSaveTaskTemplate();
  const saving = useSettingsSaveBusy();
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const stale = conflict || Boolean(before && current.data && snapshot(before) !== snapshot(current.data));
  const writable = allowed && !blocked && !stale;
  const active = useRef(writable);
  useLayoutEffect(() => { active.current = writable; return () => { active.current = false; }; }, [writable]);
  useSettingsSaveEntry({
    dirty: true, invalid: !writable, busy: current.isFetching, reset: remove,
    save: async () => {
      if (!active.current) throw new Error('Template unavailable');
      setError('');
      try {
        if (before) {
          const result = await current.refetch({ throwOnError: true });
          if (snapshot(result.data) !== snapshot(before)) {
            setConflict(true);
            throw new Error('Template changed');
          }
        }
        if (!active.current) throw new Error('Template unavailable');
        if (before && input) await saveIfUnchanged.mutateAsync({ before, input });
        else if (before) await archiveIfUnchanged.mutateAsync(before);
        else if (input) await save.mutateAsync({ id: null, input });
        else throw new Error('Template unavailable');
        remove();
      } catch (err) {
        const c = classifyMutationError(err);
        if (c.rawDetail.startsWith('TTPL_CONFLICT')) setConflict(true);
        setError(c.rawDetail.startsWith('TTPL_') ? t('templates.saveRefused', 'The template was not saved') : c.headline);
        throw err;
      }
    },
  });
  if (!allowed) return null;
  return <div className="flex flex-wrap items-center gap-2 py-2 text-control">
    {input ? <Button variant="ghost" size="sm" disabled={saving || stale} onClick={edit}>{input.name}</Button>
      : <span>{t('templates.archive', 'Archive')} · {before?.name}</span>}
    <SettingsChangedMark changed />
    {stale ? <span role="alert">{t('administration:listChange.stale', 'This row changed. Undo your edit and check the latest value.')}</span>
      : error && <span role="alert">{error}</span>}
    <Button variant="ghost" size="sm" disabled={saving} onClick={undo}>{t('administration:listChange.undo', 'Undo')}</Button>
  </div>;
}

const TemplateEditor: React.FC<{
  allowed: boolean; id: string | null; pending?: TemplateChange; onClose: () => void;
  stage?: (change: TemplateChange) => void;
}> = ({ allowed, id, pending, onClose, stage }) => {
  const [before, setBefore] = useState<TaskTemplateDetail | null>(pending?.before ?? null);
  const { t } = useTranslation(['tasks', 'administration']);
  const { toast } = useToast();
  const loaded = useTaskTemplate(allowed ? id : null);
  const { save, archive } = useSaveTaskTemplate();
  const jobRoles = useJobRoleOptions('', ['manager', 'officer']).filter((o) => o.value !== '' && !o.disabled);
  const [draft, setDraft] = useState<TaskTemplateInput | null>(id || pending ? null : { name: '', recordType: 'work_order', autoEvent: null, tasks: [freshTask()] });
  const [initial, setInitial] = useState(() => JSON.stringify(draft));
  const [days, setDays] = useState<Record<string, { offset: string; duration: string }>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);

  useSettingsSaveEntry(!allowed && draft && JSON.stringify(draft) !== initial ? {
    dirty: true, invalid: true, reset: onClose, save: async () => { throw new Error('Template unavailable'); },
  } : null);
  if (!allowed) return null;
  const starting = pending?.input ?? loaded.data;
  if (draft === null && starting) {
    if (!pending && loaded.data) setBefore(loaded.data);
    const { name, recordType, autoEvent, tasks } = starting;
    setDraft({ name, recordType, autoEvent, tasks });
    setInitial(JSON.stringify({ name, recordType, autoEvent, tasks }));
    setDays(Object.fromEntries(tasks.filter((x) => x.timing).map((x) => [x.key, { offset: String(x.timing!.startOffsetDays), duration: String(x.timing!.durationDays) }])));
  }
  const value = draft;
  const lineOf = (key: string) => (value?.tasks.findIndex((x) => x.key === key) ?? -1) + 1;
  const problemText = (p: TemplateProblem): string => {
    switch (p.rule) {
      case 'templateName': return t('templates.problem.templateName', 'Give the template a name.');
      case 'empty': return t('templates.problem.empty', 'Add at least one task.');
      case 'tooMany': return t('templates.problem.tooMany', 'A template holds at most {{max}} tasks.', { max: MAX_TEMPLATE_TASKS });
      case 'name': return t('templates.problem.name', 'Task {{line}}: give it a name.', { line: p.line });
      case 'nested': return t('templates.problem.nested', 'Task {{line}}: a subtask cannot have subtasks.', { line: p.line });
      case 'self': return t('templates.problem.self', 'Task {{line}}: a task cannot start after itself.', { line: p.line });
      case 'missing': return t('templates.problem.missing', 'Task {{line}}: it starts after a task that was removed.', { line: p.line });
      case 'cycle': return t('templates.problem.cycle', 'Task {{line}}: this order makes a loop; one of these tasks must start first.', { line: p.line });
    }
  };

  const patchTask = (key: string, p: Partial<TemplateTask>) => setDraft((d) => d && ({ ...d, tasks: d.tasks.map((x) => (x.key === key ? { ...x, ...p } : x)) }));
  const removeTask = (key: string) => setDraft((d) => d && ({
    ...d,
    tasks: d.tasks.filter((x) => x.key !== key).map((x) => ({ ...x, parentKey: x.parentKey === key ? null : x.parentKey, dependsOn: x.dependsOn.filter((k) => k !== key) })),
  }));
  const move = (index: number, by: -1 | 1) => setDraft((d) => {
    if (!d) return d;
    const tasks = [...d.tasks];
    const [row] = tasks.splice(index, 1);
    tasks.splice(index + by, 0, row);
    return { ...d, tasks };
  });

  const ownerOptions = value ? [
    { value: '', label: t('templates.owner.none', 'Unassigned') },
    { value: '__fields', label: t('templates.owner.fromRecord', 'From the {{about}}', { about: recordTypeLabel(t, value.recordType).toLowerCase() }), disabled: true },
    ...TEMPLATE_RECORD_FIELDS[value.recordType].person.map((f) => ({ value: `field:${f}`, label: recordFieldLabel(t, f) })),
    { value: '__roles', label: t('templates.owner.byRole', 'The holder of a job role'), disabled: true },
    ...jobRoles.map((r) => ({ value: `role:${r.value}`, label: r.label })),
  ] : [];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!value) return;
    setSubmitError(null);
    // Timing needs whole days in range; a row with an anchor but no valid days is named before any request.
    const tasks: TemplateTask[] = [];
    for (const [i, task] of value.tasks.entries()) {
      if (!task.timing) { tasks.push(task); continue; }
      const d = days[task.key] ?? { offset: '0', duration: '0' };
      const startOffsetDays = parseDays(d.offset, -365);
      const durationDays = parseDays(d.duration, 0);
      if (startOffsetDays === null || durationDays === null) {
        setProblem(t('templates.problem.days', 'Task {{line}}: days must be whole numbers up to 365.', { line: i + 1 }));
        return;
      }
      tasks.push({ ...task, timing: { ...task.timing, startOffsetDays, durationDays } });
    }
    const input = { ...value, tasks };
    const p = templateProblem(input);
    if (p) { setProblem(problemText(p)); return; }
    setProblem(null);
    try {
      if (stage) {
        stage({ key: pending?.key ?? id ?? `new-${nextKey++}`, before, input });
        onClose();
        return;
      }
      await save.mutateAsync({ id, input });
      toast(t('templates.saved', 'Template saved'), undefined, 'success');
      onClose();
    } catch (err) {
      const c = classifyMutationError(err);
      setSubmitError({ headline: c.rawDetail.startsWith('TTPL_') ? t('templates.saveRefused', 'The template was not saved') : c.headline, detail: c.detail });
    }
  };

  const doArchive = async () => {
    if (!id || !before) return;
    if (stage) {
      stage({ key: id, before, input: null, priorEdit: pending?.input ?? undefined });
      onClose();
      return;
    }
    try {
      await archive.mutateAsync(id);
      toast(t('templates.archived', 'Template archived'), undefined, 'success');
      onClose();
    } catch (err) {
      const c = classifyMutationError(err);
      setSubmitError({ headline: c.headline, detail: c.detail }); setConfirmArchive(false);
    }
  };

  const archivedAlready = Boolean(loaded.data?.archivedAt);
  return (
    <EntityFormModal open width="lg"
      title={id ? t('templates.editTitle', 'Edit task template') : t('templates.newTitle', 'New task template')}
      submitLabel={stage ? t('templates.apply', 'Apply change') : t('templates.save', 'Save template')} cancelLabel={t('templates.cancel', 'Cancel')}
      onSubmit={(e) => void submit(e)} onClose={onClose} loading={save.isPending} submitError={submitError} dirty={draft !== null && JSON.stringify(draft) !== initial}
      hideSubmit={archivedAlready}
      extraActions={id && before && !archivedAlready ? <Button type="button" variant="ghost" onClick={() => setConfirmArchive(true)}>{t('templates.archive', 'Archive')}</Button> : undefined}>
      {!value ? (
        loaded.isError ? <ListState variant="error" title={t('templates.loadOneError', 'This template could not be loaded.')} onRetry={() => void loaded.refetch()} />
          : <ListState variant="loading" rows={3} />
      ) : (
        <div className="space-y-4">
          <FormGrid>
            <TextField id="ttpl-name" label={t('templates.name', 'Name')} required value={value.name} maxLength={120}
              onChange={(name) => setDraft({ ...value, name })} />
            <SelectField id="ttpl-about" label={t('templates.aboutLabel', 'About')} value={value.recordType}
              onChange={(v) => setDraft(fitToRecordType(value, v as TemplateRecordType))}
              options={TEMPLATE_RECORD_TYPES.map((rt) => ({ value: rt, label: recordTypeLabel(t, rt) }))} />
            {AUTO_EVENT_FOR[value.recordType] && (
              <SelectField id="ttpl-trigger" label={t('templates.triggerLabel', 'Create the tasks')} value={value.autoEvent ?? ''}
                onChange={(v) => setDraft({ ...value, autoEvent: v ? AUTO_EVENT_FOR[value.recordType]! : null })}
                options={[{ value: '', label: autoEventLabel(t, null) }, { value: AUTO_EVENT_FOR[value.recordType]!, label: autoEventLabel(t, AUTO_EVENT_FOR[value.recordType]!) }]} />
            )}
          </FormGrid>
          <ol className="space-y-3" aria-label={t('templates.tasksLabel', 'Tasks')}>
            {value.tasks.map((task, i) => {
              const line = i + 1;
              const hasChildren = value.tasks.some((x) => x.parentKey === task.key);
              const parents = value.tasks.filter((x) => x.key !== task.key && !x.parentKey);
              const others = value.tasks.filter((x) => x.key !== task.key);
              const d = days[task.key] ?? { offset: '0', duration: '0' };
              const after = task.dependsOn.map(lineOf).filter((n) => n > 0).sort((a, b) => a - b);
              return (
                <li key={task.key} className={cn('rounded-[var(--radius-control)] border border-border p-3', task.parentKey && 'ml-6')}>
                  <div className="flex items-end gap-2">
                    <span className="pb-2 text-control tabular-nums text-muted-foreground" aria-hidden="true">{line}</span>
                    <TextField id={`ttpl-task-${task.key}`} wrapperClassName="min-w-0 flex-1" maxLength={200}
                      label={t('templates.taskName', 'Task {{line}}', { line })} value={task.name}
                      onChange={(name) => patchTask(task.key, { name })} />
                    <Button type="button" variant="ghost" size="sm" disabled={i === 0} onClick={() => move(i, -1)}
                      aria-label={t('templates.up', 'Move task {{line}} up', { line })}><Icon name="chev" className="-rotate-90" /></Button>
                    <Button type="button" variant="ghost" size="sm" disabled={i === value.tasks.length - 1} onClick={() => move(i, 1)}
                      aria-label={t('templates.down', 'Move task {{line}} down', { line })}><Icon name="chev" className="rotate-90" /></Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => removeTask(task.key)}
                      aria-label={t('templates.remove', 'Remove task {{line}}', { line })}><Icon name="trash" /></Button>
                  </div>
                  <FormGrid className="mt-3">
                    {!hasChildren && (
                      <SelectField id={`ttpl-parent-${task.key}`} label={t('templates.parent', 'Subtask of')} value={task.parentKey ?? ''}
                        onChange={(v) => patchTask(task.key, { parentKey: v || null })}
                        options={[{ value: '', label: t('templates.topLevel', 'None (a main task)') },
                          ...parents.map((p) => ({ value: p.key, label: t('templates.lineName', '{{line}}. {{name}}', { line: lineOf(p.key), name: p.name || '…' }) }))]} />
                    )}
                    <SelectField id={`ttpl-owner-${task.key}`} label={t('templates.ownerLabel', 'Owner')} value={ownerValue(task.owner)}
                      onChange={(v) => patchTask(task.key, { owner: parseOwner(v) })} options={ownerOptions} />
                    <SelectField id={`ttpl-anchor-${task.key}`} label={t('templates.anchorLabel', 'Dates from')} value={task.timing?.anchor ?? ''}
                      onChange={(v) => patchTask(task.key, { timing: v ? { anchor: v, startOffsetDays: task.timing?.startOffsetDays ?? 0, durationDays: task.timing?.durationDays ?? 0 } : null })}
                      options={[{ value: '', label: t('templates.noDates', 'No dates') },
                        ...TEMPLATE_RECORD_FIELDS[value.recordType].date.map((f) => ({ value: f, label: recordFieldLabel(t, f) }))]} />
                    {task.timing && <>
                      <NumberField id={`ttpl-offset-${task.key}`} label={t('templates.offset', 'Starts after (days)')} value={d.offset}
                        onChange={(offset) => setDays({ ...days, [task.key]: { ...d, offset } })} />
                      <NumberField id={`ttpl-duration-${task.key}`} label={t('templates.duration', 'Takes (days)')} value={d.duration}
                        onChange={(duration) => setDays({ ...days, [task.key]: { ...d, duration } })} />
                    </>}
                  </FormGrid>
                  {others.length > 0 && (
                    <div className="mt-3">
                      <Menu.Root>
                        <Menu.Trigger render={<Button type="button" variant="outline" size="sm" />}>
                          {after.length
                            ? t('templates.startsAfterSome', 'Starts after task {{lines}}', { lines: after.join(', ') })
                            : t('templates.startsAfterNone', 'Starts after: any time')}
                          <Icon name="chev" className="rotate-90" />
                        </Menu.Trigger>
                        <Menu.Portal>
                          <Menu.Positioner side="bottom" align="start" sideOffset={4} collisionPadding={12} className="z-[820]">
                            <Menu.Popup className={cn(menuPopupClass, 'max-h-72 min-w-[220px] overflow-y-auto')} style={menuPopupOrigin}>
                              {others.map((o) => (
                                <Menu.CheckboxItem key={o.key} closeOnClick={false} className={menuItemClass}
                                  checked={task.dependsOn.includes(o.key)}
                                  onCheckedChange={(on) => patchTask(task.key, { dependsOn: on ? [...task.dependsOn, o.key] : task.dependsOn.filter((k) => k !== o.key) })}>
                                  {t('templates.lineName', '{{line}}. {{name}}', { line: lineOf(o.key), name: o.name || '…' })}
                                </Menu.CheckboxItem>
                              ))}
                            </Menu.Popup>
                          </Menu.Positioner>
                        </Menu.Portal>
                      </Menu.Root>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
          {problem && <FieldError id="ttpl-problem">{problem}</FieldError>}
          <Button type="button" variant="outline" disabled={value.tasks.length >= MAX_TEMPLATE_TASKS}
            onClick={() => setDraft({ ...value, tasks: [...value.tasks, freshTask()] })}>
            <Icon name="plus" />{t('templates.addTask', 'Add a task')}
          </Button>
        </div>
      )}
      <ConfirmDialog open={confirmArchive} tone="destructive" title={t('templates.archiveTitle', 'Archive this template?')}
        description={t('templates.archiveBody', 'It can no longer be used. Tasks already created from it stay as they are.')}
        confirmLabel={t('templates.archive', 'Archive')} loading={archive.isPending}
        onConfirm={() => void doArchive()} onCancel={() => setConfirmArchive(false)} />
    </EntityFormModal>
  );
};

type Filter = 'active' | 'archived' | 'all';

const TaskTemplates: React.FC = () => {
  const { t } = useTranslation(['tasks', 'administration']);
  const may = usePermission();
  const q = useTaskTemplates();
  const [filter, setFilter] = useState<Filter>('active');
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const all = useMemo(() => q.data ?? [], [q.data]);
  const rows = all.filter((r) => (filter === 'all' ? true : filter === 'archived' ? Boolean(r.archivedAt) : !r.archivedAt));
  const allowed = may('manage', 'taskTemplate');
  const shared = useSettingsSaveEntry(null);
  const saving = useSettingsSaveBusy();
  const [changes, setChanges] = useState(new Map<string, TemplateChange>());
  const pending = editing ? changes.get(editing) : undefined;
  const entries = [...changes].map(([key, change]) => <PendingTemplate key={key} change={change}
    allowed={allowed} blocked={q.isError || !q.data} edit={() => setEditing(key)}
    undo={() => setChanges(previous => {
      const next = new Map(previous);
      if (change.priorEdit) next.set(key, { key, before: change.before, input: change.priorEdit });
      else next.delete(key);
      return next;
    })}
    remove={() => setChanges(previous => {
      const next = new Map(previous);
      next.delete(key);
      return next;
    })} />);

  const columns: Column<TaskTemplateSummary>[] = [
    { key: 'name', header: t('templates.name', 'Name'), kind: 'primary', rowHeader: true,
      cell: (r) => <button type="button" disabled={saving || changes.has(r.id)} className="text-left font-semibold hover:underline" onClick={() => setEditing(r.id)}>{r.name}</button> },
    { key: 'about', header: t('templates.aboutLabel', 'About'), cell: (r) => <span>{recordTypeLabel(t, r.recordType)}</span> },
    { key: 'trigger', header: t('templates.triggerCol', 'Created'), cell: (r) => <span>{autoEventLabel(t, r.autoEvent)}</span> },
    { key: 'tasks', header: t('templates.tasksCol', 'Tasks'), kind: 'number', cell: (r) => <span className="tabular-nums">{r.taskCount}</span> },
    ...(filter !== 'active' ? [{ key: 'state', header: t('templates.stateCol', 'State'),
      cell: (r: TaskTemplateSummary) => <span>{r.archivedAt ? t('templates.archivedState', 'Archived') : t('templates.activeState', 'Active')}</span> }] : []),
  ];

  return (
    <>
    {entries}
    {allowed && <section id="task-templates" tabIndex={-1} className="scroll-mt-4" aria-label={t('administration:taskTemplatesNav', 'Task templates')}>
      {q.data && <AdministrationTitleAddon><span data-testid="list-page-count" className="text-muted-foreground tabular-nums">{t('templates.countLine', { count: rows.length, defaultValue: '{{count}} task templates' })}</span></AdministrationTitleAddon>}
      {/* #2956: the empty state carries the one New template button. */}
      {(q.isPending || q.isError || rows.length > 0 || filter !== 'active' || saving) && <AdministrationActions><Button disabled={saving} variant="primary" onClick={() => setEditing('new')}><Icon name="plus" />{t('templates.new', 'New template')}</Button></AdministrationActions>}
      <ListPage
        title={t('administration:taskTemplatesNav', 'Task templates')}
        headingLevel={2}
        hideHeader
        viewsConfig={{
          semantics: 'toggle',
          ariaLabel: t('templates.filterLabel', 'Show templates'),
          value: filter,
          onChange: (v) => setFilter(v as Filter),
          options: [
            { value: 'active', label: t('templates.activeState', 'Active') },
            { value: 'archived', label: t('templates.archivedState', 'Archived') },
            { value: 'all', label: t('templates.allState', 'All') },
          ],
        }}
      >
        {q.isPending && <ListState variant="loading" shape="table" rows={3} />}
        {!q.isPending && q.isError && <ListState variant="error" title={t('templates.loadError', 'The task templates could not be loaded.')} onRetry={() => void q.refetch()} />}
        {!q.isPending && !q.isError && (rows.length === 0
          ? <ListState variant="empty" title={t('templates.empty', 'No task templates yet.')}
              action={!saving && filter === 'active' ? { label: t('templates.new', 'New template'), onClick: () => setEditing('new') } : undefined} />
          : <DataTable<TaskTemplateSummary> rows={rows} columns={columns} rowKey={(r) => r.id} tableId="task-templates" cardBelow={640} />)}
      </ListPage>
    </section>}
    {editing && <TemplateEditor allowed={allowed} id={pending ? pending.before?.id ?? null : editing === 'new' ? null : editing}
        pending={pending} onClose={() => setEditing(null)}
        stage={shared ? change => setChanges(previous => new Map(previous).set(change.key, change)) : undefined} />}
    </>
  );
};
export default TaskTemplates;
