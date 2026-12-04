/** Site imprest repository (#1515, ADR-0017): the API seam over the imprest DAL. Thin by design: the RPCs hold every rule. */
import * as dal from '@/src/lib/db/imprest';
import { wrap } from './repositoryErrors';
import type { ImprestRepository } from './contracts/imprest';

export const imprestRepository: ImprestRepository = {
  listFloats: (page, filters) => wrap(() => filters ? dal.listFloats(page, filters) : dal.listFloats(page)),
  listAllFloats: (filters) => wrap(() => dal.listAllFloats(filters)),
  countFloats: (filters) => wrap(() => filters ? dal.countFloats(filters) : dal.countFloats()),
  getFloat: (floatId) => wrap(() => dal.getFloat(floatId)),
  getPosition: (floatId) => wrap(() => dal.getPosition(floatId)),
  getPlanUsage: (floatId, month) => wrap(() => dal.getPlanUsage(floatId, month)),
  floatChoices: (projectId, category) => wrap(() => dal.floatChoices(projectId, category)),
  listPlans: (floatId) => wrap(() => dal.listPlans(floatId)),
  listPlanLines: (planId) => wrap(() => dal.listPlanLines(planId)),
  getOpenRequests: (floatId) => wrap(() => dal.getOpenRequests(floatId)),
  listReplenishments: (floatId) => wrap(() => dal.listReplenishments(floatId)),
  listFloatChanges: (floatId) => wrap(() => dal.listFloatChanges(floatId)),
  getRequesterRoute: (kind, recordId) => wrap(() => dal.getImprestRequesterRoute(kind, recordId)),
  getRequesterRoutes: (asks) => wrap(() => dal.getImprestRequesterRoutes(asks)),
  listCounts: (floatId) => wrap(() => dal.listCounts(floatId)),
  listPostingStates: (floatId) => wrap(() => dal.listPostingStates(floatId)),
  setCashAccount: (floatId, account) => wrap(() => dal.setCashAccount(floatId, account)),
  listFloatClaims: (floatId) => wrap(() => dal.listFloatClaims(floatId)),
  listAwaitingImprest: () => wrap(() => dal.listAwaitingImprest()),
  getProcurementLimit: () => wrap(() => dal.getProcurementLimit()),
  setClaimFloat: (claimId, floatId) => wrap(() => dal.setClaimFloat(claimId, floatId)),
  createPlan: (floatId, month) => wrap(() => dal.createPlan(floatId, month)),
  savePlanLine: (planId, category, amount) => wrap(() => dal.savePlanLine(planId, category, amount)),
  deletePlanLine: (lineId) => wrap(() => dal.deletePlanLine(lineId)),
  setProcurementLimit: async (amount) => { await wrap(() => dal.setProcurementLimit(amount)); },
  establishFloat: (projectId, custodianId, amount) => wrap(() => dal.establishFloat(projectId, custodianId, amount)),
  proposeFloatAmount: (floatId, amount) => wrap(() => dal.proposeFloatAmount(floatId, amount)),
  decideFloatChange: async (changeId, approve, notes) => { await wrap(() => dal.decideFloatChange(changeId, approve, notes)); },
  transitionPlan: async (planId, to, notes) => { await wrap(() => dal.transitionPlan(planId, to, notes)); },
  requestReplenishment: (floatId, kind) => wrap(() => dal.requestReplenishment(floatId, kind)),
  transitionReplenishment: async (id, to, opts) => { await wrap(() => dal.transitionReplenishment(id, to, opts)); },
  recordCount: (floatId, counted, note) => wrap(() => dal.recordCount(floatId, counted, note)),
};
