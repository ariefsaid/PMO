import React, { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ListPage } from '@/src/components/templates/ListPage';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { GroupLabel } from '@/src/components/blocks/GroupLabel';
import { KPIRow, KPITile } from '@/src/components/blocks/figures';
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
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { useOrgBusinessTimezone } from '@/src/hooks/useResolvedLocale';
import { useEquipmentMetrics } from '@/src/hooks/useEquipmentAvailability';
import { useEquipmentTargetValues } from '@/src/hooks/useEquipmentTargets';
import { monthStart } from './equipmentWeek';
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
  const canMetrics = may('view', 'equipmentMetrics');
  const metrics = useEquipmentMetrics(rows.map((a) => a.id), monthStart(today), today, 'month', canMetrics && rows.length > 0);
  const { availability_target_pct: target } = useEquipmentTargetValues();

  return (
    <ListPage
      dashboard
      forceFrame
      title={t('equipment:usage.title', 'Equipment')}
      headerSubtitle={formatDay(today)}
      countLine={!assets.isPending && !assets.isError && assets.total != null ? t('equipment:home.countLine', { count: assets.total, defaultValue: '{{count}} machines' }) : undefined}
      pagination={!assets.isPending && !assets.isError && rows.length === 0 ? { page: 1, pageSize: 50, onPageChange: () => {}, allowEmpty: true } : undefined}
      paginationTotal={!assets.isPending && !assets.isError && rows.length === 0 ? 0 : undefined}
      paginationShown={0}
      primaryAction={<CanWrite entity="equipmentAsset" action="create" ctx={writeCtx}>
        <span className="flex flex-wrap items-center gap-2"><EquipmentAssetImport onImported={() => void assets.refetch()} />
        <Button variant="primary" onClick={() => setCreating(true)}><Icon name="plus" />{t('equipment:home.newEquipment', 'New equipment')}</Button></span>
      </CanWrite>}
    >
      {problem && <p role="alert" className="px-3 pt-3 text-destructive-text">{problem}</p>}
      {assets.isPending && <ListState variant="loading" shape="table" rows={4} />}
      {assets.isError && <ListState variant="error" title={t('equipment:availability.assetsError', 'Equipment could not be loaded.')} onRetry={() => void assets.refetch()} />}
      {!assets.isPending && !assets.isError && rows.length === 0 && (
        <ListState variant="empty" title={t('equipment:usage.noMachines', 'No machines registered')}
          sub={may('create', 'equipmentAsset', writeCtx) ? t('equipment:home.emptyCan', 'Add the first machine with New equipment.') : t('equipment:usage.noMachinesSub', 'An Admin or Project Manager adds the machines.')}
          action={may('create', 'equipmentAsset', writeCtx) ? { label: t('equipment:home.newEquipment', 'New equipment'), onClick: () => setCreating(true) } : undefined} />
      )}
      {!assets.isError && rows.length > 0 && <MachineStatusSection embedded partial={Boolean(firstPage?.truncated || rows.length >= LIST_LIMIT)} rows={rows} onProblem={setProblem} />}
      {!assets.isError && <div className="px-3 pt-3"><GroupLabel id="position">{t('equipment:home.groupPosition', 'Position')}</GroupLabel></div>}
      {!assets.isError && <KPIRow dashboardCount={1} aria-label={t('equipment:home.machineCount', 'Machines')}><KPITile icon="equipment" tone="blue" label={t('equipment:home.machineCount', 'Machines')} value={assets.isPending ? t('common:ui.listState.loading', 'Loading…') : assets.total ?? null} testId="equipment-machine-total" /></KPIRow>}
      {canMetrics && <section className="space-y-2 p-3" aria-label={t('equipment:home.availabilityHeading', 'Availability this month')}>
        <h2 className="font-semibold">{t('equipment:home.availabilityHeading', 'Availability this month')}</h2>
        {target != null && <p>{t('equipment:availability.targetShort', 'target {{target}}%', { target })}</p>}
        {metrics.isError ? <p role="alert">{t('equipment:availability.metricsError', 'Metrics for this period could not be loaded.')} <Button onClick={() => void metrics.refetch()}>{t('common:ui.retry', 'Retry')}</Button></p>
          : assets.isError || assets.isPending || (!metrics.data && rows.length > 0) ? <p>{t('equipment:home.availabilityUnknown', 'Availability: — Unknown')}</p>
          : !metrics.data || metrics.data.length === 0 ? <p>{t('equipment:availability.metricsEmpty', 'No figures for this period')}</p>
          : <ul>{metrics.data.map((m) => <li key={`${m.asset_id}-${m.bucket_start}`}>{rows.find((a) => a.id === m.asset_id)?.code}: {m.availability_pct == null ? t('equipment:home.availabilityUnknown', 'Availability: — Unknown') : `${m.availability_pct}%`}{target != null && m.availability_pct != null && Number(m.availability_pct) < Number(target) && ` · ${t('equipment:availability.belowTarget', 'Below target')}`}</li>)}</ul>}
      </section>}
      {(firstPage?.truncated || rows.length >= LIST_LIMIT) && <p role="status" className="px-3 pb-3 text-sm text-muted-foreground">
        {t('equipment:home.firstPage', 'Showing the first {{count}} machines. The rest are under Availability.', { count: LIST_LIMIT })}</p>}
      {/* Links last (hub order): the pages the hub opens. */}
      <div className="p-3"><GroupLabel id="links">{t('equipment:home.groupLinks', 'Links')}</GroupLabel><EquipmentNavigation hours={false} /></div>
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
