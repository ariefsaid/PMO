import React from 'react';
import { useTranslation } from 'react-i18next';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { WithheldPrice } from '@/src/components/blocks/figures';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import { useWorkOrderCostVariations } from '@/src/hooks/useSubcontract';
import { useContractOrderReads } from '@/src/components/contract/ContractOrderReads';
import { formatCurrency } from '@/src/lib/format';

/** Read-only client work-order view of cost variations linked from subcontract POs. `card` draws the line as a collapsed card with a chevron: the cost tab shows it that way, a work-order row keeps the inline line. */
export const WorkOrderCostVariations: React.FC<{ workOrderId: string; currency: string; card?: boolean }> = ({ workOrderId, currency, card = false }) => {
  const [open, setOpen] = React.useState(false);
  const { t } = useTranslation('procurement');
  const maySeePrices = useMaySeePrices();
  const shared = useContractOrderReads();
  const individual = useWorkOrderCostVariations(workOrderId, !shared);
  const query = shared ? { ...shared.variations, data: shared.variations.data?.filter((row) => row.work_order_id === workOrderId) } : individual;

  const content = (
    <section aria-label={t('subcontract.variations.workOrderHeading', 'Cost variations')} className="flex flex-wrap items-center gap-2 text-sm">
      {!card && <span className="font-medium text-muted-foreground">{t('subcontract.variations.workOrderHeading', 'Cost variations')}</span>}
      {query.isPending ? <ListState variant="loading" rows={1} />
        : query.isError ? <ListState variant="error" title={t('subcontract.variations.workOrderLoadError', 'Cost variations could not be loaded.')}
          onRetry={() => void query.refetch()} retryLabel={t('subcontract.lines.retry', 'Retry')} />
          : (query.data ?? []).length === 0 && !maySeePrices ? <WithheldPrice />
          : (query.data ?? []).length === 0 ? <span className="text-muted-foreground">{t('subcontract.variations.workOrderEmpty', 'No linked cost variations')}</span>
            : <ul className="flex flex-wrap items-center gap-2" data-testid={`work-order-cost-variations-${workOrderId}`}>
              {(query.data ?? []).map((variation) => (
                <li key={variation.id} className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold">{variation.number}</span>
                  <span className="tabular-nums">{formatCurrency(Number(variation.amount), currency)}</span>
                  <StatusPill record="costVariation" state={variation.status} />
                </li>
              ))}
            </ul>}
    </section>
  );
  if (!card) return content;
  const heading = t('subcontract.variations.workOrderHeading', 'Cost variations');
  return (
    <RecordSection title={heading} actions={<Button variant="ghost" size="sm" aria-expanded={open} aria-label={heading} onClick={() => setOpen(!open)}><Icon name="chev" className={open ? 'rotate-90' : ''} /></Button>}>
      {open ? content : null}
    </RecordSection>
  );
};
