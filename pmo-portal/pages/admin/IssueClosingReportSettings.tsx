import { FramedList } from '@/src/components/blocks/FramedList';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FieldError } from '@/src/components/blocks/form';
import { SelectField, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import {
  useIssueClosingReportSettings,
  useUpdateIssueClosingReportSettings,
  useIssueDepartmentGroups,
  useIssueDepartmentGroupMutations,
} from '@/src/hooks/useIssueClosingReport';
import { useSettingsSaveBusy, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import type { IssueDepartmentGroup } from '@/src/lib/db/issueClosingReport';

type Group = Pick<IssueDepartmentGroup, 'id' | 'name' | 'issue_types'>;
type Mode = 'type' | 'department_groups';
const splitTypes = (text: string) => text.split(',').map((value) => value.trim()).filter(Boolean);

export const IssueClosingReportSettings: React.FC = () => {
  const { t } = useTranslation('administration');
  const { toast } = useToast();
  const may = usePermission();
  const canManage = may('manage', 'siteReportLists') || may('edit', 'incident');

  const settingsQuery = useIssueClosingReportSettings();
  const updateSettings = useUpdateIssueClosingReportSettings();
  const groupsQuery = useIssueDepartmentGroups();
  const { save: saveGroup, remove: removeGroup } = useIssueDepartmentGroupMutations();

  const [newName, setNewName] = useState('');
  const [newTypes, setNewTypes] = useState('');
  const [editingGroup, setEditingGroup] = useState<Group | null>(null);
  const [editingTypes, setEditingTypes] = useState('');
  const [error, setError] = useState<string>();

  const [mode, setMode] = useState<Mode>();
  const [drafts, setDrafts] = useState(new Map<string, Group | null>());
  const busy = useSettingsSaveBusy();
  const rows = new Map((groupsQuery.data ?? []).map((row) => [row.id, row as Group]));
  drafts.forEach((group, id) => { if (group) rows.set(id, group); else rows.delete(id); });
  const adding = Boolean(newName || newTypes);
  const count = drafts.size + Number(adding) + Number(mode !== undefined)
    + Number(editingGroup !== null && !drafts.has(editingGroup.id));
  const added = (): Group => ({ id: `new-${crypto.randomUUID()}`, name: newName.trim(), issue_types: splitTypes(newTypes) });
  const edited = (group: Group): Group => ({ id: group.id, name: group.name.trim(), issue_types: splitTypes(editingTypes) });
  const clearInputs = () => {
    setEditingGroup(null);
    setEditingTypes('');
    setNewName('');
    setNewTypes('');
    setError(undefined);
  };
  const shared = useSettingsSaveEntry(canManage ? {
    dirty: count > 0,
    count,
    invalid: Boolean((adding && !newName.trim()) || (editingGroup && !editingGroup.name.trim())
      || (mode && (settingsQuery.isPending || settingsQuery.isError))
      || ((adding || editingGroup || drafts.size) && (groupsQuery.isPending || groupsQuery.isError))),
    reset: () => { clearInputs(); setMode(undefined); setDrafts(new Map()); },
    save: async () => {
      const pending = new Map(drafts);
      if (editingGroup) pending.set(editingGroup.id, edited(editingGroup));
      if (adding) {
        const item = added();
        pending.set(item.id, item);
      }
      clearInputs();
      setDrafts(pending);
      try {
        // Complete replacements before removing existing groups. Retry only outstanding writes.
        for (const [id, group] of [...pending].sort((a, b) => Number(!a[1]) - Number(!b[1]))) {
          if (group) {
            await saveGroup.mutateAsync({ ...(id.startsWith('new-') ? {} : { id }), name: group.name, issue_types: group.issue_types });
          } else {
            await removeGroup.mutateAsync(id);
          }
          setDrafts((old) => { const next = new Map(old); next.delete(id); return next; });
        }
        if (mode) {
          await updateSettings.mutateAsync({ grouping_mode: mode });
          setMode(undefined);
        }
      } catch (err) {
        const { headline, detail } = classifyMutationError(err);
        setError(detail || headline);
        throw err;
      }
    },
  } : null);

  if (!canManage) return null;

  const onGroupingModeChange = async (grouping_mode: 'type' | 'department_groups') => {
    if (shared) {
      setMode(grouping_mode === (settingsQuery.data?.grouping_mode ?? 'type') ? undefined : grouping_mode);
      return;
    }
    try {
      await updateSettings.mutateAsync({ grouping_mode });
      toast(t('issueClosingReport.saved', 'Settings saved'), undefined, 'success');
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      toast(headline, detail, 'warning');
    }
  };

  const handleAddGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setError(undefined);

    if (shared) {
      const item = added();
      setDrafts((old) => new Map(old).set(item.id, item));
      setNewName('');
      setNewTypes('');
      return;
    }
    const types = newTypes
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      await saveGroup.mutateAsync({
        name: newName.trim(),
        issue_types: types,
      });
      setNewName('');
      setNewTypes('');
      toast(t('issueClosingReport.groupSaved', 'Department group saved'), undefined, 'success');
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      setError(detail || headline);
    }
  };

  const handleUpdateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGroup || !editingGroup.name.trim()) return;
    if (shared) {
      setDrafts((old) => new Map(old).set(editingGroup.id, edited(editingGroup)));
      setEditingGroup(null);
      return;
    }
    setError(undefined);

    try {
      await saveGroup.mutateAsync({
        id: editingGroup.id,
        name: editingGroup.name.trim(),
        issue_types: editingTypes.split(',').map((s) => s.trim()).filter(Boolean),
      });
      setEditingGroup(null);
      toast(t('issueClosingReport.groupSaved', 'Department group saved'), undefined, 'success');
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      setError(detail || headline);
    }
  };

  const handleDeleteGroup = async (id: string) => {
    if (shared) {
      const next = new Map(drafts);
      if (id.startsWith('new-')) next.delete(id);
      else next.set(id, null);
      setDrafts(next);
      return;
    }
    try {
      await removeGroup.mutateAsync(id);
      toast(t('issueClosingReport.groupDeleted', 'Department group deleted'), undefined, 'success');
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      toast(headline, detail, 'warning');
    }
  };

  const settings = settingsQuery.data;
  const editingBaseline = editingGroup ? groupsQuery.data?.find((group) => group.id === editingGroup.id) : undefined;

  return (
    <section id="issue-closing-report-settings" tabIndex={-1} className="grid scroll-mt-4 gap-3 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)] md:gap-6" aria-labelledby="issue-closing-report-heading">
      <div>
        <h2 id="issue-closing-report-heading" className="text-group font-semibold tracking-[-0.01em]">
          {t('issueClosingReport.title', 'Issue closing-time report')}
        </h2>
        <p className="mt-1 max-w-prose text-control text-muted-foreground">
          {t('issueClosingReport.helper', 'Choose how the closing-time report groups issues, and set up department groups.')}
        </p>
      </div>

      <fieldset disabled={busy} className="min-w-0 space-y-4"><div className="max-w-sm">
        {settingsQuery.isError ? <ListState variant="error" title={t('administration:orgSwitch.loadError', 'This setting could not be loaded.')} onRetry={() => void settingsQuery.refetch()} /> : settingsQuery.isPending ? <ListState variant="loading" rows={1} /> : <>
          <SelectField
            id="admin-report-grouping-mode"
            label={t('issueClosingReport.groupingMode', 'Default grouping')}
            value={mode ?? settings?.grouping_mode ?? 'type'}
            onChange={(val) => onGroupingModeChange(val as 'type' | 'department_groups')}
            options={[
              { value: 'type', label: t('issueClosingReport.modeType', 'By issue type') },
              { value: 'department_groups', label: t('issueClosingReport.modeDepartmentGroups', 'By custom department groups') },
            ]}
            disabled={updateSettings.isPending}
          />
          <SettingsChangedMark changed={shared && mode !== undefined} />
        </>}
      </div>

      {/* Department Groups Editor */}
      <div className="space-y-4">
        <div>
          <h3 className="text-base font-semibold">
            {t('issueClosingReport.groupsTitle', 'Department groups')}
          </h3>
          <p className="text-control text-muted-foreground">
            {t('issueClosingReport.groupsHelper', 'Map issue types to named departments for reporting.')}
          </p>
        </div>

        {error && <FieldError id="dept-group-error">{error}</FieldError>}

        {groupsQuery.isError ? <ListState variant="error" title={t('administration:orgSwitch.loadError', 'This setting could not be loaded.')} onRetry={() => void groupsQuery.refetch()} /> : groupsQuery.isPending ? (
          <ListState variant="loading" rows={3} />
        ) : rows.size === 0 ? (
          <p className="text-control text-muted-foreground italic">
            {t('issueClosingReport.empty', 'No department groups configured yet. Issues will group by raw issue type.')}
          </p>
        ) : (
          <FramedList radius="control" surface>
            {[...rows.values()].map((grp) => (
              <li key={grp.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                {editingGroup?.id === grp.id ? (
                  <form onSubmit={handleUpdateGroup} className="flex-1 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="min-w-0">
                        <TextField
                          label={t('issueClosingReport.groupName', 'Department name')}
                          value={editingGroup.name}
                          onChange={(name) => setEditingGroup({ ...editingGroup, name })}
                        />
                        <SettingsChangedMark changed={shared && editingGroup.name !== (editingBaseline?.name ?? editingGroup.name)} />
                      </div>
                      <div className="min-w-0">
                        <TextField
                          label={t('issueClosingReport.issueTypes', 'Issue types (comma-separated)')}
                          value={editingTypes}
                          onChange={setEditingTypes}
                        />
                        <SettingsChangedMark changed={shared && editingTypes !== (editingBaseline?.issue_types.join(', ') ?? editingTypes)} />
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button type="submit" variant="primary" size="sm" disabled={saveGroup.isPending}>
                        {t('issueClosingReport.save', 'Save')}
                      </Button>
                      <Button type="button" variant="outline" size="sm" onClick={() => setEditingGroup(null)}>
                        {t('issueClosingReport.cancel', 'Cancel')}
                      </Button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div>
                      <div className="font-semibold text-foreground">{grp.name}</div>
                      <div className="text-control text-muted-foreground">
                        {grp.issue_types.length > 0
                          ? grp.issue_types.join(', ')
                          : t('issueClosingReport.noTypes', 'No types mapped')}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={shared && editingGroup !== null}
                        onClick={() => { setEditingGroup(grp); setEditingTypes(grp.issue_types.join(', ')); }}
                      >
                        <Icon name="pencil" />
                        {t('issueClosingReport.edit', 'Edit')}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleDeleteGroup(grp.id)}
                        disabled={removeGroup.isPending}
                      >
                        <Icon name="trash" />
                        {t('issueClosingReport.delete', 'Delete')}
                      </Button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </FramedList>
        )}

        {/* Add Group Form */}
        <div className="border-t border-border pt-4">
          <h4 className="text-sm font-semibold mb-3">
            {t('issueClosingReport.addGroup', 'Add department group')}
          </h4>
          <form onSubmit={handleAddGroup} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="min-w-0">
                <TextField
                  label={t('issueClosingReport.groupName', 'Department name')}
                  placeholder={t('issueClosingReport.groupNamePlaceholder', 'e.g. Civil & Earthworks')}
                  value={newName}
                  onChange={setNewName}
                />
                <SettingsChangedMark changed={shared && newName !== ''} />
              </div>
              <div className="min-w-0">
                <TextField
                  label={t('issueClosingReport.issueTypes', 'Issue types (comma-separated)')}
                  placeholder={t('issueClosingReport.issueTypesPlaceholder', 'e.g. Civil, Excavation, Concrete')}
                  value={newTypes}
                  onChange={setNewTypes}
                />
                <SettingsChangedMark changed={shared && newTypes !== ''} />
              </div>
            </div>
            <Button type="submit" variant="primary" size="sm" disabled={!newName.trim() || saveGroup.isPending}>
              <Icon name="plus" />
              {t('issueClosingReport.addGroup', 'Add department group')}
            </Button>
          </form>
        </div>
      </div>
      </fieldset>
    </section>
  );
};

export default IssueClosingReportSettings;
