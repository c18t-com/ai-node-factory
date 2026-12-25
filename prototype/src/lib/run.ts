import { sample, writeDoc, type Doc } from "./docs"
import {
  judge,
  newId,
  outputs,
  type Action,
  type Branch,
  type Doing,
  type FlowNode,
  type NodeData,
  type Status,
  type Workflow,
} from "./workflow"

export type Ask =
  | { kind: "question"; title: string; body: string; options: string[] }
  | {
      kind: "command"
      title: string
      command: string
      why: string
      touches: string
    }
  | {
      kind: "path"
      title: string
      body: string
      options: Branch[]
      others: Branch[]
    }
  | {
      kind: "approval"
      title: string
      body: string
      shows: NonNullable<NodeData["shows"]>
      /** files written since the last approval */
      docs?: string[]
      checklist: string[]
      needReason: boolean
    }
  | { kind: "stuck"; title: string; body: string }

export type Entry = {
  from: "you" | "claude"
  node: string
  text: string
  time: string
  choice?: boolean
}
export type Run = {
  id: string
  request: string
  workflowId: string
  /** The run keeps its own copy: editing a workflow never changes what is already running. */
  workflow: Workflow
  /** the run that started this one, and the runs this one started, by step */
  parent?: string
  children?: Record<string, string>
  at: string
  moving?: string
  phase: number
  state: "work" | "you" | "done"
  paused: boolean
  ask?: Ask
  doing?: Doing
  history: Action[]
  docs?: Doc[]
  trail: string[]
  tries: Record<string, number>
  log: Entry[]
}
export type Answer = {
  text: string
  branch?: string
  always?: boolean
  refuse?: boolean
}

const now = () => new Date().toTimeString().slice(0, 5)
export const current = (r: Run) =>
  r.workflow.nodes.find((n) => n.id === r.at) as FlowNode
const add = (
  r: Run,
  text: string,
  from: Entry["from"] = "claude",
  choice?: boolean
): Run => ({
  ...r,
  log: [
    ...r.log,
    { from, node: current(r).data.name, text, time: now(), choice },
  ],
})
const stop = (r: Run, ask: Ask): Run => ({ ...r, state: "you", ask })
const did = (r: Run, action: Omit<Action, "node" | "time">): Run => ({
  ...r,
  history: [...r.history, { ...action, node: r.at, time: now() }],
})

export const startRun = (
  id: string,
  request: string,
  workflow: Workflow
): Run => ({
  id,
  request,
  workflowId: workflow.id,
  workflow: structuredClone(workflow),
  at: workflow.nodes.find((n) => n.data.kind === "start")!.id,
  phase: 0,
  state: "work",
  paused: false,
  trail: [],
  tries: {},
  log: [],
  history: [],
})

function leave(r: Run, handle: string): Run {
  const edge = r.workflow.edges.find(
    (e) => e.source === r.at && e.sourceHandle === handle
  )
  if (!edge)
    return stop(r, {
      kind: "stuck",
      title: "This path leads nowhere",
      body: "Tell Claude how to go on, or connect this output in the workflow.",
    })
  return {
    ...r,
    state: "work",
    ask: undefined,
    moving: edge.id,
    trail: [...r.trail, edge.id],
  }
}

function askPath(r: Run, body: string, options: Branch[]): Run {
  const all = outputs(current(r).data)
  return stop(r, {
    kind: "path",
    title: "Which path?",
    body,
    options,
    others: all.filter((b) => !options.some((o) => o.id === b.id)),
  })
}

/** The only command Claude asks for in this simulation. */
const MIGRATE = "npm run db:migrate"

const files = [
  "src/checkout/total.ts",
  "src/checkout/Checkout.tsx",
  "src/orders/history.ts",
  "src/cart/email.ts",
  "src/api/orders.ts",
  "src/lib/format.ts",
]
type Work = Omit<Action, "node" | "time">
/** What Claude does in one beat: several files at once, or one command. */
type Beat = "start" | "ask" | "think" | "command" | Work[]

const manyFiles = [
  "checkout",
  "orders",
  "cart",
  "account",
  "api",
  "emails",
].flatMap((folder) =>
  [
    "index.ts",
    "types.ts",
    "queries.ts",
    "rules.ts",
    "View.tsx",
    "View.test.tsx",
  ].map((file) => `src/${folder}/${file}`)
)
const manyCommands = [
  'rg "useCart" src',
  "git log --oneline -20",
  "npm run typecheck",
  "npm run lint -- --fix",
  "npm test -- orders",
]

