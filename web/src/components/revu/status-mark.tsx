import { cn } from "@/lib/utils"
import { STATUS_LABEL, type ChangeStatus } from "@/lib/revu"

const COLORS: Record<ChangeStatus, string> = {
  A: "text-muted-foreground",
  M: "text-muted-foreground",
  D: "text-muted-foreground",
  R: "text-muted-foreground",
}

export function StatusMark({ status, className }: { status?: ChangeStatus; className?: string }) {
  if (!status) return <span className={cn("w-4 shrink-0", className)} />
  return (
    <span
      title={STATUS_LABEL[status]}
      className={cn(
        "inline-flex size-4 shrink-0 items-center justify-center font-mono text-[11px]",
        COLORS[status],
        className
      )}
    >
      {status}
    </span>
  )
}
