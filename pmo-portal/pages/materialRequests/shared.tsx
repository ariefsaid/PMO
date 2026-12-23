import React from 'react';
import { Link } from 'react-router';
import { StatusPill, type StatusVariant } from '@/src/components/blocks/StatusPill';
import type { MaterialRequestStatus, StepStatus } from '@/src/lib/repositories/materialRequests';
import { useWorkOrder } from '@/src/hooks/useWorkOrderRecord';
import { useProjectPickerOptions } from '@/src/hooks/useProjects';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { useLabels } from './useMaterialRequestText';

const STATUS_VARIANT: Record<MaterialRequestStatus, StatusVariant> = {
  draft: 'draft', pending: 'progress', approved: 'won', rejected: 'lost', cancelled: 'neutral', fulfilled: 'won',
};

/** The request's status, always as a label (colour never carries it alone). */
export const RequestStatusPill: React.FC<{ status: MaterialRequestStatus }> = ({ status }) => {
  const labels = useLabels();
  return <StatusPill variant={STATUS_VARIANT[status]}>{labels.status[status]}</StatusPill>;
};

const STEP_VARIANT: Record<StepStatus, StatusVariant> = {
  waiting: 'neutral', open: 'progress', approved: 'won', returned: 'warn', rejected: 'lost', superseded: 'neutral',
};
export const StepStatusPill: React.FC<{ status: StepStatus }> = ({ status }) => {
  const labels = useLabels();
  return <StatusPill variant={STEP_VARIANT[status]}>{labels.step[status]}</StatusPill>;
};


/** The work order a request is for (number and title, linked), and optionally its project. Unreadable or still loading shows an em dash, never an id. */
/** `workOrder`, when the caller already read it (a batched list), saves the per-row read. */
/** `workOrder` / `project` given (even null) = already read with the record, so no list is read for the name. */
export const RequestWorkOrder: React.FC<{
  workOrderId: string; projectId?: string; workOrder?: { wo_number: string | null; title: string } | null;
  project?: { name: string; short_name: string | null } | null;
  /** In a list row: only the work-order number is the link; the title is plain text so a click on the row's middle opens the request. */
  compact?: boolean;
  /** Link the project when this reference appears on a request record. */
  linkProject?: boolean;
}> = ({ workOrderId, projectId, workOrder, project: known, compact, linkProject = false }) => {
  const read = useWorkOrder(workOrder === undefined ? workOrderId : undefined).data;
  const wo = workOrder === undefined ? read : workOrder;
  const projects = useProjectPickerOptions(known === undefined).data;
  const project = known !== undefined ? known ?? undefined : projectId ? projects?.find((p) => p.id === projectId) : undefined;
  const label = wo ? (wo.wo_number ? `${wo.wo_number} · ${wo.title}` : wo.title) : '—';
  const split = compact && wo?.wo_number;
  return (
    <>
      <Link to={`/work-orders/${workOrderId}`} className="text-primary-text hover:underline" onClick={(e) => e.stopPropagation()}>{split ? wo.wo_number : label}</Link>
      {split && ` · ${wo.title}`}
      {project && <span className="text-muted-foreground"> · {linkProject && projectId ? <Link to={`/projects/${projectId}`} className="text-primary-text hover:underline" onClick={(e) => e.stopPropagation()}>{projectDisplayName(project)}</Link> : projectDisplayName(project)}</span>}
    </>
  );
};
