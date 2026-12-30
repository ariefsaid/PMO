import { AutoPagedDataTable as DataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import { useSettingsSaveBusy, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import { toDraft, type RuleFormValues } from './costAttributionDraft';
import { orgDayNow } from '@/src/hooks/useOrgToday';
import React, { useLayoutEffect, useRef, useState } from 'react';
import { toAppError } from '@/src/lib/appError';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { useToast } from '@/src/components/blocks/Toast';
import { AdministrationActions, AdministrationTitleAddon } from '@/src/components/admin/AdministrationActions';
import { ListPage } from '@/src/components/templates/ListPage';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { useProjectOptions } from '@/src/hooks/useFkOptions';
import { useOrgCurrency } from '@/src/hooks/useOrgCurrency';
import { formatDay } from '@/src/lib/format';
import {
  endCostAttributionRule,
  listCostAttributionRules,
  listRuleAccounts,
  saveCostAttributionRule,
  type CostAttributionRule,
} from '@/src/lib/repositories/costAttribution';
import CostAttributionRuleForm from './CostAttributionRuleForm';
import { findRuleTies, mayTie, possibleTieKeys } from './costAttributionTies';
import { useRuleErrorCopy } from './useRuleErrorCopy';

import { type Column } from '@/src/components/templates/table';
import { SettingsRecordList } from '@/src/components/templates/table/SettingsRecordList';
import { SettingsReadOnlyNotice } from '@/src/components/blocks/SettingsSection';
/**
 * Administration › Accounting setup › Cost attribution (#1271, AC-7). Rules place ledger cost that has no ERP
 * project onto projects, read-side only. Finance and Admin manage (`can('manage','costAttribution')` is UX only —
 * the RPCs are the authority); the other roles that can open this read it.
 */
const QUERY_KEY = ['cost-attribution-rules'] as const;

const todayIso = orgDayNow;

type DraftRule = { rule: CostAttributionRule | null; values: RuleFormValues; error?: string }
  | { rule: CostAttributionRule; endDate: string; error?: string };

const CostAttribution: React.FC = () => {
  const { t } = useTranslation();
  const canManage = usePermission()('manage', 'costAttribution');
  const { toast } = useToast();
  const qc = useQueryClient();
  const currency = useOrgCurrency();
  const toError = useRuleErrorCopy();
  const [form, setForm] = useState<{ rule: CostAttributionRule | null; key?: string; values?: RuleFormValues } | null>(null);
  const [ending, setEnding] = useState<CostAttributionRule | null>(null);
  const projects = useProjectOptions({ enabled: form !== null }); // only the rule form lists projects

  const rules = useQuery({ queryKey: QUERY_KEY, queryFn: () => listCostAttributionRules() });
  // The save refuses a tie, but a later change of the ERP account tree can create one (#1362).
  const needsTree = mayTie(rules.data ?? []);
  const accounts = useQuery({ queryKey: ['cost-attribution-accounts'], queryFn: listRuleAccounts, enabled: needsTree });
  const ties = needsTree && !accounts.data ? [] : findRuleTies(rules.data ?? [], accounts.data ?? []);
  const unchecked = needsTree && accounts.isError ? possibleTieKeys(rules.data ?? []) : null;
  const reload = () => qc.invalidateQueries({ queryKey: QUERY_KEY });
  const end = useMutation({
    mutationFn: (rule: CostAttributionRule) => endCostAttributionRule(rule.rule_key, todayIso(), rule.version),
    onSuccess: reload,
  });

  const [changes, setChanges] = useState(new Map<string, DraftRule>());
  const saving = useSettingsSaveBusy();
  const stage = (key: string, change: DraftRule) => setChanges(prev => new Map(prev).set(key, change));
  const undo = (key: string) => setChanges(prev => {
    const next = new Map(prev);
    next.delete(key);
    return next;
  });
  const stale = ({ rule }: DraftRule) => !!rule && rules.data?.find(row => row.rule_key === rule.rule_key)?.version !== rule.version;
  const writable = useRef(false);
  useLayoutEffect(() => {
    writable.current = canManage;
    return () => { writable.current = false; };
  }, [canManage]);
  const shared = useSettingsSaveEntry({
    dirty: changes.size > 0,
    count: changes.size,
    busy: rules.isFetching,
    invalid: !canManage || !rules.isSuccess || [...changes.values()].some(stale),
    reset: () => setChanges(new Map()),
    save: async () => {
      let failed = false;
      let stopped = false;
      const held = t('costAttribution:error.held', 'This change was not sent. Check the latest settings before trying again.');
      for (const [key, change] of changes) {
        // A refresh may have updated the cache before React renders the next version.
        const current = qc.getQueryState<CostAttributionRule[]>(QUERY_KEY);
        if (stopped || !writable.current || current?.status !== 'success' || !current.data || current.fetchStatus !== 'idle'
          || current.isInvalidated || (change.rule && current.data?.find(row => row.rule_key === key)?.version !== change.rule.version)) {
          failed = true;
          stopped = true;
          stage(key, { ...change, error: held });
          continue;
        }
        try {
          if ('endDate' in change) {
            await endCostAttributionRule(change.rule.rule_key, change.endDate, change.rule.version);
          } else {
            await saveCostAttributionRule(toDraft(change.values, change.rule));
          }
          undo(key);
        } catch (err) {
          failed = true;
          const { headline, detail } = toError(err, change.rule ? 'update' : 'create');
          stage(key, { ...change, error: detail || headline });
          if (toAppError(err).code === '42501') stopped = true;
        }
      }
      await reload();
      if (failed) throw new Error('Cost attribution update failed');
    },
  });

  const onEndConfirm = async () => {
    if (!ending || !canManage || saving) return;
    if (shared) {
      stage(ending.rule_key, { rule: ending, endDate: todayIso() });
      setEnding(null);
      return;
    }
    try {
      await end.mutateAsync(ending);
      toast(t('costAttribution:end.done', 'Rule ended'), ending.name, 'success');
    } catch (err) {
      const { headline, detail } = toError(err, 'update');
      toast(headline, detail, 'warning');
      void reload();
    }
    setEnding(null);
  };

  const matchText = (r: CostAttributionRule): string => [
    r.match_account_group
      ? t('costAttribution:list.group', 'Group {{name}}', { name: r.match_account_group })
      : t('costAttribution:list.account', 'Account {{name}}', { name: r.match_account }),
    r.match_cost_center && t('costAttribution:list.costCenter', 'cost centre {{name}}', { name: r.match_cost_center }),
    r.match_party && t('costAttribution:list.party', 'party {{name}}', { name: r.match_party }),
  ].filter(Boolean).join(' · ');

  const matchCell = (r: CostAttributionRule) => (
    <>
      {matchText(r)}
      {ties.filter((tie) => tie.rules.includes(r)).map(({ rules: [a, b], account }) => (
        <p key={`${a.rule_key}-${b.rule_key}`} className="mt-1 whitespace-normal">
          <StatusPill variant="warn">{t('costAttribution:list.tieMark', 'Overlaps')}</StatusPill>{' '}
          {t('costAttribution:list.tie', '"{{first}}" and "{{second}}" match the same account ({{account}}) with an equal score. Only one of them applies there. Narrow one of them by cost centre or party, or change the dates.', { first: a.name, second: b.name, account })}
        </p>
      ))}
      {unchecked?.has(r.rule_key) && (
        <p className="mt-1 whitespace-normal text-muted-foreground">{t('costAttribution:list.tieUnchecked', 'This rule could not be checked for overlap with other rules.')}</p>
      )}
    </>
  );

  const hasEnded = (r: CostAttributionRule) => !!r.effective_to && r.effective_to < todayIso();

  const columns: Column<CostAttributionRule>[] = [
    { key: 'name', header: t('costAttribution:list.name', 'Rule'), kind: 'primary', size: 180, rowHeader: true, cell: (r) => r.name },
    { key: 'match', header: t('costAttribution:list.match', 'Match'), kind: 'text', size: 150, cell: matchCell },
    {
      key: 'targets',
      header: t('costAttribution:list.targets', 'Goes to'),
      kind: 'text',
      size: 140,
      cell: (r) => r.targets.map((x) => `${x.project_name} ${x.percent}%`).join(' · '),
    },
    {
      key: 'dates',
      header: t('costAttribution:list.dates', 'Posting dates'),
      kind: 'text',
      size: 140,
      cell: (r) => {
        const from = formatDay(r.effective_from);
        if (!r.effective_to) return t('costAttribution:list.fromOpen', 'From {{from}}', { from });
        const range = t('costAttribution:list.range', '{{from}} to {{to}}', { from, to: formatDay(r.effective_to) });
        return hasEnded(r) ? `${range} · ${t('costAttribution:list.ended', 'ended')}` : range;
      },
    },
    { key: 'version', header: t('costAttribution:list.version', 'Version'), kind: 'number', size: 80, cell: (r) => `v${r.version}` },
    ...(canManage ? [{
      key: 'actions',
      header: <span className="sr-only">{t('costAttribution:list.actions', 'Actions')}</span>,
      kind: 'actions' as const,
      size: 104,
      cell: (r: CostAttributionRule) => (
        <div className="flex flex-wrap justify-end gap-1">
          <Button variant="ghost" size="sm" aria-label={t('costAttribution:list.edit', 'Edit {{name}}', { name: r.name })}
            disabled={saving || changes.has(r.rule_key)} onClick={() => setForm({ rule: r })}>{t('costAttribution:list.editShort', 'Edit')}</Button>
          {!hasEnded(r) && (
            <Button variant="ghost" size="sm" aria-label={t('costAttribution:list.end', 'End {{name}}', { name: r.name })}
              disabled={saving || changes.has(r.rule_key)} onClick={() => setEnding(r)}>{t('costAttribution:list.endShort', 'End')}</Button>
          )}
        </div>
      ),
    }] : []),
  ];

  const data = rules.data ?? [];
  const state = rules.isPending ? 'loading' : rules.isError ? 'error' : data.length === 0 ? 'empty' : undefined;
  const openAdd = () => { if (!saving) setForm({ rule: null }); };

  return (
    <section id="cost-attribution" tabIndex={-1} className="scroll-mt-4" aria-label={t('costAttribution:title', 'Cost attribution')}>
      {rules.data && !rules.isError && <AdministrationTitleAddon><span data-testid="list-page-count">{t('costAttribution:list.countLine', { count: data.length, defaultValue: '{{count}} cost attribution rules' })}</span></AdministrationTitleAddon>}
      <h2 className="sr-only">{t('costAttribution:title', 'Cost attribution')}</h2>
      {canManage && data.length > 0 && <AdministrationActions><Button disabled={saving} onClick={openAdd}>{t('costAttribution:add', 'Add rule')}</Button></AdministrationActions>}
      <ListPage title={t('costAttribution:title', 'Cost attribution')} headingLevel={2} hideHeader banner={!canManage && <SettingsReadOnlyNotice>{t('costAttribution:empty.readOnly', 'Finance and Admin can add rules.')} {t('administration:labourCost.adminOnly', 'Only an Admin or Finance can change labour cost settings.')}</SettingsReadOnlyNotice>}>
        {state === 'loading' ? <ListState variant="loading" rows={4} /> : state === 'error' ? <ListState variant="error" title={t('costAttribution:error.load', 'Cost attribution rules could not be loaded.')} sub={t('admin.loadErrorSub', 'The request failed. Check your connection and try again.')} onRetry={() => void rules.refetch()} /> : state === 'empty' ? <ListState variant="empty" title={t('costAttribution:empty.title', 'No cost attribution rules yet')} sub={canManage ? t('costAttribution:empty.sub', 'Add a rule to place untagged ledger cost onto projects.') : undefined} action={canManage ? { label: t('costAttribution:add', 'Add rule'), onClick: openAdd } : undefined} /> : <SettingsRecordList label={t('costAttribution:title', 'Cost attribution')} entries={data.map((rule) => ({
          key: rule.rule_key,
          label: rule.name,
          details: <div className="grid w-full gap-2">{columns.slice(1).map((column) => <div key={column.key} className="text-control"><span className="mr-2 text-muted-foreground">{column.header}</span>{column.cell(rule)}</div>)}</div>,
        }))} table={<DataTable tableId="cost-attribution-rules" cardBelow={794} rows={data} columns={columns} rowKey={(r) => r.rule_key} accessibleName={t('costAttribution:title', 'Cost attribution')} />} />}
      </ListPage>

      {canManage && changes.size > 0 && <ul className="mt-3 space-y-2">
        {[...changes].map(([key, change]) => (
          <li key={key} className="flex flex-wrap items-center gap-2 text-control">
            <span>{'values' in change ? change.values.name : t('costAttribution:list.end', 'End {{name}}', { name: change.rule.name })}</span>
            <SettingsChangedMark changed={shared} />
            {stale(change) ? <span role="alert">{t('administration:listChange.stale', 'This row changed. Undo your edit and check the latest value.')}</span>
              : change.error && <span role="alert">{change.error}</span>}
            {'values' in change && <Button variant="ghost" size="sm" disabled={saving || stale(change)}
              onClick={() => setForm({ rule: change.rule, key, values: change.values })}>{t('costAttribution:list.editShort', 'Edit')}</Button>}
            <Button variant="ghost" size="sm" disabled={saving} onClick={() => undo(key)}>{t('administration:listChange.undo', 'Undo')}</Button>
          </li>
        ))}
      </ul>}

      {form && (
        <CostAttributionRuleForm
          canManage={canManage}
          rule={form.rule}
          stagedValues={form.values}
          onStage={shared ? values => stage(form.key ?? form.rule?.rule_key ?? crypto.randomUUID(), { rule: form.rule, values }) : undefined}
          projects={projects.data ?? []}
          currency={currency}
          onClose={() => setForm(null)}
          onChanged={() => void reload()}
        />
      )}

      <ConfirmDialog
        open={canManage && !!ending}
        tone="destructive"
        title={ending ? t('costAttribution:end.title', 'End {{name}}?', { name: ending.name }) : ''}
        description={t('costAttribution:end.description', 'It stops applying to cost posted after today. Cost already attributed stays attributed.')}
        confirmLabel={t('costAttribution:end.confirm', 'End rule')}
        loading={end.isPending}
        onConfirm={onEndConfirm}
        onCancel={() => setEnding(null)}
      />
    </section>
  );
};

export default CostAttribution;
