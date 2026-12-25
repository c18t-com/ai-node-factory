import type { Drawing } from "@/gen/factory/v1/drawing_pb"
import type { Workflow } from "@/gen/factory/v1/workflow_pb"
import { looks, lookOf } from "@/lib/steps"
import { cn } from "@/lib/utils"

const MARGIN = 40
// A very tall workflow would be a mere thread: show how it starts.
const TALLEST = 2600

/** Small drawing of a workflow, from the real places of its steps. */
export function Preview({
  workflow,
  drawing,
}: {
  workflow: Workflow
  drawing: Drawing
}) {
  const shapes = [
    ...workflow.steps.map((s) => ({ id: s.id, color: lookOf(s).color })),
    ...workflow.groups
      .filter((g) => g.folded)
      .map((g) => ({ id: g.id, color: looks.start.color })),
  ].flatMap(({ id, color }) => {
    const box = drawing.cards[id]?.box
    return box ? [{ id, color, box }] : []
  })
  if (shapes.length === 0) return null
  const x0 = Math.min(...shapes.map((s) => s.box.x)) - MARGIN
  const y0 = Math.min(...shapes.map((s) => s.box.y)) - MARGIN
  const width = Math.max(...shapes.map((s) => s.box.x + s.box.width)) - x0
  const height = Math.max(...shapes.map((s) => s.box.y + s.box.height)) - y0
  const shown = Math.min(height + MARGIN, TALLEST)
  return (
    <svg
      viewBox={`${x0} ${y0} ${width + MARGIN} ${shown}`}
      className={cn("size-full", shown === TALLEST && "mask-b-from-60%")}
      aria-hidden
    >
      {drawing.links.map((l) => {
        const [a, b] = [drawing.cards[l.from]?.box, drawing.cards[l.to]?.box]
        if (!a || !b || a.y > y0 + shown || b.y <= a.y + a.height) return null
        const [x1, y1] = [a.x + a.width / 2, a.y + a.height]
        const [x2, y2] = [b.x + b.width / 2, b.y]
        const middle = (y1 + y2) / 2
        return (
          <path
            key={l.id}
            d={`M${x1} ${y1}C${x1} ${middle} ${x2} ${middle} ${x2} ${y2}`}
            fill="none"
            stroke="var(--muted-foreground)"
            strokeOpacity=".5"
            strokeWidth="10"
          />
        )
      })}
      {shapes
        .filter((s) => s.box.y < y0 + shown)
        .map(({ id, color, box }) => (
          <rect
            key={id}
            x={box.x}
            y={box.y}
            width={box.width}
            height={box.height}
            rx="28"
            fill={color}
            fillOpacity=".32"
            stroke={color}
            strokeWidth="8"
          />
        ))}
    </svg>
  )
}
