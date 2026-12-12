import { AutoPagedDataTable as DataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import { orgDayNow } from '@/src/hooks/useOrgToday';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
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
  type CostAttributionRule,
} from '@/src/lib/repositories/costAttribution';
import CostAttributionRuleForm from './CostAttributionRuleForm';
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

const CostAttribution: React.FC = () => {
  const { t } = useTranslation();
  const canManage = usePermission()('manage', 'costAttribution');
  const { toast } = useToast();
  const qc = useQueryClient();
  const currency = useOrgCurrency();
  const projects = useProjectOptions();
  const toError = useRuleErrorCopy();
  const [form, setForm] = useState<{ rule: CostAttributionRule | null } | null>(null);
  const [ending, setEnding] = useState<CostAttributionRule | null>(null);

  const rules = useQuery({ queryKey: QUERY_KEY, queryFn: () => listCostAttributionRules() });
  const reload = () => qc.invalidateQueries({ queryKey: QUERY_KEY });
  const end = useMutation({
    mutationFn: (rule: CostAttributionRule) => endCostAttributionRule(rule.rule_key, todayIso(), rule.version),
    onSuccess: reload,
  });

  const onEndConfirm = async () => {
    if (!ending) return;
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

  const hasEnded = (r: CostAttributionRule) => !!r.effective_to && r.effective_to < todayIso();

  const columns: Column<CostAttributionRule>[] = [
    { key: 'name', header: t('costAttribution:list.name', 'Rule'), kind: 'primary', size: 180, rowHeader: true, cell: (r) => r.name },
    { key: 'match', header: t('costAttribution:list.match', 'Match'), kind: 'text', size: 150, cell: matchText },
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
            onClick={() => setForm({ rule: r })}>{t('costAttribution:list.editShort', 'Edit')}</Button>
          {!hasEnded(r) && (
            <Button variant="ghost" size="sm" aria-label={t('costAttribution:list.end', 'End {{name}}', { name: r.name })}
              onClick={() => setEnding(r)}>{t('costAttribution:list.endShort', 'End')}</Button>
          )}
        </div>
      ),
    }] : []),
  ];

  const data = rules.data ?? [];
  const state = rules.isPending ? 'loading' : rules.isError ? 'error' : data.length === 0 ? 'empty' : undefined;
  const openAdd = () => setForm({ rule: null });

  return (
    <section id="cost-attribution" tabIndex={-1} className="scroll-mt-4" aria-label={t('costAttribution:title', 'Cost attribution')}>
      {rules.data && !rules.isError && <AdministrationTitleAddon><span data-testid="list-page-count">{t('costAttribution:list.countLine', { count: data.length, defaultValue: '{{count}} cost attribution rules' })}</span></AdministrationTitleAddon>}
      <h2 className="sr-only">{t('costAttribution:title', 'Cost attribution')}</h2>
      {canManage && data.length > 0 && <AdministrationActions><Button onClick={openAdd}>{t('costAttribution:add', 'Add rule')}</Button></AdministrationActions>}
      <ListPage title={t('costAttribution:title', 'Cost attribution')} headingLevel={2} hideHeader banner={!canManage && <SettingsReadOnlyNotice>{t('costAttribution:empty.readOnly', 'Finance and Admin can add rules.')} {t('administration:labourCost.adminOnly', 'Only an Admin or Finance can change labour cost settings.')}</SettingsReadOnlyNotice>}>
        {state === 'loading' ? <ListState variant="loading" rows={4} /> : state === 'error' ? <ListState variant="error" title={t('costAttribution:error.load', "Couldn't load cost attribution rules")} sub={t('admin.loadErrorSub', 'The request failed. Check your connection and try again.')} onRetry={() => void rules.refetch()} /> : state === 'empty' ? <ListState variant="empty" title={t('costAttribution:empty.title', 'No cost attribution rules yet')} sub={canManage ? t('costAttribution:empty.sub', 'Add a rule to place untagged ledger cost onto projects.') : undefined} action={canManage ? { label: t('costAttribution:add', 'Add rule'), onClick: openAdd } : undefined} /> : <SettingsRecordList label={t('costAttribution:title', 'Cost attribution')} entries={data.map((rule) => ({
          key: rule.rule_key,
          label: rule.name,
          details: <div className="grid w-full gap-2">{columns.slice(1).map((column) => <div key={column.key} className="text-control"><span className="mr-2 text-muted-foreground">{column.header}</span>{column.cell(rule)}</div>)}</div>,
        }))} table={<DataTable tableId="cost-attribution-rules" cardBelow={794} rows={data} columns={columns} rowKey={(r) => r.rule_key} accessibleName={t('costAttribution:title', 'Cost attribution')} />} />}
      </ListPage>

      {form && (
        <CostAttributionRuleForm
          rule={form.rule}
          projects={projects.data ?? []}
          currency={currency}
          onClose={() => setForm(null)}
          onChanged={() => void reload()}
        />
      )}

      <ConfirmDialog
        open={!!ending}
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
