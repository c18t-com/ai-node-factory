import { expect, test } from "vitest"
import {
  advance,
  answer,
  current,
  reconsider,
  startRun,
  statusOf,
  tick,
  type Answer,
  type Run,
} from "./run"
import {
  addGroup,
  frame,
  regroup,
  settle,
  tidy,
  toggle,
  ungroup,
  visible,
} from "./groups"
import { changedLines, isNew, work } from "./docs"
import {
  connect,
  exportJson,
  importJson,
  judge,
  outputs,
  makeCheck,
  makeNode,
  problems,
} from "./workflow"
import { seedWorkflows } from "./seeds"

const [feature] = seedWorkflows()
const until = (r: Run, stop: (r: Run) => boolean) => {
  for (let i = 0; i < 60 && !stop(r); i++) r = tick(r)
  return r
}
const waiting = (r: Run) => r.state !== "work"
const reply = (r: Run): Answer =>
  r.ask?.kind === "path" || r.ask?.kind === "approval"
    ? { text: "ok", branch: outputs(current(r).data)[0].id }
    : { text: "ok" }
const play = (r: Run) => {
  const asked: string[] = []
  for (let i = 0; i < 20 && (r = until(r, waiting)).state !== "done"; i++) {
    asked.push(r.ask!.kind)
    r = answer(r, reply(r))
  }
  return { r, asked }
}

test("Claude decides alone when one path clearly fits", () => {
  const { r, asked } = play(
    startRun("1", "Add a button to the orders screen", feature)
  )
  expect(r.state).toBe("done")
  expect(asked).toEqual(["question", "approval", "command"])
  expect(statusOf(r, "design")).toBe("done")
  expect(statusOf(r, "spec")).toBe("skipped")
})

test("Claude asks only between the paths it hesitates on", () => {
  let r = until(
    startRun("1", "Show the discount on the checkout page", feature),
    waiting
  )
  r = until(answer(r, { text: "Every customer" }), waiting)
  expect(r.ask).toMatchObject({
    kind: "path",
    options: [{ id: "ui" }, { id: "rules" }],
    others: [{ id: "small" }],
  })
  expect(answer(r, { text: "Rules", branch: "rules" }).moving).toBe(
    "kind.rules"
  )
})

test("doubt settings: always asks, never asks", () => {
  const vague = (doubt: "always" | "never") => {
    const w = structuredClone(feature)
    w.nodes.find((n) => n.id === "kind")!.data.doubt = doubt
    const r = startRun("1", "Something vague", w)
    return until({ ...r, at: "kind" }, (x) => waiting(x) || !!x.moving)
  }
  expect(vague("always").ask?.kind).toBe("path")
  expect(vague("never").moving).toBe("kind.small")
})

test("no match at all is a doubt, not a guess", () => {
  expect(
    judge(
      "Something vague",
      feature.nodes.find((n) => n.id === "kind")!.data.branches!
    ).sure
  ).toBe(false)
})

test("a failed check loops back, then asks once attempts run out", () => {
  const { r } = play(startRun("1", "Fix a typo", feature))
  expect(r.trail.filter((e) => e === "tests.fail")).toHaveLength(1)
  const once = structuredClone(feature)
  once.nodes.find((n) => n.id === "tests")!.data.max = 1
  expect(
    until({ ...startRun("1", "x", once), at: "tests" }, waiting).ask?.kind
  ).toBe("stuck")
})

test("the user can take back a choice Claude made", () => {
  let r = until(startRun("1", "Fix a typo", feature), waiting)
  r = until(answer(r, { text: "ok" }), waiting)
  expect(r.at).toBe("impl")
  r = reconsider(r)
  expect([r.at, r.ask?.kind, r.trail]).toEqual([
    "kind",
    "path",
    ["idea.out", "refine.out"],
  ])
})

test("seed workflows have no problem, a cut path is reported", () => {
  seedWorkflows().forEach((w) =>
    expect(problems(w, seedWorkflows())).toEqual([])
  )
  expect(
    problems(
      {
        ...feature,
        edges: feature.edges.filter((e) => e.id !== "kind.ui"),
      },
      []
    ).map((p) => p.text)
  ).toContain('"Touches the interface" leads nowhere')
})

test("an output keeps a single connection", () => {
  expect(
    connect(feature.edges, "impl", "out", "review").filter(
      (e) => e.source === "impl"
    )
  ).toMatchObject([{ target: "review" }])
})

