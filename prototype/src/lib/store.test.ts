import { beforeEach, expect, test, vi } from "vitest"

beforeEach(() => {
  const saved = new Map<string, string>()
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => saved.set(k, v),
  })
})

test("a step inserted on a link takes its place, pushes the rest down, and undo restores everything", async () => {
  const { useStore } = await import("./store")
  const before = useStore.getState().workflows[0]
  useStore.getState().go({ name: "edit", id: before.id })
  useStore.getState().addNode("step", { x: 0, y: 0 }, { edge: "refine.out" })
  const after = useStore.getState().workflows[0]
  const added = after.nodes.at(-1)!
  const y = (w: typeof before, id: string) =>
    w.nodes.find((n) => n.id === id)!.position.y

  expect(after.edges.find((e) => e.id === "refine.out")!.target).toBe(added.id)
  expect(after.edges.find((e) => e.source === added.id)!.target).toBe("kind")
  expect(y(after, "refine")).toBe(y(before, "refine"))
  expect(added.position.y).toBe(y(before, "kind"))
  expect(y(after, "kind")).toBeGreaterThan(added.position.y)

  useStore.getState().undo()
  expect(useStore.getState().workflows[0].nodes).toEqual(before.nodes)
  expect(useStore.getState().workflows[0].edges).toEqual(before.edges)
})

test("data saved with a single command per check is kept", async () => {
  const { migrate, useStore } = await import("./store")
  const { workflows, runs } = useStore.getInitialState()
  const old = workflows[0].nodes.find((n) => n.id === "tests")!
  delete old.data.checks
  Object.assign(old.data, { command: "make test" })
  const saved = migrate({ workflows, runs }).workflows[0]
  expect(saved.nodes.find((n) => n.id === "tests")!.data).toMatchObject({
    checks: [{ run: "make test" }],
  })
  expect(saved.edges).toEqual(workflows[0].edges)
})
