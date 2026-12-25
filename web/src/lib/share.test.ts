import { expect, test } from "vitest"
import { share } from "./share"

test("keeps what did not change", () => {
  const before = { steps: [{ id: "a" }, { id: "b" }], at: { x: 1 } }
  const same = share(before, structuredClone(before))
  expect(same).toBe(before)

  const now = share(before, {
    steps: [{ id: "a" }, { id: "c" }, { id: "d" }],
    at: { x: 1 },
  })
  expect(now).toEqual({
    steps: [{ id: "a" }, { id: "c" }, { id: "d" }],
    at: { x: 1 },
  })
  expect(now.steps[0]).toBe(before.steps[0])
  expect(now.at).toBe(before.at)
  expect(now).not.toBe(before)
})

test("sees what was removed or emptied", () => {
  const before: { a?: number; b?: undefined | number } = { a: 1, b: 2 }
  expect(share(before, { a: 1 })).toEqual({ a: 1 })
  expect(share(before, { a: 1, b: undefined })).toEqual({ a: 1, b: undefined })
})
