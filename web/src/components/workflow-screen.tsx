import {
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type NodeChangeset,
} from "@xyflow/react"
import {
  Copy,
  Download,
  Folder,
  LayoutGrid,
  MessageSquare,
  MoreHorizontal,
  Play,
  Redo2,
  SlidersHorizontal,
  Trash2,
  TriangleAlert,
  Undo2,
} from "lucide-react"
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ComponentProps,
  type DragEvent,
  type Ref,
} from "react"
import { toast } from "sonner"
import { useStore } from "zustand"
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
import { Changed } from "@/gen/factory/v1/conversation_pb"
import type { Step, Workflow } from "@/gen/factory/v1/workflow_pb"
import {
  SaveState,
  type WatchWorkflowResponse,
} from "@/gen/factory/v1/workflow_service_pb"
import { go, to } from "@/lib/address"
import { newGesture, openWorkflow, type Editor } from "@/lib/editor"
import { underWay } from "@/lib/under-way"
import { send, workflows } from "@/lib/server"
import { useFrozen } from "@/lib/session"
import type { Tile } from "@/lib/steps"
import { Assistant } from "./assistant"
import { Find, markZoom } from "./flow/find"
import { useComings, useGlide } from "./flow/glide"
import {
  groupNodes,
  links,
  stepNodes,
  type Boxes,
  type FlowLink,
  type FlowNode,
} from "./flow/graph"
import { GroupTools } from "./flow/group-card"
import { LinkTools, Obstacles } from "./flow/link"
import { DRAG, Palette } from "./flow/palette"
import { Picker, type StepTile } from "./flow/picker"
import { MIN_ZOOM, Zoom } from "./flow/zoom"
import { Actions, Banner, Notice, TopBar } from "./frame"
import { Dots, edgeTypes, nodeTypes } from "./run-map"
import { Settings, useSettingsWidth, WorkflowSettings } from "./settings"
import { chooseWorkflow, deleteWorkflow } from "./workflows"

const MAX_ZOOM = 1.6
const GRID = 8
/** From the pointer to the corner of the step that it holds. */
const HELD = { x: 100, y: 24 }
const LEAVING = 200
const isSmall = () => matchMedia("(width < 64rem)").matches
const isStill = () => matchMedia("(prefers-reduced-motion: reduce)").matches

type Place = { x: number; y: number }
type Output = { step: string; output: string }
type From = { case: "on" | "after"; value: Output }
type Picking = Place & { at: Place; from: From }

const onGrid = ({ x, y }: Place) => ({
  x: Math.round(x / GRID) * GRID,
  y: Math.round(y / GRID) * GRID,
})

const under = (x: number, y: number, selector: string) =>
  document
    .elementsFromPoint(x, y)
    .map((el) => el.closest<HTMLElement>(selector))
    .find(Boolean)?.dataset.id

function IconAction({
  label,
  keys,
  ...props
}: { label: string; keys?: string } & ComponentProps<typeof Button>) {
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

/** Says that the work is not on the disk, and what the developer can do about it. */
function SaveBanner({ id, state }: { id: string; state: SaveState }) {
  return (
    <Banner>
      {state === SaveState.CHANGED_ELSEWHERE && (
        <>
          <TriangleAlert className="size-4 shrink-0 text-you" />
          <span className="flex-1">
            This workflow was changed in another session. Your changes are not
            saved.
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void send(workflows.loadOtherVersion({ id }))}
          >
            Load the other version
          </Button>
          <Button
            size="sm"
            onClick={async () => {
              const copy = await send(workflows.keepAsCopy({ id }))
              if (copy) go({ name: "workflow", id: copy.id })
            }}
          >
            <Copy />
            Keep mine as a copy
          </Button>
        </>
      )}
    </Banner>
  )
}

