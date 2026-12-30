import { getBillingEntryLinks, type BillingEntryLinks } from '@/src/lib/db/billingEntryLinks';
import {
  getBillingBoard, getWaitingSteps, getWaitingWorkOrderSteps, type BillingBoardResult, type WaitingStep, type WaitingWorkOrderStep,
} from '@/src/lib/db/billingOverview';
import { wrap } from './repositoryErrors';

export interface BillingOverviewRepository {
  /** #2681: the billing board's rows (a read-only view over the claims' own steps). */
  readBoard(projectId: string | null): Promise<BillingBoardResult>;
  /** Whether the board and plan links show: the full reads' own "has a row", answered without reading them. */
  readEntryLinks(): Promise<BillingEntryLinks>;
  waitingSteps(): Promise<WaitingStep[]>;
  waitingWorkOrderSteps(): Promise<WaitingWorkOrderStep[]>;
}

/** What is open in billing across projects (#2681, #2680): the board, whether its links show, and the steps that wait for the viewer. Read only. */
export const billingOverviewRepository: BillingOverviewRepository = {
  readBoard: (projectId) => wrap(() => getBillingBoard(projectId)),
  readEntryLinks: () => wrap(() => getBillingEntryLinks()),
  waitingSteps: () => wrap(() => getWaitingSteps()),
  waitingWorkOrderSteps: () => wrap(() => getWaitingWorkOrderSteps()),
};
