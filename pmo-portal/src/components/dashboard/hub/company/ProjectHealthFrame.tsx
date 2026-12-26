import React from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CardAction, CardDescription, CardHeader, CardTitle } from '@/src/components/shadcn/card';
import { CardLink } from './CardLink';

/**
 * The wide Project health card's frame: title band, count line, "All projects" link, then the body. It is small and
 * static, so the page can draw it (with the card's own loading state) while the table's code loads.
 */
export const ProjectHealthFrame: React.FC<{
  /** The count line ("3 of 8 active projects, worst first"); none while loading or failed. */
  count?: string | null;
  /** A secondary figure beside the title (the director's Known margin). */
  headerFigure?: React.ReactNode;
  /** Wraps a state (loading, failed) in the body's inset; a table fills the body edge to edge. */
  padded?: boolean;
  testId?: string;
  className?: string;
  children: React.ReactNode;
}> = ({ count, headerFigure, padded = false, testId = 'project-health', className, children }) => {
  const { t } = useTranslation('dashboard');
  return (
    <Card data-testid={testId} className={className ? `gap-0 pb-0 ${className}` : 'gap-0 pb-0'}>
      <CardHeader className="border-b border-border">
        <CardTitle><h2>{t('home.projectHealth', 'Project health')}</h2></CardTitle>
        {(count || headerFigure) && (
          <CardDescription className="tabular">
            {count}
            {headerFigure && <span className="block">{headerFigure}</span>}
          </CardDescription>
        )}
        <CardAction><CardLink to="/projects">{t('home.allProjectsBare', 'All projects')}</CardLink></CardAction>
      </CardHeader>
      {padded ? <div className="px-4 py-2">{children}</div> : children}
    </Card>
  );
};
