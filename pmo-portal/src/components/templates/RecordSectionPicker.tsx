import React from 'react';
import { Dialog, DialogClose, DialogOverlay, DialogPopup, DialogPortal, DialogTitle, DialogTrigger } from '@/src/components/shadcn/dialog';
import { Button } from '@/src/components/shadcn/button';
import { Icon } from '@/src/components/blocks/Icon';
import { cn } from '@/src/lib/ui/cn';
import type { TabItem } from '@/src/components/blocks/Tabs';

export interface RecordSectionPickerProps<V extends string> {
  items: TabItem<V>[];
  value: V;
  onChange: (value: V) => void;
  /** The sheet title. */
  title: string;
  /** "1 of 9" in the page's language. */
  position: (index: number, total: number) => string;
  /** Id on the button, so the tabpanel keeps its label. */
  id?: string;
  className?: string;
}

/** A phone's section navigation: one button that opens a bottom sheet of every section. */
export function RecordSectionPicker<V extends string>({ items, value, onChange, title, position, id, className }: RecordSectionPickerProps<V>) {
  const [open, setOpen] = React.useState(false);
  const index = Math.max(0, items.findIndex((item) => item.value === value));
  const current = items[index];
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={<Button id={id} variant="outline" aria-haspopup="dialog" className={cn('h-11 w-full justify-between', className)} />}
      >
        <span className="min-w-0 truncate text-left font-medium">{current?.label}</span>
        <span className="flex shrink-0 items-center gap-2 text-muted-foreground">
          <span>{position(index + 1, items.length)}</span>
          <span className="rotate-90"><Icon name="chev" /></span>
        </span>
      </DialogTrigger>
      <DialogPortal>
        <DialogOverlay />
        <DialogPopup className="fixed inset-x-0 bottom-0 z-50 flex max-h-[80dvh] flex-col rounded-t-xl bg-popover p-2 text-popover-foreground ring-1 ring-foreground/10 outline-none">
          <DialogTitle className="px-3 py-2 text-group font-semibold">{title}</DialogTitle>
          <ul className="m-0 min-h-0 list-none overflow-y-auto p-0">
            {items.map((item) => {
              const isCurrent = item.value === value;
              return (
                <li key={item.value}>
                  <DialogClose
                    render={<button type="button" aria-current={isCurrent ? 'page' : undefined} />}
                    onClick={() => onChange(item.value)}
                    className={cn('flex h-11 w-full items-center justify-between gap-3 rounded-md px-3 text-left', isCurrent && 'font-semibold')}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate">{item.label}</span>
                      {isCurrent && <Icon name="check" />}
                    </span>
                    {item.count != null && <span className="text-muted-foreground">{item.count}</span>}
                  </DialogClose>
                </li>
              );
            })}
          </ul>
        </DialogPopup>
      </DialogPortal>
    </Dialog>
  );
}
