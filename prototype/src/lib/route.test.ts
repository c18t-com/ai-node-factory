import { expect, test } from "vitest"
import { toggle, type Graph } from "./groups"
import { route } from "./route"
import { seedWorkflows } from "./seeds"
import { nodeHeight, nodeWidth, outputs } from "./workflow"

const box = (id: string, x: number, y: number) => ({ id, x, y, w: 200, h: 100 })

test("goes straight when the way is clear", () => {
  expect(
    route(
      { x: 100, y: 100 },
      { x: 100, y: 200 },
      [box("a", 0, 0), box("b", 0, 200)],
      "a",
      "b"
    ).path
  ).toContain("C")
})

test("goes around a step in between, and beside the steps when going back up", () => {
  const boxes = [box("a", 0, 0), box("wall", 0, 200), box("b", 0, 400)]
  expect(
    route({ x: 100, y: 100 }, { x: 100, y: 400 }, boxes, "a", "b").x
  ).toBeGreaterThan(200)
  expect(
    route({ x: 60, y: 500 }, { x: 100, y: 0 }, boxes, "b", "a").x
  ).toBeLessThan(0)
})

test("no lane of a seed workflow crosses a step", () => {
  for (const w of seedWorkflows()) {
    // Groups are unfolded, to have every step in the way.
    const { nodes, edges } = (w.groups ?? []).reduce<Graph>(
      (g, { id }) => toggle(g, id),
      w
    )
    const boxes = nodes.map((n) => ({
      id: n.id,
      ...n.position,
      w: nodeWidth(n.data),
      h: nodeHeight(n.data),
    }))
    for (const e of edges) {
      const [s, t] = [e.source, e.target].map((id) =>
        boxes.find((b) => b.id === id)!
      )
      const outs = outputs(nodes.find((n) => n.id === e.source)!.data)
      const from = {
        x:
          s.x +
          (s.w * (outs.findIndex((o) => o.id === e.sourceHandle) + 0.5)) /
            outs.length,
        y: s.y + s.h,
      }
      const { x, y } = route(
        from,
        { x: t.x + t.w / 2, y: t.y },
        boxes,
        e.source,
        e.target
      )
      expect(
        boxes.filter(
          (b) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h
        ),
        e.id
      ).toEqual([])
    }
  }
})
