import { SettingFieldRow } from '@/src/components/admin/SettingFieldRow';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import React from 'react';
import { useSettingsSaveBusy } from '@/src/components/admin/settingsSaveContext';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { ListState } from '@/src/components/blocks/ListState';
import { useStockKeeperCandidates, useStockKeepers, useStockMasterMutations, useStockWarehouses } from '@/src/hooks/useStock';
import { useStockErrorText } from '@/src/components/stock/useStockErrorText';
import { WhenNearViewport } from '@/src/components/blocks/WhenNearViewport';
import { FIRST_TABLE_ROWS, useFirstRows } from '@/src/hooks/useFirstRows';
import { useStockSettingDraft } from '@/src/components/stock/useStockSettingDraft';

type SetKeeper = ReturnType<typeof useStockMasterMutations>['setKeeper']['mutateAsync'];

function KeeperRow({ warehouseId, personId, name, assigned, readOnly, setKeeper, errorText }: { warehouseId: string; personId: string; name: string; assigned: boolean; readOnly: boolean; setKeeper: SetKeeper; errorText: (err: unknown) => string }) {
  const pageSaving = useSettingsSaveBusy();
  const row = useStockSettingDraft(assigned, !readOnly, (value) => setKeeper({ warehouseId, userId: personId, assigned: value }), async () => {}, errorText);
  return <li><Checkbox label={name} checked={row.value ?? assigned} disabled={readOnly || pageSaving} onChange={(value) => row.set(value === true)}>{name}</Checkbox><SettingsChangedMark changed={row.dirty} />{row.error && <p role="alert">{row.error}</p>}</li>;
}

/** The height of one person's line, to keep the page still when a warehouse is drawn. */
const PERSON_LINE = 28;
/** Up to this many tick boxes are all drawn, so search in the page and a screen reader find each one. More would hold the page for seconds. */
const DRAW_ALL_BOXES = 1000;

function WarehouseKeepers({ warehouseId, people, keeperIds, ...row }: { warehouseId: string; people: { id: string; full_name: string | null }[]; keeperIds: Set<string>; readOnly: boolean; setKeeper: SetKeeper; errorText: (err: unknown) => string }) {
  const shown = useFirstRows(people.length, FIRST_TABLE_ROWS);
  return <ul className="space-y-1">{people.slice(0, shown).map((person) => <KeeperRow key={person.id} warehouseId={warehouseId} personId={person.id} name={person.full_name ?? ''} assigned={keeperIds.has(person.id)} {...row} />)}</ul>;
}

export default function StockKeepers({ readOnly = false }: { readOnly?: boolean }) {
  const { t } = useTranslation('stock');
  const warehouses = useStockWarehouses();
  const keepers = useStockKeepers();
  const people = useStockKeeperCandidates();
  const { setKeeper } = useStockMasterMutations();
  const errorText = useStockErrorText();
  const shown = useFirstRows((warehouses.data ?? []).length, 1);
  const reads = [warehouses, keepers, people];
  if (reads.some((q) => q.isError)) return <ListState variant="error" title={t('setup.keepersPanel.error')} onRetry={() => reads.forEach((q) => { if (q.isError) void q.refetch(); })} />;
  if (reads.some((q) => q.isPending)) return <ListState variant="loading" rows={2} />;
  const candidates = people.data ?? [];
  // Every warehouse lists every person. In a large organisation that is thousands of tick boxes, so there each warehouse waits until it is near the screen (#3785).
  const drawAll = (warehouses.data ?? []).length * candidates.length <= DRAW_ALL_BOXES;
  return <>{(warehouses.data ?? []).slice(0, shown).map((warehouse) => (
    <SettingFieldRow key={warehouse.id} label={`${t('setup.keepersPanel.title')} · ${warehouse.code}`} help={warehouse.name}>
      <WhenNearViewport force={drawAll} minHeight={candidates.length * PERSON_LINE}>
        <WarehouseKeepers warehouseId={warehouse.id} people={candidates} keeperIds={new Set((keepers.data ?? []).filter((keeper) => keeper.warehouse_id === warehouse.id).map((keeper) => keeper.user_id))} readOnly={readOnly} setKeeper={setKeeper.mutateAsync} errorText={errorText} />
      </WhenNearViewport>
    </SettingFieldRow>
  ))}</>;
}