test("export then import gives the same workflow, bad files are refused", () => {
  const copy = importJson(exportJson(feature))
  expect(exportJson(copy)).toBe(exportJson(feature))
  expect(() => importJson('{"name":"x"}')).toThrow("not a workflow")
  expect(() =>
    importJson(exportJson(feature).replace('"to": "pr"', '"to": "gone"'))
  ).toThrow("missing step")
})

test("several commands: stops or goes on after a failure, optional ones never block", () => {
  const first = (data: object) => {
    const w = structuredClone(feature)
    const node = w.nodes.find((n) => n.id === "tests")!
    node.data = {
      ...node.data,
      checks: [
        { ...makeCheck("lint"), optional: true },
        makeCheck("types"),
        makeCheck("test"),
      ],
      ...data,
    }
    const r = until(
      { ...startRun("1", "x", w), at: "tests" },
      (x) => waiting(x) || !!x.moving
    )
    return [r.moving, ...r.log.map((e) => e.text)]
  }
  expect(first({ order: "stop" })).toEqual([
    "tests.fail",
    "lint: passed",
    "types: failed",
    "test: not run",
    "Attempt 1 of 3 failed",
  ])
  expect(first({ order: "all" })).toContain("test: passed")
  expect(first({ checks: [{ ...makeCheck("lint"), optional: true }] })[0]).toBe(
    "tests.pass"
  )
  expect(first({ max: 1, giveUp: "pass" })[0]).toBe("tests.pass")
})

test("intersection settings: strict needs several clues, fallback when nothing fits", () => {
  const at = (request: string, data: object) => {
    const w = structuredClone(feature)
    Object.assign(w.nodes.find((n) => n.id === "kind")!.data, data)
    return until(
      { ...startRun("1", request, w), at: "kind" },
      (x) => waiting(x) || !!x.moving
    )
  }
  expect(at("Fix a typo", { certainty: "strict" }).ask?.kind).toBe("path")
  expect(at("Fix a typo on a label", { certainty: "strict" }).moving).toBe(
    "kind.small"
  )
  expect(at("Something vague", { fallback: "rules" }).moving).toBe("kind.rules")
})

test("a run remembers what each step did, within the files it may change", () => {
  const { r } = play(
    startRun("1", "Add a button to the orders screen", feature)
  )
  const by = (node: string, kind: string) =>
    r.history.filter((a) => a.node === node && a.kind === kind)
  expect(by("refine", "read")).toHaveLength(2)
  expect(by("refine", "edit")).toEqual([])
  expect(by("design", "edit").map((a) => a.target)).toEqual([
    "design/checkout.html",
  ])
  expect(by("tests", "run").filter((a) => a.failed)).toHaveLength(1)
  expect(r.doing).toBeUndefined()
})

test("Claude shows what it is doing, and nothing while it waits", () => {
  const seen: string[] = []
  let r = { ...startRun("1", "Fix a typo", feature), at: "impl" }
  for (let i = 0; i < 10 && !waiting(r); i++) {
    r = tick(r)
    if (r.doing) seen.push(r.doing.kind)
  }
  expect(seen).toEqual(["think", "read", "read", "think"])
  expect([r.ask?.kind, r.doing]).toEqual(["command", undefined])
})

test("a step can start another workflow and wait for its end", () => {
  const [bug, release] = [1, 2].map((i) => seedWorkflows()[i])
  const caller = structuredClone(release)
  const step = caller.nodes.find((n) => n.id === "notes")!
  step.data = makeNode("workflow", step.position, { workflow: "bug" }).data
  const all = [bug, caller]
  let runs = [startRun("1", "Fix the cart", caller)]
  const beat = (until: () => boolean) => {
    for (let i = 0; i < 200 && !until(); i++)
      runs = advance(runs, all).map((r) =>
        r.ask && r.parent ? answer(r, reply(r)) : r
      )
  }
  beat(() => runs.length === 2)
  expect(runs[1]).toMatchObject({
    parent: "1",
    request: "Fix the cart",
    workflowId: "bug",
  })
  expect(runs[0].at).toBe("notes")
  beat(() => runs[0].at === "ok")
  expect([runs[1].state, runs[0].trail]).toEqual([
    "done",
    ["idea.out", "notes.out"],
  ])

  step.data.background = true
  runs = [startRun("1", "x", caller)]
  beat(() => runs[0].at === "ok")
  expect(runs[1].state).not.toBe("done")
})

