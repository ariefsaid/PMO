/**
 * SourceChips: where an answer came from, one small chip per record type or guide page
 * (#3448, FR-ACG-085). Built on the library Badge. A chip links when sourceLink allows it.
 * Chips fade in 40ms apart when the answer completes; reduced motion shows them at once.
 */
import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Badge } from '@/src/components/shadcn/badge';
import type { AnswerSource } from '@/src/lib/agent/runtime/port';
import { sourceLink } from './sourceLinks';
import { shortTitle, SOURCE_NAV_PATH } from './sourceLabel';
import { MODULES } from '@/src/components/shell/routeMatch';
import { useListPathAccess } from './useListPathAccess';

const iconProps = { 'aria-hidden': true, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', className: 'size-3 text-muted-foreground' } as const;
const RecordIcon = () => (
  <svg {...iconProps}><ellipse cx="12" cy="6" rx="8" ry="3" /><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" /></svg>
);
const GuideIcon = () => (
  <svg {...iconProps}><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z" /><path d="M4 19.5V21h16" /></svg>
);

const chipClass = 'h-6 max-w-full gap-1 rounded-badge px-2 text-xs max-sm:h-8 max-sm:px-2.5 focus-visible:ring-2 focus-visible:ring-ring motion-safe:animate-[fade-in_150ms_ease-out_both]';

/** Short name: the menu's own label where the type is a menu page, else the panel's short name, else the cut title. */
function chipLabel(source: AnswerSource, t: TFunction, tMenu: TFunction, i18n: { language: string; getResource: (l: string, n: string, k: string) => unknown }): string {
  if (source.kind !== 'record') return source.title;
  const navPath = Object.hasOwn(SOURCE_NAV_PATH, source.key) ? SOURCE_NAV_PATH[source.key] : undefined;
  const menu = navPath ? MODULES.find((m) => m.path === navPath) : undefined;
  if (menu) return menu.labelKey ? String(tMenu(menu.labelKey, menu.label)) : menu.label;
  for (const lng of [i18n.language, 'en']) {
    const names = i18n.getResource(lng, 'assistantPanel', 'sources.types') as Record<string, unknown> | undefined;
    if (names && Object.hasOwn(names, source.key) && typeof names[source.key] === 'string') {
      return String(t(`sources.types.${source.key}`, { lng }));
    }
  }
  return shortTitle(source.title);
}

export const SourceChips: React.FC<{ sources: AnswerSource[]; allowedPaths: ReadonlySet<string> }> = ({ sources, allowedPaths }) => {
  const { t, i18n } = useTranslation('assistantPanel');
  const { t: tMenu } = useTranslation();
  if (sources.length === 0) return null;
  return (
    <div role="group" aria-label={t('sources.label', 'Sources')} className="mt-0.5 flex flex-wrap gap-1">
      {sources.map((source, index) => {
        const link = sourceLink(source, allowedPaths);
        const body = (
          <>
            {source.kind === 'guide' ? <GuideIcon /> : <RecordIcon />}
            <span className="truncate">{chipLabel(source, t, tMenu, i18n)}</span>
            {link?.external && <span className="sr-only">{t('sources.newTab', '(opens in a new tab)')}</span>}
          </>
        );
        const style = { animationDelay: `${index * 40}ms` };
        const key = `${source.kind}:${source.key}`;
        if (!link) return <Badge key={key} variant="outline" className={chipClass} style={style}>{body}</Badge>;
        return link.external ? (
          <Badge key={key} variant="outline" className={chipClass} style={style}
            render={<a href={link.href} target="_blank" rel="noopener noreferrer" />}>{body}</Badge>
        ) : (
          <Badge key={key} variant="outline" className={chipClass} style={style}
            render={<Link to={link.href} />}>{body}</Badge>
        );
      })}
    </div>
  );
};

const ReaderChips: React.FC<{ sources: AnswerSource[] }> = ({ sources }) => (
  <SourceChips sources={sources} allowedPaths={useListPathAccess()} />
);

/** The chips with the reader's own access. An answer without sources renders nothing and reads nothing. */
export const AnswerSources: React.FC<{ sources?: AnswerSource[] }> = ({ sources }) =>
  sources?.length ? <ReaderChips sources={sources} /> : null;
