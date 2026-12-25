import { cn } from "@/lib/utils"

/** Edge of a panel: drag it, use the arrow keys, or double-click to reset. */
export function Resizer({
  label,
  edge,
  value,
  min,
  offset = 0,
  onResize,
  onReset,
  className,
}: {
  label: string
  /** the side of its parent it sits on */
  edge: "left" | "right"
  value: number
  min: number
  /** part of the parent that keeps its width */
  offset?: number
  onResize: (width: number) => void
  onReset: () => void
  className?: string
}) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={min}
      tabIndex={0}
      className={cn(
        "absolute inset-y-0 z-10 w-3 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2 after:transition-colors hover:after:bg-work focus-visible:after:bg-work active:after:bg-work",
        edge === "left" ? "-left-1.5" : "-right-1.5",
        className
      )}
      onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        const box = e.currentTarget.parentElement!.getBoundingClientRect()
        onResize(
          (edge === "left" ? box.right - e.clientX : e.clientX - box.left) -
            offset
        )
      }}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        const by = { ArrowLeft: -24, ArrowRight: 24 }[e.key]
        if (by) onResize(value + (edge === "left" ? -by : by))
      }}
    />
  )
}
