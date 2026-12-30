import { LifecycleStepCard } from '@/src/components/blocks/LifecycleStepper';
import { Menu } from '@/src/components/shadcn/menu';
import { menuItemClass, menuItemDanger, menuPopupClass, menuPopupOrigin } from '@/src/lib/ui/menuStyles';
import { Input } from '@/src/components/shadcn/input';
import { FieldError } from '@/src/components/blocks/form';
import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import React, { useId, useRef, useState } from 'react';
import { getYear } from 'date-fns/getYear';
import { parseISO } from 'date-fns/parseISO';
import { Link, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { FramedList, FramedProgressRow } from '@/src/components/blocks/FramedList';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { usePermission } from '@/src/auth/usePermission';
import { useMilestones, useMilestoneMutations } from '@/src/hooks/useMilestones';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { pct, formatDayMonth } from '@/src/lib/format';
import type { MilestoneWithProgress, MilestoneInput, MilestonePatch } from '@/src/lib/db/milestones';
import { MilestonePhaseHeader } from '@/src/components/milestones/MilestonePhaseHeader';
import MilestoneFormModal from './MilestoneFormModal';

export interface MilestoneStripProps {
  projectId: string;
  /**
   * M2: When true and the planner is empty, the one-line empty affordance says planning
   * starts once the deal is won (pre-win records, where the sales levers come first).
   */
  compactWhenEmpty?: boolean;
  /** UIP-005: common context only; the full planner belongs to Overview. */
  summary?: boolean;
}

/** I1/I4: A phase is 'overdue' only if it has STARTED (effective>0 or has tasks) AND past its target AND <100%. */
const hasStarted = (milestone: MilestoneWithProgress) =>
  milestone.effective_pct > 0 || milestone.task_count > 0;

const isOverdueMilestone = (milestone: MilestoneWithProgress, today: string) =>
  Boolean(
    milestone.target_date &&
    milestone.target_date < today &&
    milestone.effective_pct < 100 &&
    hasStarted(milestone),
  );

/** I1: priority: done(100%)→success, current→primary, overdue(started+past+<100%)→warning, else→primary (future/not-started). */
const fillClass = (milestone: MilestoneWithProgress, isCurrent: boolean, today: string) => {
  if (milestone.effective_pct >= 100) return 'bg-success';
  if (isCurrent) return 'bg-primary';
  if (isOverdueMilestone(milestone, today)) return 'bg-warning';
  return 'bg-primary';
};

const clampPct = (value: number) => Math.max(0, Math.min(100, value));

const percentStyle = (value: number) => `${Number(value.toFixed(2))}%`;

const MilestoneStrip: React.FC<MilestoneStripProps> = ({ projectId, compactWhenEmpty = false, summary = false }) => {
  const { t } = useTranslation('project');
  const today = useOrgToday();
  const location = useLocation();
  const may = usePermission();
  const { toast } = useToast();
  const isDesktop = useIsDesktop();
  const { data, isPending, isError, refetch } = useMilestones(projectId);
  const { create, update, remove } = useMilestoneMutations(projectId);

  const canCreate = may('create', 'milestone');
  const canEdit = may('edit', 'milestone');
  const canDelete = may('delete', 'milestone');

  const [formTarget, setFormTarget] = useState<{ milestone: MilestoneWithProgress | null } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MilestoneWithProgress | null>(null);

  const all = data ?? [];
  const currentMilestoneId = all.find((milestone) => milestone.effective_pct < 100)?.id ?? null;

  // I2: weight-weighted rollup of effective_pct across all milestones.
  const totalWeight = all.reduce((sum, m) => sum + m.weight, 0);
  const deliveryRollup = totalWeight > 0
    ? Math.round(all.reduce((sum, m) => sum + m.weight * m.effective_pct, 0) / totalWeight)
    : 0;
  const deliverySegments = totalWeight > 0
    ? all.map((milestone) => ({
        milestone,
        width: (milestone.weight / totalWeight) * clampPct(milestone.effective_pct),
      }))
    : all.map((milestone) => ({ milestone, width: 0 }));

  const handleModalCreate = async (input: MilestoneInput) => {
    await create.mutateAsync({ input });
    toast(t('projectDetail.milestones.toast.created', 'Phase created'), input.name, 'success');
    setFormTarget(null);
  };

  const handleModalUpdate = async (id: string, patch: MilestonePatch) => {
    await update.mutateAsync({ id, patch });
    toast(
      t('projectDetail.milestones.toast.updated', 'Phase updated'),
      patch.name ?? t('projectDetail.milestones.fallbackName', 'Phase'),
      'success',
    );
    setFormTarget(null);
  };

  const handleModalError = (err: unknown) => {
    const { headline, detail } = classifyMutationError(err);
    toast(headline, detail, 'warning');
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    try {
      await remove.mutateAsync(target.id);
      toast(t('projectDetail.milestones.toast.deleted', 'Phase deleted'), target.name, 'success');
      setDeleteTarget(null);
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      toast(headline, detail, 'warning');
      setDeleteTarget(null);
    }
  };

  if (summary) {
    // PD-A: the compact line renders only with phases (or a load error); loading and empty say nothing.
    if (isPending || (!isError && all.length === 0)) return null;
    const current = all.find(milestone => milestone.id === currentMilestoneId);
    const overdueElsewhere = all.find(milestone => milestone.id !== current?.id && isOverdueMilestone(milestone, today));
    const hasOverdue = all.some(milestone => isOverdueMilestone(milestone, today));
    return (
      <div data-testid="milestone-summary" className="mb-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
        {isError ? (
          <>
            <span role="alert">{t('projectDetail.milestones.errorTitle', 'Phases could not be loaded.')}</span>
            <Button variant="ghost" size="sm" onClick={() => refetch()}>
              {t('projectDetail.loadError.retry', 'Retry')}
            </Button>
          </>
        ) : (
          <>
            <span className="tabular">
              <span className="sr-only md:not-sr-only">{t('projectDetail.milestones.rollupLabel', 'Project delivery')} </span>{pct(deliveryRollup)}
            </span>
            {current && (
              <span className="min-w-0 break-words font-semibold text-foreground">
                {t('projectDetail.milestones.currentPhase', 'Current: {{name}}', { name: current.name })}
              </span>
            )}
            {current && isOverdueMilestone(current, today) ? (
              <span className="font-semibold text-warning-foreground">
                {t('projectDetail.milestones.overdue', 'Late')}
              </span>
            ) : overdueElsewhere ? (
              <span className="font-semibold text-warning-foreground">
                {t('projectDetail.milestones.overduePhase', 'Late: {{name}}', { name: overdueElsewhere.name })}
              </span>
            ) : null}
          </>
        )}
        {!isPending && !isError && hasOverdue && !location.pathname.endsWith('/tasks') && (
          <Link to={`/projects/${projectId}/tasks`} state={location.state} className="font-semibold text-foreground underline underline-offset-2 hover:text-muted-foreground">
            {t('projectDetail.milestones.viewBlockingTasks', 'View blocking tasks')}
          </Link>
        )}
      </div>
    );
  }

  if (isPending) {
    return (
      <div data-testid="milestone-strip-loading">
        <ListState variant="loading" rows={2} testId="milestone-strip-skeleton" />
      </div>
    );
  }

  if (isError) {
    return (
      <ListState
        variant="error"
        title={t('projectDetail.milestones.errorTitle', 'Phases could not be loaded.')}
        sub={t(
          'projectDetail.milestones.errorSub',
          'The request failed. Check your connection and try again.',
        )}
        onRetry={() => refetch()}
      />
    );
  }

  return (
    <>
      {all.length === 0 ? (
        /* PD-B / M2: an empty planner is ONE line, never a hero with placeholder bars. Pre-win
           records say planning starts on win; delivery records say there are no phases yet. */
        <div
          data-testid={compactWhenEmpty ? 'prewin-compact-planner' : 'milestone-strip-empty'}
          className="flex flex-col items-start gap-1 py-1 md:flex-row md:items-center md:gap-2"
        >
          {/* Phone: the message sits above its link, so it keeps the line's full width. */}
          <span className="flex-1 text-sm text-muted-foreground">
            {compactWhenEmpty
              ? t('projectDetail.milestones.prewinPlaceholder', 'Delivery planning starts once this is won')
              : t('projectDetail.milestones.emptyReadOnly', 'No delivery phases yet')}
          </span>
          {canCreate && (
            <button
              type="button"
              className="shrink-0 text-sm font-medium text-primary-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 rounded-sm"
              onClick={() => setFormTarget({ milestone: null })}
            >
              {t('projectDetail.milestones.planPhases', 'Plan delivery phases')}
            </button>
          )}
        </div>
      ) : (
        <div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <h2 className="text-[14px] font-bold tracking-[-0.01em]">
              {t('projectDetail.milestones.heading', 'Delivery phases')}
            </h2>
            <div
              className="flex items-center gap-3"
              aria-label={`${t(
                'projectDetail.milestones.rollupAriaLabel',
                'Project delivery',
              )} ${deliveryRollup}%`}
            >
              <span className="text-sm text-muted-foreground">
                {t('projectDetail.milestones.rollupLabel', 'Project delivery')}
              </span>
              <span className="text-[23px] font-bold leading-none tabular text-foreground">{pct(deliveryRollup)}</span>
            </div>
            {canCreate && (
              <Button variant="ghost" size="sm" onClick={() => setFormTarget({ milestone: null })}>
                {t('projectDetail.milestones.addMilestone', 'Add phase')}
              </Button>
            )}
          </div>

          <ol aria-label={t('projectDetail.milestones.heading', 'Delivery phases')} className="space-y-4">
            <li>
              {isDesktop ? (
                <>
                  <div className="delivery-track flex h-3 overflow-hidden rounded-full bg-secondary">
                    {deliverySegments.map(({ milestone, width }) => (
                        <span
                          className={`delivery-fill block h-full ${fillClass(milestone, currentMilestoneId === milestone.id, today)}`}
                          style={{ width: percentStyle(width) }}
                          key={milestone.id}
                        />
                    ))}
                  </div>
                  {deliverySegments.length > 0 && (
                    <ul aria-label={t('projectDetail.milestones.deliveryStatusKey.label', 'Delivery phase status key')} className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-control text-muted-foreground">
                      <li className="inline-flex items-center gap-1.5">
                        <span aria-hidden className="size-2.5 rounded-sm bg-success" />
                        {t('projectDetail.milestones.deliveryStatusKey.completed', 'Completed')}
                      </li>
                      <li className="inline-flex items-center gap-1.5">
                        <span aria-hidden className="size-2.5 rounded-sm bg-warning" />
                        {t('projectDetail.milestones.deliveryStatusKey.overdue', 'Late')}
                      </li>
                      <li className="inline-flex items-center gap-1.5">
                        <span aria-hidden className="size-2.5 rounded-sm bg-primary" />
                        {t('projectDetail.milestones.deliveryStatusKey.currentOrPlanned', 'Current / planned')}
                      </li>
                    </ul>
                  )}
                </>
              ) : (
                <FramedList aria-label={t('projectDetail.milestones.heading', 'Delivery phases')} className="flex flex-col divide-border/70">
                  {all.map((milestone) => (
                    <MilestoneMobileRow
                      key={milestone.id}
                      milestone={milestone}
                      isCurrent={currentMilestoneId === milestone.id}
                      totalWeight={totalWeight}
                      canEdit={canEdit}
                      onEdit={() => setFormTarget({ milestone })}
                      canDelete={canDelete}
                      onDelete={() => setDeleteTarget(milestone)}
                    />
                  ))}
                </FramedList>
              )}
            </li>
            {isDesktop && (
              <li>
                {/* AC-RAM-004 (#688) Discover round 3 (2026-09-29): the previous fixed
                    `sm:grid-cols-2 xl:grid-cols-4` sized columns off the VIEWPORT, but this grid
                    sat in a two-column record layout (the details rail, made a disclosure by S-13,
                    so the grid is now full width) — its rendered width was ~627px at a
                    1280px viewport and ~787px at 1440px, nowhere near 1280/4=320px per card. Forcing
                    4 columns at that width squeezed the name column to ~7-47px, breaking words
                    mid-letter (`break-words`, round 2's fix, stopped the % overlap but not this).
                    `auto-fit`/`minmax` sizes columns off the GRID'S OWN width instead of a viewport
                    breakpoint, so the name column always gets >= `MIN_CARD_WIDTH` regardless of the
                    record layout it's embedded in — DESIGN.md "narrow cards: stack secondary metrics
                    rather than squeezing the title" (this file's card keeps % beside the name, so the
                    floor guarantees room for both instead of stacking). The card floor (264px, wider than the 220px the
                    older, narrower type needed: Inter's "100%" at 23px bold and its words run wider) covers
                    card padding (24px) + the ⋯ menu column (40px) + the reserved % column (52px),
                    leaving >=100px for the name — enough for the longest seeded word
                    ("Commissioning", ~95px at 12px font-semibold) to never need a mid-word break. */}
                <div
                  data-testid="milestone-card-grid"
                  className="grid grid-cols-[repeat(auto-fit,minmax(264px,1fr))] gap-3"
                >
                  {all.map((milestone) => (
                    <MilestonePhaseCard
                      key={milestone.id}
                      milestone={milestone}
                      isCurrent={currentMilestoneId === milestone.id}
                      totalWeight={totalWeight}
                      canEdit={canEdit}
                      canDelete={canDelete}
                      projectId={projectId}
                      onEditDetails={() => setFormTarget({ milestone })}
                      onDelete={() => setDeleteTarget(milestone)}
                      onUpdateInputPct={async (id, input_pct) => {
                        try {
                          await update.mutateAsync({ id, patch: { input_pct } });
                          toast(
                            t('projectDetail.milestones.toast.progressUpdated', 'Progress updated'),
                            milestone.name,
                            'success',
                          );
                        } catch (err) {
                          const { headline, detail } = classifyMutationError(err);
                          toast(headline, detail, 'warning');
                          throw err;
                        }
                      }}
                    />
                  ))}
                </div>
              </li>
            )}
          </ol>
        </div>
      )}

      {formTarget !== null && (
        <MilestoneFormModal
          milestone={formTarget.milestone}
          onClose={() => setFormTarget(null)}
          onCreate={handleModalCreate}
          onUpdate={handleModalUpdate}
          onError={handleModalError}
        />
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        tone="destructive"
        title={
          deleteTarget
            ? t('projectDetail.milestones.deleteConfirm.title', 'Delete "{{name}}"?', {
                name: deleteTarget.name,
              })
            : t('projectDetail.milestones.deleteConfirm.titleFallback', 'Delete phase?')
        }
        description={t(
          'projectDetail.milestones.deleteConfirm.body',
          'Tasks under this phase become ungrouped; they are not deleted.',
        )}
        confirmLabel={t('projectDetail.milestones.deleteConfirm.confirm', 'Delete phase')}
        loading={remove.isPending}
        onConfirm={handleDeleteConfirm}
        onCancel={() => setDeleteTarget(null)}
      />
    </>
  );
};

interface MilestoneMobileRowProps {
  milestone: MilestoneWithProgress;
  isCurrent: boolean;
  totalWeight: number;
  canEdit: boolean;
  onEdit: () => void;
  canDelete: boolean;
  onDelete: () => void;
}

const MilestoneMobileRow: React.FC<MilestoneMobileRowProps> = ({
  milestone,
  isCurrent,
  totalWeight,
  canEdit,
  onEdit,
  canDelete,
  onDelete,
}) => {
  const { t } = useTranslation('project');
  const today = useOrgToday();
  const weightShare = totalWeight > 0 ? Math.round((milestone.weight / totalWeight) * 100) : null;
  const overdue = isOverdueMilestone(milestone, today);
  // The date is formatted by format.ts FIRST; i18next only ever sees the finished string.
  const targetLabel = milestone.target_date
    ? overdue && getYear(parseISO(milestone.target_date)) !== Number(today.slice(0, 4))
      ? t('uxs13.overdueTargetDateWithYear', 'Target {{date}}, {{year}}', {
          date: formatDayMonth(parseISO(milestone.target_date)),
          year: getYear(parseISO(milestone.target_date)),
        })
      : `${t('projectDetail.milestones.targetDate', 'Target')} ${formatDayMonth(parseISO(milestone.target_date))}`
    : null;

  return (
    <FramedProgressRow data-phase-id={milestone.id} current={isCurrent} progress={<div className="h-2 overflow-hidden rounded-full bg-secondary" aria-hidden="true">
        <span
          data-testid="milestone-mobile-fill"
          className={`block h-full ${fillClass(milestone, isCurrent, today)}`}
          style={{ width: percentStyle(clampPct(milestone.effective_pct)) }}
        />
      </div>} actions={<>
        {canDelete && <Button variant="ghost" size="sm" aria-label={`${t('projectDetail.milestones.deleteMilestone', 'Delete phase')} ${milestone.name}`} onClick={onDelete}>
          {t('projectDetail.milestones.deleteMilestone', 'Delete phase')}
        </Button>}
        <span className="text-[14px] font-bold tabular text-foreground">{pct(milestone.effective_pct)}</span>
        {canEdit && (
          <button
            type="button"
            aria-label={t('projectDetail.milestones.editProgressForName', 'Edit progress for {{name}}', {
              name: milestone.name,
            })}
            className="touch-target inline-flex min-h-8 items-center rounded-sm text-sm font-semibold text-primary-text hover:underline"
            onClick={onEdit}
          >
            {t('projectDetail.milestones.edit', 'Edit')}
          </button>
        )}
    </>}>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className={`text-sm font-semibold ${overdue ? 'text-warning-foreground' : 'text-foreground'}`}>
            {milestone.name}
          </span>
          {isCurrent && (
            // AC-RAM-004 (#688): raw text-primary as small TEXT is ~3.5:1 on the dark canvas
            // (sub-AA, DESIGN.md accessibility posture) — same class of gap as the stepper's
            // "Current" badge (MilestonePhaseHeader). text-primary-text is the AA on-canvas variant.
            <span className="text-sm font-semibold text-primary-text">
              {t('projectDetail.milestones.current', 'Current')}
            </span>
          )}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-muted-foreground">
          <span>{pct(milestone.effective_pct)}</span>
          {weightShare != null && (
            <span>
              {t('projectDetail.milestones.weightShare', '{{pct}}% of project', {
                pct: String(weightShare),
              })}
            </span>
          )}
          {targetLabel && (
            <span className={overdue ? 'font-semibold text-warning-foreground' : undefined}>
              {targetLabel}
            </span>
          )}
        </div>
      </div>
    </FramedProgressRow>
  );
};

interface MilestonePhaseCardProps {
  milestone: MilestoneWithProgress;
  isCurrent: boolean;
  totalWeight: number;
  canEdit: boolean;
  canDelete: boolean;
  /** AC-IFW-RECORD-03: thread the project id so overdue cards can link to the Tasks tab. */
  projectId: string;
  onEditDetails: () => void;
  onDelete: () => void;
  onUpdateInputPct: (id: string, input_pct: number | null) => Promise<void>;
}

const MilestonePhaseCard: React.FC<MilestonePhaseCardProps> = ({
  milestone,
  isCurrent,
  totalWeight,
  canEdit,
  canDelete,
  projectId,
  onEditDetails,
  onDelete,
  onUpdateInputPct,
}) => {
  const { t } = useTranslation('project');
  const today = useOrgToday();
  const [editing, setEditing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [inputVal, setInputVal] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);

  // M3: hoist to avoid computing isOverdueMilestone(milestone) twice per render.
  const isOverdue = isOverdueMilestone(milestone, today);
  // C1: guard refs to prevent double-save (blur+click) and to suppress blur-save on Cancel.
  const cancellingRef = React.useRef(false);
  const savedRef = React.useRef(false);
  const editorRef = useRef<HTMLDivElement>(null);
  const errorId = useId();

  const startEdit = () => {
    setMenuOpen(false);
    setInputVal(milestone.input_pct != null ? String(milestone.input_pct) : '');
    setInputError(null);
    cancellingRef.current = false;
    savedRef.current = false;
    setEditing(true);
  };
  const cancelEdit = () => {
    cancellingRef.current = false;
    setInputError(null);
    setEditing(false);
  };
  const saveEdit = async ({ fromBlur = false } = {}) => {
    // C1: if Cancel's mouseDown fired first, suppress save.
    if (cancellingRef.current) return;
    // C1: prevent double-fire from blur + Save click.
    if (savedRef.current) return;
    savedRef.current = true;
    const raw = inputVal.trim();
    const parsed = raw === '' ? null : Number(raw);
    if (parsed !== null && (isNaN(parsed) || parsed < 0 || parsed > 100)) {
      setInputError(
        t('projectDetail.milestones.progressRangeError', 'Progress must be between 0 and 100'),
      );
      savedRef.current = false;
      if (!fromBlur && editorRef.current) focusFirstInvalid(editorRef.current); // a blur never pulls focus back
      return;
    }
    setInputError(null);
    try {
      await onUpdateInputPct(milestone.id, parsed);
      setEditing(false);
    } catch (err) {
      savedRef.current = false;
      const { headline, detail } = classifyMutationError(err, undefined, { suppressCapture: true });
      setInputError(detail ? `${headline}: ${detail}` : headline);
    }
  };

  return (
    <LifecycleStepCard data-phase-id={milestone.id} current={isCurrent}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <MilestonePhaseHeader
            variant="stepper"
            name={milestone.name}
            targetDate={milestone.target_date}
            effectivePct={milestone.effective_pct}
            weight={milestone.weight}
            totalWeight={totalWeight}
            isCurrent={isCurrent}
            isOverdue={isOverdue}
            canEditProgress={canEdit && !editing}
            onEditProgress={canEdit ? startEdit : undefined}
          />
          {/* AC-IFW-RECORD-03 (Lens-D): overdue-phase recovery lever — links to the project's
              Tasks tab so the PM can act on blocking work. One-Blue text link (not a solid button).
              Only shown for overdue phases (started + past target + <100%). */}
          {isOverdue && (
            <Link
              to={`/projects/${projectId}/tasks`}
              className="mt-1 inline-block text-sm font-medium text-primary-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 rounded-sm"
            >
              {t('projectDetail.milestones.viewBlockingTasks', 'View blocking tasks')}
            </Link>
          )}
        </div>

        {(canEdit || canDelete) && (
          <Menu.Root open={menuOpen} onOpenChange={setMenuOpen}>
            <Menu.Trigger
              aria-label={`${t('projectDetail.milestones.moreActionsFor', 'More actions for')} ${milestone.name}`}
              className="touch-target inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <span aria-hidden="true" className="text-[18px] leading-none">⋯</span>
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Positioner align="end" sideOffset={4} className="z-10">
                <Menu.Popup className={menuPopupClass} style={menuPopupOrigin}>
                  {canEdit && (
                    <Menu.Item className={menuItemClass} onClick={onEditDetails}>
                      {t('projectDetail.milestones.editMilestone', 'Edit phase')}
                    </Menu.Item>
                  )}
                  {canDelete && (
                    <Menu.Item
                      className={`${menuItemClass} ${menuItemDanger}`}
                      aria-label={`${t('projectDetail.milestones.deleteMilestone', 'Delete phase')} ${milestone.name}`}
                      onClick={onDelete}
                    >
                      {t('projectDetail.milestones.deleteMilestone', 'Delete phase')}
                    </Menu.Item>
                  )}
                </Menu.Popup>
              </Menu.Positioner>
            </Menu.Portal>
          </Menu.Root>
        )}
      </div>

      {editing && (
        <div ref={editorRef} className="mt-2 flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Input
              type="number"
              min={0}
              max={100}
              aria-label={t('projectDetail.milestones.editInputPct', 'Edit progress override')}
              className="h-8 w-[72px] tabular [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              aria-invalid={inputError ? true : undefined}
              aria-describedby={inputError ? errorId : undefined}
              value={inputVal}
              onChange={(e) => {
                setInputVal(e.target.value);
                setInputError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void saveEdit();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  cancelEdit();
                }
              }}
              onBlur={(e) => {
                // C1: if Cancel was clicked, suppress blur-save.
                if (cancellingRef.current) return;
                // #2084: a Tab to Save or Cancel is not a save; the button decides.
                if (editorRef.current?.contains(e.relatedTarget)) return;
                void saveEdit({ fromBlur: true });
              }}
              autoFocus
            />
            <Button variant="primary" size="sm" onClick={() => void saveEdit()}>
              {t('projectDetail.milestones.save', 'Save')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onMouseDown={(e) => {
                // C1: preventDefault stops the input from losing focus,
                // so onBlur does NOT fire before the Cancel click.
                e.preventDefault();
                cancellingRef.current = true;
              }}
              onClick={cancelEdit}
            >
              {t('projectDetail.milestones.cancel', 'Cancel')}
            </Button>
          </div>
          <FieldError id={errorId}>{inputError}</FieldError>
        </div>
      )}
    </LifecycleStepCard>
  );
};

export default MilestoneStrip;
