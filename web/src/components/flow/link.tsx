import {
  BaseEdge,
  EdgeLabelRenderer,
  useNodes,
  type EdgeProps,
} from "@xyflow/react"
import { Plus, X } from "lucide-react"
import { createContext, useContext, useMemo, type ReactNode } from "react"
import { route, type Box } from "@/lib/route"
import type { FlowLink, FlowNode } from "./graph"

/** Present only while editing. */
export const LinkTools = createContext<{
  insert: (link: string, x: number, y: number) => void
  remove: (link: string) => void
  hovered?: string
  hover: (link?: string) => void
} | null>(null)

const Boxes = createContext<Box[]>([])

/** Works out the place of every card once, for all the links that must go around them. */
export function Obstacles({ children }: { children: ReactNode }) {
  const nodes = useNodes<FlowNode>()
  // Selecting a step or running it changes the nodes, not their place.
  const key = JSON.stringify(
    nodes
      .filter((n) => n.type !== "folder" || n.data.group.folded)
      .map(({ id, position, width = 0, height = 0 }) => ({
        id,
        ...position,
        w: width,
        h: height,
      }))
  )
  const boxes = useMemo(() => JSON.parse(key) as Box[], [key])
  return <Boxes value={boxes}>{children}</Boxes>
}

const idle = "color-mix(in oklch, var(--muted-foreground) 55%, var(--canvas))"

export function LinkLine({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  data,
  selected,
  style,
}: EdgeProps<FlowLink>) {
  const editing = useContext(LinkTools)
  const tools = data?.folded ? null : editing
  const boxes = useContext(Boxes)
  const { path, x, y } = route(
    { x: sourceX, y: sourceY },
    { x: targetX, y: targetY },
    boxes,
    source,
    target
  )
  const active = selected || tools?.hovered === id
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        data-followed={data?.followed || undefined}
        interactionWidth={28}
        className={data?.moving ? "edge-moving" : undefined}
        style={{
          ...style,
          stroke: data?.moving
            ? "var(--work)"
            : data?.followed
              ? "var(--done)"
              : idle,
          strokeWidth: data?.followed ? 2.5 : 2,
          transition: "stroke 200ms",
        }}
      />
      <path
        d={path}
        className="edge-highlight"
        data-on={data?.highlighted || active || undefined}
      />
      {tools && active && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan pointer-events-auto absolute"
            onMouseEnter={() => tools.hover(id)}
            onMouseLeave={() => tools.hover(undefined)}
            style={{
              transform: `translate(-50%,-50%) translate(${x}px,${y}px)`,
            }}
          >
            {/* Apart: the animation would replace the transform that places it. */}
            <div className="flex animate-in gap-1 duration-150 fade-in">
              <button
                className="grid size-7 cursor-pointer place-items-center rounded-full border bg-popover shadow-md transition-colors hover:border-work hover:text-work"
                aria-label="Insert a step here"
                onClick={(e) => {
                  const box = e.currentTarget.getBoundingClientRect()
                  tools.insert(id, box.left, box.bottom)
                }}
              >
                <Plus className="pointer-events-none size-4" />
              </button>
              {selected && (
                <button
                  className="grid size-7 cursor-pointer place-items-center rounded-full border bg-popover shadow-md transition-colors hover:border-destructive hover:text-destructive"
                  aria-label="Remove this link"
                  onClick={() => tools.remove(id)}
                >
                  <X className="pointer-events-none size-4" />
                </button>
              )}
            </div>
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  )
}
