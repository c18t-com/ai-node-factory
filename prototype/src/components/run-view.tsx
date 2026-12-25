import {
  Background,
  BackgroundVariant,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from "@xyflow/react"
import { ArrowLeft, LocateFixed, Pause, Play, Trash2 } from "lucide-react"
import { useEffect, useMemo, useState, type CSSProperties } from "react"
import { Button } from "@/components/ui/button"
import { statusOf, summary, title, type Run } from "@/lib/run"
import { frame, settle, visible } from "@/lib/groups"
import { useStore } from "@/lib/store"
import { nodeHeight, nodeWidth, place, type Status } from "@/lib/workflow"
import { edgeTypes, nodeTypes } from "./builder"
import { History } from "./flow/activity"
import { Obstacles } from "./flow/edge"
import { FolderTools, folderNode } from "./flow/folder"
import { Find, markZoom } from "./flow/find"
import { MIN_ZOOM, Zoom } from "./flow/zoom"
import { StatusDot, TopBar } from "./shell"
import { DocView } from "./doc-view"
import { Files } from "./doc-card"
import { Talk } from "./talk"

function Canvas({ run }: { run: Run }) {
  const flow = useReactFlow()
  const { runs, go, fold } = useStore()
  const folders = useMemo(() => ({ toggle: fold }), [fold])
  const [follow, setFollow] = useState(true)
  const [opened, setOpened] = useState<string>()
  const node = run.workflow.nodes.find((n) => n.id === opened)
  const started = runs.find((r) => opened && r.id === run.children?.[opened])
  const byStep = useMemo(
    () => Map.groupBy(run.history, (a) => a.node),
    [run.history]
  )
  const nodes = useMemo(
    () =>
      run.workflow.nodes.map((n) =>
        place({
          ...n,
          selected: false,
          // What pops beside a step must cover its neighbours.
          zIndex:
            n.id === run.at
              ? 2
              : run.docs?.some((d) => d.node === n.id)
                ? 1
                : 0,
          data: {
            ...n.data,
            // Its workflow needs an answer: so does this step.
            status:
              n.id === run.at &&
              runs.find((r) => r.id === run.children?.[n.id])?.state === "you"
                ? ("you" as const)
                : statusOf(run, n.id),
            doing: n.id === run.at && !run.paused ? run.doing : undefined,
            history: byStep.get(n.id),
            doc: run.docs?.findLast((d) => d.node === n.id),
          },
        })
      ),
    [run, runs, byStep]
  )
  const links = useMemo(
    () =>
      run.workflow.edges.map((e) => ({
        ...e,
        selected: false,
        data: {
          state:
            e.id === run.moving
              ? ("moving" as const)
              : run.trail.includes(e.id)
                ? ("done" as const)
                : ("idle" as const),
        },
      })),
    [run]
  )
  const { groups } = run.workflow
  const drawn = useMemo(() => {
    // Steps grow as Claude works: so do the frames around them.
    const graph = settle({ nodes, edges: links, groups })
    const shown = visible(graph)
    const folders = (graph.groups ?? []).map((g) => {
      const steps = nodes.filter((n) => g.nodes.includes(n.id))
      const here = steps.find((n) => n.id === run.at)
      const is = (s: Status) => steps.some((n) => n.data.status === s)
      return folderNode(
        g,
        {
          steps: steps.map((n) => n.data),
          status:
            here && !run.moving
              ? here.data.status
              : is("todo")
                ? "todo"
                : is("done")
                  ? "done"
                  : "skipped",
          at: here?.data.name,
          doing: here?.data.doing,
          history: here?.data.history,
        },
        false
      )
    })
    return { nodes: [...folders, ...shown.nodes], edges: shown.edges }
  }, [nodes, links, groups, run.at, run.moving])
  const target = run.moving
    ? run.workflow.edges.find((e) => e.id === run.moving)!.target
    : run.at
  useEffect(() => {
    if (!follow) return
    const { position, data } = run.workflow.nodes.find((n) => n.id === target)!
    const card = run.workflow.groups?.find(
      (g) => g.folded && g.nodes.includes(target)
    )
    const { x, y, w, h } = card
      ? frame(card)
      : { ...position, w: nodeWidth(data), h: nodeHeight(data) }
    const t = setTimeout(
      () => flow.setCenter(x + w / 2, y + h / 2, { zoom: 0.9, duration: 700 }),
      50
    )
    return () => clearTimeout(t)
  }, [follow, target, run.workflow, flow])
  return (
    <div className="relative min-h-0">
      <FolderTools value={folders}>
        <ReactFlow
          nodes={drawn.nodes}
          edges={drawn.edges}
          onlyRenderVisibleElements
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          minZoom={MIN_ZOOM}
          onMove={markZoom}
          maxZoom={1.4}
          panOnScroll
          onNodeClick={(_, n) =>
            n.type === "card" && setOpened(n.id === opened ? undefined : n.id)
          }
          onPaneClick={() => setOpened(undefined)}
          onMoveStart={(e) => e && setFollow(false)}
        >
          <Background
            variant={BackgroundVariant.Dots}
            gap={24}
            size={1.5}
            color="color-mix(in oklch, var(--muted-foreground) 28%, transparent)"
          />
          <Zoom maxZoom={1.4} onFitView={() => setFollow(false)} />
        </ReactFlow>
      </FolderTools>
      <div className="absolute top-4 left-4 flex gap-2">
        <Find
          nodes={run.workflow.nodes}
          onPick={(id) => {
            setFollow(false)
            const folded = groups?.find((g) => g.folded && g.nodes.includes(id))
            if (folded) fold(folded.id)
            setOpened(id)
          }}
        />
        {!follow && (
          <Button variant="secondary" onClick={() => setFollow(true)}>
            <LocateFixed />
            Follow Claude
          </Button>
        )}
      </div>
      {node && (
        <History
          key={node.id}
          node={node}
          actions={byStep.get(node.id) ?? []}
          onClose={() => setOpened(undefined)}
          onOpen={started && (() => go({ name: "run", id: started.id }))}
        />
      )}
    </div>
  )
}

export function RunView({ run }: { run: Run }) {
  const { pause, removeRun, go } = useStore.getState()
  const doc = useStore(
    (s) =>
      s.page.name === "run" &&
      run.docs?.find((d) => d.path === (s.page as { doc?: string }).doc)
  )
  const talk = useStore((s) => s.talk)
  const parent = useStore((s) => s.runs.find((r) => r.id === run.parent))
  return (
    <>
      <TopBar>
        {parent && (
          <Button
            variant="ghost"
            onClick={() => go({ name: "run", id: parent.id })}
          >
            <ArrowLeft />
            {title(parent)}
          </Button>
        )}
        <StatusDot run={run} />
        <h1 className="truncate text-sm font-medium">{title(run)}</h1>
        <span className="truncate text-sm text-muted-foreground max-md:hidden">
          {run.workflow.name}, {summary(run).toLowerCase()}
        </span>
        <div className="ml-auto flex gap-1">
          <Files docs={run.docs ?? []} />
          {run.state !== "done" && (
            <Button variant="outline" onClick={() => pause(run.id)}>
              {run.paused ? (
                <>
                  <Play />
                  Resume
                </>
              ) : (
                <>
                  <Pause />
                  Pause
                </>
              )}
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label="Delete this run"
            onClick={() => removeRun(run.id)}
          >
            <Trash2 />
          </Button>
        </div>
      </TopBar>
      <div
        style={{ "--talk": `${talk}px` } as CSSProperties}
        className="relative grid min-h-0 flex-1 grid-cols-[var(--talk)_minmax(0,1fr)] max-lg:grid-cols-1 max-lg:grid-rows-[minmax(0,1fr)_40vh]"
      >
        <Talk run={run} />
        <ReactFlowProvider>
          <Obstacles>
            <Canvas run={run} />
          </Obstacles>
        </ReactFlowProvider>
        {doc && <DocView key={doc.path} doc={doc} run={run} />}
      </div>
    </>
  )
}
