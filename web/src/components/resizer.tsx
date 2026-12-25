import type { Width } from "@/lib/session"
import { cn } from "@/lib/utils"

/** Edge of a panel: drag it, use the arrow keys, or double-click to go back to its usual width. */
export function Resizer({
  label,
  edge,
  size,
  offset = 0,
  className,
}: {
  label: string
  /** The side of its parent it sits on. */
  edge: "left" | "right"
  size: Width
  /** Part of the parent that keeps its width. */
  offset?: number
  className?: string
}) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={size.width}
      aria-valuemin={size.least}
      tabIndex={0}
      className={cn(
        "absolute inset-y-0 z-10 w-3 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2 after:transition-colors hover:after:bg-work focus-visible:after:bg-work active:after:bg-work",
        edge === "left" ? "-left-1.5" : "-right-1.5",
        className
      )}
      onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={(e) => {
        const parent = e.currentTarget.parentElement
        if (!parent || !e.currentTarget.hasPointerCapture(e.pointerId)) return
        const box = parent.getBoundingClientRect()
        size.resize(
          (edge === "left" ? box.right - e.clientX : e.clientX - box.left) -
            offset
        )
      }}
      onDoubleClick={size.reset}
      onKeyDown={(e) => {
        const by = { ArrowLeft: -24, ArrowRight: 24 }[e.key]
        if (by) size.resize(size.width + (edge === "left" ? -by : by))
      }}
    />
  )
}
