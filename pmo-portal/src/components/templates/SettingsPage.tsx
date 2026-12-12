import React from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/src/components/shadcn/button';
import { Card } from '@/src/components/shadcn/card';
import { SettingsReadOnlyNotice } from '@/src/components/blocks/SettingsSection';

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

interface Entry { el: HTMLElement; title: string }

/**
 * The settings page: a title, a list of the sections on the page, the sections as labelled rows in one frame card,
 * and one save place under them. On a phone the section list is a row of buttons above the sections.
 * The list follows what renders, so a section hidden by permission is not listed.
 */
export const SettingsPage: React.FC<SettingsPageProps> = ({ title, navLabel, back, action, readOnlyNotice, children, showNavigation = true, navigationPosition = 'side' }) => {
  const body = React.useRef<HTMLDivElement>(null);
  const [entries, setEntries] = React.useState<Entry[]>([]);
  const [active, setActive] = React.useState<string>('');

  React.useEffect(() => {
    const root = body.current;
    if (!root) return;
    const read = () => {
      const next = [...root.querySelectorAll<HTMLElement>('[data-settings-section]')]
        .map((el) => ({ el, title: el.querySelector('h2')?.textContent ?? '' }));
      setEntries((prev) => (prev.length === next.length && prev.every((p, i) => p.el === next[i].el && p.title === next[i].title) ? prev : next));
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, []);

  React.useEffect(() => {
    if (entries.length > 0 && !entries.some((e) => e.title === active)) {
      setActive(entries[0].title);
    }
  }, [entries, active]);

  const footer = entries[entries.length - 1]?.el.querySelector<HTMLElement>('[data-slot="settings-footer"]');
  const notice = entries[0]?.el.querySelector<HTMLElement>('[data-slot="settings-page-notice"]');

  return (
    <Card className="min-w-0 gap-0 px-3 pb-4 pt-2.5">
      {back}
      <h1 className="mb-4 text-page font-semibold text-foreground">{title}</h1>
      <div className={showNavigation && navigationPosition === 'side' ? 'grid items-start gap-4 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-6' : 'min-w-0'}>
        {showNavigation && <div className="relative min-w-0">
          <nav aria-label={navLabel} className={navigationPosition === 'side' ? 'flex gap-1 overflow-x-auto pr-8 lg:flex-col lg:overflow-visible lg:pr-0' : 'mb-4 flex gap-1 overflow-x-auto'}>
            {entries.map((e) => {
              const isActive = e.title === active;
              return (
                <Button
                  key={e.title}
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-current={isActive ? 'true' : undefined}
                  className={isActive
                    ? 'shrink-0 justify-start bg-secondary font-semibold text-nav-active-text hover:bg-secondary'
                    : 'shrink-0 justify-start text-muted-foreground hover:bg-transparent hover:text-foreground'}
                  onClick={() => {
                    setActive(e.title);
                    e.el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                >
                  {e.title}
                </Button>
              );
            })}
          </nav>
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
