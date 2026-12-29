import React from 'react';
import { Tooltip as BaseTooltip } from '@base-ui/react/tooltip';
import { TOOLTIP_OPEN_DELAY_MS } from '@/src/components/blocks/tooltipDelay';

/** The link or button a figure sits in: the link of its KPI tile lies over the figure instead of around it. */
const controlOf = (element: Element) =>
  element.closest('a, button') ?? element.closest('[data-kpi-tile]')?.querySelector(':scope > a') ?? null;

/**
 * A short figure with its full amount: a mouse reads it as the title, and focus or a tap opens it below the figure.
 * Inside a link or button that control is the only tab stop, so its focus opens the amount.
 */
export const ExactFigure: React.FC<{ value: React.ReactNode; exactValue: string }> = ({ value, exactValue }) => {
  const figure = React.useRef<HTMLSpanElement>(null);
  const [open, setOpen] = React.useState(false);
  const [inControl, setInControl] = React.useState(false);

  React.useLayoutEffect(() => {
    const control = figure.current && controlOf(figure.current);
    setInControl(Boolean(control));
    if (!control) return undefined;
    // A mouse press focuses the control too, and the title already serves a mouse.
    let mousePress = false;
    const onPress = (event: Event) => { mousePress = (event as PointerEvent).pointerType === 'mouse'; };
    const onFocus = () => { if (!mousePress) setOpen(true); };
    const onRelease = (event: Event) => { mousePress = false; if ((event as PointerEvent).pointerType === 'touch') setOpen(true); };
    const onBlur = () => setOpen(false);
    // A link that lies over the figure hides its title from a mouse, so the same amount opens after the usual delay.
    const covered = !control.contains(figure.current);
    let hover: number | undefined;
    const onEnter = (event: Event) => {
      if (covered && (event as PointerEvent).pointerType !== 'touch') hover = window.setTimeout(() => setOpen(true), TOOLTIP_OPEN_DELAY_MS);
    };
    const onLeave = () => { window.clearTimeout(hover); if (covered && document.activeElement !== control) setOpen(false); };
    control.addEventListener('pointerenter', onEnter);
    control.addEventListener('pointerleave', onLeave);
    control.addEventListener('pointerdown', onPress);
    control.addEventListener('pointerup', onRelease);
    control.addEventListener('focus', onFocus);
    control.addEventListener('blur', onBlur);
    return () => {
      window.clearTimeout(hover);
      control.removeEventListener('pointerenter', onEnter);
      control.removeEventListener('pointerleave', onLeave);
      control.removeEventListener('pointerdown', onPress);
      control.removeEventListener('pointerup', onRelease);
      control.removeEventListener('focus', onFocus);
      control.removeEventListener('blur', onBlur);
    };
  }, []);

  React.useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    // A tap elsewhere closes it; a phone does not always move focus on such a tap.
    const onPress = (event: Event) => { if (!figure.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPress);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onPress); };
  }, [open]);

  const content = (
    <>
      <span ref={figure} aria-hidden="true" title={exactValue}>{value}</span>
      <span className="sr-only">{exactValue}</span>
      {open && (
        <BaseTooltip.Root open>
          <BaseTooltip.Portal>
            <BaseTooltip.Positioner anchor={figure} side="bottom" sideOffset={8} collisionPadding={8} className="pointer-events-none z-[900]">
              <BaseTooltip.Popup role="tooltip" className="max-w-[calc(100vw-16px)] rounded-md bg-foreground px-3 py-1.5 text-xs tabular-nums text-background">{exactValue}</BaseTooltip.Popup>
            </BaseTooltip.Positioner>
          </BaseTooltip.Portal>
        </BaseTooltip.Root>
      )}
    </>
  );
  if (inControl) return content;
  return (
    <span
      tabIndex={0}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onClick={() => setOpen(true)}
      className="rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      {content}
    </span>
  );
};
