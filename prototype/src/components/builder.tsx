import {
  Background,
  BackgroundVariant,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type NodeChangeset,
  type XYPosition,
} from "@xyflow/react"
import {
  Download,
  Folder,
  LayoutGrid,
  MessageSquare,
  MoreHorizontal,
  Play,
  Redo2,
  Trash2,
  TriangleAlert,
  Undo2,
} from "lucide-react"
import {
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type DragEvent,
} from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { groupAt, moveGroup, visible } from "@/lib/groups"
import { useStore } from "@/lib/store"
import { cn } from "@/lib/utils"
import {
  connect,
  exportJson,
  problems,
  type FlowNode,
  type Kind,
  type Workflow,
  place,
  type Problem,
} from "@/lib/workflow"
import { EdgeTools, FlowEdgeView, Obstacles } from "./flow/edge"
import { FolderTools, folderNode, FolderView } from "./flow/folder"
import { addable, DRAG, palette } from "./flow/kinds"
import { CardNode, Problems } from "./flow/node"
import { TooltipProvider } from "@/components/ui/tooltip"
import { About } from "./flow/about"
import { Find, markZoom } from "./flow/find"
import { MIN_ZOOM, Zoom } from "./flow/zoom"
import { Picker } from "./flow/picker"
import { Inspector } from "./inspector"
import { Assistant } from "./assistant"
import { TopBar } from "./shell"

export const nodeTypes = { card: CardNode, folder: FolderView }
export const edgeTypes = { flow: FlowEdgeView }
const { fold, renameGroup, ungroup } = useStore.getState()
const folderTools = { toggle: fold, rename: renameGroup, ungroup }
type Link = { from: string; handle: string } | { edge: string }
type Picking = { x: number; y: number; at: XYPosition; link?: Link }

function IconAction({
  label,
  keys,
  ...props
}: { label: string; keys?: string } & React.ComponentProps<typeof Button>) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={label} {...props} />
      </TooltipTrigger>
      <TooltipContent>
        {label}
        {keys && <span className="ml-2 opacity-60">{keys}</span>}
      </TooltipContent>
    </Tooltip>
  )
}

const under = (x: number, y: number, selector: string) =>
  document
    .elementsFromPoint(x, y)
    .map((el) => el.closest<HTMLElement>(selector))
    .find(Boolean)?.dataset.id

