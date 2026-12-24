import React, { useEffect, useRef, useState } from 'react';
import { ChevronsRightIcon, Loader2Icon } from 'lucide-react';
import { cn } from '@/src/components/shadcn/cn';

const KNOB = 52;   // px, the thumb; 4 px of padding on each side of the 60 px track
const PAD = 4;
/** The thumb has to reach the end (within this many px) before it lets go. */
const END_SLACK = 2;

export interface SlideToConfirmProps {
  /** The text on the track. It names the result of the slide. */
  label: string;
  onConfirm: () => void;
  /** Disabled: the track is dimmed and does not move. `disabledReason` is shown beside it. */
  disabled?: boolean;
  disabledReason?: string;
  /** The act is under way: the thumb stays at the end and a second slide does nothing. */
  busy?: boolean;
  /** The path for a person who cannot slide (keyboard, screen reader, a hand that cannot drag). It is the only focusable part. */
  alternativeLabel?: string;
  onAlternative?: () => void;
}

/**
 * Slide to confirm (#3237). It acts only when the thumb is dragged to the end: a tap on the track or on the end does nothing, and
 * letting go early returns the thumb. The thumb is not focusable: the alternative button is the path for keyboard and screen readers,
 * so the control never needs a pointer to be reachable. One slide sends one `onConfirm`.
 */
export const SlideToConfirm: React.FC<SlideToConfirmProps> = ({
  label, onConfirm, disabled = false, disabledReason, busy = false, alternativeLabel, onAlternative,
}) => {
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ startX: number; pointerId: number } | null>(null);
  const fired = useRef(false);
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const inert = disabled || busy;
  const max = () => Math.max(0, (track.current?.clientWidth ?? 0) - KNOB - PAD * 2);

  // A finished attempt (the act failed and the form stays) lets the thumb come back and the next slide count.
  useEffect(() => { if (!busy) { fired.current = false; setOffset(0); } }, [busy]);
  useEffect(() => { if (disabled) { drag.current = null; setDragging(false); setOffset(0); } }, [disabled]);

  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if (inert || fired.current) return;
    drag.current = { startX: e.clientX, pointerId: e.pointerId };
    setDragging(true);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    setOffset(Math.min(max(), Math.max(0, e.clientX - d.startX)));
  };
  const up = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drag.current = null;
    setDragging(false);
    const end = max();
    const reached = Math.min(end, Math.max(0, e.clientX - d.startX));
    if (e.type === 'pointerup' && end > 0 && reached >= end - END_SLACK && !fired.current) {
      fired.current = true;
      setOffset(end);
      onConfirm();
    } else setOffset(0);
  };

  return (
    <div className="grid gap-1" data-testid="slide-to-confirm">
      {disabled && disabledReason && <p className="text-center text-sm text-muted-foreground">{disabledReason}</p>}
      <div ref={track} aria-disabled={inert || undefined}
        className={cn('relative grid h-15 select-none place-items-center overflow-hidden rounded-full pl-13 pr-3 text-base font-semibold',
          disabled ? 'bg-muted text-muted-foreground' : 'bg-primary text-primary-foreground')}>
        <div data-testid="slide-thumb" aria-hidden="true" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          style={{ transform: `translateX(${offset}px)`, transition: dragging ? 'none' : 'transform 160ms ease-out', touchAction: 'none', left: PAD, top: PAD, width: KNOB, height: KNOB }}
          className={cn('absolute grid place-items-center rounded-full bg-background', disabled ? 'border border-border text-muted-foreground' : 'text-primary')}>
          {busy ? <Loader2Icon className="size-5 animate-spin" /> : <ChevronsRightIcon className="size-5" />}
        </div>
        <span className="min-w-0 truncate">{label}</span>
      </div>
      {!disabled && alternativeLabel && onAlternative && (
        <button type="button" onClick={onAlternative} disabled={busy}
          className="mx-auto grid min-h-11 place-items-center px-3 text-control font-medium text-primary-text underline-offset-4 hover:underline">
          {alternativeLabel}
        </button>
      )}
    </div>
  );
};
