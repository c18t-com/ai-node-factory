import {
  Background,
  BackgroundVariant,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useViewport,
} from "@xyflow/react"
import { Hand, LocateFixed } from "lucide-react"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import type { Box } from "@/gen/factory/v1/workflow_pb"
import type { Run } from "@/gen/factory/v1/run_pb"
import {
  StepState,
  type WatchRunResponse,
} from "@/gen/factory/v1/run_service_pb"
import { go } from "@/lib/address"
import { underWay } from "@/lib/under-way"
import { showRequest } from "./ask-card"
import { StepHistory } from "./flow/activity"
import { Find, markZoom } from "./flow/find"
import { useComings, useGlide } from "./flow/glide"
import {
  groupNodes,
  links,
  stepNodes,
  type FlowLink,
  type FlowNode,
} from "./flow/graph"
import { GroupCard, GroupTools } from "./flow/group-card"
import { LinkLine, Obstacles } from "./flow/link"
import { StepCard } from "./flow/step-card"
import { MIN_ZOOM, Zoom } from "./flow/zoom"
import { Moving } from "./motion"

export const nodeTypes = { step: StepCard, folder: GroupCard }
export const edgeTypes = { link: LinkLine }
const MAX_ZOOM = 1.4
const CLOSE = 0.9
const LIVE = 360 // what pops beside a step

export const Dots = () => (
  <Background
    variant={BackgroundVariant.Dots}
    gap={24}
    size={1.5}
    color="color-mix(in oklch, var(--muted-foreground) 28%, transparent)"
  />
)

type Size = { width: number; height: number }

/** At the edge of the map, shows where the step that waits is. */
function Beacon({
  box,
  asked,
  size: { width, height },
  onGo,
}: {
  box: Box
  asked: string
  size: Size
  onGo: () => void
}) {
  const { x, y, zoom } = useViewport()
  const left = box.x * zoom + x
  const top = box.y * zoom + y
  const [right, bottom] = [left + box.width * zoom, top + box.height * zoom]
  if (right > 0 && bottom > 0 && left < width && top < height) return null
  const [middleX, middleY] = [(left + right) / 2, (top + bottom) / 2]
  const [atX, atY] = [
    Math.min(Math.max(middleX, 90), width - 90),
    Math.min(Math.max(middleY, 70), height - 40),
  ]
  const angle = Math.atan2(middleY - atY, middleX - atX)
  return (
    <div
      style={{ left: atX, top: atY }}
      className="absolute z-10 -translate-1/2 animate-in duration-300 fade-in"
    >
      <button
        onClick={onGo}
        className="node-you relative flex max-w-44 cursor-pointer items-center gap-2 rounded-full border border-you bg-you px-3 py-1.5 text-xs font-medium text-black shadow-xl outline-none focus-visible:ring-3 focus-visible:ring-you/50"
      >
        <Hand className="size-3.5 shrink-0" />
        <span className="truncate">{asked}</span>
        <span aria-hidden style={{ rotate: `${angle}rad` }}>
          ➜
        </span>
        <span className="sr-only">Go to the step that waits</span>
      </button>
    </div>
  )
}

type Props = {
  view: WatchRunResponse
  run: Run
  folded: Record<string, boolean>
  onFold: (folded: Record<string, boolean>) => void
}