async function download({ id, name }: Workflow) {
  const exported = await send(workflows.exportWorkflow({ id }))
  if (!exported) return
  const a = document.createElement("a")
  a.href = URL.createObjectURL(
    new Blob([new Uint8Array(exported.file)], { type: "application/json" })
  )
  a.download = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "workflow"}.json`
  a.click()
  URL.revokeObjectURL(a.href)
  toast.success("Workflow exported")
}

function Bar({
  editor,
  workflow,
  view,
  isTalking,
  onTalk,
  settings,
  isSetting,
  onSet,
  onShow,
}: {
  editor: Editor
  workflow: Workflow
  view: WatchWorkflowResponse
  isTalking: boolean
  onTalk: () => void
  /** The button that opens the settings. */
  settings: Ref<HTMLButtonElement>
  isSetting: boolean
  onSet: () => void
  onShow: (step: string) => void
}) {
  const [gesture, setGesture] = useState("")
  const { id, name, steps } = workflow
  const { problems } = view
  return (
    <TopBar>
      <h1 className="sr-only">{name || "Untitled"}</h1>
      <Actions>
        <input
          aria-label="Workflow name"
          value={name}
          placeholder="Untitled"
          onFocus={() => setGesture(newGesture())}
          onChange={(e) => void editor.rename(e.target.value, gesture)}
          className="field-sizing-content max-w-80 min-w-24 shrink rounded-md px-2 py-1 text-sm font-medium outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        />
        <Button
          ref={settings}
          variant={isSetting ? "secondary" : "ghost"}
          aria-pressed={isSetting}
          onClick={onSet}
        >
          <SlidersHorizontal />
          <span className="max-md:sr-only">Settings</span>
        </Button>
      </Actions>
      <span role="status" className="text-sm whitespace-nowrap text-you">
        {view.saveState === SaveState.NOT_SAVED && (
          <span className="animate-in duration-200 fade-in">Not saved</span>
        )}
      </span>
      <div className="ml-auto flex items-center gap-1">
        {problems.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                className="animate-in text-you duration-200 fade-in"
              >
                <TriangleAlert />
                {problems.length} to fix
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-80">
              {problems.map((p) => (
                <DropdownMenuItem
                  key={p.stepId + p.text}
                  onSelect={() => onShow(p.stepId)}
                  className="block"
                >
                  <span className="block font-medium">
                    {steps.find((s) => s.id === p.stepId)?.name || "Untitled"}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {p.text}
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Button
          variant={isTalking ? "secondary" : "ghost"}
          aria-pressed={isTalking}
          onClick={onTalk}
        >
          <MessageSquare />
          <span className="max-md:sr-only">Build with Claude</span>
        </Button>
        <Find steps={steps} onPick={onShow} />
        <Actions>
          <IconAction
            label="Undo"
            keys="⌘Z"
            disabled={!view.canUndo}
            onClick={editor.undo}
          >
            <Undo2 />
          </IconAction>
          <IconAction
            label="Redo"
            keys="⇧⌘Z"
            disabled={!view.canRedo}
            onClick={editor.redo}
          >
            <Redo2 />
          </IconAction>
          <IconAction
            label="Tidy up"
            onClick={() => void editor.edit({ case: "tidy", value: {} })}
          >
            <LayoutGrid />
          </IconAction>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="More actions">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => void download(workflow)}>
                <Download />
                Export as JSON
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => {
                  go({ name: "workflows" })
                  void deleteWorkflow(id, name)
                }}
              >
                <Trash2 />
                Delete workflow
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            className="ml-2"
            disabled={problems.length > 0}
            onClick={() => chooseWorkflow(id)}
          >
            <Play />
            Run it
          </Button>
        </Actions>
      </div>
    </TopBar>
  )
}

/** Keeps the settings on screen while they go away. */
function SettingsPanel({
  of,
  uses,
  ...props
}: Omit<ComponentProps<typeof Settings>, "step" | "uses" | "isLeaving"> & {
  of: Step | "workflow" | undefined
  uses: WatchWorkflowResponse["uses"]
}) {
  const [last, setLast] = useState(of)
  if (of && of !== last) setLast(of)
  useEffect(() => {
    if (of) return
    const timer = setTimeout(() => setLast(undefined), LEAVING)
    return () => clearTimeout(timer)
  }, [of])
  const shown = of ?? last
  if (!shown) return null
  if (shown === "workflow")
    return <WorkflowSettings isLeaving={!of} {...props} />
  return (
    <Settings
      key={shown.id}
      step={shown}
      uses={uses[shown.id]}
      isLeaving={!of}
      {...props}
    />
  )
}

function Canvas({
  editor,
  workflow,
  view,
}: {
  editor: Editor
  workflow: Workflow
  view: WatchWorkflowResponse
}) {
  const { drawing, problems, conversation } = view
  const flow = useReactFlow<FlowNode, FlowLink>()
  const frozen = useFrozen()
  const area = useRef<HTMLDivElement>(null)
  const settings = useSettingsWidth()
  const settingsButton = useRef<HTMLButtonElement>(null)
  const [isSetting, setIsSetting] = useState(false)
  const { boxes, glide } = useGlide(drawing)
  const [selected, setSelected] = useState<string[]>([])
  const [selectedLinks, setSelectedLinks] = useState<string[]>([])
  const [hovered, setHovered] = useState<string>()
  const [over, setOver] = useState<string>()
  const [picking, setPicking] = useState<Picking>()
  const [going, setGoing] = useState<string>()
  const [naming, setNaming] = useState("")
  const [isTalking, setIsTalking] = useState(() => !isSmall())

  const last = conversation?.messages.at(-1)
  const brought = (last?.changes ?? [])
    .filter((c) => c.changed === Changed.ADDED)
    .map((c) => c.step)

  const chosen = workflow.steps.filter((s) => selected.includes(s.id))
  const only = chosen.length === 1 ? chosen[0] : undefined
  if (only && isSetting) setIsSetting(false)
  const problemsOf = (id: string) =>
    problems.filter((p) => p.stepId === id).map((p) => p.text)
  // A folded group stands for the steps inside.
  const withLinks = [
    ...selected,
    ...workflow.groups
      .filter((g) => g.folded && g.steps.some((id) => selected.includes(id)))
      .map((g) => g.id),
  ]
  const now = {
    nodes: drawing
      ? [
          ...groupNodes(workflow, drawing, boxes, (g) => ({
            over: g.id === over,
          })),
          ...stepNodes(workflow, drawing, boxes, (s) => ({
            problems: problemsOf(s.id),
            uses: view.uses[s.id],
          })).map((n) => ({ ...n, selected: selected.includes(n.id) })),
        ]
      : [],
    edges: drawing
      ? links(drawing).map((l) => {
          const isSelected = selectedLinks.includes(l.id)
          const highlighted =
            withLinks.includes(l.source) || withLinks.includes(l.target)
          return {
            ...l,
            selected: isSelected,
            zIndex: l.id === hovered ? 2 : isSelected || highlighted ? 1 : 0,
            data: { ...l.data, highlighted },
          }
        })
      : [],
  }
  const { nodes, edges } = useComings<FlowNode, FlowLink>(now, drawing, brought)

  const add = async (tile: Tile, at: Place | undefined, from?: From) => {
    const position = at && onGrid(at)
    const done = await editor.edit(
      tile === "group"
        ? { case: "addGroup", value: { at: position } }
        : {
            case: "addStep",
            value: {
              step: {
                kind: { case: tile, value: {} } as Step["kind"],
                position,
              },
              link: from,
            },
          }
    )
    if (done && tile !== "group") setSelected(done.added)
  }
  const group = () => {
    if (chosen.length === 0) return
    setSelected([])
    void editor.edit({
      case: "addGroup",
      value: { steps: chosen.map((s) => s.id) },
    })
  }
  const duplicate = async () => {
    const done = await editor.edit({
      case: "duplicate",
      value: { ids: chosen.map((s) => s.id) },
    })
    if (done?.added.length) setSelected(done.added)
  }
  const remove = (steps: string[], removed: string[] = []) => {
    const gesture = newGesture()
    for (const id of removed) {
      const link = workflow.links.find((l) => `${l.from}.${l.output}` === id)
      if (link) void editor.link(link.from, link.output, "", gesture)
    }
    if (steps.length > 0)
      void editor.edit({ case: "remove", value: { ids: steps } }, gesture)
  }
  const outputOf = (link: string): Output | undefined => {
    const found = edges.find((e) => e.id === link)
    return found && { step: found.source, output: found.sourceHandle ?? "" }
  }

  /** Brings a step into the part of the canvas that no panel covers. */
  const show = (id: string) => {
    const folded = workflow.groups.find((g) => g.folded && g.steps.includes(id))
    if (folded)
      void editor.edit({
        case: "setGroup",
        value: { id: folded.id, folded: false },
      })
    setSelected([id])
    setGoing(id)
  }
  const target = going ? drawing?.cards[going]?.box : undefined
  const goTo = useEffectEvent(({ x, y, width, height }: Boxes[string]) => {
    if (!area.current) return
    const covered = isSmall() ? settings.width : 0
    const free = area.current.clientWidth - covered
    const zoom = Math.min(1, (free - 48) / width)
    void underWay(
      flow.setViewport(
        {
          x: free / 2 - (x + width / 2) * zoom,
          y: area.current.clientHeight / 2 - (y + height / 2) * zoom,
          zoom,
        },
        {
          duration: isStill() ? 0 : 400,
        }
      )
    )
    setGoing(undefined)
  })
  useEffect(() => {
    if (target) goTo(target)
  }, [target])

  // What Claude has just added comes into view.
  const seen = useRef(last?.id)
  const isHere = brought.every((id) => drawing?.cards[id])
  const showBrought = useEffectEvent(() => {
    if (last?.id === seen.current) return
    seen.current = last?.id
    if (brought.length > 0)
      void underWay(
        flow.fitView({
          nodes: brought.map((id) => ({ id })),
          duration: isStill() ? 0 : 500,
          maxZoom: 0.9,
        })
      )
  })
  useEffect(() => {
    if (isHere) showBrought()
  }, [last?.id, isHere])

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    const isElsewhere =
      e.target instanceof Element &&
      e.target.closest("input,textarea,[role=dialog]")
    if (frozen || isElsewhere || !(e.metaKey || e.ctrlKey)) return
    const act = {
      z: () => (e.shiftKey ? editor.redo() : editor.undo()),
      d: duplicate,
      g: group,
    }[e.key.toLowerCase()]
    if (!act) return
    e.preventDefault()
    void act()
  })
  useEffect(() => {
    const listen = (e: KeyboardEvent) => onKey(e)
    window.addEventListener("keydown", listen)
    return () => window.removeEventListener("keydown", listen)
  }, [])

  const drop = async (
    places: Record<string, Place>,
    gesture: string,
    hold: number
  ) => {
    setOver(undefined)
    const done = await editor.edit({ case: "move", value: { places } }, gesture)
    if (done) await editor.shown(done.version)
    glide.release(hold)
  }
  const onNodesChange = (changes: NodeChangeset<FlowNode>) => {
    const next = new Set(selected)
    const moved: Record<string, Place> = {}
    let isOver = false
    for (const { id } of nodes)
      for (const c of changes.getForNode(id)) {
        if (c.type === "select") next[c.selected ? "add" : "delete"](id)
        if (c.type !== "position" || !c.position) continue
        moved[id] = c.position
        if (!c.dragging) isOver = true
      }
    if (next.size !== selected.length || selected.some((id) => !next.has(id)))
      setSelected([...next])
    const ids = Object.keys(moved)
    if (ids.length === 0) return
    const held: Boxes = {}
    const hold = (id: string, x: number, y: number) => {
      const box = glide.boxOf(id)
      if (box) held[id] = { ...box, x, y }
    }
    for (const id of ids) {
      const { x, y } = moved[id]
      // The steps of a group go with it.
      const from = glide.boxOf(id)
      for (const inside of workflow.groups.find((g) => g.id === id)?.steps ??
        []) {
        const box = glide.boxOf(inside)
        if (from && box) hold(inside, box.x + x - from.x, box.y + y - from.y)
      }
      hold(id, x, y)
    }
    const release = glide.hold(held)
    // Moves made with the arrows are undone together.
    if (isOver) void drop(moved, `move ${ids.join(" ")}`, release)
  }
  /** The group that a step would join, or stay in. */
  const groupUnder = (id: string) => {
    const box = glide.boxOf(id)
    if (!box) return
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    return workflow.groups.findLast((g) => {
      const frame = glide.boxOf(g.id)
      return (
        frame &&
        x > frame.x &&
        x < frame.x + frame.width &&
        y > frame.y &&
        y < frame.y + frame.height
      )
    })?.id
  }

  const addInView = (tile: Tile) => {
    const box = area.current?.getBoundingClientRect()
    if (!box) return
    void add(
      tile,
      flow.screenToFlowPosition({
        x: box.x + box.width / 2 - HELD.x,
        y: box.y + box.height / 2 - HELD.y,
      })
    )
  }
  const dropTile = (e: DragEvent) => {
    const tile = e.dataTransfer.getData(DRAG) as Tile | ""
    if (!tile) return
    e.preventDefault()
    setHovered(undefined)
    const link = under(e.clientX, e.clientY, ".react-flow__edge")
    const on = link && tile !== "group" ? outputOf(link) : undefined
    void add(
      tile,
      flow.screenToFlowPosition({
        x: e.clientX - HELD.x,
        y: e.clientY - HELD.y,
      }),
      on && { case: "on", value: on }
    )
  }
  const openOnStart = () => {
    const start = workflow.steps.find((s) => s.kind.case === "start")
    const box = start && drawing?.cards[start.id]?.box
    if (!box || !area.current) return
    const { clientWidth, clientHeight } = area.current
    const zoom = 0.8
    void flow.setViewport({
      x: clientWidth / 2 - (box.x + box.width / 2) * zoom,
      y: Math.min(48, clientHeight / 4) - box.y * zoom,
      zoom,
    })
  }
  const openSettings = () => {
    setSelected([])
    setIsSetting(true)
  }
  const close = () => {
    setSelected([])
    setIsSetting(false)
    if (isSetting) settingsButton.current?.focus()
    if (only)
      area.current
        ?.querySelector<HTMLElement>(`[data-id="${CSS.escape(only.id)}"]`)
        ?.focus()
  }

  return (
    <>
      <Bar
        editor={editor}
        workflow={workflow}
        view={view}
        isTalking={isTalking}
        onTalk={() => setIsTalking(!isTalking)}
        settings={settingsButton}
        isSetting={isSetting}
        onSet={isSetting ? close : openSettings}
        onShow={show}
      />
      <SaveBanner id={workflow.id} state={view.saveState} />
      <main className="relative flex min-h-0 flex-1">
        {conversation && (
          <Assistant
            open={isTalking}
            editor={editor}
            workflow={workflow}
            conversation={conversation}
            about={only}
            onShow={(step) => {
              if (isSmall()) setIsTalking(false)
              if (step) show(step)
              else openSettings()
            }}
            onClose={() => setIsTalking(false)}
          />
        )}
        <div ref={area} className="relative min-w-0 flex-1">
          <LinkTools
            value={
              frozen
                ? null
                : {
                    hovered,
                    hover: setHovered,
                    insert: (link, x, y) => {
                      const on = outputOf(link)
                      if (!on) return
                      setPicking({
                        x,
                        y,
                        at: flow.screenToFlowPosition({ x, y }),
                        from: { case: "on", value: on },
                      })
                    },
                    remove: (link) => remove([], [link]),
                  }
            }
          >
            <GroupTools
              value={{
                fold: (id, folded) =>
                  void editor.edit({ case: "setGroup", value: { id, folded } }),
                startNaming: () => setNaming(newGesture()),
                rename: (id, name) => void editor.renameGroup(id, name, naming),
                ungroup: (id) =>
                  void editor.edit({ case: "ungroup", value: id }),
              }}
            >
              <ReactFlow
                aria-label="Steps of the workflow"
                nodes={nodes}
                edges={edges}
                onlyRenderVisibleElements
                // The links say themselves which one is in front.
                elevateEdgesOnSelect={false}
                nodeTypes={nodeTypes}
                edgeTypes={edgeTypes}
                nodesDraggable={!frozen}
                nodesConnectable={!frozen}
                onNodesChange={onNodesChange}
                onNodeDrag={(_, node) =>
                  setOver(
                    node.type === "step" ? groupUnder(node.id) : undefined
                  )
                }
                onEdgesChange={(changes) =>
                  setSelectedLinks((before) => {
                    const next = new Set(before)
                    for (const { id } of edges)
                      for (const c of changes.getForEdge(id))
                        if (c.type === "select")
                          next[c.selected ? "add" : "delete"](id)
                    return [...next]
                  })
                }
                // The server removes them.
                onBeforeDelete={async (gone) => {
                  remove(
                    gone.nodes.map((n) => n.id),
                    gone.edges.filter((e) => e.selected).map((e) => e.id)
                  )
                  return false
                }}
                onConnect={(c) =>
                  void editor.link(c.source, c.sourceHandle ?? "", c.target)
                }
                onReconnect={(old, c) => {
                  const gesture = newGesture()
                  if (
                    old.source !== c.source ||
                    old.sourceHandle !== c.sourceHandle
                  )
                    void editor.link(
                      old.source,
                      old.sourceHandle ?? "",
                      "",
                      gesture
                    )
                  void editor.link(
                    c.source,
                    c.sourceHandle ?? "",
                    c.target,
                    gesture
                  )
                }}
                isValidConnection={(c) => c.source !== c.target}
                onConnectEnd={(event, c) => {
                  const { fromNode, fromHandle } = c
                  if (c.isValid || fromHandle?.type !== "source" || !fromNode)
                    return
                  const { clientX: x, clientY: y } =
                    "changedTouches" in event ? event.changedTouches[0] : event
                  const from = {
                    step: fromNode.id,
                    output: fromHandle.id ?? "",
                  }
                  const card = under(x, y, ".react-flow__node")
                  const step = workflow.steps.find((s) => s.id === card)
                  // Dropping anywhere on a step is enough, no need to aim at its dot.
                  if (step) {
                    if (step.id !== from.step && step.kind.case !== "start")
                      void editor.link(from.step, from.output, step.id)
                    return
                  }
                  setPicking({
                    x,
                    y,
                    at: flow.screenToFlowPosition({ x: x - 109, y }),
                    from: { case: "after", value: from },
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
                onDrop={dropTile}
                connectionRadius={36}
                // Beyond the dot of the step, which is above it.
                reconnectRadius={20}
                connectionLineStyle={{
                  stroke: "var(--work)",
                  strokeWidth: 2.5,
                }}
                deleteKeyCode={frozen ? null : ["Backspace", "Delete"]}
                zoomOnDoubleClick={false}
                panOnScroll
                snapToGrid
                snapGrid={[GRID, GRID]}
                minZoom={MIN_ZOOM}
                maxZoom={MAX_ZOOM}
                onInit={openOnStart}
                onMove={markZoom}
              >
                <Dots />
                <Zoom maxZoom={MAX_ZOOM} />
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
                  <Actions>
                    <Palette onAdd={addInView} />
                  </Actions>
                </Panel>
                {chosen.length > 1 && (
                  <Panel position="bottom-center">
                    <Button
                      variant="outline"
                      className="animate-in bg-popover shadow-lg duration-200 fade-in slide-in-from-bottom-2"
                      disabled={frozen}
                      onClick={group}
                    >
                      <Folder />
                      Group {chosen.length} steps
                      <kbd className="ml-1 font-sans text-xs opacity-60">
                        ⌘G
                      </kbd>
                    </Button>
                  </Panel>
                )}
              </ReactFlow>
            </GroupTools>
          </LinkTools>
        </div>
        <Actions>
          <SettingsPanel
            editor={editor}
            workflow={workflow}
            of={only ?? (isSetting ? "workflow" : undefined)}
            uses={view.uses}
            problems={only ? problemsOf(only.id) : []}
            onDuplicate={() => void duplicate()}
            onDelete={() => only && remove([only.id])}
            onClose={close}
          />
        </Actions>
      </main>
      {picking && (
        <Picker
          x={picking.x}
          y={picking.y}
          onClose={() => setPicking(undefined)}
          onPick={(kind: StepTile) => {
            void add(kind, picking.at, picking.from)
            setPicking(undefined)
          }}
        />
      )}
    </>
  )
}

export function WorkflowScreen({ id }: { id: string }) {
  const [editor] = useState(() => openWorkflow(id))
  useEffect(() => editor.follow(), [editor])
  const { view, workflow, gone } = useStore(editor.store)
  if (gone)
    return (
      <>
        <TopBar>
          <h1 className="text-sm font-medium">Workflow</h1>
        </TopBar>
        <Notice>
          <p>This workflow no longer exists.</p>
          <Button asChild variant="outline">
            <a {...to({ name: "workflows" })}>See the others</a>
          </Button>
        </Notice>
      </>
    )
  if (!view || !workflow)
    return (
      <TopBar>
        <h1 className="sr-only">Workflow</h1>
      </TopBar>
    )
  return (
    <ReactFlowProvider>
      <Obstacles>
        <Canvas editor={editor} workflow={workflow} view={view} />
      </Obstacles>
    </ReactFlowProvider>
  )
}
