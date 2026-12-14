/** Milestone implementation, apart from work orders so the project list's delivery read loads no work-order or billing code. */
import { listTaskGroups, createTaskGroup, updateTaskGroup, deleteTaskGroup } from '@/src/lib/db/taskGroups';
import {
  listMilestones,
  getProjectsDelivery,
  getProjectsDeliverySummary,
  getProjectMilestoneOverview,
  getProjectsMilestoneDates,
  createMilestone,
  updateMilestone,
  deleteMilestone,
  updateTaskMilestone,
} from '@/src/lib/db/milestones';
import { wrap } from './repositoryErrors';
import type { MilestoneRepository } from './contracts/workOrders';

export const milestoneRepository: MilestoneRepository = {
  list: (projectId) => wrap(() => listMilestones(projectId)),
  deliveryForProjects: (ids) => wrap(() => getProjectsDelivery(ids)),
  deliverySummaryForProjects: (ids, signal) => wrap(() => getProjectsDeliverySummary(ids, signal)),
  managementOverviewForProjects: (ids) => wrap(() => getProjectMilestoneOverview(ids)),
  milestoneDatesForProjects: (ids) => wrap(() => getProjectsMilestoneDates(ids)),
  create: (input, projectId) => wrap(() => createMilestone(input, projectId)),
  update: (id, patch) => wrap(() => updateMilestone(id, patch)),
  delete: (id) => wrap(() => deleteMilestone(id)),
  setTaskMilestone: (taskId, milestoneId) => wrap(() => updateTaskMilestone(taskId, milestoneId)),
  listTaskGroups: (projectId) => wrap(() => listTaskGroups(projectId)),
  createTaskGroup: (input, projectId) => wrap(() => createTaskGroup(input, projectId)),
  updateTaskGroup: (id, patch) => wrap(() => updateTaskGroup(id, patch)),
  deleteTaskGroup: (id) => wrap(() => deleteTaskGroup(id)),
};
