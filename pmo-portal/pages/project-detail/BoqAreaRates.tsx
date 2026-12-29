import { ListState } from '@/src/components/blocks/ListState';
import { useHeldFailure } from '@/src/lib/ui/useHeldFailure';
import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { NumberField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { useAuth } from '@/src/auth/useAuth';
import { usePermission } from '@/src/auth/usePermission';
import { useWorkOrderListEntries } from '@/src/hooks/useWorkOrderLists';
import { workOrderListRepository } from '@/src/lib/repositories/workOrderLists';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { formatDecimal, parseDecimal } from '@/src/lib/exactDecimal';
import { normalizeTypedDecimal, numberSymbols } from '@/src/lib/format';

/**
 * Rates by area for one contract line (docs/specs/areas-and-area-rates.spec.md). A line priced by hand may carry a rate per area of
 * the organisation's own list; a daily report on a work order in that area is priced at it, any other at the line's rate. Shown only
 * where the organisation has areas, the line is priced by hand, and the role may see and set the money; each rate saves on its own
 * button, an empty field removes the area's rate. The database decides who may (RLS reads, `set_boq_item_area_rate` writes).
 */
interface Props { boqItemId: string; catalogueItemId: string | null; currency?: string }

const RATE = /^\d{1,16}(\.\d{1,8})?$/;
/** The server's exact dot string, shown in the viewer's convention (digits are never rounded through a float). */
const exactAreaRate = (rate: string) => {
  const units = parseDecimal(rate, 8);
  const exact = units === null ? rate : formatDecimal(units, 8, { trim: true });
  return exact.replace('.', numberSymbols().decimal); // no grouping: the field shows the exact digits
};
/** The typed text, read in the viewer's convention, as the exact dot string the server takes; null when unreadable or not above 0. */
const parsePositiveAreaRate = (rate: string) => {
  const plain = normalizeTypedDecimal(rate, 8);
  if (plain === null || !RATE.test(plain)) return null;
  const units = parseDecimal(plain, 8);
  return units === null || units <= 0n ? null : formatDecimal(units, 8, { trim: true });
};

const BoqAreaRates: React.FC<Props> = ({ boqItemId, catalogueItemId, currency }) => {
  const { t } = useTranslation('project');
  const may = usePermission();
  const { toast } = useToast();
  const qc = useQueryClient();
  const orgId = useAuth().currentUser?.org_id;
  const allowed = may('edit', 'boqItem') && catalogueItemId === null;
  const areas = useWorkOrderListEntries('area', allowed);
  const live = (areas.data ?? []).filter((a) => !a.archived_at);
  const key = ['boq-area-rates', orgId, boqItemId] as const;
  const rates = useQuery({ queryKey: key, queryFn: () => workOrderListRepository.areaRates(boqItemId), enabled: allowed && live.length > 0 });
  const hold = useHeldFailure(rates.isError, rates.isPending, { identity: boqItemId });
  const dirty = useRef(new Set<string>());
  const save = useMutation({
    mutationFn: (v: { areaId: string; rate: string | null }) => workOrderListRepository.setAreaRate(boqItemId, v.areaId, v.rate),
    onSuccess: (_, variables) => { dirty.current.delete(variables.areaId); void qc.invalidateQueries({ queryKey: ['work-order-lines', orgId] }); return qc.invalidateQueries({ queryKey: key }); },
  });
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => { setDraft((previous) => ({
    ...Object.fromEntries((rates.data ?? []).map((r) => [r.areaId, exactAreaRate(r.rate)])),
    ...Object.fromEntries([...dirty.current].map((id) => [id, previous[id] ?? ''])),
  })); }, [rates.data]);
  if (!allowed || live.length === 0) return null;

  const run = async (areaId: string, name: string) => {
    const raw = (draft[areaId] ?? '').trim();
    const exactRate = raw === '' ? null : parsePositiveAreaRate(raw);
    if (raw !== '' && exactRate === null) { setErrors((e) => ({ ...e, [areaId]: t('projectDetail.billing.areaRates.invalid', 'Enter a rate above 0, or leave it empty to remove it.') })); return; }
    setErrors((e) => { const next = { ...e }; delete next[areaId]; return next; });
    try {
      await save.mutateAsync({ areaId, rate: exactRate });
      toast(raw === '' ? t('projectDetail.billing.areaRates.removed', 'Area rate removed') : t('projectDetail.billing.areaRates.saved', 'Area rate saved'), name, 'success');
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      setErrors((e) => ({ ...e, [areaId]: detail || headline }));
    }
  };

  return (
    <fieldset className="mt-4 min-w-0 space-y-4" data-testid="boq-area-rates">
      <legend className="text-control font-medium text-foreground">{t('projectDetail.billing.areaRates.title', 'Rates by area')}</legend>
      <p className="text-control text-muted-foreground">{t('projectDetail.billing.areaRates.hint', "A daily report on a work order in an area is priced at that area's rate. An area with no rate uses the line's rate.")}</p>
      {hold.failed && <ListState variant="error" quiet title={t('projectDetail.billing.areaRates.loadError', 'The area rates could not be loaded.')} retrying={hold.retrying} onRetry={() => void rates.refetch()} />}
      <ul className="divide-y divide-border">
        {live.map((a) => (
          <li key={a.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-2 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            <span className="col-span-2 min-w-0 break-words text-foreground sm:col-span-1 sm:pt-2">{a.name}{a.description ? <span className="block text-muted-foreground">{a.description}</span> : null}</span>
            <NumberField hideLabel label={t('projectDetail.billing.areaRates.rate', 'Rate for {{name}}', { name: a.name })} prefix={currency} inputMode="decimal" value={draft[a.id] ?? ''}
              onChange={(v) => { dirty.current.add(a.id); setDraft((d) => ({ ...d, [a.id]: v })); }} error={errors[a.id]} disabled={save.isPending} />
            <Button variant="outline" size="sm" onClick={() => void run(a.id, a.name)} disabled={save.isPending}>{t('projectDetail.billing.areaRates.save', 'Save')}</Button>
          </li>
        ))}
      </ul>
    </fieldset>
  );
};

export default BoqAreaRates;