function Map({ view, run, folded, onFold, size }: Props & { size: Size }) {
  const flow = useReactFlow()
  const [follow, setFollow] = useState(true)
  const [opened, setOpened] = useState<string>()
  const { workflow } = run
  const { drawing, steps } = view
  const { boxes } = useGlide(drawing)
  const at = run.endedAt ? undefined : run.visits.at(-1)?.step
  const arrival = run.visits.length
  const group = workflow?.groups.find((g) => at && g.steps.includes(at))
  // A folded group stands for the steps inside.
  const shownAt = group?.folded ? group.id : at
  const box = shownAt ? drawing?.cards[shownAt]?.box : undefined
  const waits = view.asked !== ""
  const { width } = size
  const [boxX, boxY, boxWidth, boxHeight] = [
    box?.x ?? 0,
    box?.y ?? 0,
    box?.width ?? 0,
    box?.height ?? 0,
  ]
  const present = box !== undefined
  useEffect(() => {
    if (!follow || !present) return
    // What pops on the right of the step is in view too.
    const x = boxX + (boxWidth + (width > 700 ? LIVE / 2 : 0)) / 2
    void underWay(
      flow.setCenter(x, boxY + boxHeight / 2, {
        zoom: CLOSE,
        duration: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? 0
          : 600,
      })
    )
  }, [
    follow,
    present,
    arrival,
    waits,
    boxX,
    boxY,
    boxWidth,
    boxHeight,
    width,
    flow,
  ])
  const actionsOf = (id: string) =>
    run.visits.filter((v) => v.step === id).flatMap((v) => v.actions)
  const live = steps[at ?? ""] === StepState.WORKING
  const step = workflow?.steps.find((s) => s.id === opened)
  const child = run.visits.findLast((v) => v.step === opened)?.child
  const reveal = (id: string) => {
    setFollow(false)
    const hidden = workflow?.groups.find(
      (g) => g.folded && g.steps.includes(id)
    )
    if (hidden) onFold({ ...folded, [hidden.id]: false })
    setOpened(id)
    // Once its group is open.
    setTimeout(
      () =>
        void underWay(
          flow.fitView({
            nodes: [{ id }],
            duration: 500,
            maxZoom: CLOSE,
            padding: 0.3,
          })
        ),
      hidden ? 150 : 0
    )
  }
  const { nodes, edges } = useComings<FlowNode, FlowLink>(
    {
      nodes:
        workflow && drawing
          ? [
              ...groupNodes(workflow, drawing, boxes, (g, inside) => {
                const here = inside.find((s) => s.id === at)
                return {
                  state: steps[g.id],
                  states: steps,
                  at: here?.name,
                  asked: here && view.asked,
                  live: here !== undefined && live && g.folded,
                  actions: here && actionsOf(here.id),
                }
              }),
              ...stepNodes(workflow, drawing, boxes, (s) => ({
                state: steps[s.id],
                asked: s.id === at ? view.asked : undefined,
                live: s.id === at && live,
                actions: actionsOf(s.id),
                document: run.documents.findLast((d) => d.step === s.id),
                run: run.id,
              })),
            ]
          : [],
      edges: drawing ? links(drawing) : [],
    },
    drawing
  )
  if (!workflow || !drawing) return null
  return (
    <>
      <GroupTools value={{ fold: (id, on) => onFold({ ...folded, [id]: on }) }}>
        <ReactFlow
          aria-label="Map of the run"
          nodes={nodes}
          edges={edges}
          onlyRenderVisibleElements
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          nodesFocusable
          edgesFocusable={false}
          minZoom={MIN_ZOOM}
          maxZoom={MAX_ZOOM}
          onMove={markZoom}
          panOnScroll
          onNodeClick={(_, n) => {
            if (n.type !== "step") {
              if (n.id === shownAt && waits) showRequest()
              return
            }
            if (n.id === at && waits) showRequest()
            else setOpened(n.id === opened ? undefined : n.id)
          }}
          onPaneClick={() => setOpened(undefined)}
          onMoveStart={(e) => e && setFollow(false)}
        >
          <Dots />
          <Zoom maxZoom={MAX_ZOOM} onFitView={() => setFollow(false)} />
          {waits && box && !follow && (
            <Beacon
              box={box}
              size={size}
              asked={view.asked}
              onGo={() => setFollow(true)}
            />
          )}
        </ReactFlow>
      </GroupTools>
      <div className="absolute top-4 left-4 flex gap-2">
        <Find steps={workflow.steps} onPick={reveal} />
        {!follow && at && (
          <Button
            variant="secondary"
            className="animate-in duration-200 fade-in"
            onClick={() => setFollow(true)}
          >
            <LocateFixed />
            Follow Claude
          </Button>
        )}
      </div>
      {step && (
        <Moving key={step.id}>
          <StepHistory
            step={step}
            actions={actionsOf(step.id)}
            onClose={() => setOpened(undefined)}
            onOpenRun={child ? () => go({ name: "run", id: child }) : undefined}
          />
        </Moving>
      )}
    </>
  )
}

export function RunMap(props: Props) {
  const [size, setSize] = useState<Size>()
  const measure = (box: HTMLDivElement) => {
    const watch = new ResizeObserver(([{ contentRect }]) =>
      setSize({ width: contentRect.width, height: contentRect.height })
    )
    watch.observe(box)
    return () => watch.disconnect()
  }
  return (
    <div ref={measure} className="relative min-h-0 min-w-0">
      {size && (
        <ReactFlowProvider>
          <Obstacles>
            <Map {...props} size={size} />
          </Obstacles>
        </ReactFlowProvider>
      )}
    </div>
  )
}
