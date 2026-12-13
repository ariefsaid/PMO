import React from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/src/components/shadcn/button';
import { Card } from '@/src/components/shadcn/card';
import { SettingsReadOnlyNotice } from '@/src/components/blocks/SettingsSection';
import { useSearchParams } from 'react-router';

export interface SettingsPageProps {
  title: React.ReactNode;
  /** Names the section list for a screen reader ("On this page"). */
  navLabel: string;
  /** A way back, above the title (the screen passes its back bar). */
  back?: React.ReactNode;
  /** The one save place. It sits under the last section. */
  action?: React.ReactNode;
  readOnlyNotice?: React.ReactNode;
  /** `SettingsSection`s. The section list is built from the ones that render. */
  children: React.ReactNode;
  showNavigation?: boolean;
  navigationPosition?: 'side' | 'top';
}

interface Entry { el: HTMLElement; title: string; key: string }
/** A section's `?section=` value: its `id` prop, else its place on the page. Never the translated title, so a link works in every language. */
const entryKey = (el: HTMLElement, index: number) => el.getAttribute('data-settings-section') || `section-${index + 1}`;

/**
 * The settings page: a title, a list of the sections on the page, the sections as labelled rows in one frame card,
 * and one save place under them. On a phone the section list is a row of buttons above the sections.
 * The list follows what renders, so a section hidden by permission is not listed.
 */
