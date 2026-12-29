import React from 'react';
import { Button } from '@/src/components/shadcn/button';
import { cn } from '@/src/lib/ui/cn';

export interface PickerGridOption { value: string; label: string; disabled?: boolean }

/** The choices in a TimeField or MonthField popover: one tab stop, arrow keys move between the choices. */
export const PickerGrid: React.FC<{
  label: string;
  options: PickerGridOption[];
  selected?: string;
  columns: number;
  className?: string;
  onPick: (value: string) => void;
}> = ({ label, options, selected, columns, className, onPick }) => {
  const enabled = options.filter((o) => !o.disabled);
  const tabStop = (enabled.find((o) => o.value === selected) ?? enabled[0])?.value;
  const move = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[e.key];
    if (!step) return;
    e.preventDefault();
    const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button')];
    const next = buttons[buttons.indexOf(e.target as HTMLButtonElement) + step];
    if (next && !next.disabled) next.focus();
  };
  return (
    <div role="group" aria-label={label} onKeyDown={move} className={cn('grid gap-1', className)} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <Button
          key={o.value}
          type="button"
          size="sm"
          variant={o.value === selected ? 'default' : 'ghost'}
          aria-pressed={o.value === selected}
          disabled={o.disabled}
          tabIndex={o.value === tabStop ? 0 : -1}
          className="tabular-nums"
          onClick={() => onPick(o.value)}
        >
          {o.label}
        </Button>
      ))}
    </div>
  );
};
