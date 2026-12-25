import {
  BaseEdge,
  EdgeLabelRenderer,
  useNodes,
  type EdgeProps,
} from "@xyflow/react"
import { Plus, X } from "lucide-react"
import { createContext, useContext, useMemo, type ReactNode } from "react"
import { route, type Box } from "@/lib/route"
import {
  nodeHeight,
  nodeWidth,
  type FlowEdge,
  type FlowNode,
} from "@/lib/workflow"
import type { FolderNode } from "./folder"

/** Present only while editing. */
export const EdgeTools = createContext<{
  insert: (edge: string, x: number, y: number) => void
  remove: (edge: string) => void
  hovered?: string
  hover: (edge?: string) => void
} | null>(null)

const Boxes = createContext<Box[]>([])

/** Works out the place of every step once, for all the links that must go around them. */
export function Obstacles({ children }: { children: ReactNode }) {
  const nodes = useNodes<FlowNode | FolderNode>()
  // Selecting a step or running it changes the nodes, not their place.
  const key = JSON.stringify(
    nodes
      .filter((n) => n.type !== "folder" || n.data.group.folded)
      .map((n) => ({
        id: n.id,
        x: n.position.x,
        y: n.position.y,
        w:
          n.type === "folder"
            ? n.width!
            : (n.measured?.width ?? nodeWidth(n.data)),
        h:
          n.type === "folder"
            ? n.height!
            : (n.measured?.height ?? nodeHeight(n.data)),
      }))
  )
  const boxes = useMemo(() => JSON.parse(key) as Box[], [key])
  return <Boxes value={boxes}>{children}</Boxes>
}

export function FlowEdgeView({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  data,
  selected,
}: EdgeProps<FlowEdge>) {
  const editing = useContext(EdgeTools)
  const tools = data?.folded ? null : editing
  const boxes = useContext(Boxes)
  const { path, x, y } = route(
    { x: sourceX, y: sourceY },
    { x: targetX, y: targetY },
    boxes,
    source,
    target
  )
  const state = data?.state
  const active = selected || tools?.hovered === id
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        interactionWidth={28}
        className={state === "moving" ? "edge-moving" : undefined}
        style={{
          stroke:
            state === "moving" || active
              ? "var(--work)"
              : state === "done"
                ? "var(--done)"
                : "color-mix(in oklch, var(--muted-foreground) 55%, var(--canvas))",
          strokeWidth: state && state !== "idle" ? 2.5 : 2,
          transition: "stroke 150ms",
        }}
      />
      {state === "moving" && (
        <circle r="6" fill="var(--work)" className="motion-reduce:hidden">
          <animateMotion
            dur="1.1s"
            path={path}
            fill="freeze"
            calcMode="spline"
            keyTimes="0;1"
            keySplines=".4 0 .2 1"
          />
        </circle>
      )}
      {tools && active && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan pointer-events-auto absolute flex animate-in gap-1 duration-150 fade-in"
            onMouseEnter={() => tools.hover(id)}
            onMouseLeave={() => tools.hover(undefined)}
            style={{
              transform: `translate(-50%,-50%) translate(${x}px,${y}px)`,
            }}
          >
            <button
              className="grid size-7 cursor-pointer place-items-center rounded-full border bg-popover shadow-md hover:border-work hover:text-work"
              aria-label="Insert a step here"
              onClick={(e) => tools.insert(id, e.clientX, e.clientY)}
            >
              <Plus className="pointer-events-none size-4" />
            </button>
            {selected && (
              <button
                className="grid size-7 cursor-pointer place-items-center rounded-full border bg-popover shadow-md hover:border-destructive hover:text-destructive"
                aria-label="Remove this link"
                onClick={() => tools.remove(id)}
              >
                <X className="pointer-events-none size-4" />
              </button>
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  )
}
