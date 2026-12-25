import { memo } from "react"
import { cn } from "@/lib/utils"
import { frame, visible } from "@/lib/groups"
import { nodeHeight, nodeWidth, type Workflow } from "@/lib/workflow"

const fill = {
  start: "var(--muted-foreground)",
  end: "var(--muted-foreground)",
  step: "var(--work)",
  decision: "var(--decision)",
  check: "var(--check)",
  approval: "var(--you)",
  workflow: "var(--nested)",
}

/** Small drawing of a workflow, from the real positions of its steps. */
export const Preview = memo(function Preview({
  workflow,
}: {
  workflow: Workflow
}) {
  const { nodes, edges } = visible(workflow)
  const cards = (workflow.groups ?? []).filter((g) => g.folded)
  const box = (id: string) => {
    const card = cards.find((g) => g.id === id)
    if (card) return { ...frame(card), kind: "start" as const }
    const n = nodes.find((x) => x.id === id)!
    return {
      ...n.position,
      w: nodeWidth(n.data),
      h: nodeHeight(n.data),
      kind: n.data.kind,
    }
  }
  const all = [...nodes, ...cards].map((n) => box(n.id))
  const x0 = Math.min(...all.map((b) => b.x)) - 40
  const y0 = Math.min(...all.map((b) => b.y)) - 40
  const width = Math.max(...all.map((b) => b.x + b.w)) - x0 + 40
  const height = Math.max(...all.map((b) => b.y + b.h)) - y0 + 40
  // A very tall workflow would be a mere thread: show how it starts.
  const shown = Math.min(height, 2600)
  const seen = (id: string) => box(id).y < y0 + shown
  return (
    <svg
      viewBox={`${x0} ${y0} ${width} ${shown}`}
      className={cn("size-full", shown < height && "mask-b-from-60%")}
      aria-hidden
    >
      {edges
        .filter((e) => seen(e.source))
        .map((e) => {
          const a = box(e.source)
          const b = box(e.target)
          const [x1, y1, x2, y2] = [
            a.x + a.w / 2,
            a.y + a.h,
            b.x + b.w / 2,
            b.y,
          ]
          return (
            y2 > y1 && (
              <path
                key={e.id}
                d={`M${x1} ${y1}C${x1} ${(y1 + y2) / 2} ${x2} ${(y1 + y2) / 2} ${x2} ${y2}`}
                fill="none"
                stroke="var(--muted-foreground)"
                strokeOpacity=".5"
                strokeWidth="10"
              />
            )
          )
        })}
      {all
        .filter((b) => b.y < y0 + shown)
        .map((b, i) => (
          <rect
            key={i}
            x={b.x}
            y={b.y}
            width={b.w}
            height={b.h}
            rx="28"
            fill={fill[b.kind]}
            fillOpacity=".32"
            stroke={fill[b.kind]}
            strokeWidth="8"
          />
        ))}
    </svg>
  )
})
