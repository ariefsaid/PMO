import { orgStageName } from '@/src/lib/status/orgStageNames';
import React, { useState, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { useFeature } from '@/src/auth/useFeature';
import { useProjectTransition, useProjectWinEligibility } from '@/src/hooks/useProjectTransitions';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import {
  legalProjectTransitionsFor,
  type ProjectStatus,
} from '@/src/lib/db/projectTransitions';
import { ProjectTransitionConfirm } from './project-status/ProjectTransitionConfirm';
import type { LostReasonValue } from './project-status/LostReasonFields';
import { WinDetailsFields } from './project-status/WinDetailsFields';
import { useProjectStatusLabel } from '@/src/hooks/useProjectStatusLabel';
import { winDetailsComplete, winEligibilityMessage } from './project-status/projectTransitionCopy';
import { useProjectTransitionError } from './project-status/useProjectTransitionError';
import { useOrgToday } from '@/src/hooks/useOrgToday';

interface ProjectStatusControlProps {
  project: {
    id: string;
    status: ProjectStatus;
    customer_contract_ref: string | null;
  };
  triggerVariant?: 'outline' | 'primary';
  triggerSize?: 'sm' | 'default';
}

/** A win is offered only after the server has checked the current actor and value witness. */
const WinTarget: React.FC<{ eligibility: ReturnType<typeof useProjectWinEligibility>; onSelect: () => void }> = ({ eligibility, onSelect }) => {
  const { t } = useTranslation();
  const statusLabel = useProjectStatusLabel();
  if (eligibility.data === 'allowed' && !eligibility.isPending && !eligibility.isFetching && !eligibility.isError) {
    return <button type="button" onClick={onSelect}
      className="block w-full rounded-md px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">{statusLabel('Won, Pending KoM')}</button>;
  }
  if (eligibility.isPending || eligibility.isFetching) return <p role="status" className="px-2.5 py-1 text-sm text-muted-foreground">{t('project:winEligibility.checking', 'Checking win eligibility…')}</p>;
  if (eligibility.isError || !eligibility.data) return <p role="status" className="px-2.5 py-1 text-sm text-muted-foreground">{t('project:winEligibility.unavailable', 'Win eligibility is unavailable. Refresh this page and try again.')}</p>;
  if (eligibility.data === 'allowed') return null;
  return <p role="status" className="px-2.5 py-1 text-sm text-muted-foreground">{winEligibilityMessage(t, eligibility.data)}</p>;
};

/**
 * Per-project status-change control (AC-1004, FR-PR-005/011, NFR-PR-UI-001).
 * Cosmetically gated via can('transition','project') on the REAL JWT role (ADR-0016)
 * to the write roles (Admin/Executive/PM/Finance) — the RPC is the real authority.
 * Offers exactly the legal next statuses for the project's current status.
 * When the target is 'Won, Pending KoM', prompts for customer contract ref + date.
 * Surfaces RPC errors inline (not swallowed).
 */
const ProjectStatusControl: React.FC<ProjectStatusControlProps> = ({
  project,
  triggerVariant = 'outline',
  triggerSize = 'sm',
}) => {
  const { t, i18n } = useTranslation(['common', 'boardDrag']);
  // English keeps the stored stage names this menu always showed ("Loss Tender"); other languages read the label map.
  const mapLabel = useProjectStatusLabel();
  // The organisation's own stage name wins in either language (#2906).
  const statusLabel = (s: string) => orgStageName(s) ?? (i18n.resolvedLanguage === 'id' ? mapLabel(s) : s);
  const can = usePermission();
  const mutation = useProjectTransition();
  const { toast } = useToast();
  const errorText = useProjectTransitionError();

  const [open, setOpen] = useState(false);
  // A keyboard open (click detail 0) appears at once, like the other menus (#2122, #2130).
  const [instant, setInstant] = useState(false);
  const [pendingTarget, setPendingTarget] = useState<ProjectStatus | null>(null);
  const [contractRef, setContractRef] = useState('');
  const [contractDate, setContractDate] = useState('');
  const today = useOrgToday();
  // Confirm-before-write (owner rule, PR1-PR3): a chosen non-win target is
  // staged here and only commits when the ConfirmDialog's Confirm is pressed.
  const [confirmTarget, setConfirmTarget] = useState<ProjectStatus | null>(null);
  // #3023: with the sales-pipeline module off, the legal map is the feature-off shape (a Lead
  // gains the direct win; pipeline stages drop out) — the RPC stays the authority.
  const salesPipelineOn = useFeature('sales_pipeline');
  const legalTargets = legalProjectTransitionsFor(project.status as string, salesPipelineOn) as ProjectStatus[];
  const mayTransition = can('transition', 'project');
  const winEligibility = useProjectWinEligibility(project.id, mayTransition && (open || pendingTarget === 'Won, Pending KoM') && legalTargets.includes('Won, Pending KoM'));
  const canWin = mayTransition && legalTargets.includes('Won, Pending KoM') && winEligibility.data === 'allowed' && !winEligibility.isPending && !winEligibility.isFetching && !winEligibility.isError;

  // Focus management (W2-6): capture trigger + restore on close; focus into popover on open.
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  // Whether focus should be restored to trigger on next render (after open→closed transition).
  const shouldRestoreFocusRef = useRef(false);

  // Move focus into the first menu item when popover opens.
  useEffect(() => {
    if (open && !pendingTarget) {
      const firstBtn = popoverRef.current?.querySelector<HTMLButtonElement>('button');
      firstBtn?.focus();
    }
  }, [open, pendingTarget]);

  // When open closes and shouldRestoreFocus is set, focus the trigger (now mounted).
  useEffect(() => {
    if (!open && shouldRestoreFocusRef.current) {
      shouldRestoreFocusRef.current = false;
      triggerRef.current?.focus();
    }
  }, [open]);

  // Esc closes + restores focus; outside-click closes.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        shouldRestoreFocusRef.current = true;
        setOpen(false);
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (
        !popoverRef.current?.contains(e.target as Node) &&
        !triggerRef.current?.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [open]);

  // Cosmetic gate on the REAL role (ADR-0016): hide for non-write roles. The RPC
  // is the real authority — gating on realRole keeps the affordance honest under
  // Admin impersonation (the banner explains the view-as state).
  if (!mayTransition) return null;

  // No transitions available (e.g. Internal Project terminal)
  if (legalTargets.length === 0) return null;

  const handleTargetSelect = (target: ProjectStatus) => {
    if (target === 'Won, Pending KoM') {
      if (!canWin) return;
      // PR2 (unchanged): the inline win form's Confirm IS the confirm step.
      setPendingTarget(target);
      setContractRef('');
      setContractDate('');
    } else {
      // PR1 forward / PR3 loss: stage the target; the ConfirmDialog commits it.
      // Nothing writes to the DB on this single click (owner rule).
      setOpen(false);
      setConfirmTarget(target);
    }
  };

  // Commit the staged target and toast on resolve (§6.7). mutateAsync reports
  // a refusal in the person's own words (the inline alert + warning toast both show it).
  const commitConfirm = async (lost?: LostReasonValue) => {
    const target = confirmTarget;
    if (!target) return;
    try {
      await mutation.mutateAsync({
        id: project.id,
        to: target,
        opts: lost ? { lostReason: lost.reason, lostNote: lost.note.trim() || undefined } : undefined,
      });
      setConfirmTarget(null);
      toast(t('boardDrag:statusControl.updated', 'Project updated'), t('boardDrag:statusControl.movedTo', 'Moved to {{status}}', { status: statusLabel(target) }), 'success');
    } catch (err) {
      setConfirmTarget(null);
      toast(t('boardDrag:statusControl.failed', 'Status change failed'), errorText(err, { module: 'projects', operation: 'update' }), 'warning');
    }
  };

  const handleWinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWin || !winDetailsComplete(contractRef, contractDate, today)) return;
    setOpen(false);
    setPendingTarget(null);
    mutation.mutate({
      id: project.id,
      to: 'Won, Pending KoM',
      opts: { customerContractRef: contractRef.trim(), contractDate },
    });
  };

  const handleCancel = () => {
    shouldRestoreFocusRef.current = true;
    setOpen(false);
    setPendingTarget(null);
    setContractRef('');
    setContractDate('');
  };

  return (
    <div data-testid="project-status-control" className="relative">
      {mutation.erpSetupPending && (
        <p role="status" className="mb-2 text-sm text-muted-foreground">
          {t('projectDetail.erpLink.statusPending', 'Project status saved. ERP linking needs attention; retry from the project page.')}
        </p>
      )}
      {/* Inline error display — always visible when error exists (NFR-PR-UI-001) */}
      {mutation.isError && mutation.error && (
        <p className="mb-1 text-sm text-destructive" role="alert">
          {/* Runs on every render, so it does not record the failure event. */}
          {errorText(mutation.error, { suppressCapture: true })}
        </p>
      )}

      {!open && !pendingTarget && (
        <Button
          ref={triggerRef}
          variant={triggerVariant}
          size={triggerSize}
          onClick={(e) => { setInstant(e.detail === 0); setOpen(true); }}
          disabled={mutation.isPending}
          aria-label={t('boardDrag:statusControl.change', 'Change status')}
          aria-haspopup="true"
          aria-expanded={false}
        >
          {mutation.isPending ? t('boardDrag:statusControl.saving', 'Saving…') : t('boardDrag:statusControl.change', 'Change status')}
        </Button>
      )}

      {/* Target selection dropdown */}
      {open && !pendingTarget && (
        <div ref={popoverRef} data-instant={instant || undefined} className="menu-pop-anim [--menu-origin:top_right] motion-reduce:animate-none absolute right-0 z-20 mt-1 min-w-[180px] rounded-lg border border-border bg-popover p-[5px] shadow-[0_10px_30px_hsl(240_10%_8%/0.16)]">
          <p className="px-2.5 pb-1 pt-1.5 text-sm font-semibold text-muted-foreground">
            {t('boardDrag:statusControl.moveTo', 'Move to')}
          </p>
          {legalTargets.map(target => target === 'Won, Pending KoM' ? (
            <WinTarget key={target} eligibility={winEligibility} onSelect={() => handleTargetSelect(target)} />
          ) : (
            <button
              key={target}
              type="button"
              onClick={() => handleTargetSelect(target)}
              className="block w-full rounded-md px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            >
              {statusLabel(target)}
            </button>
          ))}
          <button
            type="button"
            onClick={handleCancel}
            className="mt-[5px] block w-full rounded-md border-t border-border px-2.5 py-1.5 text-left text-sm text-muted-foreground transition-colors hover:bg-accent"
          >
            {t('entityForm.cancel', 'Cancel')}
          </button>
        </div>
      )}

      {/* Win form — requires customer contract ref + date */}
      {pendingTarget === 'Won, Pending KoM' && !canWin && (
        <div data-instant={instant || undefined} className="menu-pop-anim [--menu-origin:top_right] motion-reduce:animate-none absolute right-0 z-20 mt-1 min-w-[240px] rounded-lg border border-border bg-popover p-3 shadow-[0_10px_30px_hsl(240_10%_8%/0.16)]">
          {winEligibility.data === 'allowed' && !winEligibility.isPending && !winEligibility.isFetching && !winEligibility.isError
            ? <p role="status" className="text-sm text-muted-foreground">{t('project:winEligibility.unavailable', 'Win eligibility is unavailable. Refresh this page and try again.')}</p>
            : <WinTarget eligibility={winEligibility} onSelect={() => {}} />}
          <button type="button" onClick={handleCancel} className="mt-2 text-sm text-foreground">{t('entityForm.cancel', 'Cancel')}</button>
        </div>
      )}
      {pendingTarget === 'Won, Pending KoM' && canWin && (
        <form
          onSubmit={handleWinSubmit}
          data-instant={instant || undefined}
          className="menu-pop-anim [--menu-origin:top_right] motion-reduce:animate-none absolute right-0 z-20 mt-1 min-w-[240px] rounded-lg border border-border bg-popover p-3 shadow-[0_10px_30px_hsl(240_10%_8%/0.16)] space-y-2"
        >
          <p className="text-sm font-semibold">{t('boardDrag:statusControl.winTitle', 'Win — enter contract details')}</p>
          <WinDetailsFields idPrefix={project.id} contractRef={contractRef} contractDate={contractDate} onRef={setContractRef} onDate={setContractDate} />
          <div className="flex gap-2 pt-1">
            <button
              type="submit"
              className="flex-1 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground shadow-[0_1px_2px_hsl(var(--primary)/0.25)] transition-colors hover:bg-primary/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {t('boardDrag:statusControl.confirm', 'Confirm')}
            </button>
            <button
              type="button"
              onClick={handleCancel}
              className="flex-1 rounded-md border border-input bg-background px-3 py-1.5 text-sm text-foreground transition-colors hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {t('entityForm.cancel', 'Cancel')}
            </button>
          </div>
        </form>
      )}

      {/* PR1 (forward) / PR3 (loss) confirm-before-write. The win path (PR2)
          keeps its inline form above and never reaches here. */}
      {confirmTarget && (
        <ProjectTransitionConfirm
          target={confirmTarget}
          loading={mutation.isPending}
          onCancel={() => setConfirmTarget(null)}
          onConfirm={(_to, lost) => void commitConfirm(lost)}
        />
      )}
    </div>
  );
};

export default ProjectStatusControl;
