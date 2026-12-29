import type {
  CheckpointTemplateItem, CrewPunctuality, DayCheckpoint, LostTimeResult, PunctualityFilter, PunctualityResult, PunctualityWorkOrder, RecordInput,
} from '@/src/lib/db/siteCheckpoints';

export type { CrewPunctuality };

/** #2594 timed checkpoints seam (ADR-0017). Every write is a server RPC; the recorded time and org_id never leave the server. */
export interface SiteCheckpointRepository {
  getList(): Promise<CheckpointTemplateItem[]>;
  setList(items: CheckpointTemplateItem[], openedItemIds?: readonly string[]): Promise<number>;
  day(workOrderId: string, date: string): Promise<DayCheckpoint[]>;
  record(input: RecordInput): Promise<void>;
  recordRefs(id: string): Promise<RecordInput['checkpoint']>;
  photoUrl(path: string): Promise<string>;
  punctuality(filter: PunctualityFilter): Promise<PunctualityResult>;
  punctualityWorkOrders(ids: string[]): Promise<PunctualityWorkOrder[]>;
  lostTime(filter: PunctualityFilter): Promise<LostTimeResult>;
}
