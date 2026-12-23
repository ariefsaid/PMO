import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"
import { cn } from "@/src/components/shadcn/cn"

/** The shared control shell: height, border, text and disabled look for every text control. */
export const formControlShell =
  'h-auto min-h-11 sm:min-h-[var(--control-height)] w-full rounded-md border border-border hover:enabled:border-input bg-card px-3 py-1 text-base sm:text-control text-foreground ' +
  '[@media(pointer:coarse)]:min-h-11 ' +
  'placeholder:text-muted-foreground disabled:bg-secondary disabled:text-muted-foreground ' +
  'disabled:cursor-not-allowed';

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        formControlShell,
        "min-w-0 transition-colors file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground aria-invalid:border-destructive aria-invalid:enabled:hover:border-destructive aria-invalid:focus-visible:ring-3 aria-invalid:focus-visible:ring-destructive/20",
        className
      )}
      {...props}
    />
  )
}

export { Input }
