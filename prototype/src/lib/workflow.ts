import type { Message } from "./assistant"
import dagre from "@dagrejs/dagre"
import type { Doc } from "./docs"
import { Position, type Edge, type Node, type XYPosition } from "@xyflow/react"

export type Kind =
  "start" | "step" | "decision" | "check" | "approval" | "workflow" | "end"
export type Doubt = "ask" | "always" | "never"
export type Branch = { id: string; label: string; when?: string }
export type Status = "todo" | "work" | "you" | "done" | "skipped"

export type Check = {
  id: string
  name: string
  run: string
  /** a failure is reported but does not fail the check */
  optional?: boolean
  folder?: string
  minutes?: number
}

/** What Claude is doing right now. */
export type Doing = {
  /** how many files at once, when more than one */
  count?: number
  kind: "think" | "read" | "edit" | "run" | "workflow"
  target?: string
}
/** Something Claude did, kept in the history of a run. */
export type Action = {
  node: string
  kind: "read" | "edit" | "run" | "workflow"
  target: string
  added?: number
  removed?: number
  failed?: boolean
  time: string
}

export type NodeData = {
  kind: Kind
  name: string
  /** for the people who read the workflow, never sent to Claude */
  note?: string
  /** start: what a request should mention */
  expects?: string[]
  /** end: what the final report contains */
  report?: string
  prompt?: string
  /** step: conditions to meet before moving on */
  doneWhen?: string[]
  /** step: commands that never need asking */
  allowed?: string[]
  files?: "all" | "some" | "none"
  paths?: string[]
  skills?: string[]
  /** step: a file Claude writes for the user to read */
  document?: string
  model?: "session" | "opus" | "sonnet" | "haiku"
  effort?: "session" | "low" | "medium" | "high"
  context?: "same" | "fresh"
  /** step: may Claude stop to ask a question? */
  questions?: boolean
  /** step: what happens when Claude wants to run a command */
  commands?: "ask" | "allow" | "never"
  /** decision: what Claude does when it hesitates */
  doubt?: Doubt
  /** decision: how much evidence Claude needs to go on alone */
  certainty?: "normal" | "strict"
  /** decision: branch taken when no condition fits */
  fallback?: string
  /** decision: advice that applies to every path */
  guidance?: string
  looksAt?: ("request" | "previous" | "files")[]
  /** decision, check, approval: one output per branch */
  branches?: Branch[]
  /** check: commands to run and attempts before giving up */
  checks?: Check[]
  order?: "stop" | "all" | "together"
  max?: number
  giveUp?: "ask" | "pass"
  output?: "failures" | "full"
  /** approval: what the user sees, must tick, and must explain */
  message?: string
  shows?: ("summary" | "files" | "preview")[]
  checklist?: string[]
  needReason?: boolean
  /** workflow: which one to start, with what request (the current one by default) */
  workflow?: string
  request?: string
  /** workflow: go on without waiting for its result */
  background?: boolean
  /** step: simulates a large piece of work, with many files and commands */
  heavy?: boolean
  /** set while displaying a run, never saved */
  status?: Status
  doing?: Doing
  history?: Action[]
  doc?: Doc
}
export type FlowNode = Node<NodeData, "card">
export type FlowEdge = Edge<{
  state?: "idle" | "done" | "moving"
  /** stands for the links of a folded group */
  folded?: boolean
}>
/** Steps kept together, that fold into one card. */
export type Group = {
  id: string
  name: string
  folded: boolean
  nodes: string[]
  box: { x: number; y: number; w: number; h: number }
  /** what came up when it was folded, to put back in place */
  moved?: string[]
}
export type Workflow = {
  id: string
  name: string
  about: string
  nodes: FlowNode[]
  edges: FlowEdge[]
  groups?: Group[]
  /** what was said with Claude to build it */
  chat?: Message[]
}

export const newId = () => crypto.randomUUID().slice(0, 8)

export const makeCheck = (run = "", name = ""): Check => ({
  id: newId(),
  name,
  run,
})

/** Reads steps saved when a check had a single command. */
export function upgrade(data: NodeData & { command?: string }): NodeData {
  const { command, ...rest } = data
  return command === undefined
    ? data
    : { ...rest, checks: [makeCheck(command)] }
}

