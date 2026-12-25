import { SettingsSaveContext, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import React, { useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { usePermission } from '@/src/auth/usePermission';
import { Button } from '@/src/components/blocks/ActionButton';
import { TextField } from '@/src/components/blocks/fields';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { SettingsSection } from '@/src/components/blocks/SettingsSection';
import { RenameHeader, RenameList } from './admin/RenameRows';
import { renameRow } from './admin/renameRowClasses';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { BUILT_IN_ROLES, type BuiltInRole } from '@/src/auth/builtInRoles';
import { ROLE_NAME_LOCALES, ROLE_NAME_MAX, resetOrgRoleName, saveOrgRoleName, validateRoleName, type RoleNameLocale } from '@/src/lib/db/orgRoleNames';
import { ORG_ROLE_NAMES_KEY, useOrgRoleNames } from '@/src/hooks/useOrgRoleNames';

/**
 * Administration › Terminology › Role names (#2712). The Admin renames each of the 28 built-in roles in English and
 * Bahasa Indonesia. Display only: the role key, access level and stored data never change. The default shown beside each
 * field comes from the catalogue, never from the override. RLS is the write authority (ADR-0016).
 */
const LOCALE_NAME: Record<RoleNameLocale, string> = { en: 'English', id: 'Bahasa Indonesia' };

/** One role, both languages, ONE save: it saves whichever languages were changed (a blanked language goes back to its default
 *  name) and Reset returns both. */
const RoleNameCard: React.FC<{ role: BuiltInRole; current?: Partial<Record<RoleNameLocale, string>> }> = ({ role, current }) => {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const canEdit = usePermission()('edit', 'user');
  const administrationSave = useContext(SettingsSaveContext)?.administration ?? false;
  const qc = useQueryClient();
  const [names, setNames] = useState<Record<RoleNameLocale, string>>({ en: current?.en ?? '', id: current?.id ?? '' });
  const previous = useRef<Record<RoleNameLocale, string>>({ en: current?.en ?? '', id: current?.id ?? '' });
  useEffect(() => {
    const next = { en: current?.en ?? '', id: current?.id ?? '' };
    const before = previous.current;
    setNames((draft) => ({ en: !administrationSave || draft.en === before.en ? next.en : draft.en, id: !administrationSave || draft.id === before.id ? next.id : draft.id }));
    previous.current = next;
  }, [current?.en, current?.id, administrationSave]);
  const refresh = () => qc.invalidateQueries({ queryKey: ORG_ROLE_NAMES_KEY });
  const save = useMutation({
    mutationFn: async () => {
      for (const locale of ROLE_NAME_LOCALES) {
        if (names[locale] === (current?.[locale] ?? '')) continue;
        if (names[locale].trim() === '') { if (current?.[locale] !== undefined) await resetOrgRoleName(role.key, locale); continue; }
        await saveOrgRoleName({ roleKey: role.key, locale, name: names[locale] });
      }
    },
    onSuccess: () => {
      if (!administrationSave) toast(t('administration:roleNames.saved', 'Role name saved'), undefined, 'success');
    },
    onError: (e) => {
      if (!administrationSave) setNames({ en: current?.en ?? '', id: current?.id ?? '' });
      toast(classifyMutationError(e).headline, undefined, 'error');
    },
    onSettled: refresh,
  });
  const reset = useMutation({
    mutationFn: async () => { for (const locale of ROLE_NAME_LOCALES) if (current?.[locale] !== undefined) await resetOrgRoleName(role.key, locale); },
    onSuccess: () => {
      toast(t('administration:roleNames.resetDone', 'Back to the default name'), undefined, 'success');
    },
    onError: (e) => {
      setNames({ en: current?.en ?? '', id: current?.id ?? '' });
      toast(classifyMutationError(e).headline, undefined, 'error');
    },
    onSettled: refresh,
  });
  const busy = save.isPending || reset.isPending;
  const dirty = ROLE_NAME_LOCALES.some((l) => names[l] !== (current?.[l] ?? ''));
  const invalid = ROLE_NAME_LOCALES.some((l) => names[l].trim() !== '' && validateRoleName({ roleKey: role.key, locale: l, name: names[l] }) !== null);
  const hasOverride = ROLE_NAME_LOCALES.some((l) => current?.[l] !== undefined);
  const pageSave = useSettingsSaveEntry(canEdit ? { dirty, invalid, busy, save: () => save.mutateAsync(), reset: () => setNames({ en: current?.en ?? '', id: current?.id ?? '' }) } : null);
  return (
    <div role="listitem" className={renameRow('two-fields')} data-testid={`role-name-card-${role.key}`}>
      <div className="min-w-0 xl:pt-2">
        <h3 className="text-control font-semibold">{i18n.resolvedLanguage?.startsWith('id') ? role.nameId : role.nameEn}</h3>
        {hasOverride && (
          <p className="text-control text-muted-foreground">
            {t('administration:terminology.default', 'Default')}: {role.nameEn} · {role.nameId}
          </p>
        )}
      </div>
      {ROLE_NAME_LOCALES.map((locale) => {
        const fallback = locale === 'id' ? role.nameId : role.nameEn;
        return (
          <div key={locale} className="min-w-0" data-testid={`role-name-row-${role.key}-${locale}`}>
            <p className="mb-1 text-control font-medium xl:sr-only">{LOCALE_NAME[locale]}</p>
            <TextField label={t('administration:roleNames.name', 'Name')} hideLabel disabled={!canEdit || busy} value={names[locale]} placeholder={fallback} helper={!names[locale] ? `${t('administration:terminology.default', 'Default')}: ${fallback}` : undefined}
              maxLength={ROLE_NAME_MAX} onChange={(v) => setNames((n) => ({ ...n, [locale]: v }))} fullWidth />
            <SettingsChangedMark changed={pageSave && names[locale] !== (current?.[locale] ?? '')} />
          </div>
        );
      })}
      {canEdit ? (
        <div className="flex gap-2 xl:w-20 xl:justify-end">
          {!pageSave && <Button variant={dirty ? 'primary' : 'outline'} disabled={!dirty || invalid || busy} onClick={() => save.mutate()}>
            {t('administration:terminology.save', 'Save')}
          </Button>}
          <Button variant="ghost" size="sm" disabled={!hasOverride || busy} onClick={() => administrationSave ? setNames({ en: '', id: '' }) : reset.mutate()}>
            {t('administration:terminology.reset', 'Reset')}
          </Button>
        </div>
      ) : <span className="hidden xl:block xl:w-20" />}
    </div>
  );
};

const AdministrationRoleNames: React.FC = () => {
  const { t } = useTranslation();
  const { data, isLoading, isError, refetch } = useOrgRoleNames();
  return (
    <div className="min-w-0" data-testid="administration-role-names">
      <SettingsSection
        title={t('administration:roleNames.title', 'Role names')}
        description={t('administration:roleNames.intro', 'Rename the built-in roles to match your organisation. Only the displayed name changes; what each role can do stays the same.')}
        notice={
          isLoading ? <ListState variant="loading" />
            : isError ? <ListState variant="error" section={t('administration:roleNames.title', 'Role names')} onRetry={() => void refetch()} />
              : undefined
        }
      >
        {!isLoading && !isError
          ? (
            <RenameList label={t('administration:roleNames.title', 'Role names')}>
              <RenameHeader layout="two-fields" first={t('administration:roleNames.role', 'Role')} columns={[LOCALE_NAME.en, LOCALE_NAME.id]} />
              {BUILT_IN_ROLES.map((role) => (
                <RoleNameCard key={role.key} role={role} current={{ en: data?.en?.[role.key], id: data?.id?.[role.key] }} />
              ))}
            </RenameList>
          )
          : null}
      </SettingsSection>
    </div>
  );
};

export default AdministrationRoleNames;
