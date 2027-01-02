import { usePermission } from '@/src/auth/usePermission';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { useProcurementGates } from '@/src/hooks/useProcurementGates';
import { purchaseStateAllows, type PurchaseState } from './purchasePayState';

/**
 * Whether this person may ask for the payment of this purchase: the switch is on, the role may ask, and the state of the purchase allows it.
 * The rules of the organisation are read only for a purchase whose own facts do not answer yet.
 */
export function useMayRequestPayment(purchase: PurchaseState | null, enabled = true): { on: boolean; allowed: boolean } {
  const on = useOrgSwitch('paymentRequests').data === true;
  const may = usePermission()('create', 'paymentRequest');
  const depends = purchase !== null && on && may && purchaseStateAllows(purchase, undefined) === 'unknown';
  const gates = useProcurementGates(enabled && depends).data;
  return { on, allowed: purchase !== null && on && may && purchaseStateAllows(purchase, gates) === 'yes' };
}