export const SettingsPage: React.FC<SettingsPageProps> = ({ title, navLabel, back, action, readOnlyNotice, children, showNavigation = true, navigationPosition = 'side' }) => {
  const body = React.useRef<HTMLDivElement>(null);
  const [entries, setEntries] = React.useState<Entry[]>([]);
  const [params, setParams] = useSearchParams();
  const idBase = React.useId();
  const requested = params.get('section');
  const activeKeyRef = React.useRef<string | undefined>(undefined);
  const setParamsRef = React.useRef(setParams);
  setParamsRef.current = setParams;
  const alertingRef = React.useRef(new Set<HTMLElement>());
  const focusAlertRef = React.useRef<HTMLElement | null>(null);
  const active = entries.find((entry) => entry.key === requested) ?? entries[0];
  const tabbed = showNavigation && entries.length > 1;
  activeKeyRef.current = active?.key;

  React.useEffect(() => {
    const root = body.current;
    if (!root) return;
    const read = () => {
      const next = [...root.querySelectorAll<HTMLElement>('[data-settings-section]')]
        .map((el, index) => ({ el, title: el.querySelector('h2')?.textContent ?? '', key: entryKey(el, index) }));
      setEntries((prev) => (prev.length === next.length && prev.every((p, i) => p.el === next[i].el && p.title === next[i].title && p.key === next[i].key) ? prev : next));
      // A save error that lands in a hidden section would have no visible place: open that section and show the error.
      const alerting = new Set(next.filter((e) => e.el.querySelector('[role="alert"]')).map((e) => e.el));
      const fresh = next.find((e) => alerting.has(e.el) && !alertingRef.current.has(e.el));
      alertingRef.current = alerting;
      if (fresh && next.length > 1 && fresh.key !== activeKeyRef.current) {
        focusAlertRef.current = fresh.el;
        setParamsRef.current((prev) => { const copy = new URLSearchParams(prev); copy.set('section', fresh.key); return copy; });
      }
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, []);

  React.useLayoutEffect(() => {
    for (const [index, entry] of entries.entries()) {
      const hidden = tabbed && entry !== active;
      entry.el.hidden = hidden;
      entry.el.style.display = hidden ? 'none' : '';
      if (tabbed) {
        entry.el.setAttribute('role', 'tabpanel');
        entry.el.id = `${idBase}-panel-${index}`;
        entry.el.setAttribute('aria-labelledby', `${idBase}-tab-${index}`);
      } else {
        entry.el.removeAttribute('role');
        entry.el.removeAttribute('id');
        const heading = entry.el.querySelector('h2');
        if (heading?.id) entry.el.setAttribute('aria-labelledby', heading.id);
      }
    }
    const pending = focusAlertRef.current;
    if (pending && active?.el === pending) {
      focusAlertRef.current = null;
      const alert = pending.querySelector<HTMLElement>('[role="alert"]');
      alert?.scrollIntoView?.({ block: 'center' });
      alert?.focus({ preventScroll: true });
    }
    return () => { for (const entry of entries) { entry.el.hidden = false; entry.el.style.display = ''; } };
  }, [entries, active, tabbed, idBase]);

  const footer = (tabbed ? active : entries[entries.length - 1])?.el.querySelector<HTMLElement>('[data-slot="settings-footer"]');
  const notice = entries[0]?.el.querySelector<HTMLElement>('[data-slot="settings-page-notice"]');
  const select = (entry: Entry) => {
    const next = new URLSearchParams(params);
    next.set('section', entry.key);
    setParams(next);
  };

  return (
    <Card className="min-w-0 gap-0 px-3 pb-4 pt-2.5">
      {back}
      <h1 className="mb-4 text-page font-semibold text-foreground">{title}</h1>
      <div className={tabbed && navigationPosition === 'side' ? 'grid items-start gap-4 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-6' : 'min-w-0'}>
        {tabbed && <div className="relative min-w-0">
          <nav aria-label={navLabel}><div role="tablist" aria-label={navLabel} className={navigationPosition === 'side' ? 'flex gap-1 overflow-x-auto pr-8 lg:flex-col lg:overflow-visible lg:pr-0' : 'mb-4 flex gap-1 overflow-x-auto border-b border-border'}>
            {entries.map((e, index) => {
              const isActive = e === active;
              return (
                <Button
                  key={e.key}
                  type="button"
                  variant="ghost"
                  size="sm"
                  role="tab"
                  id={`${idBase}-tab-${index}`}
                  aria-controls={`${idBase}-panel-${index}`}
                  aria-selected={isActive}
                  tabIndex={isActive ? 0 : -1}
                  className={navigationPosition === 'top'
                    // Across the top the strip is underline tabs, the same as every other page's tabs.
                    ? isActive
                      ? 'touch-target -mb-px shrink-0 justify-start rounded-none border-x-0 border-t-0 border-b-2 border-primary bg-transparent font-semibold text-foreground hover:bg-transparent'
                      : 'touch-target -mb-px shrink-0 justify-start rounded-none border-x-0 border-t-0 border-b-2 border-transparent text-muted-foreground hover:bg-transparent hover:text-foreground'
                    : isActive
                      ? 'touch-target shrink-0 justify-start bg-secondary font-semibold text-nav-active-text hover:bg-secondary'
                      : 'touch-target shrink-0 justify-start text-muted-foreground hover:bg-transparent hover:text-foreground'}
                  onClick={() => select(e)}
                  onKeyDown={(event) => {
                    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
                    if (!step && event.key !== 'Home' && event.key !== 'End') return;
                    event.preventDefault();
                    const next = event.key === 'Home' ? 0 : event.key === 'End' ? entries.length - 1 : (index + step + entries.length) % entries.length;
                    select(entries[next]);
                    document.getElementById(`${idBase}-tab-${next}`)?.focus();
                  }}
                >
                  {e.title}
                </Button>
              );
            })}
          </div></nav>
          <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-background to-transparent lg:hidden" />
        </div>}
        <div ref={body} className="flex max-w-4xl min-w-0 flex-col gap-4 sm:gap-6">
          {children}
          {notice && readOnlyNotice && createPortal(<SettingsReadOnlyNotice className="border-b border-border px-4 py-3">{readOnlyNotice}</SettingsReadOnlyNotice>, notice)}
          {action != null && (footer ? createPortal(action, footer) : <div className="flex justify-end">{action}</div>)}
        </div>
      </div>
    </Card>
  );
};
