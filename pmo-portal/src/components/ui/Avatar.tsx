import React from 'react';
import { initials as toInitials } from '@/src/lib/initials';
import { cn } from '@/src/components/shadcn/cn';
import { Avatar as LibraryAvatar, AvatarFallback, AvatarImage } from '@/src/components/shadcn/avatar';

// The ONE avatar (#2059): photo when `src` loads, else neutral initials. Image-load fallback
// behaviour comes from Base UI; the look is DESIGN.md tokens only (no per-person hue).
export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg';

// A minimum square that GROWS with wide initials ("HW" at 14px is wider than a 24px circle), so the
// chip always contains them instead of clipping; a loaded photo is laid over it and keeps the square.
const sizeClasses: Record<AvatarSize, string> = {
  xs: 'size-auto h-5 min-w-5',
  sm: 'size-auto h-6 min-w-6',
  md: 'size-auto h-[30px] min-w-[30px]',
  lg: 'size-auto h-9 min-w-9',
};

export interface AvatarProps {
  name: string | null | undefined;
  src?: string | null;
  size?: AvatarSize;
  /** Explicit initials (e.g. an entity tile); defaults to the name's initials. */
  initials?: string;
  /** Hide from assistive tech when the name is printed next to the avatar. */
  decorative?: boolean;
  /** Marker for a blank name. */
  fallback?: string;
  className?: string;
}

export const Avatar: React.FC<AvatarProps> = ({ name, src, size = 'sm', initials, decorative = false, fallback, className }) => (
  <LibraryAvatar
    {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': name || undefined, title: name || undefined })}
    className={cn(
      'inline-grid place-items-center overflow-hidden whitespace-nowrap bg-secondary text-control font-semibold text-secondary-foreground',
      sizeClasses[size],
      className
    )}
  >
    {src ? <AvatarImage src={src} alt="" className="absolute inset-0" /> : null}
    <AvatarFallback className="bg-transparent px-1 text-control font-semibold text-secondary-foreground">
      {initials ?? toInitials(name, { fallback })}
    </AvatarFallback>
  </LibraryAvatar>
);
