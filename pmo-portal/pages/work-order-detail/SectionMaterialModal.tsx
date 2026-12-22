import React, { useMemo, useState } from 'react';
import { usePermission } from '@/src/auth/usePermission';
import { useTranslation } from 'react-i18next';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { type SubmitError } from '@/src/components/blocks/form';
import { TextField } from '@/src/components/blocks/fields';
import { ListState } from '@/src/components/blocks/ListState';
import { Button } from '@/src/components/blocks/ActionButton';
import { MaterialItemCombobox } from '@/src/components/stock/MaterialItemCombobox';
import { useToast } from '@/src/components/blocks/Toast';
import { useTerms } from '@/src/lib/i18n/terms';
import { useStockItemsByIds, useStockUnits } from '@/src/hooks/useStock';
import { useLinePlans } from '@/src/hooks/useMaterialRequests';
import { useSectionAllocations, useSetAllocation } from '@/src/hooks/useWorkOrderSectionMaterials';
import { parseDecimal } from '@/src/lib/exactDecimal';
import { allocationHeadroom } from '@/src/lib/workOrderSections';
import { useSectionRefusal } from './useSectionRefusal';
import type { SectionRollupRow } from '@/src/lib/repositories/workOrderSections';
import { normalizeTypedDecimal } from '@/src/lib/format';
import { quantityText } from '@/src/lib/stockFormat';

interface Props { workOrderId: string; section: SectionRollupRow; onClose: () => void }

type ReadState = { data?: unknown; isPending?: boolean; isError?: boolean; fetchStatus?: string; refetch?: () => unknown };

const QTY = /^\d{1,11}(\.\d{1,3})?$/;
/** The typed quantity in the viewer's number convention as the dot string the database takes; null when unreadable. */
const readQty = (text: string): string | null => { const plain = normalizeTypedDecimal(text.trim(), 3); return plain !== null && QTY.test(plain) ? plain : null; };

/**
 * A section's planned material quantities (FR-WOS-013): an allocation of the work order's planned quantity for each
 * item. The database refuses a figure that takes the allocations above the work order's plan, naming the plan; a blank
 * quantity removes the allocation. Requests on the section are checked against it when submitted (FR-WOS-015).
 */
