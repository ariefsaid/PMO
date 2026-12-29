/**
 * repositories/myHome.ts (#2710) — the seam over the light-account home screen and the seat report (ADR-0017). Standalone module:
 * existing repositories gain no method. Errors keep their code via `wrap`.
 */
import * as db from '@/src/lib/db/myHome';
import { wrap } from './repositoryErrors';

export type { MyHome, MyHomeArea, MyHomeCheckIn, MyHomeTask, MyHomeWorkOrder, MyHomeIssue, MyDelivery, SeatReport, AbsenceReason, MyAbsence } from '@/src/lib/db/myHome';

export const myHomeRepository = {
  get: (signal?: AbortSignal) => wrap(() => db.getMyHome(signal)),
  setTaskStatus: (taskId: string, status: Parameters<typeof db.setMyTaskStatus>[1]) => wrap(() => db.setMyTaskStatus(taskId, status)),
  deliveries: (userId: string) => wrap(() => db.getMyDeliveries(userId)),
  reportAbsence: (reason: db.AbsenceReason, note: string) => wrap(() => db.reportAbsence(reason, note)),
  withdrawAbsence: () => wrap(() => db.withdrawAbsence()),
  myAbsence: (workDate: string, personId: string) => wrap(() => db.getMyAbsence(workDate, personId)),
  seatReport: () => wrap(() => db.getSeatReport()),
};
