import React from 'react';
import { Button } from '@/src/components/shadcn/button';

export interface SettingsPageProps {
  title: React.ReactNode;
  /** Names the section list for a screen reader ("On this page"). */
  navLabel: string;
  /** A way back, above the title (the screen passes its back bar). */
  back?: React.ReactNode;
  /** The one save place. It sits under the last section. */
  action?: React.ReactNode;
  /** `SettingsSection`s. The section list is built from the ones that render. */
  children: React.ReactNode;
}

interface Entry { el: HTMLElement; title: string }

/**
 * The settings page: a title, a list of the sections on the page, the sections as labelled rows in one frame card,
 * and one save place under them. On a phone the section list is a row of buttons above the sections.
 * The list follows what renders, so a section hidden by permission is not listed.
 */
export const SettingsPage: React.FC<SettingsPageProps> = ({ title, navLabel, back, action, children }) => {
  const body = React.useRef<HTMLDivElement>(null);
  const [entries, setEntries] = React.useState<Entry[]>([]);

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

  return (
    <div className="min-w-0">
      {back}
      <h1 className="mb-4 text-group font-semibold text-foreground">{title}</h1>
      <div className="grid items-start gap-4 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-6">
        <nav aria-label={navLabel} className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
          {entries.map((e) => (
            <Button key={e.title} type="button" variant="ghost" size="sm" className="shrink-0 justify-start text-muted-foreground hover:bg-transparent hover:text-foreground"
              onClick={() => e.el.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
              {e.title}
            </Button>
          ))}
        </nav>
        <div ref={body} className="flex max-w-4xl min-w-0 flex-col gap-4 rounded-xl border border-border bg-muted/40 p-1 pt-3">
          {children}
          {action != null && <div className="flex justify-end rounded-lg bg-muted px-3 py-2 lg:sticky lg:bottom-0">{action}</div>}
        </div>
      </div>
    </div>
  );
};