export const SectionMaterialModal: React.FC<Props> = ({ workOrderId, section, onClose }) => {
  const may = usePermission();
  const { t } = useTranslation('workOrderSections');
  const terms = useTerms();
  const sectionRefusal = useSectionRefusal();
  const { toast } = useToast();
  const set = useSetAllocation(workOrderId);
  const allocations = useSectionAllocations(workOrderId);
  const units = useStockUnits();
  const [itemId, setItemId] = useState('');
  const [qty, setQty] = useState('');
  const [tried, setTried] = useState(false);
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const plans = useLinePlans(workOrderId, itemId ? [itemId] : [], null);
  const sectionId = section.sectionId as string;
  const mine = useMemo(() => (allocations.data ?? []).filter((a) => a.sectionId === sectionId), [allocations.data, sectionId]);
  const mineIds = useMemo(() => mine.map((a) => a.itemId), [mine]);
  // Only the allocated items are read, for their names and units; the picker searches the rest on the server.
  const items = useStockItemsByIds(mineIds);
  // Until the allocations are read the picker offers nothing, so an allocated item is never offered again.
  const { isError: allocError, isPending: allocPending, refetch: allocRefetch } = allocations;
  const scope = useMemo(() => ({ excludeIds: mineIds, status: allocError ? 'error' as const : allocPending ? 'loading' as const : 'ready' as const, onRetry: () => void allocRefetch() }), [mineIds, allocError, allocPending, allocRefetch]);
  const itemOf = (id: string) => items.data?.find((i) => i.id === id);
  // A read that has not answered is neither an empty list nor a missing label: say which it is.
  const failedOf = (q: ReadState) => Boolean(q.isError) && q.data === undefined;
  const waitingOf = (q: ReadState) => !failedOf(q) && Boolean(q.isPending);
  const allocFailed = failedOf(allocations);
  const allocWaiting = waitingOf(allocations);
  const itemsFailed = failedOf(items);
  const unitsFailed = failedOf(units);
  const planFailed = Boolean(itemId) && failedOf(plans);
  const planWaiting = Boolean(itemId) && waitingOf(plans);
  const nameOf = (id: string) => itemsFailed ? t('materials.itemUnavailable', 'Item unavailable')
    : waitingOf(items) ? t('materials.itemLoading', 'Loading item…') : itemOf(id)?.name || t('materials.itemUnavailable', 'Item unavailable');
  const unit = (id: string) => itemsFailed || unitsFailed ? t('materials.unitUnavailable', 'unit unavailable')
    : waitingOf(items) || waitingOf(units) ? t('materials.unitLoading', 'loading unit…')
    : units.data?.find((u) => u.id === itemOf(id)?.unit_id)?.code || t('materials.unitUnavailable', 'unit unavailable');
  const problems = [
    allocFailed && t('materials.allocFailed', 'Planned material could not be loaded.'),
    itemsFailed && t('materials.itemsFailed', 'Items could not be loaded.'),
    unitsFailed && t('materials.unitsFailed', 'Units could not be loaded.'),
    planFailed && t('materials.planFailed', 'The work-order plan could not be loaded.'),
  ].filter(Boolean) as string[];
  // Only a failed read that is idle and active is requested again, so a second press while fetching sends nothing.
  const sources: Array<[boolean, ReadState]> = [[allocFailed, allocations], [itemsFailed, items], [unitsFailed, units], [planFailed, plans]];
  const retryable = sources.filter(([failed, query]) => failed && query.fetchStatus !== 'fetching');
  const retry = () => { for (const [, query] of retryable) void query.refetch?.(); };

  const plan = plans.data?.find((p) => p.itemId === itemId)?.planQty;
  const elsewhere = (allocations.data ?? []).filter((a) => a.itemId === itemId && a.sectionId !== sectionId).map((a) => a.quantity);
  const headroom = plan === undefined ? null : allocationHeadroom(plan.toFixed(3), elsewhere);
  const typedQty = readQty(qty);
  const invalid = qty.trim() !== '' && (typedQty === null || parseDecimal(typedQty, 3) === 0n);

  const write = async (id: string, quantity: string | null) => {
    setSubmitError(null);
    try {
      await set.mutateAsync({ sectionId, itemId: id, quantity });
      toast(t('saved', 'Saved'), undefined, 'success');
      return true;
    } catch (err) {
      setSubmitError(sectionRefusal(err));
      return false;
    }
  };
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!itemId || qty.trim() === '' || invalid) return;
    if (!await write(itemId, typedQty)) return;
    setItemId(''); setQty(''); setTried(false);
  };

  return (
    <EntityFormModal open title={t('materials.title', 'Material check') + ' · ' + section.code} submitLabel={t('materials.add', 'Add')} onSubmit={(e) => void add(e)}
      onClose={onClose} loading={set.isPending} dirty={false} submitError={submitError} cancelLabel={t('materials.close', 'Close')}>
      {problems.length > 0 && (
        <div data-testid="wos-material-read-failed">
          <ListState variant="error" quiet title={problems.join(' ')} retryLabel={t('materials.retry', 'Retry')}
            retrying={retryable.length === 0} onRetry={retry} />
        </div>
      )}
      {allocFailed ? null : allocWaiting ? (
        <p role="status" className="text-control text-muted-foreground" data-testid="wos-allocations-loading">{t('materials.loading', 'Loading planned material…')}</p>
      ) : mine.length === 0 ? (
        <p className="text-control text-muted-foreground" data-testid="wos-allocations-empty">{t('materials.empty', 'No planned material yet.')}</p>
      ) : (
        <ul className="divide-y divide-border" data-testid="wos-allocations">
          {mine.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className="min-w-0 flex-[1_1_8rem]">{nameOf(a.itemId)}</span>
              <span className="tabular-nums">{quantityText(a.quantity)} {unit(a.itemId)}</span>
              <Button type="button" variant="ghost" size="sm" onClick={() => void write(a.itemId, null)}>{t('materials.remove', 'Remove')}</Button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 space-y-3">
        <MaterialItemCombobox label={t('materials.item', 'Item')} value={itemId || null} onChange={setItemId} scope={scope} mayAddMaterial={may('create', 'stockItem')} />
        <TextField label={t('materials.quantity', 'Planned quantity')} inputMode="decimal" value={qty} onChange={setQty}
          helper={planWaiting ? t('materials.planLoading', 'Loading the work-order plan…') : headroom ? t('materials.headroom', 'Work-order plan {{plan}}; planned on other {{sections}} {{other}}; room {{room}}', {
            plan: plan === undefined ? '' : quantityText(plan.toFixed(3)), other: quantityText(headroom.allocated), room: quantityText(headroom.remaining), sections: terms.sections.toLowerCase() }) : undefined}
          error={tried && (qty.trim() === '' || invalid) ? t('materials.format', 'Enter a quantity above zero, with up to 3 decimals.') : undefined} />
      </div>
    </EntityFormModal>
  );
};
