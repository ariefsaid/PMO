import { cn } from '@/src/components/shadcn/cn';
import { buttonVariants } from '@/src/components/shadcn/button';

// Button class composition lives apart from <Button> so a non-<button> element (a router <Link>)
// renders the same classes without nesting a <button> in an <a>. The look is the library's
// `buttonVariants`; this file only maps the app's variant and size names onto it.

export type ButtonVariant = 'primary' | 'outline' | 'ghost' | 'destructive' | 'success';
export type ButtonSize = 'default' | 'sm' | 'icon';

const VARIANT: Record<ButtonVariant, 'default' | 'outline' | 'ghost' | 'destructive'> = {
  primary: 'default',
  outline: 'outline',
  ghost: 'ghost',
  destructive: 'destructive',
  // The library has no success variant: a solid default button recoloured with the success tokens.
  success: 'default',
};

const SUCCESS = 'bg-success text-success-foreground hover:bg-success/90';

/** The library variant and size for an app variant, so <Button> can hand them to the library instead of repeating its classes. */
export const libraryButtonProps = (variant: ButtonVariant = 'primary', size: ButtonSize = 'default') => ({
  variant: VARIANT[variant],
  size,
});

/** The classes the app adds on top of the library look. */
export const buttonExtraClasses = (variant: ButtonVariant = 'primary', className?: string): string =>
  cn('touch-target', variant === 'success' && SUCCESS, className);

export const buttonClasses = (
  variant: ButtonVariant = 'primary',
  size: ButtonSize = 'default',
  className?: string
): string =>
  cn(
    // touch-target: index.css lifts the hit area to 44px on a coarse pointer.
    'touch-target',
    buttonVariants({ variant: VARIANT[variant], size }),
    variant === 'success' && SUCCESS,
    className
  );
