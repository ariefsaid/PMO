"use client"

import * as React from "react"
import { Radio } from "@base-ui/react/radio"
import { RadioGroup } from "@base-ui/react/radio-group"
import { cn } from "@/src/components/shadcn/cn"

/**
 * The library's toggle group for one choice out of a few. It stands on the Base UI radio group, so a screen reader
 * hears one named group and the arrow keys change the choice. Nothing is chosen while `value` is null.
 */
function ToggleGroup<Value extends string>({ className, value, onValueChange, ...props }: Omit<
  React.ComponentProps<"div">, "onChange" | "value" | "defaultValue"
> & { value: Value | null; onValueChange: (value: Value) => void; disabled?: boolean }) {
  return (
    <RadioGroup
      data-slot="toggle-group"
      value={value}
      onValueChange={(next) => onValueChange(next as Value)}
      className={cn("inline-flex w-fit items-stretch rounded-md has-focus-visible:ring-3 has-focus-visible:ring-ring/50", className)}
      {...props}
    />
  )
}

function ToggleGroupItem({ className, tone = "primary", ...props }: Radio.Root.Props & {
  /** The fill of the chosen item. */
  tone?: "primary" | "foreground"
}) {
  return (
    <Radio.Root
      data-slot="toggle-group-item"
      className={cn(
        "relative -ms-px inline-flex h-8 min-w-21 flex-1 border border-border bg-card first-of-type:ms-0 first-of-type:rounded-s-md last-of-type:rounded-e-md data-checked:z-1 cursor-pointer items-center justify-center gap-1.5 px-3 text-control font-medium whitespace-nowrap text-foreground outline-none select-none hover:bg-muted focus-visible:underline focus-visible:underline-offset-4 data-disabled:cursor-default data-disabled:opacity-60 [&_svg]:size-4 [&_svg]:shrink-0",
        tone === "primary"
          ? "data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground"
          : "data-checked:border-foreground data-checked:bg-foreground data-checked:text-background",
        className
      )}
      {...props}
    />
  )
}

export { ToggleGroup, ToggleGroupItem }
