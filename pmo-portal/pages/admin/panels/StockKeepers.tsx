import { SettingFieldRow } from '@/src/components/admin/SettingFieldRow';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import React from 'react';
import { useSettingsSaveBusy } from '@/src/components/admin/settingsSaveContext';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { ListState } from '@/src/components/blocks/ListState';
import { useStockKeeperCandidates, useStockKeepers, useStockMasterMutations, useStockWarehouses } from '@/src/hooks/useStock';
import { useStockSettingDraft } from '@/src/components/stock/useStockSettingDraft';

function KeeperRow({ warehouseId, personId, name, assigned, readOnly }: { warehouseId: string; personId: string; name: string; assigned: boolean; readOnly: boolean }) {
  const { setKeeper } = useStockMasterMutations();
  const pageSaving = useSettingsSaveBusy();
  const row = useStockSettingDraft(assigned, !readOnly, (value) => setKeeper.mutateAsync({ warehouseId, userId: personId, assigned: value }), async () => {});
  return <li><Checkbox label={name} checked={row.value ?? assigned} disabled={readOnly || pageSaving} onChange={(value) => row.set(value === true)}>{name}</Checkbox><SettingsChangedMark changed={row.dirty} />{row.error && <p role="alert">{row.error}</p>}</li>;
}

export default function StockKeepers({ readOnly = false }: { readOnly?: boolean }) {
  const { t } = useTranslation('stock');
  const warehouses = useStockWarehouses();
  const keepers = useStockKeepers();
  const people = useStockKeeperCandidates();
  const reads = [warehouses, keepers, people];
  if (reads.some((q) => q.isError)) return <ListState variant="error" title={t('setup.keepersPanel.error')} onRetry={() => reads.forEach((q) => { if (q.isError) void q.refetch(); })} />;
  if (reads.some((q) => q.isPending)) return <ListState variant="loading" rows={2} />;
  return <>{(warehouses.data ?? []).map((warehouse) => <SettingFieldRow key={warehouse.id} label={`${t('setup.keepersPanel.title')} · ${warehouse.code}`} help={warehouse.name}><ul className="space-y-1">{(people.data ?? []).map((person) => <KeeperRow key={person.id} warehouseId={warehouse.id} personId={person.id} name={person.full_name ?? ''} assigned={(keepers.data ?? []).some((keeper) => keeper.warehouse_id === warehouse.id && keeper.user_id === person.id)} readOnly={readOnly} />)}</ul></SettingFieldRow>)}</>;
}
