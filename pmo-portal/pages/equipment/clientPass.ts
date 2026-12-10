import type { useTranslation } from 'react-i18next';

/** Where the client's site pass stands for a machine (#3097). The four words live in the equipment catalogue. */
export type ClientPassState = 'not_required' | 'pending' | 'approved' | 'rejected';
export type ClientPassStatusVariant = 'neutral' | 'warn' | 'won' | 'lost';
export type ClientPassBadgeVariant = 'outline' | 'warning-light' | 'success-light' | 'destructive-light';

/** One table for both renderings: the hand-built pill (faded screens) and the library badge (new ones). */
const TONE: Record<ClientPassState, { status: ClientPassStatusVariant; badge: ClientPassBadgeVariant }> = {
  not_required: { status: 'neutral', badge: 'outline' },
  pending: { status: 'warn', badge: 'warning-light' },
  approved: { status: 'won', badge: 'success-light' },
  rejected: { status: 'lost', badge: 'destructive-light' },
};

const stateOf = (state: string): ClientPassState =>
  state === 'pending' || state === 'approved' || state === 'rejected' ? state : 'not_required';

export const clientPassVariant = (state: string): ClientPassStatusVariant => TONE[stateOf(state)].status;
export const clientPassBadgeVariant = (state: string): ClientPassBadgeVariant => TONE[stateOf(state)].badge;

/** Static t() calls so the catalogue gate sees every key (the equipmentStatusLabels pattern). */
export function clientPassLabel(t: ReturnType<typeof useTranslation>['t'], state: string): string {
  switch (stateOf(state)) {
    case 'pending': return t('equipment:assets.pass.pending', 'Pending');
    case 'approved': return t('equipment:assets.pass.approved', 'Approved');
    case 'rejected': return t('equipment:assets.pass.rejected', 'Rejected');
    default: return t('equipment:assets.pass.not_required', 'Not required');
  }
}