const defaults: Record<Kind, Omit<NodeData, "kind">> = {
  start: { name: "Idea" },
  step: { name: "New step", prompt: "", questions: true, commands: "ask" },
  decision: {
    name: "Which way?",
    doubt: "ask",
    branches: [
      { id: "a", label: "First path", when: "" },
      { id: "b", label: "Second path", when: "" },
    ],
  },
  check: {
    name: "Check",
    checks: [{ id: "tests", name: "Tests", run: "npm test" }],
    order: "stop",
    max: 3,
    branches: [
      { id: "pass", label: "Passes" },
      { id: "fail", label: "Fails" },
    ],
  },
  approval: {
    name: "Your approval",
    shows: ["summary", "files"],
    branches: [
      { id: "yes", label: "Approved" },
      { id: "no", label: "Changes requested" },
    ],
  },
  workflow: { name: "Run a workflow" },
  end: { name: "Done" },
}

export function makeNode(
  kind: Kind,
  position: XYPosition,
  data: Partial<NodeData> = {},
  id = newId()
): FlowNode {
  return {
    id,
    type: "card",
    position,
    data: { ...structuredClone(defaults[kind]), kind, ...data },
    deletable: kind !== "start",
  }
}

/** Output handles of a node: its branches, a single "out", or none. */
export const outputs = (data: NodeData): Branch[] =>
  data.branches ?? (data.kind === "end" ? [] : [{ id: "out", label: "" }])

export const makeEdge = (
  source: string,
  sourceHandle: string,
  target: string
): FlowEdge => ({
  id: `${source}.${sourceHandle}`,
  source,
  sourceHandle,
  target,
  targetHandle: "in",
  type: "flow",
})

/** An output leads to one place, so connecting it again replaces its edge. */
export const connect = (
  edges: FlowEdge[],
  source: string,
  handle: string,
  target: string
) => [
  ...edges.filter((e) => !(e.source === source && e.sourceHandle === handle)),
  makeEdge(source, handle, target),
]

/** Would starting this workflow end up starting itself again, directly or through others? */
const endless = (id: string, all: Workflow[], path: string[] = []): boolean =>
  path.includes(id) ||
  !!all
    .find((w) => w.id === id)
    ?.nodes.some(
      ({ data }) => data.workflow && endless(data.workflow, all, [...path, id])
    )

export type Problem = { node: string; text: string }
export function problems(
  { nodes, edges }: Pick<Workflow, "nodes" | "edges">,
  all: Workflow[]
): Problem[] {
  const reached = new Set(
    nodes.filter((n) => n.data.kind === "start").map((n) => n.id)
  )
  for (const id of reached)
    edges.filter((e) => e.source === id).forEach((e) => reached.add(e.target))
  return nodes.flatMap(({ id, data }) => {
    const found: string[] = []
    if (!reached.has(id)) found.push("Nothing leads here")
    for (const out of outputs(data))
      if (!edges.some((e) => e.source === id && e.sourceHandle === out.id))
        found.push(out.label ? `"${out.label}" leads nowhere` : "Leads nowhere")
    if (data.kind === "step" && !data.prompt?.trim())
      found.push("Claude has no instructions")
    if (data.kind === "check") {
      const checks = data.checks ?? []
      if (!checks.length) found.push("No command to run")
      else if (checks.some((c) => !c.run.trim()))
        found.push("A command is empty")
      else if (checks.every((c) => c.optional))
        found.push("Every command may fail, so this check always passes")
    }
    if (data.kind === "workflow") {
      if (!data.workflow) found.push("No workflow is chosen")
      else if (!all.some((w) => w.id === data.workflow))
        found.push("The chosen workflow no longer exists")
      else if (endless(data.workflow, all))
        found.push("This would start the same workflows forever")
    }
    if (data.files === "some" && !data.paths?.some((p) => p.trim()))
      found.push("No file or folder is listed")
    if (
      data.kind === "decision" &&
      data.doubt !== "always" &&
      data.branches?.some((b) => !b.when?.trim())
    )
      found.push("A path has no condition, so Claude cannot choose it")
    return found.map((text) => ({ node: id, text }))
  })
}

