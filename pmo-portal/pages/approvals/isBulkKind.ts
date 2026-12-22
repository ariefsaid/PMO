import type { DecisionQueueKind } from './decisionQueueItems';

/** Owner ruling 20 Dec 2026: only purchases and timesheets are decided in bulk. */
export const isBulkKind = (kind: DecisionQueueKind): boolean => kind === 'procurement' || kind === 'timesheets';
