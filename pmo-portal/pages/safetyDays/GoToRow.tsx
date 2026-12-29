import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { scrollBehavior } from '@/src/lib/motion';
import { PART_HEADING } from './partHelpers';

const goTo = (headingId: string) => {
  const heading = document.getElementById(headingId);
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
  // Only the page scrolls: scrollIntoView also moves the app frame around it, which hides the phone's bottom bar.
  const page = heading.closest('main');
  page?.scrollBy?.({ top: heading.getBoundingClientRect().top - page.getBoundingClientRect().top - 24, behavior: scrollBehavior() });
};

/** One press to each part of the safety day (#3858); the permit is the fourth part and sat below the whole checklist. */
export const GoToRow: React.FC<{ hasPermit: boolean }> = ({ hasPermit }) => {
  const { t } = useTranslation('safety');
  const label = t('goTo.label', 'Go to');
  return (
    <nav aria-label={label} className="flex flex-wrap items-center gap-2">
      <span aria-hidden="true" className="text-muted-foreground">{label}</span>
      <Button variant="outline" size="sm" onClick={() => goTo(PART_HEADING.fitness)}>{t('fitness.title', 'Fitness check')}</Button>
      <Button variant="outline" size="sm" onClick={() => goTo(PART_HEADING.toolbox)}>{t('toolbox.title', 'Toolbox talk')}</Button>
      <Button variant="outline" size="sm" onClick={() => goTo(PART_HEADING.checklist)}>{t('goTo.checklist', 'Checklist')}</Button>
      <Button variant="outline" size="sm" onClick={() => goTo(PART_HEADING.permits)}>
        {t('permits.title', 'Permit to work')}{!hasPermit && <>{' '}<span className="font-normal text-muted-foreground">{t('goTo.noPermit', 'none yet')}</span></>}
      </Button>
      <Button variant="outline" size="sm" onClick={() => goTo(PART_HEADING.officer)}>{t('goTo.officer', 'Officer’s report')}</Button>
    </nav>
  );
};