/** Each branch gets its own column, so a node widens with its paths. */
export const nodeWidth = (data: NodeData) =>
  data.kind === "start" || data.kind === "end"
    ? 168
    : Math.max(272, (data.branches?.length ?? 0) * 128)
/** Exact height of a card: links are drawn from it, even for steps that are not on screen. */
export function nodeHeight(data: NodeData) {
  const history = data.history?.length ? 36 : 0
  switch (data.kind) {
    case "start":
    case "end":
      return 48 + history
    case "step":
      return 124 + history
    case "approval":
      return 100 + history
    case "workflow":
      return 150 + history
    default:
      return 134 + (Math.min(data.checks?.length || 1, 3) - 1) * 28 + history
  }
}

const placed = new WeakMap<FlowNode, FlowNode>()
/** Tells the canvas the size and handles of a step, so that it can skip drawing those off screen. */
export function place(n: FlowNode): FlowNode {
  const known = placed.get(n)
  if (known) return known
  const [width, height] = [nodeWidth(n.data), nodeHeight(n.data)]
  const outs = outputs(n.data)
  const handle = { width: 12, height: 12 }
  const result: FlowNode = {
    ...n,
    // Without a size for every step, even off screen, the canvas cannot fit the view.
    measured: { width, height },
    handles: [
      ...(n.data.kind === "start"
        ? []
        : [
            {
              ...handle,
              id: "in",
              type: "target" as const,
              position: Position.Top,
              x: width / 2 - 6,
              y: -6,
            },
          ]),
      ...outs.map((o, i) => ({
        ...handle,
        id: o.id,
        type: "source" as const,
        position: Position.Bottom,
        x: (width * (i + 0.5)) / outs.length - 6,
        y: height - 6,
      })),
    ],
  }
  placed.set(n, result)
  return result
}

/** Top to bottom layout, with the paths of an intersection in the order of its outputs. Loops are ignored by ranking so that they never push steps around. */
export function arrange(
  nodes: FlowNode[],
  edges: FlowEdge[],
  groups: Group[] = []
): FlowNode[] {
  const g = new dagre.graphlib.Graph({ multigraph: true, compound: true })
  g.setGraph({ rankdir: "TB", nodesep: 56, ranksep: 96 })
  g.setDefaultEdgeLabel(() => ({}))
  const size = (n: FlowNode) => ({
    width: n.measured?.width ?? nodeWidth(n.data),
    height: n.measured?.height ?? nodeHeight(n.data),
  })
  nodes.forEach((n) => g.setNode(n.id, size(n)))
  for (const { id, nodes: inside } of groups) {
    if (inside.length) g.setNode(id, {})
    inside.forEach((n) => g.setParent(n, id))
  }
  const back = loops(nodes, edges)
  edges
    .filter((e) => !back.has(e.id))
    .forEach((e) => g.setEdge(e.source, e.target, {}, e.id))
  dagre.layout(g)
  for (const n of nodes) {
    const next = outputs(n.data).flatMap((o) =>
      edges
        .filter(
          (e) => e.source === n.id && e.sourceHandle === o.id && !back.has(e.id)
        )
        .map((e) => g.node(e.target))
    )
    for (const y of new Set(next.map((t) => t.y))) {
      const row = [...new Set(next)].filter((t) => t.y === y)
      const places = row.map((t) => t.x).sort((a, b) => a - b)
      row.forEach((t, i) => (t.x = places[i]))
    }
  }
  return nodes.map((n) => {
    const { x, y } = g.node(n.id)
    const { width, height } = size(n)
    return { ...n, position: { x: x - width / 2, y: y - height / 2 } }
  })
}

export function loops(nodes: FlowNode[], edges: FlowEdge[]) {
  const back = new Set<string>()
  const open = new Set<string>()
  const seen = new Set<string>()
  const walk = (id: string) => {
    open.add(id)
    seen.add(id)
    for (const e of edges.filter((x) => x.source === id)) {
      if (open.has(e.target)) back.add(e.id)
      else if (!seen.has(e.target)) walk(e.target)
    }
    open.delete(id)
  }
  nodes.filter((n) => n.data.kind === "start").forEach((n) => walk(n.id))
  nodes.forEach((n) => !seen.has(n.id) && walk(n.id))
  return back
}

