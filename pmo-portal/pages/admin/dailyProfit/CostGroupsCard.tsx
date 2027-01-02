import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { LedgerAccountPicker } from '@/src/components/accounting/LedgerAccountPicker';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import { useSettingsSaveBusy, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { Button } from '@/src/components/blocks/ActionButton';
import { RemovableListItem } from '@/src/components/blocks/FramedList';
import { ListState } from '@/src/components/blocks/ListState';
import { SettingRow } from '@/src/components/blocks/SettingRow';
import { SelectField, TextField } from '@/src/components/blocks/fields';
import { focusAfterRow } from '@/src/components/blocks/form/inlineRow';
import { useDailyProfitSetup, useDailyProfitSetupMutations, useInvalidateDailyProfit } from '@/src/hooks/useDailyProfitSetup';
import { useRefusalLine } from '@/src/lib/refusals';
import type { CostGroupKey, CostGroupSetting, CostMark } from '@/src/lib/dailyProfit/contract';

const columns = 'sm:grid sm:grid-cols-[minmax(0,1.2fr)_9rem_minmax(0,1.3fr)] sm:gap-4';
const sameList = (a: readonly string[], b: readonly string[]) => [...a].sort().join('\n') === [...b].sort().join('\n');

/**
 * Administration › Project setup › Cost groups of daily profit (REQ-38, REQ-44): the name and the mark of each group, and the ledger
 * accounts whose cost shows as "Not in daily profit". The mark places a cost in a column and changes no figure. Admin only (UX); the
 * RPCs are the authority (ADR-0016). Every edit waits for the save of the page.
 */
const CostGroupsCard: React.FC = () => {
  const { t } = useTranslation('dailyProfit');
  const may = usePermission()('manage', 'revenuePlanSettings');
  const setup = useDailyProfitSetup(may);
  const { saveGroup, saveSettings } = useDailyProfitSetupMutations({ deferInvalidate: true });
  const invalidateDailyProfit = useInvalidateDailyProfit();
  const refusal = useRefusalLine();
  const saving = useSettingsSaveBusy();
  const [drafts, setDrafts] = useState<Partial<Record<CostGroupKey, { name?: string; mark?: CostMark }>>>({});
  const [accountsDraft, setAccountsDraft] = useState<{ list: string[]; before: string[] } | null>(null);
  const addAccountRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string>();

  const canEdit = may && setup.data?.canEditGroups === true;
  const appName = (group: CostGroupSetting) => t(`groups.${group.key}`);
  /** The group as it is after the save. An empty field, or the word of the app, gives back the name of the app. */
  const edited = (group: CostGroupSetting): CostGroupSetting => {
    const { name, mark } = drafts[group.key] ?? {};
    const typed = name?.trim();
    return { key: group.key, mark: mark ?? group.mark, name: typed === undefined ? group.name : typed === '' || typed === appName(group) ? null : typed };
  };
  const groups = setup.data?.groups ?? [];
  const changed = groups.map((group) => ({ group, next: edited(group) }))
    .map(({ group, next }) => ({ key: group.key, ...(next.name === group.name ? {} : { name: next.name }), ...(next.mark === group.mark ? {} : { mark: next.mark }) }))
    .filter((one) => 'name' in one || 'mark' in one);
  const savedAccounts = setup.data?.settings.erpOnlyAccounts ?? [];
  const accounts = accountsDraft?.list ?? savedAccounts;
  const accountsChanged = accountsDraft !== null && !sameList(accountsDraft.list, accountsDraft.before);
  /** The list keeps the one it started from, so a change of another person meanwhile stays. */
  const setAccounts = (list: string[]) => setAccountsDraft((draft) => ({ list, before: draft?.before ?? savedAccounts }));
  const count = changed.length + Number(accountsChanged);

  useSettingsSaveEntry(canEdit ? {
    dirty: count > 0, count, busy: saveGroup.isPending || saveSettings.isPending,
    reset: () => { setDrafts({}); setAccountsDraft(null); setError(undefined); },
    save: async () => {
      setError(undefined);
      try {
        const results = await Promise.allSettled(changed.map((group) => saveGroup.mutateAsync(group)));
        const saved = changed.filter((_, i) => results[i].status === 'fulfilled').map((group) => group.key);
        if (saved.length > 0) {
          setDrafts((all) => {
            const next = { ...all };
            for (const key of saved) delete next[key];
            return next;
          });
        }
        const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
        if (failed) throw failed.reason;
        if (accountsChanged) {
          await saveSettings.mutateAsync({ erpOnlyAccounts: accounts, erpOnlyAccountsBefore: accountsDraft.before });
          setAccountsDraft(null);
        }
      } catch (err) { setError(refusal(err)); throw err; }
      finally { if (count > 0) await invalidateDailyProfit(); }
    },
  } : null);

  if (!may || (setup.data && !canEdit)) return null;
  const edit = (key: CostGroupKey, patch: { name?: string; mark?: CostMark }) => { setError(undefined); setDrafts((all) => ({ ...all, [key]: { ...all[key], ...patch } })); };

  return (
    <section id="daily-profit-cost-groups" tabIndex={-1} className="scroll-mt-4" aria-labelledby="daily-profit-cost-groups-heading">
      <h2 id="daily-profit-cost-groups-heading" className="text-group font-semibold tracking-[-0.01em]">{t('costGroups.title')}</h2>
      <p className="mt-1 max-w-prose text-control text-muted-foreground">{t('costGroups.help')}</p>
      {setup.isError && !setup.data ? <div className="mt-3"><ListState variant="error" title={t('costGroups.loadError')} onRetry={() => void setup.refetch()} /></div>
        : !setup.data ? <div className="mt-3"><ListState variant="loading" rows={4} /></div> : <>
          <div aria-hidden="true" className={`mt-3 hidden border-b border-border py-2 text-label text-muted-foreground ${columns}`}>
            <span>{t('costGroups.name')}</span><span>{t('costGroups.mark')}</span><span>{t('costGroups.sourceHead')}</span>
          </div>
          <ul className="divide-y divide-border">
            {groups.map((group) => {
              const name = group.name ?? appName(group);
              return (
                <li key={group.key} data-testid={`cost-group-${group.key}`} className={`grid items-center gap-2 py-3 ${columns}`}>
                  <TextField id={`cost-group-name-${group.key}`} hideLabel label={t('costGroups.nameOf', { group: name })} placeholder={appName(group)} maxLength={60} disabled={saving}
                    value={drafts[group.key]?.name ?? name} onChange={(value) => edit(group.key, { name: value })} />
                  <SelectField id={`cost-group-mark-${group.key}`} hideLabel label={t('costGroups.markOf', { group: name })} disabled={saving}
                    value={drafts[group.key]?.mark ?? group.mark} onChange={(value) => edit(group.key, { mark: value as CostMark })}
                    options={[{ value: 'fixed', label: t('marks.fixed') }, { value: 'variable', label: t('marks.variable') }]} />
                  <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-control text-muted-foreground">
                    <span>{t(`costGroups.source.${group.key}`)}</span>
                    <SettingsChangedMark changed={changed.some((one) => one.key === group.key)} />
                  </div>
                </li>
              );
            })}
          </ul>
          {setup.data.settings.erpConnected && (
            <SettingRow className="border-t border-border px-0 pb-0" label={t('costGroups.erpOnly.label')} help={t('costGroups.erpOnly.help')}>
              {accounts.length === 0 ? <p className="text-control text-muted-foreground">{t('costGroups.erpOnly.empty')}</p> : (
                <ul className="grid w-full gap-2" aria-label={t('costGroups.erpOnly.label')}>
                  {accounts.map((account) => (
                    <RemovableListItem key={account}>
                      <span className="min-w-0 flex-1 break-words">{account}</span>
                      <Button variant="ghost" size="sm" className="max-sm:min-h-11" disabled={saving} aria-label={t('costGroups.erpOnly.remove', { account })}
                        onClick={() => { setError(undefined); setAccounts(accounts.filter((one) => one !== account)); focusAfterRow(() => addAccountRef.current?.querySelector<HTMLElement>('button, input, [role="combobox"]')); }}>{t('fuel.remove')}</Button>
                    </RemovableListItem>
                  ))}
                </ul>
              )}
              <div ref={addAccountRef} className="w-full max-w-md">
                <LedgerAccountPicker module="administration" kind="account" label={t('costGroups.erpOnly.add')} value=""
                  onChange={(account) => { if (account && !saving && !accounts.includes(account)) { setError(undefined); setAccounts([...accounts, account]); } }} />
              </div>
              <SettingsChangedMark changed={accountsChanged} />
            </SettingRow>
          )}
          {error && <p role="alert" className="mt-2 text-control text-destructive-text">{error}</p>}
        </>}
    </section>
  );
};

export default CostGroupsCard;
