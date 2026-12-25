import type { Edge, Node } from "@xyflow/react"
import { useLayoutEffect, useRef, useState } from "react"
import { flushSync } from "react-dom"
import type { Drawing } from "@/gen/factory/v1/drawing_pb"
import { underWay } from "@/lib/under-way"
import type { Boxes } from "./graph"

const DURATION = 300
const isStill = () => matchMedia("(prefers-reduced-motion: reduce)").matches

const sides = ["x", "y", "width", "height"] as const

/** Takes each card from where it is to where it goes. Its links follow, which a CSS transition would not let them do. */
function createGlide(show: (boxes: Boxes) => void) {
  let now: Boxes = {}
  let goals: Boxes = {}
  let held: Boxes = {}
  let frame = 0
  let holds = 0
  let arrive = () => {}
  const settle = () => {
    cancelAnimationFrame(frame)
    arrive()
    const from = now
    const moving = Object.keys(goals).filter(
      (id) =>
        !held[id] &&
        from[id] &&
        sides.some((side) => from[id][side] !== goals[id][side])
    )
    now = { ...goals, ...held }
    if (moving.length === 0 || isStill()) return show(held)
    void underWay(new Promise<void>((done) => (arrive = done)))
    const start = performance.now()
    const step = (time: number) => {
      const done = Math.min(Math.max((time - start) / DURATION, 0), 1)
      const part = 1 - (1 - done) ** 3
      const between: Boxes = { ...held }
      for (const id of moving) {
        const [a, b] = [from[id], goals[id]]
        const at = (side: (typeof sides)[number]) =>
          a[side] + (b[side] - a[side]) * part
        between[id] = {
          x: at("x"),
          y: at("y"),
          width: at("width"),
          height: at("height"),
        }
      }
      now = { ...goals, ...between }
      if (done < 1) frame = requestAnimationFrame(step)
      // Before this frame is painted, or the cards would be seen at their goal first.
      flushSync(() => show(done < 1 ? between : held))
      if (done === 1) arrive()
    }
    frame = requestAnimationFrame(step)
  }
  return {
    to(drawing: Drawing | undefined) {
      goals = {}
      for (const [id, { box }] of Object.entries(drawing?.cards ?? {}))
        if (box) goals[id] = box
      settle()
    },
    boxOf: (id: string) => now[id],
    /** Cards that follow the hand. Gives what to release once the server has them. */
    hold(boxes: Boxes) {
      held = { ...held, ...boxes }
      now = { ...now, ...held }
      show(held)
      return ++holds
    },
    release(hold: number) {
      // Moved again meanwhile.
      if (hold !== holds) return
      held = {}
      settle()
    },
  }
}

export function useGlide(drawing: Drawing | undefined) {
  const [boxes, show] = useState<Boxes>({})
  const [glide] = useState(() => createGlide(show))
  useLayoutEffect(() => glide.to(drawing), [glide, drawing])
  return { boxes, glide }
}

const LEAVING = 200
const ARRIVING = 300

type Shown<N, E> = { nodes: N[]; edges: E[] }

/** From one step to the next, when several come one after the other. */
const TURN = 140

/**
 * Lets what was added to the canvas fade in, and what was removed from it fade out. The nodes of `inTurn` come one after
 * the other.
 */
export function useComings<N extends Node, E extends Edge>(
  now: Shown<N, E>,
  drawing: Drawing | undefined,
  inTurn: string[] = []
): Shown<N, E> {
  const before = useRef<Shown<N, E>>(undefined)
  const [gone, setGone] = useState<Shown<N, E>>()
  const [fresh, setFresh] = useState<string[]>([])
  const latest = useRef(now)
  const turns = inTurn.length
  useLayoutEffect(() => {
    latest.current = now
  })
  useLayoutEffect(() => {
    const { nodes, edges } = latest.current
    const last = before.current
    before.current = latest.current
    if (!last || last.nodes.length === 0) return
    const has = new Set([...nodes, ...edges].map((x) => x.id))
    const had = new Set([...last.nodes, ...last.edges].map((x) => x.id))
    setGone({
      nodes: last.nodes.filter((n) => !has.has(n.id)),
      edges: last.edges.filter((e) => !has.has(e.id)),
    })
    setFresh([...has].filter((id) => !had.has(id)))
    const timers = [
      setTimeout(() => setGone(undefined), LEAVING),
      setTimeout(() => setFresh([]), ARRIVING + turns * TURN),
    ]
    return () => timers.forEach(clearTimeout)
  }, [drawing, turns])
  const isHere = new Set([...now.nodes, ...now.edges].map((x) => x.id))
  const isFresh = new Set(fresh)
  const wait = (x: N | E) => {
    const ends = "source" in x ? [x.source, x.target] : [x.id]
    const turn = Math.max(...ends.map((id) => inTurn.indexOf(id)), 0)
    return { ...x.style, "--wait": `${turn * TURN}ms` }
  }
  const show = <T extends N | E>(here: T[], left: T[] = []): T[] => [
    ...left
      .filter((x) => !isHere.has(x.id))
      .map((x) => ({ ...x, selected: false, className: "leaving" })),
    ...(fresh.length === 0
      ? here
      : here.map((x) =>
          isFresh.has(x.id) ? { ...x, className: "fresh", style: wait(x) } : x
        )),
  ]
  return {
    nodes: show(now.nodes, gone?.nodes),
    edges: show(now.edges, gone?.edges),
  }
}
