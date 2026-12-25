import type { XYPosition } from "@xyflow/react"
import {
  arrange,
  newId,
  nodeHeight,
  nodeWidth,
  type FlowEdge,
  type FlowNode,
  type Group,
} from "./workflow"

/** Groups only tidy the drawing: a run goes through their steps as if they were not there. */
export type Graph = { nodes: FlowNode[]; edges: FlowEdge[]; groups?: Group[] }

const PAD = 24
const HEAD = 44
export const FOLDED = { w: 240, h: 96 }

const sizeOf = (n: FlowNode) => ({
  w: nodeWidth(n.data),
  h: nodeHeight(n.data),
})

/** Where a group is drawn: its whole frame, or a card once folded. */
export const frame = ({ box, folded }: Group) =>
  folded ? { x: box.x + (box.w - FOLDED.w) / 2, y: box.y, ...FOLDED } : box

/** The frame follows the steps inside. An empty group keeps its own. */
function fit(g: Group, nodes: FlowNode[]): Group {
  const inside = nodes.filter((n) => g.nodes.includes(n.id))
  if (inside.length === 0) return g
  const x = Math.min(...inside.map((n) => n.position.x)) - PAD
  const y = Math.min(...inside.map((n) => n.position.y)) - PAD - HEAD
  const right = Math.max(...inside.map((n) => n.position.x + sizeOf(n).w))
  const bottom = Math.max(...inside.map((n) => n.position.y + sizeOf(n).h))
  return { ...g, box: { x, y, w: right + PAD - x, h: bottom + PAD - y } }
}

/** Forgets removed steps, and fits the frames again. */
export function settle(graph: Graph): Graph {
  if (!graph.groups?.length) return graph
  const ids = new Set(graph.nodes.map((n) => n.id))
  return {
    ...graph,
    groups: graph.groups.map((g) =>
      fit({ ...g, nodes: g.nodes.filter((id) => ids.has(id)) }, graph.nodes)
    ),
  }
}

const move = (n: FlowNode, dx: number, dy: number): FlowNode => ({
  ...n,
  position: { x: n.position.x + dx, y: n.position.y + dy },
})

export function moveGroup(graph: Graph, id: string, to: XYPosition): Graph {
  const group = graph.groups!.find((g) => g.id === id)!
  const from = frame(group)
  const [dx, dy] = [to.x - from.x, to.y - from.y]
  return {
    ...graph,
    nodes: graph.nodes.map((n) =>
      group.nodes.includes(n.id) ? move(n, dx, dy) : n
    ),
    groups: graph.groups!.map((g) =>
      g === group
        ? { ...g, box: { ...g.box, x: g.box.x + dx, y: g.box.y + dy } }
        : g
    ),
  }
}

/** Moves steps down or up, with the folded or empty groups among `ids`. */
function shift(graph: Graph, ids: Set<string>, by: number): Graph {
  return {
    ...graph,
    nodes: graph.nodes.map((n) => (ids.has(n.id) ? move(n, 0, by) : n)),
    groups: graph.groups?.map((g) =>
      ids.has(g.id) ? { ...g, box: { ...g.box, y: g.box.y + by } } : g
    ),
  }
}

/** Makes room from a height down. A folded group moves as a whole. */
export function makeRoom(graph: Graph, y: number, by: number): Graph {
  const groups = graph.groups ?? []
  const folded = groups.filter((g) => g.folded)
  const hidden = new Set(folded.flatMap((g) => g.nodes))
  return settle(
    shift(
      graph,
      new Set([
        ...graph.nodes
          .filter((n) => !hidden.has(n.id) && n.position.y >= y)
          .map((n) => n.id),
        ...groups
          .filter((g) => (g.folded || !g.nodes.length) && g.box.y >= y)
          .flatMap((g) => [g.id, ...g.nodes]),
      ]),
      by
    )
  )
}

/** Folds a group into one card and closes the gap below it, or opens it again. */
export function toggle(graph: Graph, id: string): Graph {
  const group = graph.groups!.find((g) => g.id === id)!
  const gap = Math.max(0, group.box.h - FOLDED.h)
  const others = graph.groups!.filter((g) => g !== group)
  const grouped = new Set(graph.groups!.flatMap((g) => g.nodes))
  const { x, w, y } = group.box
  // Whole things only: a group beside must not be torn apart.
  const things = [
    ...others.map((g) => ({ ...frame(g), ids: [g.id, ...g.nodes] })),
    ...graph.nodes
      .filter((n) => !grouped.has(n.id))
      .map((n) => ({ ...n.position, ...sizeOf(n), ids: [n.id] })),
  ]
  const ids = new Set(
    group.folded
      ? [
          // What came up when it was folded, and what was put below since.
          ...(group.moved ?? []),
          ...things
            .filter((t) => t.y >= y + FOLDED.h && t.x < x + w && t.x + t.w > x)
            .flatMap((t) => t.ids),
        ]
      : things.filter((t) => t.y >= y + group.box.h).flatMap((t) => t.ids)
  )
  // A step dropped on the card since it was folded already has its place inside.
  group.nodes.forEach((n) => ids.delete(n))
  const next = shift(graph, ids, group.folded ? gap : -gap)
  return {
    ...next,
    nodes: next.nodes.map((n) =>
      group.nodes.includes(n.id) && n.selected ? { ...n, selected: false } : n
    ),
    groups: next.groups!.map((g) =>
      g.id === id
        ? {
            ...g,
            folded: !g.folded,
            moved: group.folded ? undefined : [...ids],
          }
        : g
    ),
  }
}