test("workflows that start each other forever are refused", () => {
  const [a, b] = seedWorkflows().slice(1, 3)
  const call = (w: typeof a, target: string) => {
    const n = w.nodes.find((n) => n.data.kind === "step")!
    n.data = makeNode("workflow", n.position, { workflow: target }).data
  }
  call(a, b.id)
  expect(problems(a, [a, b])).toEqual([])
  call(b, a.id)
  expect(problems(a, [a, b]).map((p) => p.text)).toEqual([
    "This would start the same workflows forever",
  ])
  expect(problems(a, [a])[0].text).toBe("The chosen workflow no longer exists")
})

test("a file to read is put forward, then changed or not after a message", () => {
  let r = until(
    startRun("1", "Add a button to the orders screen", feature),
    waiting
  )
  r = until(answer(r, { text: "Every customer" }), waiting)
  expect(r.ask).toMatchObject({ docs: ["design/checkout.html"] })
  const [doc] = r.docs!
  expect(isNew(doc)).toBe(true)

  const tell = (text: string) =>
    work(work({ ...doc, seen: 1, talk: [{ from: "you", text }] }))
  expect(tell("Why this order?").versions).toHaveLength(1)
  const changed = tell("Add <b>tax</b>")
  expect(changed.versions[1]).toContain("Add &lt;b&gt;tax")
  expect(isNew(changed)).toBe(true)
  expect(work(changed)).toBe(changed)
  expect([...changedLines("a\nb", "a\nc\n\nb")]).toEqual([2])
})

test("a group folds into one card, and unfolds exactly as it was", () => {
  const start = tidy(addGroup(feature, ["design", "spec", "ok"]))
  const { id } = start.groups![0]
  const place = (g: typeof start) => g.nodes.map((n) => [n.id, n.position])
  const folded = toggle(start, id)
  const drawn = visible(folded)
  expect(drawn.nodes.map((n) => n.id)).not.toContain("spec")
  expect(
    drawn.edges.filter((e) => e.source === id || e.target === id).length
  ).toBe(4)
  const below = (g: typeof start) =>
    g.nodes.find((n) => n.id === "tests")!.position.y
  expect(below(folded)).toBeLessThan(below(start))
  expect(place(toggle(folded, id))).toEqual(place(start))
  expect(ungroup(folded, id).nodes).toHaveLength(feature.nodes.length)
  expect(problems(folded as typeof feature, [])).toEqual([])
})

test("dropping a step on a group puts it inside, taking it out removes it", () => {
  let g = tidy(addGroup(feature, ["design"]))
  const put = (x: number, y: number) =>
    regroup(
      {
        ...g,
        nodes: g.nodes.map((n) =>
          n.id === "review" ? { ...n, position: { x, y } } : n
        ),
      },
      ["review"]
    )
  const { x, y } = frame(g.groups![0])
  g = put(x + 20, y + 40)
  expect(g.groups![0].nodes).toEqual(["design", "review"])
  g = put(x + 5000, y)
  expect(g.groups![0].nodes).toEqual(["design"])
  // Onto a folded card: inside as well.
  g = toggle(g, g.groups![0].id)
  const card = frame(g.groups![0])
  g = put(card.x, card.y)
  expect(g.groups![0].nodes).toEqual(["design", "review"])
  expect(
    settle({ ...g, nodes: g.nodes.filter((n) => n.id !== "design") }).groups![0]
      .nodes
  ).toEqual(["review"])
})

test("groups survive export and import", () => {
  const w = { ...feature, ...addGroup(feature, ["design", "spec"]) }
  expect(importJson(exportJson(w)).groups).toEqual(w.groups)
})

test("a step dropped on a folded group is not in the way once unfolded", () => {
  const start = tidy(addGroup(feature, ["design", "spec"]))
  const { id } = start.groups![0]
  const folded = toggle(start, id)
  const { x, y } = frame(folded.groups![0])
  const dropped = regroup(
    {
      ...folded,
      nodes: folded.nodes.map((n) =>
        n.id === "review" ? { ...n, position: { x, y } } : n
      ),
    },
    ["review"]
  )
  const open = toggle(dropped, id)
  const { box } = settle(open).groups![0]
  const next = open.nodes.find((n) => n.id === "ok")!
  expect(next.position.y).toBeGreaterThanOrEqual(box.y + box.h)
})

test("a group grows with the steps inside", () => {
  const start = addGroup(feature, ["design", "spec"])
  const grown = settle({
    ...start,
    nodes: start.nodes.map((n) =>
      n.id === "spec"
        ? { ...n, data: { ...n.data, history: [{ kind: "read", text: "a" }] } }
        : n
    ) as typeof start.nodes,
  })
  expect(grown.groups![0].box.h).toBeGreaterThan(start.groups![0].box.h)
})
