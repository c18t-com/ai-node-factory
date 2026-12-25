import { create } from "zustand"
import { toast } from "sonner"
import { persist, type PersistStorage } from "zustand/middleware"
import {
  answer,
  reconsider,
  startRun,
  advance,
  type Answer,
  type Run,
  family,
  withDocs,
} from "./run"
import { improve, type Message } from "./assistant"
import { work, type Doc } from "./docs"
import {
  addGroup,
  makeRoom,
  regroup,
  settle,
  tidy,
  toggle,
  ungroup,
  type Graph,
} from "./groups"
import { session } from "./session"
import {
  connect,
  makeNode,
  newId,
  nodeHeight,
  nodeWidth,
  outputs,
  upgrade,
  type Kind,
  type NodeData,
  type Workflow,
} from "./workflow"
import { blankWorkflow, groupAreas, hugeWorkflow, seedWorkflows } from "./seeds"
import type { XYPosition } from "@xyflow/react"

export type Page =
  | { name: "home"; workflow?: string }
  | { name: "workflows" }
  | { name: "edit"; id: string }
  | { name: "run"; id: string; doc?: string }

type State = {
  page: Page
  workflows: Workflow[]
  runs: Run[]
  past: Graph[]
  future: Graph[]
  arranging: boolean
  /** the workflow Claude is changing, and the steps it just added */
  asking?: string
  fresh: string[]
  /** the graph before Claude's last changes, while they can be undone */
  assisted?: Graph
  /** False when Claude is still busy with the previous message. */
  askChange: (text: string, about?: string) => boolean
  /** width of the settings panel, in pixels */
  panel: number
  resize: (width: number) => void
  /** width of the sidebar, in pixels */
  side: number
  /** width of the conversation, in pixels */
  talk: number
  resizeTalk: (width: number) => void
  resizeSide: (width: number) => void
  go: (page: Page) => void
  /** Live change (dragging, selecting): not recorded in history. */
  setGraph: (change: (g: Graph) => Partial<Graph>) => void
  /** Call before a change that undo must bring back. */
  record: () => void
  edit: (change: (g: Graph) => Partial<Graph>) => void
  undo: () => void
  redo: () => void
  addNode: (
    kind: Kind,
    position: XYPosition,
    link?: { from: string; handle: string } | { edge: string }
  ) => void
  patchNode: (id: string, data: Partial<NodeData>) => void
  removeNodes: (ids: string[]) => void
  duplicate: (ids: string[]) => void
  tidy: () => void
  /** After steps were moved or removed: which group they are in now. */
  regroup: (ids: string[]) => void
  group: (nodes: string[], at?: XYPosition) => void
  ungroup: (id: string) => void
  renameGroup: (id: string, name: string) => void
  fold: (id: string) => void
  rename: (change: Partial<Pick<Workflow, "name" | "about">>) => void
  addWorkflow: (w?: Workflow) => void
  removeWorkflow: (id: string) => void
  start: (request: string, workflowId: string) => void
  reply: (id: string, a: Answer) => void
  pause: (id: string) => void
  takeBack: (id: string) => void
  removeRun: (id: string) => void
  /** Shows a file of the current run, or goes back to the run. */
  openDoc: (path?: string) => void
  tellDoc: (path: string, text: string) => void
  beat: () => void
}

/** Saving a large workflow takes time: do it once things settle, not at each move. */
let unsaved: (() => void) | undefined
let timer: ReturnType<typeof setTimeout>
const flush = () => {
  unsaved?.()
  unsaved = undefined
}
globalThis.window?.addEventListener("pagehide", flush)
const lazyStorage: PersistStorage<unknown> = {
  getItem: (name) => JSON.parse(localStorage.getItem(name) ?? "null"),
  setItem: (name, value) => {
    unsaved = () => {
      try {
        localStorage.setItem(name, JSON.stringify(value))
      } catch {
        toast.error(
          "Not saved: the browser storage is full. Delete old runs.",
          { id: "full" }
        )
      }
    }
    clearTimeout(timer)
    timer = setTimeout(flush, 400)
  },
  removeItem: (name) => localStorage.removeItem(name),
}

export const PANEL = 360
export const TALK = 400
export const SIDE = 264

