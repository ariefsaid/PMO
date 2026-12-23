import React from 'react';
import { ChevronRightIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/shadcn/button';
import { cn } from '@/src/lib/ui/cn';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

/** QA PMO-013: a project row in the list opens to show its tasks. The panel and its task read load on the first open. */
const ProjectTreePanel = React.lazy(() => import('./ProjectTreePanel'));

interface ProjectTreeState { openIds: ReadonlySet<string>; toggle: (id: string) => void }

export const ProjectTreeContext = React.createContext<ProjectTreeState>({ openIds: new Set(), toggle: () => {} });

export function useProjectTree(): ProjectTreeState {
  const [openIds, setOpenIds] = React.useState<ReadonlySet<string>>(() => new Set());
  const toggle = React.useCallback((id: string) => setOpenIds((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  }), []);
  return React.useMemo(() => ({ openIds, toggle }), [openIds, toggle]);
}

const toggleId = (projectId: string) => `project-tree-toggle-${projectId}`;
const panelId = (projectId: string) => `project-tree-${projectId}`;

export const ProjectTreeToggle: React.FC<{ project: ProjectWithRefs }> = ({ project }) => {
  const { t } = useTranslation('projects');
  const { openIds, toggle } = React.useContext(ProjectTreeContext);
  const open = openIds.has(project.id);
  return (
    <Button
      id={toggleId(project.id)}
      type="button"
      variant="ghost"
      size="icon-sm"
      className="touch-target shrink-0 text-muted-foreground"
      aria-expanded={open}
      aria-controls={open ? panelId(project.id) : undefined}
      aria-label={open ? t('tree.hide', 'Hide tasks of {{name}}', { name: project.name }) : t('tree.show', 'Show tasks of {{name}}', { name: project.name })}
      onClick={(event) => { event.stopPropagation(); toggle(project.id); }}
    >
      <ChevronRightIcon aria-hidden className={cn('transition-transform duration-150 motion-reduce:transition-none', open && 'rotate-90')} />
    </Button>
  );
};

export const ProjectTreeDetail: React.FC<{ project: ProjectWithRefs; card: boolean }> = ({ project, card }) => {
  const { t } = useTranslation('projects');
  const { openIds, toggle } = React.useContext(ProjectTreeContext);
  if (!openIds.has(project.id)) return null;
  return (
    // The card around this panel opens the project on a plain click; the panel keeps its own clicks.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/click-events-have-key-events -- it only stops clicks and reads Escape
    <section
      id={panelId(project.id)}
      aria-label={t('tree.region', 'Tasks of {{name}}', { name: project.name })}
      className={cn('whitespace-normal bg-secondary/30 text-control', card ? '-mx-[var(--table-cell-inset)] border-y border-border/70 px-[var(--table-cell-inset)] py-3' : 'px-4 py-3 ps-12')}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        toggle(project.id);
        document.getElementById(toggleId(project.id))?.focus();
      }}
    >
      <React.Suspense fallback={null}><ProjectTreePanel projectId={project.id} card={card} /></React.Suspense>
    </section>
  );
};
