import type { LucideIcon } from "lucide-react"
import type { ReactNode } from "react"
import { RunState } from "@/gen/factory/v1/session_service_pb"
import { cn } from "@/lib/utils"
import { tones } from "./run-state"

/** An entry of a list of the sidebar. */
export const entry =
  "flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] leading-4.5 transition-colors outline-none hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-ring aria-current:bg-sidebar-accent"

/** An icon colored by what happens there. */
export const StateIcon = ({
  state,
  icon: Icon,
}: {
  state: RunState
  icon: LucideIcon
}) => (
  <span
    className={cn(
      "relative grid size-7 shrink-0 place-items-center rounded-md transition-colors duration-300",
      tones[state].tint
    )}
  >
    <Icon className="size-3.5" />
    {state === RunState.WAITING && (
      <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-you ring-2 ring-sidebar" />
    )}
    {state === RunState.WORKING && (
      <span className="absolute inset-0 animate-pulse rounded-md ring-1 ring-current/60" />
    )}
  </span>
)

/** What it is, and under it what it is on. */
export const EntryText = ({
  state,
  status,
  children,
}: {
  state: RunState
  status: string
  children: ReactNode
}) => (
  <span className="min-w-0 flex-1">
    <span className="block truncate font-medium">{children}</span>
    <span
      className={cn(
        "block truncate text-xs leading-4 text-muted-foreground",
        state === RunState.WAITING && "text-you"
      )}
    >
      {status}
    </span>
  </span>
)
