import { supabase } from '@/src/lib/supabase/client';
import { AppError, toAppError } from '@/src/lib/appError';
import type { BoardRow } from '@/src/lib/billingBoard';
import { BOARD_LIMIT } from '@/src/lib/billingStages';
import { refuseCutList } from '@/src/lib/pagedRead';

/**
 * What is open in billing across projects: the board, and the billing steps that wait for the viewer, of claims (#2680; migrations
 * 1365-1369) and of work orders (migrations 1770-1774). Read only.
 */

function fail(error: { message: string; code?: string; details?: string | null }): never {
  const detail = typeof error.details === 'string' && /^[a-z][a-z-]*$/.test(error.details) ? error.details : undefined;
  throw new AppError(error.message, detail ?? error.code);
}

export interface BillingBoardResult {
  rows: BoardRow[];
  /** True when the database held more than the bound: the screen says so instead of implying a complete board. */
  truncated: boolean;
}

export interface WaitingStep {
  stageId: string;
  claimId: string;
  projectId: string;
  projectName: string;
  stepName: string;
  dueOn: string | null;
  daysOver: number;
}

export interface WaitingWorkOrderStep {
  stepId: string;
  workOrderId: string;
  projectId: string;
  projectName: string;
  workOrderLabel: string;
  stepName: string;
  startedOn: string;
  targetDays: number | null;
}

/**
 * The billing board read (#2681; migration 1370): every open claim with its current step, as ONE security-invoker function so RLS
 * decides what the caller sees. The database bounds it at 501 rows; this seam hands back at most 500 and says whether it cut.
 */
export async function getBillingBoard(projectId: string | null): Promise<BillingBoardResult> {
  const { data, error } = await supabase.rpc('billing_board', projectId ? { p_project: projectId } : {});
  if (error) throw toAppError(error);
  const all = data ?? [];
  return {
    truncated: all.length > BOARD_LIMIT,
    rows: all.slice(0, BOARD_LIMIT).map((r) => ({
      claimId: r.claim_id,
      projectId: r.project_id,
      projectName: r.project_name,
      workOrderId: r.work_order_id,
      woNumber: r.wo_number,
      claimCreatedAt: r.claim_created_at,
      claimValue: String(r.claim_value),
      currency: r.currency,
      stepCount: Number(r.step_count),
      stepsDone: Number(r.steps_done),
      currentPosition: r.current_position === null ? null : Number(r.current_position),
      currentName: r.current_name,
      ownerRole: r.owner_role,
      startedOn: r.started_on,
      lastCompletedOn: r.last_completed_on,
      dueOn: r.due_on,
      allDone: r.all_done,
      today: r.today,
    })),
  };
}

/** The viewer's waiting steps (current steps owned by their role); the server scopes and caps the list. */
export async function getWaitingSteps(): Promise<WaitingStep[]> {
  const { data, error } = await supabase.rpc('my_waiting_billing_steps');
  if (error) fail(error);
  return refuseCutList(data).map((r) => ({
    stageId: r.stage_id, claimId: r.claim_id, projectId: r.project_id, projectName: r.project_name,
    stepName: r.step_name, dueOn: r.due_on, daysOver: Number(r.days_over),
  }));
}

export async function getWaitingWorkOrderSteps(): Promise<WaitingWorkOrderStep[]> {
  const { data, error } = await supabase.rpc('my_waiting_work_order_steps');
  if (error) throw toAppError(error);
  return refuseCutList(data).map((r) => ({
    stepId: r.step_id, workOrderId: r.work_order_id, projectId: r.project_id, projectName: r.project_name,
    workOrderLabel: r.work_order_label, stepName: r.step_name, startedOn: r.started_on, targetDays: r.target_days,
  }));
}
