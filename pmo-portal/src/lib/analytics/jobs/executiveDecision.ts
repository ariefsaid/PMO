import { cancelJobStarted, trackJobStartedOnce } from './index';

export type ExecutiveIdentity = { userId: string; orgId: string; role: string };
let attempt: { identity: ExecutiveIdentity; destination: string | null } | null = null;

export function beginExecutiveDecision(identity: ExecutiveIdentity): void {
  attempt = { identity, destination: null };
  trackJobStartedOnce('DIR-2');
}

/** Only a record deliberately opened from the queue may continue its attempt. */
export function allowExecutiveDecisionDestination(path: string): void {
  if (attempt && (/^\/expenses\/[^/]+$/.test(path) || /^\/procurement\/[^/]+$/.test(path))) attempt.destination = path;
}

export function syncExecutiveDecision(path: string, identity: ExecutiveIdentity | null): void {
  if (!attempt) return;
  const owner = attempt.identity;
  if (!identity || identity.userId !== owner.userId || identity.orgId !== owner.orgId || identity.role !== owner.role || (path !== '/approvals' && path !== attempt.destination)) {
    attempt = null;
    cancelJobStarted('DIR-2');
  }
}
