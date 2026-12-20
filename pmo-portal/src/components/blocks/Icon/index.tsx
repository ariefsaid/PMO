import React, { useEffect, useSyncExternalStore } from 'react';
import type { IconName } from './iconPaths';
import { FRAME_ICON_PATHS } from './frameIconPaths';

export type { IconName } from './iconPaths';

export interface IconProps extends React.SVGProps<SVGSVGElement> {
  name: IconName;
  /** Decorative by default (aria-hidden). Pass a `title`/`aria-label` to expose it. */
  className?: string;
}

type IconPaths = Partial<Record<IconName, React.ReactNode>>;
// #3617 (F4b): the startup files carry only the icons the frame draws. The route table registers the full set
// before any page renders; any other early icon loads the set on first use and draws when it lands.
let paths: IconPaths = FRAME_ICON_PATHS;
let fullSet: Promise<void> | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const currentPaths = () => paths;

// eslint-disable-next-line react-refresh/only-export-components -- the route table hands over the full icon set
export function registerIconPaths(all: IconPaths): void {
  if (paths === all) return;
  paths = all;
  for (const listener of listeners) listener();
}
const loadFullSet = () => fullSet ??= import('./iconPaths').then((module) => registerIconPaths(module.ICON_PATHS), () => { fullSet = null; });

/**
 * One icon family, one stroke width (2). Renders an icon from the shared
 * icon path registry; color comes from the consuming token utility
 * (`currentColor`).
 */
export const Icon: React.FC<IconProps> = ({ name, className, ...rest }) => {
  const shape = useSyncExternalStore(subscribe, currentPaths, currentPaths)[name];
  useEffect(() => { if (shape === undefined) void loadFullSet(); }, [shape]);
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={rest['aria-label'] ? undefined : true}
      width="1em"
      height="1em"
      className={className}
      data-icon={name}
      {...rest}
    >
      {shape}
    </svg>
  );
};
