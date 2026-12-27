import { useStaleSaveLine } from '@/src/components/blocks/form/staleSave';
import { isStaleRefusal } from '@/src/lib/staleRefusal';
import { AdministrationActions } from '@/src/components/admin/AdministrationActions';
import { SettingsSaveContext, useSettingsSaveBusy, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import React, { useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { SelectField, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { Badge } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { SettingsSection } from '@/src/components/blocks/SettingsSection';
import { RowMenu } from '@/src/components/templates/table/RowMenu';
import { can } from '@/src/auth/policy';
import { usePermission } from '@/src/auth/usePermission';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { categoryDisplay } from '@/src/lib/documentCategories';
import type { CategoryRole, DocumentCategory } from '@/src/lib/db/documentCategories';
import { useDocumentCategories, useDocumentCategoryMutations } from '@/src/hooks/useDocumentCategories';
import { useRoleLabels } from '@/src/hooks/useRoleLabels';
import { useJobRoleOptions } from '@/src/hooks/useJobRoleOptions';
import { useBuiltInRoleName } from '@/src/hooks/useOrgRoleNames';

/**
 * Administration › Document categories (#2579). An Admin names the categories documents are filed under and says which roles may see
 * each one. The database enforces the rule (a restrictive policy on the register and its files); this screen only edits it. Admin is
 * always a viewer and its box is locked on. Archiving keeps a category's rules for the documents already in it.
 */

const ROLE_ORDER: CategoryRole[] = ['Executive', 'Project Manager', 'Finance', 'Engineer', 'Admin'];

function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

function applyOrderToIds(liveIds: readonly string[], stagedOrder: readonly string[] | null): string[] {
  if (!stagedOrder) return [...liveIds];
  const liveSet = new Set(liveIds);
  const ordered: string[] = [];
  const seen = new Set<string>();
  for (const id of stagedOrder) {
    if (liveSet.has(id) && !seen.has(id)) {
      ordered.push(id);
      seen.add(id);
    }
  }
  for (const id of liveIds) {
    if (!seen.has(id)) ordered.push(id);
  }
  return ordered;
}

function applyCategoryOrder<T extends { id: string }>(items: readonly T[], stagedOrder: readonly string[] | null): T[] {
  if (!stagedOrder) return [...items];
  const byId = new Map(items.map((item) => [item.id, item]));
  return applyOrderToIds(items.map((item) => item.id), stagedOrder).map((id) => byId.get(id)!);
}

/** One checkbox per role; Admin is locked on (the database refuses a set without it). `cells`: one box per table column on a wide
 *  screen (the header names the role; each box keeps its full accessible name), wrapping with visible names below that width. */
const RoleBoxes: React.FC<{
  idPrefix: string;
  legend: string;
  roles: ReadonlySet<CategoryRole>;
  disabled?: boolean;
  cells?: boolean;
  onToggle: (role: CategoryRole, next: boolean) => void;
}> = ({ idPrefix, legend, roles, disabled = false, cells = false, onToggle }) => {
  const { label } = useRoleLabels();
  return (
    <fieldset className={cells ? 'min-w-0 xl:contents' : 'min-w-0'}>
      <legend className={cells ? 'mb-1 text-control font-medium text-muted-foreground xl:sr-only' : 'mb-1 text-control font-medium text-muted-foreground'}>{legend}</legend>
      <div className={cells ? 'flex flex-wrap gap-x-4 gap-y-1 xl:contents' : 'flex flex-wrap gap-x-4 gap-y-1'}>
        {ROLE_ORDER.map((role) => (
          <span key={role} className={cells ? 'inline-flex min-h-9 items-center gap-2 text-control xl:justify-center' : 'inline-flex items-center gap-2 text-control'} id={`${idPrefix}-${role.replace(/\s/g, '')}-label`}>
            <Checkbox
              checked={roles.has(role)}
              onChange={(next) => onToggle(role, next)}
              label={`${legend}: ${label(role)}`}
              disabled={disabled || !can('toggleRole', 'documentCategory', { realRole: 'Admin', record: { role } })}
            >
              <span className={cells ? 'xl:sr-only' : undefined}>{label(role)}</span>
            </Checkbox>
          </span>
        ))}
      </div>
    </fieldset>
  );
};

/** Wide screens: Category · one column per role · hidden job roles · actions. */
const CATEGORY_GRID = 'xl:grid xl:grid-cols-[minmax(8rem,1fr)_repeat(5,4.75rem)_minmax(13rem,1.2fr)_6.5rem] xl:items-start xl:gap-x-2';

const CategoryHeader: React.FC = () => {
  const { t } = useTranslation();
  const { label } = useRoleLabels();
  return (
    <div aria-hidden className={`hidden border-b border-border px-4 py-2 text-control font-medium text-muted-foreground ${CATEGORY_GRID} xl:items-end`}>
      <span>{t('administration:documentCategories.categoryColumn', 'Category')}</span>
      {ROLE_ORDER.map((role) => <span key={role} className="text-center leading-tight">{label(role)}</span>)}
      <span>{t('administration:documentCategories.hiddenFromShort', 'Hidden from')}</span>
      <span />
    </div>
  );
};

type CategoryStatusAction = 'archive' | 'restore';

interface PendingStatusChange {
  id: string;
  action: CategoryStatusAction;
  error?: { headline: string; detail?: string };
}

const CategoryCard: React.FC<{
  category: DocumentCategory;
  canManage: boolean;
  isFirst: boolean;
  isLast: boolean;
  busy: boolean;
  entryBusy: boolean;
  unavailable: boolean;
  pendingStatus?: PendingStatusChange;
  onUndoStatus?: () => void;
  currentCategory: () => DocumentCategory | undefined;
  onSaveRoles: (roles: CategoryRole[], hiddenJobRoles: string[], openedRoles?: readonly CategoryRole[]) => Promise<boolean>;
  onRename: (name: string) => Promise<boolean>;
  onArchive: () => void;
  onRestore: () => void;
  onMove: (delta: -1 | 1) => void;
}> = ({ category, canManage, isFirst, isLast, busy, entryBusy, unavailable, pendingStatus, onUndoStatus, currentCategory, onSaveRoles, onRename, onArchive, onRestore, onMove }) => {
  const { t } = useTranslation();
  const display = categoryDisplay((key, fallback) => t(key, fallback), category);
  const accessKey = (c: DocumentCategory) => JSON.stringify([ROLE_ORDER.filter((r) => c.roles.includes(r)), [...(c.hidden_job_roles ?? [])].sort()]);
  const [accessDraft, setAccessDraft] = useState<{ roles: CategoryRole[]; hidden: string[]; baseline: string; opened: CategoryRole[] } | null>(null);
  const [nameDraft, setNameDraft] = useState<{ value: string; baseline: string } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const roles = canManage && accessDraft ? new Set(accessDraft.roles) : new Set(category.roles);
  const hidden = canManage && accessDraft ? accessDraft.hidden : (category.hidden_job_roles ?? []);
  const name = nameDraft?.value ?? category.name;
  const dirty = accessDraft !== null;
  const nameDirty = nameDraft !== null && nameDraft.value.trim() !== nameDraft.baseline;
  const accessConflict = dirty && accessKey(category) !== accessDraft.baseline;
  const nameConflict = nameDirty && category.name !== nameDraft.baseline;
  const stageAccess = (nextRoles: CategoryRole[], nextHidden: string[]) => {
    const baseline = accessDraft?.baseline ?? accessKey(category);
    const key = JSON.stringify([ROLE_ORDER.filter((r) => nextRoles.includes(r)), [...nextHidden].sort()]);
    // #3797: the viewer roles as the first edit found them; the database refuses the save when a colleague saved the roles since.
    setAccessDraft(key === baseline ? null : { roles: nextRoles, hidden: nextHidden, baseline, opened: accessDraft?.opened ?? ROLE_ORDER.filter((r) => category.roles.includes(r)) });
  };
  const setHidden = (nextHidden: string[]) => stageAccess(ROLE_ORDER.filter((r) => roles.has(r)), nextHidden);
  const roleName = useBuiltInRoleName();
  const jobRoleOptions = useJobRoleOptions(t('administration:documentCategories.hideChoose', 'Hide from a job role…'));
  const hideOptions = jobRoleOptions.filter((o) => o.value !== 'administrator' && !hidden.includes(o.value));
  const pageSave = useSettingsSaveEntry(canManage || dirty ? { dirty, invalid: !canManage || unavailable || accessConflict, busy: entryBusy, reset: () => setAccessDraft(null), save: async () => {
    const current = currentCategory();
    if (!canManage || !accessDraft || !current || accessKey(current) !== accessDraft.baseline || !await onSaveRoles(accessDraft.roles, accessDraft.hidden, accessDraft.opened)) throw new Error('Category was not saved');
    setAccessDraft(null);
  } } : null);
  const nameShared = useSettingsSaveEntry(canManage || nameDirty ? { dirty: nameDirty, invalid: !canManage || unavailable || nameConflict || name.trim() === '', busy: entryBusy, reset: () => { setNameDraft(null); setRenaming(false); }, save: async () => {
    const current = currentCategory();
    if (!canManage || !nameDraft || !current || current.name !== nameDraft.baseline || !await onRename(nameDraft.value)) throw new Error('Category was not renamed');
    setNameDraft(null); setRenaming(false);
  } } : null);
  const archived = category.archived_at !== null;
  const menuItems = canManage ? [
    ...(!category.is_system && !renaming ? [{ label: t('administration:documentCategories.rename', 'Rename'), onClick: () => setRenaming(true), disabled: busy }] : []),
    ...(!category.is_system ? [archived
      ? pendingStatus?.action === 'restore'
        ? { label: t('administration:documentCategories.undoRestore', 'Undo restore'), onClick: () => onUndoStatus?.(), disabled: busy }
        : { label: t('administration:documentCategories.restore', 'Restore'), onClick: onRestore, disabled: busy }
      : pendingStatus?.action === 'archive'
        ? { label: t('administration:documentCategories.undoArchive', 'Undo archive'), onClick: () => onUndoStatus?.(), disabled: busy }
        : { label: t('administration:documentCategories.archive', 'Archive'), onClick: onArchive, disabled: busy }] : []),
    ...(!archived ? [
      { label: t('administration:documentCategories.moveUp', 'Move up'), onClick: () => onMove(-1), disabled: busy || isFirst },
      { label: t('administration:documentCategories.moveDown', 'Move down'), onClick: () => onMove(1), disabled: busy || isLast },
    ] : []),
  ] : [];
  return (
    <div role="listitem" className={`space-y-3 border-b border-border px-4 py-3 last:border-b-0 xl:space-y-0 ${CATEGORY_GRID}`} data-testid={`document-category-${category.id}`}>
      <div className="min-w-0 xl:pt-1.5">
        {renaming && canManage ? (
          <div className="flex min-w-0 flex-col gap-2">
            <TextField
              label={t('administration:documentCategories.name', 'Category name')}
              hideLabel
              value={name}
              maxLength={120}
              disabled={busy || !canManage}
              onChange={(value) => setNameDraft({ value, baseline: nameDraft?.baseline ?? category.name })}
              fullWidth
            />
            <SettingsChangedMark changed={nameShared && nameDirty} />
            <div className="flex flex-wrap gap-2">
              {!pageSave && <Button
                variant="primary"
                disabled={busy || nameConflict || name.trim() === '' || name.trim() === category.name}
                onClick={() => { void onRename(name).then((ok) => { if (ok) { setNameDraft(null); setRenaming(false); } }); }}
              >
                {t('administration:documentCategories.saveName', 'Save name')}
              </Button>}
              <Button variant="outline" disabled={busy} onClick={() => { setNameDraft(null); setRenaming(false); }}>
                {t('administration:documentCategories.cancel', 'Cancel')}
              </Button>
            </div>
          </div>
        ) : (
          <h3 className="min-w-0 break-words text-control font-semibold">{display}</h3>
        )}
        {(category.is_system || archived || pendingStatus) && (
          <div className="mt-1 flex flex-wrap gap-1">
            {category.is_system && <Badge>{t('administration:documentCategories.system', 'System')}</Badge>}
            {archived && <Badge>{t('administration:documentCategories.archived', 'Archived')}</Badge>}
            {pendingStatus?.action === 'archive' && <Badge>{t('administration:documentCategories.pendingArchiveBadge', 'Pending archive')}</Badge>}
            {pendingStatus?.action === 'restore' && <Badge>{t('administration:documentCategories.pendingRestoreBadge', 'Pending restore')}</Badge>}
          </div>
        )}
        {pendingStatus?.error && (
          <p role="alert" className="mt-1 text-control text-destructive-text">
            {pendingStatus.error.headline}{pendingStatus.error.detail ? ` — ${pendingStatus.error.detail}` : ''}
          </p>
        )}
        {(!canManage && (dirty || nameDirty)) && <p role="status" className="text-control text-muted-foreground">{t('administration:pageSave.draftHeld', 'Your unsaved change is kept. Reset it or resume editing when access returns.')}</p>}
        {canManage && (accessConflict || nameConflict) && <p role="status" className="text-control text-muted-foreground">{t('administration:pageSave.remoteChanged', 'The saved setting changed. Your edit is kept; reset to load the saved value.')}</p>}
        <SettingsChangedMark changed={pageSave && dirty} />
      </div>

      <RoleBoxes
        cells
        idPrefix={`cat-${category.id}`}
        legend={t('administration:documentCategories.viewers', 'Who can see documents in this category')}
        roles={roles}
        disabled={!canManage || busy}
        onToggle={(role, next) => { const nextRoles = new Set(roles); if (next) nextRoles.add(role); else nextRoles.delete(role); stageAccess(ROLE_ORDER.filter((r) => nextRoles.has(r)), hidden); }}
      />

      <div className="min-w-0 space-y-2">
        <p className="text-control font-medium text-muted-foreground xl:sr-only">{t('administration:documentCategories.hiddenFrom', 'Hidden from these job roles')}</p>
        {hidden.length === 0
          ? (canManage ? null : <p className="text-control text-muted-foreground xl:pt-1.5">{t('administration:documentCategories.hiddenNoneShort', 'None')}</p>)
          : <ul className="flex flex-wrap gap-1">{hidden.map((key) => (
            <li key={key} className="inline-flex items-center"><Badge>{roleName(key)}</Badge>{canManage && (
              <Button variant="ghost" size="sm" disabled={busy} aria-label={t('administration:documentCategories.unhide', 'Show it to {{role}} again', { role: roleName(key) })}
                onClick={() => setHidden(hidden.filter((k) => k !== key))}>{t('administration:documentCategories.unhideShort', 'Remove')}</Button>)}</li>))}</ul>}
        {canManage && (
          <SelectField disabled={busy} label={t('administration:documentCategories.hideFrom', 'Hide from a job role')} hideLabel value="" options={hideOptions} compact
            onChange={(key) => { if (key) setHidden([...hidden, key]); }} />
        )}
      </div>

      {canManage ? (
        <div className="flex items-center gap-2 xl:justify-end">
          {!pageSave && <Button variant={dirty ? 'primary' : 'outline'} disabled={!dirty || busy || accessConflict} onClick={() => { void onSaveRoles(ROLE_ORDER.filter((r) => roles.has(r)), hidden, accessDraft?.opened).then((ok) => { if (ok) setAccessDraft(null); }); }}
            aria-label={t('administration:documentCategories.saveRoles', 'Save who can see it')}>
            {t('administration:documentCategories.saveShort', 'Save')}
          </Button>}
          {menuItems.length > 0 && <RowMenu items={menuItems} ariaLabel={t('administration:documentCategories.moreActions', 'More actions for {{name}}', { name: display })} />}
        </div>
      ) : <span className="hidden xl:block" />}
    </div>
  );
};

interface PendingCategoryCreate {
  draftId: string;
  name: string;
  roles: CategoryRole[];
  error?: { headline: string; detail?: string };
}

const PendingCategoryCard: React.FC<{
  draft: PendingCategoryCreate;
  canManage: boolean;
  busy: boolean;
  onUpdate: (patch: Partial<Pick<PendingCategoryCreate, 'name' | 'roles'>>) => void;
  onRemove: () => void;
}> = ({ draft, canManage, busy, onUpdate, onRemove }) => {
  const { t } = useTranslation();
  const roles = useMemo(() => new Set<CategoryRole>(draft.roles), [draft.roles]);
  const nameError = draft.name.trim() === '' ? t('administration:documentCategories.nameRequired', 'Enter a category name') : undefined;
  return (
    <div role="listitem" className={`space-y-3 border-b border-border px-4 py-3 last:border-b-0 xl:space-y-0 ${CATEGORY_GRID}`} data-testid={`document-category-draft-${draft.draftId}`}>
      <div className="min-w-0 xl:pt-1.5">
        <div className="flex min-w-0 flex-col gap-1.5">
          <TextField
            label={t('administration:documentCategories.name', 'Category name')}
            hideLabel
            value={draft.name}
            maxLength={120}
            disabled={!canManage || busy}
            error={nameError}
            onChange={(name) => onUpdate({ name })}
            fullWidth
          />
          <div className="flex flex-wrap gap-1">
            <Badge>{t('administration:documentCategories.pendingBadge', 'New')}</Badge>
          </div>
          {draft.error && (
            <p role="alert" className="text-control text-destructive-text">
              {draft.error.headline}{draft.error.detail ? ` — ${draft.error.detail}` : ''}
            </p>
          )}
        </div>
      </div>

      <RoleBoxes
        cells
        idPrefix={`cat-draft-${draft.draftId}`}
        legend={t('administration:documentCategories.viewers', 'Who can see documents in this category')}
        roles={roles}
        disabled={!canManage || busy}
        onToggle={(role, next) => {
          const s = new Set(roles);
          if (next) s.add(role); else s.delete(role);
          onUpdate({ roles: ROLE_ORDER.filter((r) => s.has(r)) });
        }}
      />

      <div className="min-w-0 space-y-2">
        <p className="text-control text-muted-foreground xl:pt-1.5">{t('administration:documentCategories.hiddenNoneShort', 'None')}</p>
      </div>

      {canManage ? (
        <div className="flex items-center gap-2 xl:justify-end">
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            aria-label={t('administration:documentCategories.removeDraftLabel', 'Remove new category {{name}}', { name: draft.name.trim() || t('administration:documentCategories.newTitle', 'New category') })}
            onClick={onRemove}
          >
            {t('administration:documentCategories.removeDraft', 'Remove')}
          </Button>
        </div>
      ) : <span className="hidden xl:block" />}
    </div>
  );
};

const NewCategory: React.FC<{ busy: boolean; open: boolean; onClose: () => void; onCreate: (name: string, roles: CategoryRole[]) => Promise<void> }> = ({ busy, open, onClose, onCreate }) => {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [error, setError] = useState<ReturnType<typeof classifyMutationError> | null>(null);
  const [roles, setRoles] = useState<Set<CategoryRole>>(() => new Set<CategoryRole>(['Admin']));
  return (
    <EntityFormModal open={open} title={t('administration:documentCategories.newTitle', 'New category')}
      submitLabel={t('administration:documentCategories.create', 'Create category')} onClose={onClose}
      submitDisabled={name.trim() === ''} loading={busy} submitError={error}
      onSubmit={(e) => { e.preventDefault(); setError(null); void onCreate(name, ROLE_ORDER.filter((r) => roles.has(r))).catch((err: unknown) => setError(classifyMutationError(err))); }}>
      <div className="space-y-3" data-testid="document-category-new">
      <TextField
        label={t('administration:documentCategories.name', 'Category name')}
        value={name}
        maxLength={120}
        onChange={setName}
        placeholder={t('administration:documentCategories.namePlaceholder', 'e.g. Commercial approval')}
        wrapperClassName="max-w-md"
        fullWidth
        titleField
      />
      <RoleBoxes
        idPrefix="cat-new"
        legend={t('administration:documentCategories.viewers', 'Who can see documents in this category')}
        roles={roles}
        onToggle={(role, next) => setRoles((prev) => { const s = new Set(prev); if (next) s.add(role); else s.delete(role); return s; })}
      />
      <p className="text-sm text-text-secondary">
        {t('administration:documentCategories.newHint', 'Choose the roles on purpose: a new category starts with Admin only, so nobody else sees its documents until you add them.')}
      </p>
      </div>
    </EntityFormModal>
  );
};

const AdministrationDocumentCategories: React.FC = () => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const canManage = usePermission()('manage', 'documentCategory');
  const administrationSave = useContext(SettingsSaveContext)?.administration === true;
  const { data: cached, error, isPending, isError, refetch } = useDocumentCategories();
  const refused = error && 'code' in error && ['42501', 'PGRST301', 'PGRST302', 'PGRST303'].includes(String(error.code));
  const data = refused ? undefined : cached;
  const m = useDocumentCategoryMutations();
  const [newOpen, setNewOpen] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<DocumentCategory | null>(null);
  const [pendingCreates, setPendingCreates] = useState<PendingCategoryCreate[]>([]);
  const [pendingStatusChanges, setPendingStatusChanges] = useState<PendingStatusChange[]>([]);
  const [stagedOrder, setStagedOrder] = useState<string[] | null>(null);
  const [reorderError, setReorderError] = useState<{ headline: string; detail?: string } | null>(null);
  const draftSequence = useRef(0);
  const canManageRef = useRef(canManage);
  const unavailable = isError || isPending || !data;
  useLayoutEffect(() => { canManageRef.current = canManage && !unavailable; }, [canManage, unavailable]);
  const saving = useSettingsSaveBusy();
  // Access, rename, and Administration creates, archives, restores, and reorders run
  // serially inside Save. Their pending flags can outlive the resolved promise
  // by a render. Other mutations must still block the queue.
  const independentBusy = !administrationSave && (m.create.isPending || m.archive.isPending || m.restore.isPending || m.reorder.isPending);
  const writing = independentBusy || m.setAccess.isPending || m.rename.isPending || m.create.isPending || m.archive.isPending || m.restore.isPending || m.reorder.isPending;
  const busy = unavailable || saving || writing;
  const entryBusy = saving ? independentBusy : writing;

  const savedLive = useMemo(() => (data ?? []).filter((c) => c.archived_at === null), [data]);
  const savedLiveIds = useMemo(() => savedLive.map((c) => c.id), [savedLive]);
  const live = useMemo(
    () => (administrationSave ? applyCategoryOrder(savedLive, stagedOrder) : savedLive),
    [administrationSave, savedLive, stagedOrder],
  );
  const liveIds = useMemo(() => live.map((c) => c.id), [live]);
  const reorderDirty = administrationSave && stagedOrder !== null && (!data || !sameOrder(liveIds, savedLiveIds));
  const archived = (data ?? []).filter((c) => c.archived_at !== null);

  const pendingStatusById = useMemo(
    () => new Map(pendingStatusChanges.map((item) => [item.id, item])),
    [pendingStatusChanges],
  );

  const stageStatus = (id: string, action: CategoryStatusAction) => {
    if (!canManageRef.current) return;
    setPendingStatusChanges((prev) => [
      ...prev.filter((item) => item.id !== id),
      { id, action },
    ]);
  };

  const clearStatus = (id: string) => {
    if (!canManageRef.current) return;
    setPendingStatusChanges((prev) => prev.filter((item) => item.id !== id));
  };

  useSettingsSaveEntry(administrationSave && pendingCreates.length > 0 ? {
    dirty: true,
    count: pendingCreates.length,
    invalid: !canManage || unavailable || pendingCreates.some((d) => d.name.trim() === ''),
    busy: entryBusy,
    reset: () => setPendingCreates([]),
    save: async () => {
      const snapshot = pendingCreates;
      let failed = false;
      for (const draft of snapshot) {
        if (!canManageRef.current || !m.currentCategories() || draft.name.trim() === '') {
          failed = true;
          continue;
        }
        try {
          await m.create.mutateAsync({ name: draft.name.trim(), roles: draft.roles });
          setPendingCreates((prev) => prev.filter((item) => item.draftId !== draft.draftId));
        } catch (err) {
          failed = true;
          const classified = classifyMutationError(err);
          setPendingCreates((prev) => prev.map((item) => (
            item.draftId === draft.draftId ? { ...item, error: classified } : item
          )));
        }
      }
      if (failed) throw new Error('Category was not created');
    },
  } : null);

  useSettingsSaveEntry(administrationSave && pendingStatusChanges.length > 0 ? {
    dirty: true,
    count: pendingStatusChanges.length,
    invalid: !canManage || unavailable,
    busy: entryBusy,
    reset: () => setPendingStatusChanges([]),
    save: async () => {
      const snapshot = pendingStatusChanges;
      let failed = false;
      for (const change of snapshot) {
        if (!canManageRef.current) {
          failed = true;
          continue;
        }
        const target = m.currentCategories()?.find((item) => item.id === change.id);
        if (!target || target.is_system) {
          failed = true;
          continue;
        }
        const alreadyApplied = change.action === 'archive' ? target.archived_at !== null : target.archived_at === null;
        if (alreadyApplied) {
          setPendingStatusChanges((prev) => prev.filter((item) => item.id !== change.id));
          continue;
        }
        try {
          if (change.action === 'archive') {
            await m.archive.mutateAsync(change.id);
          } else {
            await m.restore.mutateAsync(change.id);
          }
          setPendingStatusChanges((prev) => prev.filter((item) => item.id !== change.id));
        } catch (err) {
          failed = true;
          const classified = classifyMutationError(err);
          setPendingStatusChanges((prev) => prev.map((item) => (
            item.id === change.id ? { ...item, error: classified } : item
          )));
        }
      }
      if (failed) throw new Error('Category status was not saved');
    },
  } : null);

  useSettingsSaveEntry(reorderDirty ? {
    dirty: true,
    count: 1,
    invalid: !canManage || unavailable,
    busy: entryBusy,
    reset: () => {
      setStagedOrder(null);
      setReorderError(null);
    },
    save: async () => {
      if (!canManageRef.current || !stagedOrder) throw new Error('Category order was not saved');
      const current = m.currentCategories();
      if (!current) throw new Error('Category order was not saved');
      const currentLiveIds = current.filter((c) => c.archived_at === null).map((c) => c.id);
      const nextIds = applyOrderToIds(currentLiveIds, stagedOrder);
      if (sameOrder(nextIds, currentLiveIds)) {
        setStagedOrder(null);
        setReorderError(null);
        return;
      }
      try {
        await m.reorder.mutateAsync(nextIds);
        setStagedOrder(null);
        setReorderError(null);
      } catch (err) {
        setReorderError(classifyMutationError(err));
        throw new Error('Category order was not saved', { cause: err });
      }
    },
  } : null);

  const staleLine = useStaleSaveLine();
  const run = async (action: () => Promise<unknown>, done: string) => {
    if (!canManageRef.current || !m.currentCategories()) return false;
    try {
      await action();
      toast(done, 'success');
      return true;
    } catch (err) {
      // An older copy (#3797): say so in the person's language; the categories are read again, so the list shows the colleague's save.
      if (isStaleRefusal(err)) { toast(staleLine(err, ''), undefined, 'warning'); return false; }
      const { headline, detail } = classifyMutationError(err);
      toast(headline, detail, 'warning');
      return false;
    }
  };

  const move = (id: string, delta: -1 | 1) => {
    if (!canManageRef.current) return;
    const ids = live.map((c) => c.id);
    const from = ids.indexOf(id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= ids.length) return;
    [ids[from], ids[to]] = [ids[to], ids[from]];
    if (administrationSave) {
      setReorderError(null);
      setStagedOrder(sameOrder(ids, savedLiveIds) ? null : ids);
      return;
    }
    void run(() => m.reorder.mutateAsync(ids), t('administration:documentCategories.reordered', 'Order saved'));
  };

  return (
    <div data-testid="administration-panel-document-categories" className="min-w-0 space-y-4">
      <SettingsSection
        title={t('administration:documentCategories.listLabel', 'Document categories')}
        description={<>
          {t('administration:documentCategories.intro', 'Each document has one category. Choose which roles can see the documents in each category; people in other roles will not see them or their files. Admin always sees every category.')}
          {' '}
          {t('administration:documentCategories.m365Note', 'Files linked from Microsoft 365 keep Microsoft’s own permissions. These settings control only the register entry, preview and open link in PMO.')}
        </>}
        notice={<>
          {isPending ? <ListState variant="loading" /> : null}
          {isError ? <ListState variant="error" section={t('administration:documentCategories.listLabel', 'Document categories')} onRetry={() => void refetch()} /> : null}
          {administrationSave && reorderError ? (
            <p role="alert" className="text-control text-destructive-text">
              {reorderError.headline}{reorderError.detail ? ` — ${reorderError.detail}` : ''}
            </p>
          ) : null}
        </>}
      >
        {data || pendingCreates.length > 0 ? (
          <div role="list" aria-label={t('administration:documentCategories.listLabel', 'Document categories')} className="min-w-0">
            <CategoryHeader />
            {live.map((c, i) => (
              <CategoryCard
                key={c.id}
                category={c}
                canManage={canManage}
                isFirst={i === 0}
                isLast={i === live.length - 1}
                busy={busy} entryBusy={entryBusy} unavailable={unavailable}
                pendingStatus={administrationSave ? pendingStatusById.get(c.id) : undefined}
                onUndoStatus={() => clearStatus(c.id)}
                currentCategory={() => m.currentCategories()?.find((item) => item.id === c.id)}
                onSaveRoles={(roles, keys, openedRoles) => run(() => m.setAccess.mutateAsync({ id: c.id, roles, keys, openedRoles }), t('administration:documentCategories.rolesSaved', 'Saved'))}
                onRename={(name) => run(() => m.rename.mutateAsync({ id: c.id, name }), t('administration:documentCategories.renamed', 'Category renamed'))}
                onArchive={() => setArchiveTarget(c)}
                onRestore={() => {
                  if (administrationSave) {
                    stageStatus(c.id, 'restore');
                    return;
                  }
                  void run(() => m.restore.mutateAsync(c.id), t('administration:documentCategories.restored', 'Category restored'));
                }}
                onMove={(delta) => move(c.id, delta)}
              />
            ))}
            {administrationSave && pendingCreates.map((draft) => (
              <PendingCategoryCard
                key={draft.draftId}
                draft={draft}
                canManage={canManage}
                busy={busy}
                onUpdate={(patch) => setPendingCreates((prev) => prev.map((item) => (
                  item.draftId === draft.draftId ? { ...item, ...patch, error: undefined } : item
                )))}
                onRemove={() => setPendingCreates((prev) => prev.filter((item) => item.draftId !== draft.draftId))}
              />
            ))}
          </div>
        ) : null}
      </SettingsSection>
      {data ? (
        <>
          {canManage && (
            <AdministrationActions><Button variant="outline" disabled={busy} onClick={() => setNewOpen(true)}>
              <Icon name="plus" />{t('administration:documentCategories.newTitle', 'New category')}
            </Button></AdministrationActions>
          )}
          {canManage && (
            <NewCategory key={newOpen ? 'open' : 'closed'} open={newOpen} onClose={() => setNewOpen(false)}
              busy={busy} onCreate={async (name, roles) => {
                if (administrationSave) {
                  if (!canManageRef.current) return;
                  const draftId = `new-${++draftSequence.current}`;
                  setPendingCreates((prev) => [...prev, { draftId, name: name.trim(), roles }]);
                  setNewOpen(false);
                  return;
                }
                await m.create.mutateAsync({ name, roles });
                toast(t('administration:documentCategories.created', 'Category created'), 'success');
                setNewOpen(false);
              }} />
          )}
          {archived.length > 0 && (
            <SettingsSection title={t('administration:documentCategories.archivedHeading', 'Archived categories')}>
              <div role="list" aria-label={t('administration:documentCategories.archivedHeading', 'Archived categories')} className="min-w-0">
              <CategoryHeader />
              {archived.map((c) => (
                <CategoryCard
                  key={c.id}
                  category={c}
                  canManage={canManage}
                  isFirst
                  isLast
                  busy={busy} entryBusy={entryBusy} unavailable={unavailable}
                  pendingStatus={administrationSave ? pendingStatusById.get(c.id) : undefined}
                  onUndoStatus={() => clearStatus(c.id)}
                  currentCategory={() => m.currentCategories()?.find((item) => item.id === c.id)}
                  onSaveRoles={(roles, keys, openedRoles) => run(() => m.setAccess.mutateAsync({ id: c.id, roles, keys, openedRoles }), t('administration:documentCategories.rolesSaved', 'Saved'))}
                  onRename={(name) => run(() => m.rename.mutateAsync({ id: c.id, name }), t('administration:documentCategories.renamed', 'Category renamed'))}
                  onArchive={() => undefined}
                  onRestore={() => {
                    if (administrationSave) {
                      stageStatus(c.id, 'restore');
                      return;
                    }
                    void run(() => m.restore.mutateAsync(c.id), t('administration:documentCategories.restored', 'Category restored'));
                  }}
                  onMove={() => undefined}
                />
              ))}
              </div>
            </SettingsSection>
          )}
        </>
      ) : null}
      <ConfirmDialog
        open={archiveTarget !== null}
        title={t('administration:documentCategories.archiveTitle', 'Archive this category?')}
        description={t('administration:documentCategories.archiveBody', 'No new document can be filed in it. Documents already in it stay visible to the same roles.')}
        confirmLabel={t('administration:documentCategories.archive', 'Archive')}
        loading={!administrationSave && m.archive.isPending}
        onCancel={() => setArchiveTarget(null)}
        onConfirm={() => {
          const target = archiveTarget;
          setArchiveTarget(null);
          if (!target || !canManageRef.current) return;
          if (administrationSave) {
            stageStatus(target.id, 'archive');
            return;
          }
          void run(() => m.archive.mutateAsync(target.id), t('administration:documentCategories.archivedDone', 'Category archived'));
        }}
      />
    </div>
  );
};

export default AdministrationDocumentCategories;
