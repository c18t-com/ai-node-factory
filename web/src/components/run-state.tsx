import { RunState } from "@/gen/factory/v1/session_service_pb"
import { cn } from "@/lib/utils"

/** How a run stands, in colors. */
export const tones: Record<
  RunState,
  { dot: string; border: string; tint: string; moving?: boolean }
> = {
  [RunState.UNSPECIFIED]: {
    dot: "bg-muted-foreground",
    border: "border-muted-foreground",
    tint: "bg-muted text-muted-foreground",
  },
  [RunState.WAITING]: {
    dot: "bg-you",
    border: "border-you",
    tint: "bg-you/15 text-you",
    moving: true,
  },
  [RunState.WORKING]: {
    dot: "bg-work",
    border: "border-work",
    tint: "bg-work/15 text-work",
    moving: true,
  },
  [RunState.QUEUED]: {
    dot: "bg-muted-foreground",
    border: "border-border",
    tint: "bg-muted text-muted-foreground",
  },
  [RunState.PAUSED]: {
    dot: "bg-muted-foreground",
    border: "border-muted-foreground",
    tint: "bg-muted text-muted-foreground",
  },
  [RunState.FINISHED]: {
    dot: "bg-done",
    border: "border-done",
    tint: "bg-done/15 text-done",
  },
  [RunState.STOPPED]: {
    dot: "bg-destructive",
    border: "border-destructive",
    tint: "bg-destructive/15 text-destructive",
  },
}

export function StateDot({ state }: { state: RunState }) {
  const { dot, moving } = tones[state]
  return (
    <span className="relative flex size-2.5 shrink-0">
      {moving && (
        <span
          className={cn(
            "absolute inset-0 animate-ping rounded-full opacity-60",
            dot
          )}
        />
      )}
      <span
        className={cn(
          "relative size-2.5 rounded-full transition-colors duration-300",
          dot
        )}
      />
    </span>
  )
}
