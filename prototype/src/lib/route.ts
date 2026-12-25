type Point = { x: number; y: number }
export type Box = Point & { id: string; w: number; h: number }

const GAP = 32
const RADIUS = 14

/** Straight segments joined by rounded corners. */
function rounded(points: Point[]) {
  const [first, ...rest] = points
  const toward = (a: Point, b: Point, d: number) => {
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1
    return {
      x: a.x + ((b.x - a.x) * d) / length,
      y: a.y + ((b.y - a.y) * d) / length,
    }
  }
  return rest.reduce((path, p, i) => {
    const next = rest[i + 1]
    if (!next) return `${path}L${p.x} ${p.y}`
    const before = points[i]
    const r = Math.min(
      RADIUS,
      Math.hypot(p.x - before.x, p.y - before.y) / 2,
      Math.hypot(next.x - p.x, next.y - p.y) / 2
    )
    const a = toward(p, before, r)
    const b = toward(p, next, r)
    return `${path}L${a.x} ${a.y}Q${p.x} ${p.y} ${b.x} ${b.y}`
  }, `M${first.x} ${first.y}`)
}

/**
 * Path of a link, from the bottom of a step to the top of another.
 * It curves when the way is clear. Otherwise, or to go back up, it takes a lane beside the steps in between.
 */
export function route(
  from: Point,
  to: Point,
  boxes: Box[],
  source: string,
  target: string
) {
  const back = to.y < from.y + 16
  const [top, bottom] = back ? [to.y - 8, from.y + 8] : [from.y + 8, to.y - 8]
  const between = boxes.filter(
    (b) =>
      b.y < bottom &&
      b.y + b.h > top &&
      (back || (b.id !== source && b.id !== target))
  )
  const [left, right] = [
    Math.min(from.x, to.x) - 12,
    Math.max(from.x, to.x) + 12,
  ]
  const blocked = back || between.some((b) => b.x < right && b.x + b.w > left)
  if (!blocked) {
    const middle = (from.y + to.y) / 2
    return {
      path: `M${from.x} ${from.y}C${from.x} ${middle} ${to.x} ${middle} ${to.x} ${to.y}`,
      x: (from.x + to.x) / 2,
      y: middle,
    }
  }
  // Only steps touching the lane matter: start from the straight way and push outwards until it is free.
  const own = boxes.find((b) => b.id === source)
  const sideways = own && from.x < own.x + own.w / 2 - 1 ? -1 : 1
  let lane = sideways < 0 ? left - GAP : right + GAP
  for (let moved = true; moved;) {
    moved = false
    for (const b of between)
      if (lane > b.x - GAP + 1 && lane < b.x + b.w + GAP - 1) {
        lane = sideways < 0 ? b.x - GAP : b.x + b.w + GAP
        moved = true
      }
  }
  const out = from.y + 22
  const into = to.y - 26
  return {
    path: rounded([
      from,
      { x: from.x, y: out },
      { x: lane, y: out },
      { x: lane, y: into },
      { x: to.x, y: into },
      to,
    ]),
    x: lane,
    y: (out + into) / 2,
  }
}
