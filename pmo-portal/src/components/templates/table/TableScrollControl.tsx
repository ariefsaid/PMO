import React from 'react';
import { useTranslation } from 'react-i18next';

/** A visible, keyboard-operable scroll track when a desktop grid is wider than its frame. */
export function TableScrollControl({ scroller }: { scroller: React.RefObject<HTMLDivElement | null> }) {
  const { t } = useTranslation('ui');
  const [range, setRange] = React.useState({ max: 0, value: 0 });
  React.useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const measure = () => {
      const max = Math.max(0, element.scrollWidth - element.clientWidth);
      setRange((current) => current.max === max && current.value === element.scrollLeft
        ? current : { max, value: element.scrollLeft });
    };
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(element);
    const table = element.querySelector('table');
    if (table) observer?.observe(table);
    element.addEventListener('scroll', measure, { passive: true });
    measure();
    return () => { observer?.disconnect(); element.removeEventListener('scroll', measure); };
  }, [scroller]);
  if (range.max <= 1) return null;
  return <div className="sticky left-0 z-10 flex w-full items-center gap-3 border-b bg-card px-3 py-1 text-control text-muted-foreground">
    <span>{t('table.scrollHorizontally', 'Scroll table')}</span>
    <input aria-label={t('table.scrollHorizontally', 'Scroll table')} className="h-3 min-w-0 flex-1 accent-muted-foreground" type="range" min={0} max={range.max} value={range.value} onChange={(event) => { if (scroller.current) scroller.current.scrollLeft = Number(event.target.value); }} />
  </div>;
}
