import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Badge, StatusPill, type StatusVariant } from '@/src/components/blocks/StatusPill';
import { Popover, PopoverContent, PopoverTrigger } from '@/src/components/shadcn/popover';
import { useProjectAttention } from '@/src/hooks/useProjectPosition';
import { afterPaintIdle } from '@/src/lib/afterPaintIdle';
import { projectHealth, type ProjectHealth } from '@/src/lib/projectHealth';
import { withTabSwitchNavState } from '@/src/lib/tabSwitchNav';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

/** `opening`: the page is still starting its reads, so a fact it does not hold yet is on its way. */
export type HealthReads = 'opening' | 'settled';

const TONE: Record<Exclude<ProjectHealth['verdict'], 'loading'>, StatusVariant> = {
  over: 'overdue', behind: 'overdue', invoice: 'overdue', onTrack: 'won', unknown: 'neutral',
};

/** "Is it OK?" beside the lifecycle pill (#2133): the worst proven fact, from data the page already holds. */
export const ProjectHealthPill: React.FC<{ project: ProjectWithRefs; reads: HealthReads }> = ({ project, reads }) => {
  const { t } = useTranslation('project');
  const location = useLocation();
  const { items, health } = useProjectAttention(project, 'money', { passive: true });
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  // The page's own reads start in the same commit as this pill: wait for them before a missing one counts as unknown.
  const [settledFor, setSettledFor] = useState<string | null>(null);
  useEffect(() => {
    if (reads === 'opening') { setSettledFor(null); return; }
    return afterPaintIdle(() => setSettledFor(project.id));
  }, [reads, project.id]);
  const opening = settledFor !== project.id && Boolean(health && Object.values(health).some((source) => source.read === 'unread'));
  const { verdict, more, facts, missing } = health && !opening
    ? projectHealth(items, health)
    : { verdict: 'loading' as const, more: 0, facts: [], missing: [] };

  // Not named "loading": the page's first content waits for every such name, and this pill waits for the first content (#3733).
  if (verdict === 'loading') return <span data-testid="project-health"><span data-testid="project-health-pending" aria-hidden="true" className="inline-block h-5 w-32 align-middle" /></span>;

  const label = {
    over: t('projectDetail.health.over', 'Over budget'),
    behind: t('projectDetail.health.behind', 'Behind schedule'),
    invoice: t('projectDetail.health.invoice', 'Invoice overdue'),
    onTrack: t('projectDetail.health.onTrack', 'On track'),
    unknown: t('projectDetail.health.unknown', 'Cannot judge yet'),
  }[verdict];
  const pill = <StatusPill variant={TONE[verdict]}>{label}</StatusPill>;
  if (verdict === 'onTrack') return <span data-testid="project-health" className="inline-flex min-w-0">{pill}</span>;

  const missingNames = {
    today: t('projectDetail.attention.check.today', 'organization day'),
    phases: t('projectDetail.attention.check.phases', 'phases'),
    budget: t('projectDetail.attention.check.budget', 'budget'),
    spending: t('projectDetail.attention.check.spending', 'spending'),
    receivables: t('projectDetail.attention.check.receivables', 'receivables'),
  };
  return (
    <span data-testid="project-health" className="inline-flex min-w-0">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger openOnHover
          // Keyboard focus opens the list too. Focus that comes back from the list itself must not open it again.
          onFocus={(event) => { if (event.currentTarget.matches(':focus-visible') && !panelRef.current?.contains(event.relatedTarget)) setOpen(true); }}
          className="hit-target touch-target inline-flex min-w-0 items-center gap-1 rounded-badge focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          {pill}{more > 0 && <>{' '}<Badge>{t('projectDetail.health.more', '+{{count}}', { count: more })}</Badge></>}
        </PopoverTrigger>
        <PopoverContent ref={panelRef} initialFocus={false} align="start" aria-label={label} data-testid="project-health-panel">
          {facts.length > 0 && <ul className="grid gap-1.5">
            {facts.map((fact) => <li key={fact.key}>
              <span className="font-medium">{fact.what}</span>{fact.size && <>{' '}<span className="block tabular-nums text-muted-foreground">{fact.size}</span></>}
            </li>)}
          </ul>}
          {missing.length > 0 && <p className="text-muted-foreground">{t('projectDetail.health.missing', 'Not known yet: {{what}}', { what: missing.map((key) => missingNames[key]).join(', ') })}</p>}
          <Link to={`/projects/${project.id}#pd-attention`} replace state={withTabSwitchNavState(location.state)} onClick={() => setOpen(false)}
            className="touch-target inline-flex items-center font-medium text-primary-text hover:underline">{t('projectDetail.attention.title', 'Needs attention')}</Link>
        </PopoverContent>
      </Popover>
    </span>
  );
};