function Editor({ workflow }: { workflow: Workflow }) {
  const { nodes, edges, groups } = workflow
  const {
    setGraph,
    edit,
    record,
    undo,
    redo,
    addNode,
    tidy,
    rename,
    duplicate,
    removeWorkflow,
    go,
    regroup,
    group,
    fold,
  } = useStore.getState()
  const workflows = useStore((s) => s.workflows)
  const past = useStore((s) => s.past.length)
  const future = useStore((s) => s.future.length)
  const arranging = useStore((s) => s.arranging)
  const fresh = useStore((s) => s.fresh)
  const flow = useReactFlow()
  const [talking, setTalking] = useState(() => window.innerWidth >= 1024)
  // Brings what Claude just added into view.
  useEffect(() => {
    if (!fresh.length) return
    const t = setTimeout(
      () =>
        void flow.fitView({
          nodes: fresh.map((id) => ({ id })),
          duration: 500,
          maxZoom: 0.9,
        }),
      60
    )
    return () => clearTimeout(t)
  }, [fresh, flow])
  const [picking, setPicking] = useState<Picking>()
  const [hovered, setHovered] = useState<string>()
  const [over, setOver] = useState<string>()
  // Same problems, same list: moving a step must not redraw all the others.
  const found = JSON.stringify(problems({ nodes, edges }, workflows))
  const trouble = useMemo(() => JSON.parse(found) as Problem[], [found])
  const selected = nodes.filter((n) => n.selected)
  const drawn = useMemo(() => {
    const shown = visible({ nodes, edges, groups })
    const arrival = (...ids: string[]) => {
      const turn = Math.max(...ids.map((id) => fresh.indexOf(id)))
      return (
        turn >= 0 && {
          className: "fresh",
          style: { "--wait": `${turn * 140}ms` } as CSSProperties,
        }
      )
    }
    const folders = (groups ?? []).map((g) =>
      folderNode(
        g,
        {
          over: g.id === over,
          steps: nodes.filter((n) => g.nodes.includes(n.id)).map((n) => n.data),
        },
        true
      )
    )
    return {
      nodes: [
        ...folders,
        ...shown.nodes.map((n) => {
          const extra = arrival(n.id)
          return extra ? { ...place(n), ...extra } : place(n)
        }),
      ],
      edges: shown.edges.map((e) => {
        const extra = arrival(e.source, e.target)
        return extra ? { ...e, ...extra } : e
      }),
    }
  }, [nodes, edges, groups, over, fresh])

  useEffect(() => {
    const chosen = () =>
      useStore
        .getState()
        .workflows.find((w) => w.id === workflow.id)!
        .nodes.filter((n) => n.selected)
        .map((n) => n.id)
    const onKey = (e: KeyboardEvent) => {
      if (
        (e.target as HTMLElement).closest("input,textarea,[role=dialog]") ||
        !(e.metaKey || e.ctrlKey)
      )
        return
      const key = e.key.toLowerCase()
      if (key === "z") {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      }
      if (key === "d") {
        e.preventDefault()
        duplicate(chosen())
      }
      if (key === "g") {
        e.preventDefault()
        if (chosen().length > 0) group(chosen())
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [workflow.id, undo, redo, duplicate, group])

  const tools = {
    hovered,
    hover: setHovered,
    insert: (edge: string, x: number, y: number) =>
      setPicking({
        x,
        y,
        at: flow.screenToFlowPosition({ x: x - 109, y: y - 40 }),
        link: { edge },
      }),
    remove: (edge: string) =>
      edit(({ edges }) => ({ edges: edges.filter((e) => e.id !== edge) })),
  }

  const drop = (e: DragEvent) => {
    const kind = e.dataTransfer.getData(DRAG) as Kind | "group"
    if (!kind) return
    e.preventDefault()
    if (kind === "group")
      return group(
        [],
        flow.screenToFlowPosition({ x: e.clientX - 100, y: e.clientY - 24 })
      )
    const edge = under(e.clientX, e.clientY, ".react-flow__edge")
    addNode(
      kind,
      flow.screenToFlowPosition({ x: e.clientX - 100, y: e.clientY - 24 }),
      edge ? { edge } : undefined
    )
    setHovered(undefined)
  }
  const addInView = (kind: Kind | "group") => {
    const box = document.querySelector(".react-flow")!.getBoundingClientRect()
    const shift = ((nodes.length + (groups?.length ?? 0)) % 5) * 24
    const at = flow.screenToFlowPosition({
      x: box.x + box.width / 2 - 100 + shift,
      y: box.y + box.height / 2 - 40 + shift,
    })
    if (kind === "group") group([], at)
    else addNode(kind, at)
  }
  const openOnStart = () => {
    const { x, y } = nodes.find((n) => n.data.kind === "start")!.position
    const height = document.querySelector(".react-flow")!.clientHeight
    void flow.setCenter(x + 84, y + (height / 2 - 48) / 0.8, { zoom: 0.8 })
  }
  const show = (id: string) => {
    const folded = groups?.find((g) => g.folded && g.nodes.includes(id))
    if (folded) fold(folded.id)
    setGraph(({ nodes }) => ({
      nodes: nodes.map((n) => ({ ...n, selected: n.id === id })),
    }))
    // Two frames: its group unfolds and the settings take their place first.
    requestAnimationFrame(() =>
      requestAnimationFrame(
        () => void flow.fitView({ nodes: [{ id }], duration: 400, maxZoom: 1 })
      )
    )
  }
  const download = () => {
    const a = document.createElement("a")
    a.href = URL.createObjectURL(
      new Blob([exportJson(workflow)], { type: "application/json" })
    )
    a.download = `${workflow.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "workflow"}.json`
    a.click()
    URL.revokeObjectURL(a.href)
    toast.success("Workflow exported")
  }

  return (
    <>
      <TopBar>
        <input
          aria-label="Workflow name"
          value={workflow.name}
          onChange={(e) => rename({ name: e.target.value })}
          className="field-sizing-content max-w-80 min-w-24 rounded-md px-2 py-1 text-sm font-medium outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        />
        <div className="ml-auto flex items-center gap-1">
          {trouble.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="text-you">
                  <TriangleAlert />
                  {trouble.length} to fix
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-80">
                {trouble.map((t) => (
                  <DropdownMenuItem
                    key={t.node + t.text}
                    onSelect={() => show(t.node)}
                    className="block"
                  >
                    <span className="block font-medium">
                      {nodes.find((n) => n.id === t.node)?.data.name}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {t.text}
                    </span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button
            variant={talking ? "secondary" : "ghost"}
            aria-pressed={talking}
            onClick={() => setTalking(!talking)}
          >
            <MessageSquare />
            <span className="max-md:hidden">Build with Claude</span>
          </Button>
          <Find nodes={nodes} onPick={show} />
          <IconAction label="Undo" keys="⌘Z" disabled={!past} onClick={undo}>
            <Undo2 />
          </IconAction>
          <IconAction label="Redo" keys="⇧⌘Z" disabled={!future} onClick={redo}>
            <Redo2 />
          </IconAction>
          <IconAction label="Tidy up" onClick={tidy}>
            <LayoutGrid />
          </IconAction>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="More actions">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={download}>
                <Download />
                Export as JSON
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => removeWorkflow(workflow.id)}
              >
                <Trash2 />
                Delete workflow
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            className="ml-2"
            disabled={trouble.length > 0}
            onClick={() => go({ name: "home", workflow: workflow.id })}
          >
            <Play />
            Run it
          </Button>
        </div>
      </TopBar>
      <div className="relative flex min-h-0 flex-1">
        <Assistant
          open={talking}
          workflow={workflow}
          about={selected.length === 1 ? selected[0] : undefined}
          onShow={show}
          onClose={() => setTalking(false)}
        />
        <div className="relative min-w-0 flex-1">
          <EdgeTools value={tools}>
            <Problems value={trouble}>
              <FolderTools value={folderTools}>
                <ReactFlow
                  className={cn(arranging && "arranging")}
                  nodes={drawn.nodes}
                  onlyRenderVisibleElements
                  edges={drawn.edges}
                  nodeTypes={nodeTypes}
                  edgeTypes={edgeTypes}
                  onNodesChange={(c) =>
                    setGraph((graph) => {
                      const steps = c as unknown as NodeChangeset<FlowNode>
                      const next = {
                        ...graph,
                        nodes: steps.applyTo(graph.nodes),
                      }
                      return (graph.groups ?? []).reduce((g, { id }) => {
                        const to = c
                          .getForNode(id)
                          .find((x) => x.type === "position")?.position
                        return to ? moveGroup(g, id, to) : g
                      }, next)
                    })
                  }
                  onEdgesChange={(c) =>
                    setGraph(({ edges }) => ({ edges: c.applyTo(edges) }))
                  }
                  onNodeDragStart={record}
                  onSelectionDragStart={record}
                  onNodeDrag={(_, n) =>
                    setOver(
                      n.type === "card" ? groupAt(workflow, n)?.id : undefined
                    )
                  }
                  onNodeDragStop={(_, __, moved) => {
                    setOver(undefined)
                    regroup(moved.map((n) => n.id))
                  }}
                  onSelectionDragStop={(_, moved) =>
                    regroup(moved.map((n) => n.id))
                  }
                  onDelete={() => regroup([])}
                  onBeforeDelete={async () => {
                    record()
                    return true
                  }}
                  onConnect={(c) =>
                    edit(({ edges }) => ({
                      edges: connect(
                        edges,
                        c.source,
                        c.sourceHandle!,
                        c.target
                      ),
                    }))
                  }
                  onReconnect={(old, c) =>
                    edit(({ edges }) => ({
                      edges: connect(
                        edges.filter((e) => e.id !== old.id),
                        c.source,
                        c.sourceHandle!,
                        c.target
                      ),
                    }))
                  }
                  isValidConnection={(c) => c.source !== c.target}
                  onConnectEnd={(event, c) => {
                    if (
                      c.isValid ||
                      c.fromHandle?.type !== "source" ||
                      !c.fromNode
                    )
                      return
                    const { clientX: x, clientY: y } =
                      "changedTouches" in event
                        ? event.changedTouches[0]
                        : event
                    const link = {
                      from: c.fromNode.id,
                      handle: c.fromHandle.id!,
                    }
                    const target = under(x, y, ".react-flow__node")
                    if (nodes.some((n) => n.id === target) && target) {
                      // Dropping anywhere on a step is enough, no need to aim at its dot.
                      if (
                        target !== link.from &&
                        nodes.find((n) => n.id === target)?.data.kind !==
                          "start"
                      )
                        edit(({ edges }) => ({
                          edges: connect(edges, link.from, link.handle, target),
                        }))
                      return
                    }
                    setPicking({
                      x,
                      y,
                      at: flow.screenToFlowPosition({ x: x - 109, y }),
                      link,
                    })
                  }}
                  onEdgeMouseEnter={(_, e) => setHovered(e.id)}
                  onEdgeMouseLeave={() => setHovered(undefined)}
                  onDragOver={(e) => {
                    if (!e.dataTransfer.types.includes(DRAG)) return
                    e.preventDefault()
                    e.dataTransfer.dropEffect = "copy"
                    setHovered(under(e.clientX, e.clientY, ".react-flow__edge"))
                  }}
                  onDrop={drop}
                  connectionRadius={36}
                  connectionLineStyle={{
                    stroke: "var(--work)",
                    strokeWidth: 2.5,
                  }}
                  deleteKeyCode={["Backspace", "Delete"]}
                  zoomOnDoubleClick={false}
                  panOnScroll
                  snapToGrid
                  snapGrid={[8, 8]}
                  minZoom={MIN_ZOOM}
                  maxZoom={1.6}
                  onInit={openOnStart}
                  onMove={markZoom}
                >
                  <Background
                    variant={BackgroundVariant.Dots}
                    gap={24}
                    size={1.5}
                    color="color-mix(in oklch, var(--muted-foreground) 28%, transparent)"
                  />
                  <Zoom maxZoom={1.6} />
                  <MiniMap
                    pannable
                    zoomable
                    position="bottom-right"
                    className="max-md:hidden"
                    nodeBorderRadius={24}
                    nodeColor={(n) =>
                      n.zIndex === -1
                        ? "color-mix(in oklch, var(--muted-foreground) 15%, transparent)"
                        : "var(--muted-foreground)"
                    }
                    bgColor="var(--card)"
                    maskColor="color-mix(in oklch, var(--canvas) 70%, transparent)"
                  />
                  <Panel position="top-left">
                    <div
                      className="w-52 rounded-xl border bg-card p-1.5 shadow-lg"
                      role="toolbar"
                      aria-label="Steps to add"
                    >
                      <p className="px-2 pt-1 pb-1.5 text-xs text-muted-foreground">
                        Drag onto the canvas
                      </p>
                      <TooltipProvider
                        delayDuration={250}
                        skipDelayDuration={600}
                        disableHoverableContent
                      >
                        {([...addable, "group"] as const).map((k) => {
                          const { icon: Icon, label, tint } = palette[k]
                          return (
                            <About key={k} kind={k}>
                              <button
                                draggable
                                onClick={() => addInView(k)}
                                onDragStart={(e) => {
                                  e.dataTransfer.setData(DRAG, k)
                                  e.dataTransfer.effectAllowed = "copy"
                                }}
                                className="flex w-full cursor-grab items-center gap-2.5 rounded-lg p-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
                              >
                                <span
                                  className={`grid size-7 place-items-center rounded-md ${tint}`}
                                >
                                  <Icon className="size-4" />
                                </span>
                                {label}
                              </button>
                            </About>
                          )
                        })}
                      </TooltipProvider>
                    </div>
                  </Panel>
                  {selected.length > 1 && (
                    <Panel position="bottom-center">
                      <Button
                        variant="outline"
                        className="animate-in bg-popover shadow-lg duration-200 fade-in slide-in-from-bottom-2"
                        onClick={() => group(selected.map((n) => n.id))}
                      >
                        <Folder />
                        Group {selected.length} steps
                        <kbd className="ml-1 font-sans text-xs opacity-60">
                          ⌘G
                        </kbd>
                      </Button>
                    </Panel>
                  )}
                </ReactFlow>
              </FolderTools>
            </Problems>
          </EdgeTools>
        </div>
        {selected.length === 1 && (
          <Inspector
            key={selected[0].id}
            node={selected[0]}
            leads={Object.fromEntries(
              edges
                .filter((e) => e.source === selected[0].id)
                .map((e) => [
                  e.sourceHandle,
                  nodes.find((n) => n.id === e.target)?.data.name || "Untitled",
                ])
            )}
            trouble={trouble.filter((t) => t.node === selected[0].id)}
          />
        )}
      </div>
      {picking && (
        <Picker
          x={picking.x}
          y={picking.y}
          onClose={() => setPicking(undefined)}
          onPick={(k) => {
            addNode(k, picking.at, picking.link)
            setPicking(undefined)
          }}
        />
      )}
    </>
  )
}

export const Builder = ({ workflow }: { workflow: Workflow }) => (
  <ReactFlowProvider key={workflow.id}>
    <Obstacles>
      <Editor workflow={workflow} />
    </Obstacles>
  </ReactFlowProvider>
)
