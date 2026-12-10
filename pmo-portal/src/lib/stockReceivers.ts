import { isLightAccount } from '@/src/auth/lightAccount';

type Candidate = { id: string; is_active?: boolean | null; status?: string | null; built_in_role?: string | null };

/**
 * Who the sender may name as receiver of a two-step transfer: an active keeper of the destination, or a field account (the delivery addressed to me); never the sender.
 * #3103: also the destination work order's site supervisor (`supervisorId`), who is offered only when they hold the site supervisor key. The database stays the authority.
 */
export function receiverCandidates<P extends Candidate>(
  profiles: P[], keepers: { user_id: string; warehouse_id: string }[], toWarehouseId: string, senderId: string, supervisorId?: string | null,
): P[] {
  const keeps = new Set(keepers.filter((k) => k.warehouse_id === toWarehouseId).map((k) => k.user_id));
  // #3404: a disabled account is someone who has left; `status` is the org profile's own flag.
  return profiles.filter((p) => p.id !== senderId && p.is_active !== false && p.status !== 'disabled'
    && (keeps.has(p.id) || isLightAccount(p) || (p.id === supervisorId && p.built_in_role === 'site_supervisor')));
}

/** The receiver a transfer starts with: the destination's site supervisor when they are among the candidates, else nobody (the keeper then receives). */
export const defaultReceiver = (candidates: { id: string }[], supervisorId?: string | null): string =>
  supervisorId && candidates.some((c) => c.id === supervisorId) ? supervisorId : '';
