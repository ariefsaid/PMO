import { cn } from "@/src/components/shadcn/cn"

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("skel rounded-md bg-muted", className)}
      {...props}
    />
  )
}

export { Skeleton }
