/**
 * Keeps the objects of the last message that did not change, so that only what changed is drawn again. The new message
 * has just been received: nothing else holds it yet, and it is modified.
 */
export function share<T>(before: T, now: T): T {
  return keep(before, now) as T
}

function keep(before: unknown, now: unknown): unknown {
  if (Object.is(before, now)) return before
  if (!isObject(before) || !isObject(now)) return now
  if (Array.isArray(before) !== Array.isArray(now)) return now
  const names = Object.keys(now)
  let same = names.length === Object.keys(before).length
  for (const name of names) {
    const kept = keep(before[name], now[name])
    if (kept !== before[name] || !(name in before)) same = false
    now[name] = kept
  }
  return same ? before : now
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null
