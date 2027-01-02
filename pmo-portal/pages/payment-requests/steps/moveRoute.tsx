import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ReasonDialog } from '@/src/components/blocks/dialogs';
import type { RecordMenuItem } from '@/src/components/templates/RecordMenu';
import { usePaymentRequestMutations } from '@/src/hooks/useProcurementRecords';
import { TEXT_LIMITS, type PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';
import { useRefusalLine } from '@/src/lib/refusals';

/** "Move to fast track" and "Use the normal steps": one item for the page's menu, and its window with the required reason. */
export function useMoveRoute(detail: PaymentRequestDetail): { item: RecordMenuItem | null; dialog: ReactNode } {
  const { t } = useTranslation('paymentRequestsSteps');
  const line = useRefusalLine();
  const { moveRoute } = usePaymentRequestMutations();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { request } = detail;
  const toFast = request.handling !== 'fast_track';
  const label = toFast ? t('fast.move', 'Move to fast track') : t('fast.back', 'Use the normal steps');
  const name = request.description ?? request.number;
  const confirm = async (reason: string) => {
    setError(null);
    try {
      await moveRoute.mutateAsync({ id: request.id, handling: toFast ? 'fast_track' : 'normal', reason });
      setOpen(false);
    } catch (refused) {
      setError(line(refused));
    }
  };
  // After the move the read no longer offers the same item, so the window closes with it.
  if (!detail.may.move_route) return { item: null, dialog: null };
  return {
    item: { key: 'move-route', label, onSelect: () => { setError(null); setOpen(true); } },
    dialog: (
      <ReasonDialog open={open} kind="return" actionsInlineOnMobile maxLength={TEXT_LIMITS.comment} helper=""
        title={toFast ? t('fast.moveTitle', 'Move {{request}} to the fast track', { request: name }) : t('fast.backTitle', 'Use the normal steps for {{request}}', { request: name })}
        context={toFast ? t('fast.moveText', 'One check replaces the steps that are not finished. You do that check after this.') : t('fast.backText', 'The project approval and both checks open again. Decisions already taken stay valid.')}
        label={t('fast.moveReason', 'Reason')} confirmLabel={toFast ? t('fast.moveConfirm', 'Move') : label} loading={moveRoute.isPending} error={error ?? undefined}
        onConfirm={(reason) => void confirm(reason)} onCancel={() => setOpen(false)} />
    ),
  };
}
