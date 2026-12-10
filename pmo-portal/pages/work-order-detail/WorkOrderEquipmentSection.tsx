import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/shadcn/button';
import { NativeSelect } from '@/src/components/shadcn/native-select';
import { Badge } from '@/src/components/reui/badge';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import {
  useAssignEquipmentToWorkOrder, useEquipmentAssetPages, useUnassignEquipmentFromWorkOrder, useWorkOrderEquipment,
} from '@/src/hooks/useEquipment';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import type { WorkOrderEquipmentRow } from '@/src/lib/db/equipment';
import { clientPassBadgeVariant, clientPassLabel } from '../equipment/clientPass';

/**
 * The machines on a work order (#3097, first part). Before this the order's equipment was a plan figure only; this is the
 * record that says which unit is on it. Each row reads the unit's client reference and the state of the client's site
 * pass. Every active member reads it (the equipment reference's own audience); assigning and taking a machine off are the
 * unit's existing edit right (Admin and Project Manager), and the database refuses the rest.
 */
export const WorkOrderEquipmentSection: React.FC<{ workOrderId: string; workOrderStatus: string }> = ({ workOrderId, workOrderStatus }) => {
  const { t } = useTranslation('workOrders');
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const viewOnly = realRole !== effectiveRole;
  const canWrite = may('edit', 'equipmentAsset', { record: { viewOnly } }) && workOrderStatus !== 'Cancelled';
  const q = useWorkOrderEquipment(workOrderId);
  // Only a writer needs the picker's list; a reader's tab skips that read.
  const assets = useEquipmentAssetPages({ enabled: canWrite });
  const assign = useAssignEquipmentToWorkOrder();
  const unassign = useUnassignEquipmentFromWorkOrder();
  const headingId = React.useId();
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const title = t('equipment.title', 'Equipment on this work order');
  const rows = useMemo(() => q.data?.rows ?? [], [q.data]);
  // A machine already live on the order is not offered again (the database refuses a duplicate, too).
  const options = useMemo(() => {
    const taken = new Set(rows.map((row) => row.asset_id));
    return (assets.data?.pages.flatMap((page) => page.rows) ?? [])
      .filter((asset) => !taken.has(asset.id))
      .map((asset) => ({ value: asset.id, label: `${asset.code} · ${asset.name}` }));
  }, [assets.data, rows]);

  const fail = (err: unknown) => {
    const { headline, detail } = classifyMutationError(err);
    setError(detail || headline);
  };
  const putOn = async () => {
    if (!picked) return;
    setError(null); setNotice(null);
    try {
      await assign.mutateAsync({ work_order_id: workOrderId, asset_id: picked });
      setPicked(null);
      setNotice(t('equipment.assigned', 'Machine put on the work order'));
    } catch (err) { fail(err); }
  };
  const takeOff = async (row: WorkOrderEquipmentRow) => {
    setError(null); setNotice(null);
    try {
      await unassign.mutateAsync(row.id);
      setNotice(t('equipment.removed', 'Machine taken off the work order'));
    } catch (err) { fail(err); }
  };

  return (
    <section data-testid="wo-equipment" aria-labelledby={headingId} className="panel-card overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-3 px-[var(--panel-inset)] pt-[var(--panel-inset)] pb-3">
        <h2 id={headingId} className="min-w-0 flex-[1_1_auto] text-group font-semibold text-foreground">{title}</h2>
        {canWrite && (
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-control">
              <span className="text-muted-foreground">{t('equipment.pick', 'Machine to put on this work order')}</span>
              <NativeSelect size="sm" value={picked ?? ''} onChange={(e) => setPicked(e.target.value || null)}>
                <option value="">{t('equipment.choose', 'Choose a machine')}</option>
                {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </NativeSelect>
            </label>
            <Button size="sm" variant="outline" onClick={() => void putOn()} disabled={!picked || assign.isPending}>
              {t('equipment.putOn', 'Put on order')}
            </Button>
            {/* The register pages at 200: a machine past the loaded pages is offered once they arrive, never silently missing. */}
            {assets.hasNextPage && (
              <Button size="sm" variant="ghost" onClick={() => void assets.fetchNextPage()} disabled={assets.isFetchingNextPage}>
                {t('equipment.more', 'Load more machines')}
              </Button>
            )}
          </div>
        )}
      </div>
      <div className="px-[var(--panel-inset)] pb-[var(--panel-inset)]">
        {error && <p role="alert" className="mb-3 text-control text-destructive-text">{error}</p>}
        {notice && <p role="status" className="mb-3 text-control text-muted-foreground">{notice}</p>}
        {q.isPending && <p role="status" className="text-control text-muted-foreground">{t('equipment.loading', 'Loading the equipment…')}</p>}
        {!q.isPending && q.isError && (
          <div className="flex flex-wrap items-center gap-2">
            <p role="alert" className="text-control text-muted-foreground">{t('equipment.error', "Couldn't load the equipment on this work order")}</p>
            <Button size="sm" variant="ghost" onClick={() => void q.refetch()}>{t('equipment.retry', 'Retry')}</Button>
          </div>
        )}
        {!q.isPending && !q.isError && rows.length === 0 && (
          <p className="text-control text-muted-foreground">{t('equipment.empty', 'No machine is on this work order yet.')}</p>
        )}
        {!q.isPending && !q.isError && rows.length > 0 && <>
          {q.data?.truncated && <p role="status" className="mb-2 text-control text-muted-foreground">{t('equipment.truncated', 'Showing the first machines only.')}</p>}
          <ul aria-label={title} className="divide-y divide-border border-t border-border">
            {rows.map((row) => {
              const pass = row.asset?.client_pass_status ?? 'not_required';
              return (
                <li key={row.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-2 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto_auto]">
                  <span className="min-w-0 whitespace-nowrap font-medium text-foreground">
                    {row.asset ? `${row.asset.code} · ${row.asset.name}` : row.asset_id}
                  </span>
                  <span className="min-w-0 text-control text-muted-foreground">
                    <span className="sm:hidden">{t('equipment.clientRef', 'Client reference')}: </span>
                    {row.asset?.client_ref ?? '—'}
                  </span>
                  <span className="justify-self-end sm:justify-self-start">
                    <Badge variant={clientPassBadgeVariant(pass)} size="sm">{clientPassLabel(t, pass)}</Badge>
                  </span>
                  {canWrite && (
                    <span className="justify-self-end">
                      <Button variant="ghost" size="sm" onClick={() => void takeOff(row)}
                        aria-label={t('equipment.takeOffLabel', 'Take {{code}} off this work order', { code: row.asset?.code ?? '' })}>
                        {t('equipment.takeOff', 'Take off')}
                      </Button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </>}
      </div>
    </section>
  );
};