/** Simulated work of a step. Varies with the step, and respects the files it may change. */
function beats({ id, data }: FlowNode): Beat[] {
  const seed = [...id].reduce((sum, c) => sum + c.charCodeAt(0), 0)
  const pick = (list: string[], count: number) =>
    list.length > count
      ? Array.from({ length: count }, (_, i) => list[(seed + i) % list.length])
      : list
  const known = data.heavy ? manyFiles : files
  const editable =
    data.files === "none"
      ? []
      : data.files === "some"
        ? (data.paths ?? []).map((p) => p.replace(/\*+$/, "index.ts"))
        : known
  const reads = pick(known, data.heavy ? 14 + (seed % 14) : 2).map(
    (target): Work => ({ kind: "read", target })
  )
  const edits = pick(editable, data.heavy ? 5 + (seed % 7) : 2).map(
    (target, i): Work => ({
      kind: "edit",
      target,
      added: 8 + ((seed * (i + 3)) % 40),
      removed: (seed * (i + 2)) % 12,
    })
  )
  const together = (work: Work[]) => {
    const size = data.heavy ? 5 : 1
    return Array.from({ length: Math.ceil(work.length / size) }, (_, i) =>
      work.slice(i * size, (i + 1) * size)
    )
  }
  return [
    "start",
    "ask",
    ...together(reads),
    "think",
    "command",
    ...(data.heavy && data.commands !== "never"
      ? pick(manyCommands, 2 + (seed % 3)).map((target): Work[] => [
          { kind: "run", target },
        ])
      : []),
    ...together(edits),
  ]
}