/** The group under the middle of a step. */
export const groupAt = (graph: Graph, n: FlowNode) => {
  const { w, h } = sizeOf(n)
  const [x, y] = [n.position.x + w / 2, n.position.y + h / 2]
  return graph.groups?.findLast((g) => {
    const f = frame(g)
    return x > f.x && x < f.x + f.w && y > f.y && y < f.y + f.h
  })
}

/** After a move: steps dropped on a group join it, those taken out leave it. */
export function regroup(graph: Graph, ids: string[]): Graph {
  if (!graph.groups?.length) return graph
  return settle(
    ids.reduce((g, id) => {
      const node = g.nodes.find((n) => n.id === id)
      if (!node) return g
      const target = groupAt(g, node)
      const groups = g.groups!.map((x) =>
        x === target
          ? x.nodes.includes(id)
            ? x
            : { ...x, nodes: [...x.nodes, id] }
          : { ...x, nodes: x.nodes.filter((m) => m !== id) }
      )
      if (!target?.folded) return { ...g, groups }
      // Dropped on a folded card: it goes below the hidden steps.
      const { x, y, h } = target.box
      const position = {
        x: x + PAD,
        y: target.nodes.length ? y + h + PAD : y + HEAD + PAD,
      }
      return {
        ...g,
        groups,
        nodes: g.nodes.map((n) =>
          n.id === id ? { ...n, position, selected: false } : n
        ),
      }
    }, graph)
  )
}

export function addGroup(
  graph: Graph,
  nodes: string[],
  at?: XYPosition
): Graph {
  const group: Group = {
    id: newId(),
    name: "",
    folded: false,
    nodes,
    box: { x: 0, y: 0, ...at, w: 320, h: 220 },
  }
  return settle({
    ...graph,
    nodes: graph.nodes.map((n) => ({ ...n, selected: false })),
    groups: [
      ...(graph.groups ?? []).map((g) => ({
        ...g,
        nodes: g.nodes.filter((id) => !nodes.includes(id)),
      })),
      group,
    ],
  })
}

/** Removes the group, never its steps. */
export function ungroup(graph: Graph, id: string): Graph {
  const open = graph.groups!.find((g) => g.id === id)!.folded
    ? toggle(graph, id)
    : graph
  return { ...open, groups: open.groups!.filter((g) => g.id !== id) }
}

const strength = { idle: 0, done: 1, moving: 2 }

/** What is drawn: steps of folded groups are hidden, and their links go to the card. */
export function visible({ nodes, edges, groups = [] }: Graph) {
  const home = new Map(
    groups.filter((g) => g.folded).flatMap((g) => g.nodes.map((n) => [n, g.id]))
  )
  if (home.size === 0) return { nodes, edges }
  const links = new Map<string, FlowEdge>()
  for (const e of edges) {
    const [from, to] = [home.get(e.source), home.get(e.target)]
    if (from && from === to) continue
    const link: FlowEdge =
      from || to
        ? {
            ...e,
            source: from ?? e.source,
            sourceHandle: from ? "out" : e.sourceHandle,
            target: to ?? e.target,
            targetHandle: "in",
            selected: false,
            selectable: false,
            deletable: false,
            reconnectable: false,
            data: { ...e.data, folded: true },
          }
        : e
    const key = `${link.source}.${link.sourceHandle}>${link.target}`
    const twin = links.get(key)
    const weight = (x: FlowEdge) => strength[x.data?.state ?? "idle"]
    if (!twin || weight(link) > weight(twin)) links.set(key, link)
  }
  return {
    nodes: nodes.filter((n) => !home.has(n.id)),
    edges: [...links.values()],
  }
}

/** Lays everything out again, each group kept together. */
export function tidy(graph: Graph): Graph {
  const groups = graph.groups ?? []
  const shown = visible(graph)
  const cards = groups
    .filter((g) => g.folded)
    .map((g): FlowNode => ({
      id: g.id,
      type: "card",
      position: { x: 0, y: 0 },
      measured: { width: FOLDED.w, height: FOLDED.h },
      data: { kind: "step", name: g.name },
    }))
  const placed = new Map(
    arrange(
      [...shown.nodes, ...cards],
      shown.edges,
      groups.filter((g) => !g.folded)
    ).map((n) => [n.id, n.position])
  )
  const open = {
    ...graph,
    nodes: graph.nodes.map((n) => ({
      ...n,
      position: placed.get(n.id) ?? n.position,
    })),
  }
  return settle(
    cards.reduce((g, c) => moveGroup(g, c.id, placed.get(c.id)!), open)
  )
}