export type Verdict = {
  sure: boolean
  branch: Branch
  reason: string
  hesitates: Branch[]
  noMatch?: boolean
}
/**
 * Stand-in for Claude's judgement: looks for the words of each condition in the request.
 * One clear winner means it is sure; a tie, or no match at all, means it hesitates.
 */
export function judge(
  request: string,
  branches: Branch[],
  strict = false
): Verdict {
  const words = (s: string) =>
    new Set(s.toLowerCase().match(/[\p{L}\d]{4,}/gu) ?? [])
  const said = words(request)
  const scored = branches
    .map((branch) => ({
      branch,
      hits: [...words(branch.when ?? "")].filter((w) => said.has(w)),
    }))
    .sort((a, b) => b.hits.length - a.hits.length)
  const best = scored[0]
  const ties = scored.filter((s) => s.hits.length === best.hits.length)
  const clear = best.hits.length > 0 && ties.length === 1
  if (clear && !(strict && best.hits.length < 2))
    return {
      sure: true,
      branch: best.branch,
      reason: `The request mentions ${best.hits.map((h) => `"${h}"`).join(" and ")}.`,
      hesitates: [],
    }
  return {
    sure: false,
    branch: best.branch,
    noMatch: best.hits.length === 0,
    reason: clear
      ? "One path fits, but on a single clue."
      : best.hits.length
        ? "The request fits several paths equally well."
        : "Nothing in the request points to one path.",
    hesitates: ties.map((t) => t.branch),
  }
}

export const exportJson = (w: Workflow) =>
  JSON.stringify(
    {
      name: w.name,
      about: w.about,
      nodes: w.nodes.map(({ id, position, data }) => ({
        id,
        position,
        ...data,
      })),
      edges: w.edges.map(({ source, sourceHandle, target }) => ({
        from: source,
        output: sourceHandle,
        to: target,
      })),
      groups: w.groups,
    },
    null,
    2
  )

const lists = [
  "branches",
  "checks",
  "expects",
  "doneWhen",
  "allowed",
  "paths",
  "skills",
  "looksAt",
  "shows",
  "checklist",
]

/** Throws with a readable message when the file is not a workflow. */
export function importJson(text: string): Workflow {
  const raw = JSON.parse(text)
  if (
    typeof raw?.name !== "string" ||
    !Array.isArray(raw.nodes) ||
    !Array.isArray(raw.edges)
  )
    throw new Error("This file is not a workflow.")
  const nodes = raw.nodes.map((n: Record<string, unknown>) => {
    const { id, position, kind, ...data } = n
    const at = position as XYPosition | undefined
    if (
      typeof id !== "string" ||
      typeof data.name !== "string" ||
      !(String(kind) in defaults) ||
      !Number.isFinite(at?.x) ||
      !Number.isFinite(at?.y) ||
      lists.some((k) => data[k] !== undefined && !Array.isArray(data[k]))
    )
      throw new Error("A step in this file is not readable.")
    return makeNode(kind as Kind, at!, upgrade(data as NodeData), id)
  })
  const ids = new Set(nodes.map((n: FlowNode) => n.id))
  if (nodes.filter((n: FlowNode) => n.data.kind === "start").length !== 1)
    throw new Error("A workflow needs exactly one starting point.")
  const edges = raw.edges.map(
    (e: { from: string; output: string; to: string }) => {
      if (!ids.has(e.from) || !ids.has(e.to))
        throw new Error("A connection leads to a missing step.")
      return makeEdge(e.from, e.output, e.to)
    }
  )
  if (raw.groups !== undefined && !Array.isArray(raw.groups))
    throw new Error("A group in this file is not readable.")
  const groups = raw.groups?.map((g: Group) => {
    if (
      typeof g?.id !== "string" ||
      typeof g.name !== "string" ||
      !Array.isArray(g.nodes) ||
      (g.moved !== undefined && !Array.isArray(g.moved)) ||
      ![g.box?.x, g.box?.y, g.box?.w, g.box?.h].every(Number.isFinite)
    )
      throw new Error("A group in this file is not readable.")
    return {
      ...g,
      folded: !!g.folded,
      nodes: g.nodes.filter((id) => ids.has(id)),
    }
  })
  return {
    id: newId(),
    name: raw.name,
    about: String(raw.about ?? ""),
    nodes,
    edges,
    groups,
  }
}