/** Saved data from before checks had several commands, runs a history, or the stress test existed. */
export function migrate<T extends Pick<State, "workflows" | "runs">>(
  saved: T
): T {
  const seeds = seedWorkflows()
  const fix = (saved: Workflow): Workflow => {
    // The stress test is laid out by area.
    const w = saved.id === "huge" && !saved.groups ? groupAreas(saved) : saved
    return {
      ...w,
      nodes: w.nodes.map((n) => ({
        ...n,
        data: {
          // Demo steps that write a file for the user.
          document: seeds
            .find((s) => s.id === w.id)
            ?.nodes.find((s) => s.id === n.id)?.data.document,
          ...upgrade(n.data),
          ...(w.id === "huge" && n.data.kind === "step" && { heavy: true }),
        },
      })),
    }
  }
  return {
    ...saved,
    workflows: [
      ...saved.workflows.map(fix),
      ...(saved.workflows.some((w) => w.id === "huge") ? [] : [hugeWorkflow()]),
    ],
    runs: saved.runs.map((r) => {
      const run = withDocs({ ...r, workflow: fix(r.workflow) })
      return {
        ...run,
        history: r.history ?? [],
        ask:
          r.ask?.kind === "approval"
            ? {
                ...r.ask,
                shows: r.ask.shows ?? [],
                checklist: r.ask.checklist ?? [],
                needReason: !!r.ask.needReason,
                docs: run.docs?.map((d) => d.path),
              }
            : r.ask,
      }
    }),
  }
}

const demoRuns = (workflows: Workflow[]) => {
  const begin = (request: string, at: string, trail: string[]): Run =>
    withDocs({
      ...startRun(newId(), request, workflows[0]),
      at,
      trail,
    })
  const toDecision = ["idea.out", "refine.out"]
  return [
    begin("Show the discount on the checkout page", "kind", toDecision),
    begin("Fix a typo in the saved cart email", "impl", [
      ...toDecision,
      "kind.small",
    ]),
    begin("Add a reorder button to past orders", "ok", [
      ...toDecision,
      "kind.ui",
      "design.out",
    ]),
  ]
}

