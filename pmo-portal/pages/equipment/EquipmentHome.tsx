import React, { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ListPage } from '@/src/components/templates/ListPage';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { CanWrite, usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useEquipmentAssetPages } from '@/src/hooks/useEquipment';
import { LIST_LIMIT } from '@/src/lib/db/equipment';
import { AssetFormModal } from './AssetFormModal';
import { EquipmentAssetImport } from './EquipmentAssetImport';
import { EquipmentTargetsProvider } from './EquipmentTargets';
import { MachineStatusSection } from './MachineStatusSection';
import EquipmentUsagePage from './EquipmentUsage';
import { EquipmentNavigation } from './EquipmentNavigation';
import { KPIRow, KPITile } from '@/src/components/blocks/figures';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { useOrgBusinessTimezone } from '@/src/hooks/useResolvedLocale';
import { formatDay } from '@/src/lib/format';

/** The hours log's own deep links (week, tab, asset) and `?view=hours` open the log; the bare address opens the machines. */
const HOURS_PARAMS = ['week', 'tab', 'asset'] as const;

const MachinesView: React.FC = () => {
  const { t } = useTranslation();
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const writeCtx = { record: { viewOnly: realRole !== effectiveRole } };
  const assets = useEquipmentAssetPages({ withTotal: true });
  const today = useOrgToday(useOrgBusinessTimezone());
  const [creating, setCreating] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const firstPage = assets.data?.pages[0];
  const rows = firstPage?.rows ?? [];

  return (
    <ListPage
      dashboard
      title={t('equipment:usage.title', 'Equipment')}
      sectionNavigation={<EquipmentNavigation hours={false} />}
      headerSubtitle={formatDay(today)}
      summary={!assets.isError && <div className="overflow-hidden rounded-lg border border-border bg-card"><KPIRow band><KPITile icon="equipment" tone="blue" label={t('equipment:home.machines', "Machines and today's status")} value={assets.total ?? null} loading={assets.isPending} testId="equipment-machine-total" /></KPIRow></div>}
      primaryAction={<CanWrite entity="equipmentAsset" action="create" ctx={writeCtx}>
        <span className="flex flex-wrap items-center gap-2"><EquipmentAssetImport onImported={() => void assets.refetch()} />
        <Button variant="primary" onClick={() => setCreating(true)}><Icon name="plus" />{t('equipment:home.newEquipment', 'New equipment')}</Button></span>
      </CanWrite>}
    >
      {problem && <p role="alert" className="px-3 pt-3 text-destructive-text">{problem}</p>}
      {assets.isPending && <ListState variant="loading" shape="table" rows={4} />}
      {assets.isError && <ListState variant="error" title={t('equipment:availability.assetsError', "Couldn't load equipment")} onRetry={() => void assets.refetch()} />}
      {!assets.isPending && !assets.isError && rows.length === 0 && (
        <ListState variant="empty" title={t('equipment:usage.noMachines', 'No machines registered')}
          sub={may('create', 'equipmentAsset', writeCtx) ? t('equipment:home.emptyCan', 'Add the first machine with New equipment.') : t('equipment:usage.noMachinesSub', 'An Admin or Project Manager adds the machines.')} />
      )}
      {!assets.isError && rows.length > 0 && <div className="px-3 py-3"><MachineStatusSection rows={rows} onProblem={setProblem} /></div>}
      {(firstPage?.truncated || rows.length >= LIST_LIMIT) && <p role="status" className="px-3 pb-3 text-sm text-muted-foreground">
        {t('equipment:home.firstPage', 'Showing the first {{count}} machines. The rest are under Availability.', { count: LIST_LIMIT })}</p>}
      {creating && <AssetFormModal onClose={() => setCreating(false)} />}
    </ListPage>
  );
};

/** /equipment: opens on the machines and today's status; the weekly hours log is one tap away. */
const EquipmentHome: React.FC = () => {
  const [params] = useSearchParams();
  const hours = params.get('view') === 'hours' || HOURS_PARAMS.some((key) => params.has(key));
  return <EquipmentTargetsProvider>{hours ? <EquipmentUsagePage /> : <MachinesView />}</EquipmentTargetsProvider>;
};
export default EquipmentHome;
