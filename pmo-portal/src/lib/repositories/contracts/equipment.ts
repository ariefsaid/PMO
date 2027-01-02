/** Equipment usage repository contract (#1519 S5). One-to-one with the DAL: the RPCs hold every rule. */
import type * as dal from '@/src/lib/db/equipment';

export interface EquipmentRepository {
  listAssets: typeof dal.listAssets;
  getAsset: typeof dal.getAsset;
  countAssets: typeof dal.countAssets;
  searchAssetPickerOptions: typeof dal.searchAssetPickerOptions;
  identitiesByIds: typeof dal.listAssetIdentitiesByIds;
  createAsset: typeof dal.createAsset;
  updateAsset: typeof dal.updateAsset;
  deleteAsset: typeof dal.deleteAsset;
  listWorkOrderEquipment: typeof dal.listWorkOrderEquipment;
  assignEquipmentToWorkOrder: typeof dal.assignEquipmentToWorkOrder;
  unassignEquipmentFromWorkOrder: typeof dal.unassignEquipmentFromWorkOrder;
  listUsage: typeof dal.listUsage;
  saveUsage: typeof dal.saveUsage;
  transitionUsage: typeof dal.transitionUsage;
  approveWeek: typeof dal.approveWeek;
  archiveUsage: typeof dal.archiveUsage;
  listUsageTotals: typeof dal.listUsageTotals;
  listCosting: typeof dal.listCosting;
  saveCosting: typeof dal.saveCosting;
  endCosting: typeof dal.endCosting;
  previewCosting: typeof dal.previewCosting;
  listAllocations: typeof dal.listAllocations;
  listRegister: typeof dal.listRegister;
  listMaintenance: typeof dal.listMaintenance;
  listPickers: typeof dal.listPickers;
  listPendingChanges: typeof dal.listPendingChanges;
  listAssetMatches: typeof dal.listAssetMatches;
  acceptAssetMatches: typeof dal.acceptAssetMatches;
  sendEquipmentCommand: typeof dal.sendEquipmentCommand;
  listHomeProjects: typeof dal.listAssetHomeProjects;
  saveHomeProject: typeof dal.saveAssetHomeProject;
  cancelHomeProject: typeof dal.cancelAssetHomeProject;
  listMonthlyCosts: typeof dal.listAssetMonthlyCosts;
  saveMonthlyCost: typeof dal.saveAssetMonthlyCost;
  endMonthlyCost: typeof dal.endAssetMonthlyCost;
  checkHomeProjects: typeof dal.checkAssetHomeProjects;
  applyHomeProjects: typeof dal.applyAssetHomeProjects;
  saveImportRow: typeof dal.saveAssetImportRow;
  leftOut: typeof dal.machinesLeftOut;
}