export const useStore = create<State>()(
  persist(
    (set, get) => {
      const editing = () => {
        const { page, workflows } = get()
        return page.name === "edit"
          ? workflows.find((w) => w.id === page.id)
          : undefined
      }
      const patch = (change: Partial<Workflow>) => {
        const id = editing()?.id
        set((s) => ({
          workflows: s.workflows.map((w) =>
            w.id === id ? { ...w, ...change } : w
          ),
        }))
      }
      const onRun = (id: string, change: (r: Run) => Run) =>
        set((s) => ({ runs: s.runs.map((r) => (r.id === id ? change(r) : r)) }))
      /** Changes one file of the run on screen. */
      const onDoc = (path: string, change: (d: Doc) => Doc) => {
        const { page } = get()
        if (page.name === "run")
          onRun(page.id, (r) => ({
            ...r,
            docs: r.docs?.map((d) => (d.path === path ? change(d) : d)),
          }))
      }
      const travel = (from: "past" | "future", to: "past" | "future") => {
        const w = editing()
        const graph = get()[from].at(-1)
        if (!w || !graph) return
        set((s) => ({
          ...s,
          [from]: s[from].slice(0, -1),
          [to]: [
            ...s[to],
            { nodes: w.nodes, edges: w.edges, groups: w.groups },
          ],
        }))
        patch(graph)
      }
      const workflows = seedWorkflows()
      return {
        page: { name: "home" },
        workflows,
        runs: session ? [] : demoRuns(workflows),
        past: [],
        future: [],
        arranging: false,
        fresh: [],
        panel: PANEL,
        side: SIDE,
        talk: TALK,
        resizeTalk: (width) =>
          set({
            talk: Math.round(
              Math.min(Math.max(width, 300), window.innerWidth * 0.5)
            ),
          }),
        resizeSide: (width) =>
          set({
            side: Math.round(
              Math.min(Math.max(width, 220), 480, window.innerWidth * 0.6)
            ),
          }),
        resize: (width) =>
          set({
            panel: Math.round(
              Math.min(Math.max(width, 280), window.innerWidth * 0.6)
            ),
          }),
        go: (page) => set({ page, past: [], future: [] }),
        setGraph: (change) => {
          const w = editing()
          if (w) patch(change(w))
        },
        record: () => {
          const w = editing()
          const last = get().past.at(-1)
          if (
            last &&
            last.nodes === w?.nodes &&
            last.edges === w.edges &&
            last.groups === w.groups
          )
            return
          if (w)
            set((s) => ({
              past: [
                ...s.past.slice(-49),
                { nodes: w.nodes, edges: w.edges, groups: w.groups },
              ],
              future: [],
            }))
        },
        edit: (change) => {
          get().record()
          get().setGraph((g) => settle({ ...g, ...change(g) }))
        },
        askChange: (text, about) => {
          const id = editing()?.id
          if (!id || get().asking) return false
          const say = (m: Message) =>
            set((s) => ({
              workflows: s.workflows.map((w) =>
                w.id === id ? { ...w, chat: [...(w.chat ?? []), m] } : w
              ),
            }))
          say({ from: "you", text })
          set({ asking: id })
          setTimeout(() => {
            set({ asking: undefined })
            // The workflow as it is now: the user may have changed it meanwhile.
            const w = get().workflows.find((w) => w.id === id)
            if (!w) return
            const { graph, reply, changes } = improve(w, text, about)
            say({ from: "claude", text: reply, changes })
            if (!graph) return
            const { nodes, edges, groups } = graph
            if (editing()?.id === id) {
              get().record()
              set((s) => ({
                assisted: s.past.at(-1),
                fresh: changes
                  .filter((c) => c.kind === "added")
                  .map((c) => c.id),
              }))
              setTimeout(() => set({ fresh: [] }), 4000)
            }
            set((s) => ({
              workflows: s.workflows.map((w) =>
                w.id === id ? { ...w, nodes, edges, groups } : w
              ),
            }))
          }, 1200)
          return true
        },
        undo: () => travel("past", "future"),
        redo: () => travel("future", "past"),
        addNode: (kind, position, link) =>
          get().edit((graph) => {
            const { edges } = graph
            const node = { ...makeNode(kind, position), selected: true }
            const first = outputs(node.data)[0]
            let linked = edges
            if (link && "from" in link)
              linked = connect(edges, link.from, link.handle, node.id)
            let { nodes, groups } = graph
            let inside: string | undefined
            if (link && "edge" in link) {
              const cut = edges.find((e) => e.id === link.edge)!
              linked = connect(edges, cut.source, cut.sourceHandle!, node.id)
              if (first) linked = connect(linked, node.id, first.id, cut.target)
              const [above, below] = [cut.source, cut.target].map((id) =>
                nodes.find((n) => n.id === id)!
              )
              // Make room: the new step takes the place of the next one, and everything below moves down.
              if (below.position.y > above.position.y) {
                node.position = {
                  x:
                    below.position.x +
                    (nodeWidth(below.data) - nodeWidth(node.data)) / 2,
                  y: below.position.y,
                }
                ;({ nodes, groups } = makeRoom(
                  graph,
                  below.position.y,
                  nodeHeight(node.data) + 96
                ))
              }
              // Between two steps of a group: it belongs there too.
              inside = groups?.find(
                (g) => g.nodes.includes(above.id) && g.nodes.includes(below.id)
              )?.id
            }
            const next = {
              nodes: [...nodes.map((n) => ({ ...n, selected: false })), node],
              edges: linked,
              groups: groups?.map((g) =>
                g.id === inside ? { ...g, nodes: [...g.nodes, node.id] } : g
              ),
            }
            return inside ? next : regroup(next, [node.id])
          }),
        patchNode: (id, data) =>
          get().setGraph(({ nodes, edges, groups }) => {
            const next = nodes.map((n) =>
              n.id === id ? { ...n, data: { ...n.data, ...data } } : n
            )
            const handles = outputs(next.find((n) => n.id === id)!.data).map(
              (o) => o.id
            )
            return settle({
              nodes: next,
              edges: edges.filter(
                (e) => e.source !== id || handles.includes(e.sourceHandle!)
              ),
              groups,
            })
          }),
        removeNodes: (ids) =>
          get().edit(({ nodes, edges }) => {
            const gone = nodes
              .filter((n) => ids.includes(n.id) && n.data.kind !== "start")
              .map((n) => n.id)
            return {
              nodes: nodes.filter((n) => !gone.includes(n.id)),
              edges: edges.filter(
                (e) => !gone.includes(e.source) && !gone.includes(e.target)
              ),
            }
          }),
        duplicate: (ids) =>
          get().edit((graph) => {
            const copies = graph.nodes
              .filter((n) => ids.includes(n.id) && n.data.kind !== "start")
              .map((n) => ({
                ...makeNode(
                  n.data.kind,
                  { x: n.position.x + 40, y: n.position.y + 40 },
                  structuredClone(n.data)
                ),
                selected: true,
              }))
            return regroup(
              {
                ...graph,
                nodes: [
                  ...graph.nodes.map((n) => ({ ...n, selected: false })),
                  ...copies,
                ],
              },
              copies.map((n) => n.id)
            )
          }),
        tidy: () => {
          set({ arranging: true })
          get().edit(tidy)
          setTimeout(() => set({ arranging: false }), 450)
        },
        regroup: (ids) => get().setGraph((g) => regroup(g, ids)),
        group: (nodes, at) => get().edit((g) => addGroup(g, nodes, at)),
        ungroup: (id) => get().edit((g) => ungroup(g, id)),
        renameGroup: (id, name) =>
          get().setGraph(({ groups }) => ({
            groups: groups?.map((g) => (g.id === id ? { ...g, name } : g)),
          })),
        fold: (id) => {
          const { page } = get()
          // In a run, only its own copy of the workflow is folded.
          if (page.name === "run")
            return onRun(page.id, (r) => ({
              ...r,
              workflow: { ...r.workflow, ...toggle(r.workflow, id) },
            }))
          get().edit((g) => toggle(g, id))
        },
        rename: (change) => patch(change),
        addWorkflow: (w = blankWorkflow()) =>
          set((s) => ({
            workflows: [...s.workflows, w],
            page: { name: "edit", id: w.id },
            past: [],
            future: [],
          })),
        removeWorkflow: (id) =>
          set((s) => ({
            workflows: s.workflows.filter((w) => w.id !== id),
            page: { name: "workflows" },
          })),
        start: (request, workflowId) => {
          const run = startRun(
            newId(),
            request,
            get().workflows.find((w) => w.id === workflowId)!
          )
          set((s) => ({
            runs: [run, ...s.runs],
            page: { name: "run", id: run.id },
          }))
        },
        reply: (id, a) => {
          const run = get().runs.find((r) => r.id === id)
          // "Always allow" remembers this one command, and changes the workflow, for the next runs.
          if (run?.ask?.kind === "command" && a.always) {
            const { command } = run.ask
            set((s) => ({
              workflows: s.workflows.map((w) =>
                w.id === run.workflowId
                  ? {
                      ...w,
                      nodes: w.nodes.map((n) =>
                        n.id === run.at
                          ? {
                              ...n,
                              data: {
                                ...n.data,
                                allowed: [...(n.data.allowed ?? []), command],
                              },
                            }
                          : n
                      ),
                    }
                  : w
              ),
            }))
          }
          onRun(id, (r) => answer(r, a))
        },
        pause: (id) =>
          set((s) => {
            const ids = family(id, s.runs)
            const paused = !s.runs.find((r) => r.id === id)!.paused
            return {
              runs: s.runs.map((r) =>
                ids.includes(r.id) ? { ...r, paused } : r
              ),
            }
          }),
        takeBack: (id) =>
          set((s) => {
            // What it started and did not finish belongs to the abandoned path.
            const gone = family(id, s.runs).slice(1)
            return {
              runs: s.runs
                .filter((r) => r.state === "done" || !gone.includes(r.id))
                .map((r) => (r.id === id ? reconsider(r) : r)),
            }
          }),
        removeRun: (id) =>
          set((s) => ({
            runs: s.runs.filter((r) => !family(id, s.runs).includes(r.id)),
            page: { name: "home" },
          })),
        openDoc: (path) => {
          const { page } = get()
          if (page.name !== "run") return
          set({ page: { ...page, doc: path } })
          if (path) onDoc(path, (d) => ({ ...d, seen: d.versions.length }))
        },
        tellDoc: (path, text) =>
          onDoc(path, (d) => ({
            ...d,
            talk: [...d.talk, { from: "you", text }],
          })),
        beat: () => {
          // Files are discussed even while the run waits or is over.
          if (get().runs.some((r) => r.docs?.some((d) => work(d) !== d)))
            set((s) => ({
              runs: s.runs.map((r) =>
                r.docs ? { ...r, docs: r.docs.map(work) } : r
              ),
            }))
          if (get().runs.some((r) => r.state === "work" && !r.paused))
            set((s) => ({ runs: advance(s.runs, s.workflows) }))
        },
      }
    },
    {
      // The real server shares the workflows between sessions. Here each one has its own copy.
      name: `ai-node-factory-prototype${session && `:${session}`}`,
      storage: lazyStorage,
      partialize: ({ page, workflows, runs, panel, side, talk }) => ({
        page,
        workflows,
        runs,
        panel,
        side,
        talk,
      }),
      version: 6,
      migrate: (saved) => migrate(saved as Pick<State, "workflows" | "runs">),
    }
  )
)