const count = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`

/** One beat of the simulation. Pure, so that every path can be tested. */
export function tick(run: Run): Run {
  if (run.state !== "work" || run.paused) return run
  const r = { ...run, doing: undefined }
  if (r.moving)
    return {
      ...r,
      at: r.workflow.edges.find((e) => e.id === r.moving)!.target,
      moving: undefined,
      phase: 0,
    }
  const { data } = current(r)
  const next = { ...r, phase: r.phase + 1 }
  switch (data.kind) {
    case "start":
      return leave(r, "out")
    case "end":
      return { ...add(r, "Finished. The result is ready."), state: "done" }
    case "approval": {
      const docs = r.docs ?? []
      const seen = { ...r, docs: docs.map((d) => ({ ...d, asked: true })) }
      return stop(seen, {
        kind: "approval",
        docs: docs.filter((d) => !d.asked).map((d) => d.path),
        title: "Do you approve?",
        body: data.message || "Nothing moves on until you answer.",
        shows: data.shows ?? [],
        checklist: (data.checklist ?? []).filter((c) => c.trim()),
        needReason: !!data.needReason,
      })
    }
    case "step": {
      const beat = beats(current(r))[r.phase]
      const skip = () => tick(next)
      if (beat === "start")
        return { ...add(next, "Started"), doing: { kind: "think" } }
      if (beat === "ask")
        return data.questions
          ? stop(next, {
              kind: "question",
              title: "Who should be able to use this?",
              body: "The request does not say, and it changes what I build.",
              options: ["Every customer", "Signed-in customers only"],
            })
          : skip()
      if (beat === "think") return { ...next, doing: { kind: "think" } }
      if (beat === "command") {
        if (data.commands === "never" || r.tries[`${r.at}.command`])
          return skip()
        if (data.commands === "ask" && !data.allowed?.includes(MIGRATE))
          return stop(next, {
            kind: "command",
            title: "Run this command?",
            command: MIGRATE,
            why: "The new table must exist before the tests can run.",
            touches: "Your local database only. Adds one table.",
          })
        return {
          ...did(next, { kind: "run", target: MIGRATE }),
          tries: { ...r.tries, [`${r.at}.command`]: 1 },
          doing: { kind: "run", target: MIGRATE },
        }
      }
      if (beat)
        return {
          ...beat.reduce(did, next),
          doing: {
            kind: beat[0].kind,
            target: beat[0].target,
            count: beat.length,
          },
        }
      const work = beats(current(r)).flatMap((b) =>
        typeof b === "string" ? [] : b
      )
      const edits = work.filter((w) => w.kind === "edit").length
      const reads = work.filter((w) => w.kind === "read").length
      const written = data.document
        ? writeDoc(
            r.docs ?? [],
            r.at,
            data.document,
            sample(data.document, r.request)
          )
        : r.docs
      return leave(
        add(
          { ...next, docs: written },
          `Read ${count(reads, "file")}, ${edits ? `edited ${count(edits, "file")}` : "changed nothing"}`
        ),
        "out"
      )
    }
    case "decision": {
      if (r.phase === 0) return { ...next, doing: { kind: "think" } }
      const branches = outputs(data)
      const verdict = judge(r.request, branches, data.certainty === "strict")
      if (data.doubt === "always")
        return askPath(
          r,
          `You asked to decide this yourself. ${verdict.reason}`,
          branches
        )
      const fallback = branches.find((b) => b.id === data.fallback)
      if (verdict.noMatch && fallback)
        return leave(
          add(
            r,
            `Took "${fallback.label}", as no condition fits.`,
            "claude",
            true
          ),
          fallback.id
        )
      if (!verdict.sure && data.doubt !== "never")
        return askPath(r, verdict.reason, verdict.hesitates)
      return leave(
        add(
          r,
          `Took "${verdict.branch.label}". ${verdict.reason}`,
          "claude",
          true
        ),
        verdict.branch.id
      )
    }
    case "workflow":
      // Depends on another run: see advance.
      return run
    case "check": {
      const tries = (r.tries[r.at] ?? 0) + 1
      const max = data.max ?? 3
      const checks = data.checks ?? []
      // Simulated result: the first required command fails once, then passes.
      const broken = tries === 1 ? checks.findIndex((c) => !c.optional) : -1
      const ran =
        broken >= 0 && data.order === "stop" ? broken + 1 : checks.length
      if (data.order === "together" && r.phase === 0)
        return {
          ...next,
          phase: ran,
          doing: { kind: "run", target: count(ran, "command") },
        }
      if (r.phase < ran)
        return { ...next, doing: { kind: "run", target: checks[r.phase].run } }
      let after: Run = { ...r, tries: { ...r.tries, [r.at]: tries } }
      checks.forEach((c, i) => {
        const failed = i === broken
        if (i < ran) after = did(after, { kind: "run", target: c.run, failed })
        after = add(
          after,
          `${c.name || c.run}: ${i >= ran ? "not run" : failed ? "failed" : "passed"}`
        )
      })
      if (broken < 0) return leave(after, "pass")
      if (tries < max)
        return leave(add(after, `Attempt ${tries} of ${max} failed`), "fail")
      if (data.giveUp === "pass")
        return leave(add(after, "Out of attempts, going on anyway"), "pass")
      return stop(after, {
        kind: "stuck",
        title: `Still failing after ${max} ${max > 1 ? "attempts" : "attempt"}`,
        body: "Tell Claude what to try next.",
      })
    }
  }
}

/** One beat for every run, including those that start or wait for another one. */
export function advance(runs: Run[], workflows: Workflow[]): Run[] {
  const started: Run[] = []
  const next = runs.map((run) => {
    const r = tick(run)
    const { data } = current(r)
    if (r !== run || r.state !== "work" || r.paused || data.kind !== "workflow")
      return r
    if (r.phase === 0) {
      const target = workflows.find((w) => w.id === data.workflow)
      if (!target)
        return stop(r, {
          kind: "stuck",
          title: "This workflow no longer exists",
          body: "Choose another one in the settings of this step.",
        })
      const child = {
        ...startRun(newId(), data.request?.trim() || r.request, target),
        parent: r.id,
      }
      started.push(child)
      const after = {
        ...did(add(r, `Started "${target.name}"`), {
          kind: "workflow",
          target: target.name,
        }),
        phase: 1,
        children: { ...r.children, [r.at]: child.id },
      }
      return data.background ? leave(after, "out") : after
    }
    const child = runs.find((c) => c.id === r.children?.[r.at])
    if (!child)
      return stop(r, {
        kind: "stuck",
        title: "The run it was waiting for was deleted",
        body: "Answer to start it again.",
      })
    if (child.state === "done")
      return {
        ...leave(add(r, `"${child.workflow.name}" is finished`), "out"),
        doing: undefined,
      }
    const doing: Doing = { kind: "workflow", target: child.workflow.name }
    return r.doing?.target === doing.target ? r : { ...r, doing }
  })
  return [...next, ...started]
}

/** A run and every run it started, at any depth. */
export function family(id: string, runs: Run[]): string[] {
  return [
    id,
    ...runs.filter((r) => r.parent === id).flatMap((r) => family(r.id, runs)),
  ]
}

/** The request is the same in a run and those it starts, the workflow is not. */
export const title = (r: Run) => (r.parent ? r.workflow.name : r.request)

export function answer(r: Run, a: Answer): Run {
  const ask = r.ask
  if (!ask) return add(add(r, a.text, "you"), "Noted, taking it into account")
  // The question stays in the conversation, otherwise the answer alone makes no sense.
  const asked = add(
    r,
    ask.kind === "command" ? `May I run "${ask.command}"?` : ask.title
  )
  const said: Run = {
    ...add(asked, a.text, "you"),
    state: "work",
    ask: undefined,
  }
  switch (ask.kind) {
    case "path":
    case "approval":
      return a.branch ? leave(said, a.branch) : r
    case "command": {
      const done = { ...said, tries: { ...said.tries, [`${r.at}.command`]: 1 } }
      return add(
        a.refuse ? done : did(done, { kind: "run", target: ask.command }),
        a.refuse
          ? "Found another way: the tests now use an in-memory table"
          : `Ran ${ask.command}`
      )
    }
    case "stuck":
      return { ...said, phase: 0, tries: { ...said.tries, [r.at]: 1 } }
    case "question":
      return said
  }
}

/** Go back to the last choice Claude made alone, and let the user make it instead. */
export function reconsider(r: Run): Run {
  const kindOf = (edge: string) =>
    r.workflow.nodes.find(
      (n) => n.id === r.workflow.edges.find((e) => e.id === edge)?.source
    )
  const index = r.trail.findLastIndex(
    (e) => kindOf(e)?.data.kind === "decision"
  )
  if (index < 0) return r
  const back: Run = {
    ...r,
    at: kindOf(r.trail[index])!.id,
    moving: undefined,
    phase: 0,
    doing: undefined,
    trail: r.trail.slice(0, index),
    ask: undefined,
  }
  return askPath(
    add(back, "Let me choose the path", "you"),
    "Everything after this choice will be done again.",
    outputs(current(back).data)
  )
}

export function statusOf(r: Run, node: string): Status {
  if (r.at === node) return r.moving ? "done" : r.state
  const visited = new Set(
    r.trail.map((id) => r.workflow.edges.find((e) => e.id === id)?.source)
  )
  if (visited.has(node)) return "done"
  const reach = new Set([r.at])
  for (const id of reach)
    r.workflow.edges
      .filter((e) => e.source === id)
      .forEach((e) => reach.add(e.target))
  return reach.has(node) && r.state !== "done" ? "todo" : "skipped"
}

export const summary = (r: Run) =>
  r.paused
    ? "Paused"
    : r.state === "done"
      ? "Finished"
      : r.ask
        ? {
            question: "Asks a question",
            command: "Wants to run a command",
            path: "Hesitates between paths",
            approval: "Needs your approval",
            stuck: "Is stuck",
          }[r.ask.kind]
        : current(r).data.name

/** Adds the files that the steps already done should have left, for runs created half way. */
export const withDocs = (r: Run): Run => ({
  ...r,
  docs: r.trail.reduce<Doc[]>((docs, id) => {
    const source = r.workflow.edges.find((e) => e.id === id)?.source
    const path = r.workflow.nodes.find((n) => n.id === source)?.data.document
    return path && source && !docs.some((d) => d.path === path)
      ? writeDoc(docs, source, path, sample(path, r.request))
      : docs
  }, r.docs ?? []),
})

/** What Claude is doing right now, in a few words. */
export function activity({ doing, ...run }: Run) {
  if (!doing) return `Claude is on ${current(run).data.name}`
  if (doing.kind === "think") return "Thinking"
  if (doing.count && doing.count > 1)
    return `${doing.kind === "read" ? "Reading" : "Editing"} ${doing.count} files`
  return `${{ read: "Reading", edit: "Editing", run: "Running", workflow: "Waiting for" }[doing.kind]} ${doing.target}`
}
