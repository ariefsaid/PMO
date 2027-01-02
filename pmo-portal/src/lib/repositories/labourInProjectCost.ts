/** repositories/labourInProjectCost.ts: the seam over labour in project cost (ADR-0017). Errors keep their Postgres code via `wrap`. */
import {
  applyLabourCount, getLabourCountDoubleCheck, getLabourCountEffect, getLabourCountState, type LabourCountChange,
} from '@/src/lib/db/labourInProjectCost';
import { wrap } from './repositoryErrors';

export const labourInProjectCostRepository = {
  state: () => wrap(getLabourCountState),
  effect: (change: LabourCountChange) => wrap(() => getLabourCountEffect(change)),
  doubleCheck: (from: string) => wrap(() => getLabourCountDoubleCheck(from)),
  apply: (change: LabourCountChange & { fingerprint: string }) => wrap(() => applyLabourCount(change)),
};
