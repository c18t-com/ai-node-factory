import type { Page } from "@playwright/test"
import {
  canvas,
  card,
  drag,
  dragCard,
  edit,
  expect,
  flow,
  grip,
  hold,
  line,
  middle,
  select,
  start,
  still,
  test,
  tile,
} from "./claude.ts"

test.use({ viewport: { width: 1440, height: 1000 } })
// Every test needs a session.
test.beforeEach(({ claude }) => expect(claude).toBeDefined())

const steps = flow(
  "Shop",
  "start > a, a > b, b > c, c > end",
  Object.fromEntries(
    ["a", "b", "c"].map((id) => [id, { claude: { instructions: `Do ${id}.` } }])
  )
)
const box = { x: -24, y: 372, width: 320, height: 412 }
/** B and C are in the group. */
const grouped = {
  ...steps,
  groups: [{ id: "g", name: "Both", steps: ["b", "c"], box }],
}
const group = (page: Page, name = "Both") => card(page, name)
const inside = async (page: Page, step: string, name = "Both") => {
  const [s, g] = [
    (await card(page, step).boundingBox())!,
    (await group(page, name).boundingBox())!,
  ]
  return (
    s.x >= g.x &&
    s.y >= g.y &&
    s.x + s.width <= g.x + g.width &&
    s.y + s.height <= g.y + g.height
  )
}
const cover = (
  a: { x: number; y: number; width: number; height: number },
  b: typeof a
) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height
const fold = (page: Page, name = "Both") =>
  page.getByRole("button", { name: `Fold ${name}`, exact: true }).click()
const unfold = (page: Page, name = "Both") =>
  page.getByRole("button", { name: `Unfold ${name}`, exact: true }).click()
const fitAll = async (page: Page) => {
  await still(page)
  await page.getByRole("button", { name: "See everything" }).click()
  await still(page)
}

test("step-groups: Same steps with or without groups", async ({
  claude,
  add,
  api,
}) => {
  const received = []
  // Once a run is over, Claude waits for the next one.
  let next = claude.call("listen")
  for (const workflow of [steps, grouped]) {
    await start(api, await add(workflow))
    received.push([
      await next,
      await claude.finish("a"),
      await claude.finish("b"),
    ])
    next = claude.finish("c")
  }
  const bare = (texts: string[]) =>
    texts.map((t) => t.replaceAll(/\((step|run)-[^)]*\)/g, ""))
  expect(received[0][1]).toContain("Current step: B")
  expect(bare(received[1])).toEqual(bare(received[0]))
})

test("step-groups: From selected steps", async ({ page, add, api }) => {
  const { now } = await edit(page, { add, api }, steps)
  await fitAll(page)
  await select(page, "A", "B", "C")
  await page.getByRole("button", { name: "Group 3 steps" }).click()
  await expect(page.getByLabel("Group name")).toBeFocused()
  await page.keyboard.type("Work")
  await expect(group(page, "Work")).toBeVisible()
  await still(page)
  for (const name of ["A", "B", "C"])
    expect(await inside(page, name, "Work")).toBe(true)
  await expect
    .poll(async () => (await now()).groups)
    .toMatchObject([{ name: "Work", steps: ["a", "b", "c"] }])
})

test("step-groups: Empty group", async ({ page, add, api }) => {
  const { now } = await edit(page, { add, api }, steps)
  await tile(page, "Group").click()
  await expect(group(page, "Group")).toContainText("Drop steps here")
  expect((await now()).groups).toHaveLength(1)
  expect((await now()).groups[0].steps ?? []).toEqual([])
})

test("step-groups: Already in a group", async ({ page, add, api }) => {
  const { now } = await edit(page, { add, api }, grouped)
  await fitAll(page)
  await select(page, "A", "B")
  await page.keyboard.press("ControlOrMeta+g")
  await expect
    .poll(async () => (await now()).groups.map((g) => g.steps))
    .toEqual([["c"], ["a", "b"]])
})

const beside = {
  ...grouped,
  steps: grouped.steps.map((s) =>
    s.id === "a" ? { ...s, position: { x: 400, y: 220 } } : s
  ),
}
async function carry(page: Page, name: string, to: { x: number; y: number }) {
  const from = await grip(page, name)
  const center = await middle(card(page, name))
  await hold(page, from, {
    x: from.x + to.x - center.x,
    y: from.y + to.y - center.y,
  })
}

test("step-groups: Dropped in an open group", async ({ page, add, api }) => {
  const { now } = await edit(page, { add, api }, beside)
  await fitAll(page)
  await carry(page, "A", await middle(group(page)))
  await page.mouse.up()
  await expect
    .poll(async () => (await now()).groups[0].steps)
    .toEqual(["b", "c", "a"])
  await still(page)
  expect(await inside(page, "A")).toBe(true)
})

test("step-groups: Dropped on a folded group", async ({ page, add, api }) => {
  const { now } = await edit(page, { add, api }, beside)
  await fitAll(page)
  await fold(page)
  await still(page)
  await expect(group(page)).toContainText("2 steps")
  await carry(page, "A", await middle(group(page)))
  await page.mouse.up()
  await expect(group(page)).toContainText("3 steps")
  await expect(card(page, "A")).toBeHidden()
  expect((await now()).groups[0].steps).toEqual(["b", "c", "a"])
})

test("step-groups: Step added while folded", async ({ page, add, api }) => {
  await edit(page, { add, api }, beside)
  await fitAll(page)
  await fold(page)
  await still(page)
  await carry(page, "A", await middle(group(page)))
  await page.mouse.up()
  await expect(group(page)).toContainText("3 steps")
  await unfold(page)
  await fitAll(page)
  expect(await inside(page, "A")).toBe(true)
  const [a, b, c] = await Promise.all(
    ["A", "B", "C"].map((name) => card(page, name).boundingBox())
  )
  expect(cover(a!, b!) || cover(a!, c!) || cover(b!, c!)).toBe(false)
})

test("step-groups: Target shown", async ({ page, add, api }) => {
  await edit(page, { add, api }, beside)
  await fitAll(page)
  await expect(group(page)).not.toHaveAttribute("data-over")
  await carry(page, "A", await middle(group(page)))
  await expect(group(page)).toHaveAttribute("data-over", "true")
  await page.mouse.up()
  await expect(group(page)).not.toHaveAttribute("data-over")
})

test("step-groups: Taken out", async ({ page, add, api }) => {
  const { now } = await edit(page, { add, api }, grouped)
  await fitAll(page)
  await dragCard(page, "B", 400, 0)
  await expect.poll(async () => (await now()).groups[0].steps).toEqual(["c"])
  await fitAll(page)
  expect(await inside(page, "B")).toBe(false)
  expect(await inside(page, "C")).toBe(true)
})

test("step-groups: Step moved inside", async ({ page, add, api }) => {
  const { now } = await edit(page, { add, api }, grouped)
  await fitAll(page)
  const before = (await now()).groups[0].box
  await dragCard(page, "B", 60, 0)
  await expect
    .poll(async () => (await now()).groups[0].box.width)
    .toBeGreaterThan(before.width + 40)
  await still(page)
  expect(await inside(page, "B")).toBe(true)
  expect(await inside(page, "C")).toBe(true)
})

test("step-groups: Step deleted", async ({ page, add, api }) => {
  const { now } = await edit(page, { add, api }, grouped)
  await fitAll(page)
  const before = (await now()).groups[0].box
  await select(page, "C")
  await page.keyboard.press("Delete")
  await expect(card(page, "C")).toBeHidden()
  const { groups } = await now()
  expect(groups[0].box.height).toBeLessThan(before.height - 150)
  await still(page)
  expect(await inside(page, "B")).toBe(true)
})

const seven = {
  ...line(
    "Long",
    ...Array.from({ length: 7 }, (_, i) => ({ name: `Work ${i}`, claude: {} }))
  ),
}
const long = {
  ...seven,
  steps: seven.steps.map((s) => (s.start ? { ...s, name: "Start" } : s)),
  groups: [
    {
      id: "g",
      name: "Both",
      steps: seven.steps.slice(1, 8).map((s) => s.id),
      box,
    },
  ],
}

test("step-groups: Folded", async ({ page, add, api }) => {
  await edit(page, { add, api }, long)
  await fitAll(page)
  await fold(page)
  await still(page)
  await expect(group(page)).toContainText("7 steps")
  await expect(page.getByLabel("Group name")).toHaveValue("Both")
  await expect(card(page, "Work 3")).toBeHidden()
  await expect(canvas(page).locator(".react-flow__node")).toHaveCount(3)
  // From the start to the card, and from the card to the end.
  await expect(canvas(page).locator(".react-flow__edge")).toHaveCount(2)
})

test("step-groups: Gap closed", async ({ page, add, api }) => {
  const { now } = await edit(page, { add, api }, long)
  await fitAll(page)
  const before = (await now()).steps.at(-1)!.position.y
  await fold(page)
  await expect
    .poll(async () => (await now()).steps.at(-1)!.position.y)
    .toBeLessThan(before - 1000)
})

test("step-groups: Folded then unfolded", async ({ page, add, api }) => {
  const { now } = await edit(page, { add, api }, long)
  await fitAll(page)
  const before = (await now()).steps
  await fold(page)
  await expect(card(page, "Work 3")).toBeHidden()
  expect((await now()).steps).not.toEqual(before)
  await unfold(page)
  await expect(card(page, "Work 3")).toBeVisible()
  expect((await now()).steps).toEqual(before)
})

test("step-groups: Opened again", async ({ page, add, api, open }) => {
  const { id } = await edit(page, { add, api }, grouped)
  await fold(page)
  await expect(card(page, "B")).toBeHidden()
  const other = await open()
  await page.goto(other.address)
  await page.goto(new URL(`/workflows/${id}`, page.url()).href)
  await expect(group(page)).toContainText("2 steps")
  await expect(card(page, "B")).toBeHidden()
})

const header = async (page: Page) => {
  const { x, y, width } = (await group(page).boundingBox())!
  return { x: x + width * 0.7, y: y + 10 }
}

test("step-groups: Moved open", async ({ page, add, api }) => {
  const { now } = await edit(page, { add, api }, grouped)
  await fitAll(page)
  const before = (await now()).steps
  const from = await header(page)
  await drag(page, from, { x: from.x + 200, y: from.y + 30 })
  await expect.poll(async () => (await now()).steps).not.toEqual(before)
  const by = (await now()).steps.map((s, i) => ({
    x: s.position.x - before[i].position.x,
    y: s.position.y - before[i].position.y,
  }))
  expect(by[2].x).toBeGreaterThan(100)
  expect(by[3]).toEqual(by[2])
  expect(by[1]).toEqual({ x: 0, y: 0 })
  await still(page)
  expect(await inside(page, "B")).toBe(true)
})

test("step-groups: Moved folded", async ({ page, add, api }) => {
  const { now } = await edit(page, { add, api }, grouped)
  await fitAll(page)
  await fold(page)
  await still(page)
  const before = (await now()).steps[2].position.x
  const { x, y, width, height } = (await group(page).boundingBox())!
  const from = { x: x + width / 2, y: y + height - 8 }
  await drag(page, from, { x: from.x + 250, y: from.y })
  await expect
    .poll(async () => (await now()).steps[2].position.x)
    .toBeGreaterThan(before + 150)
  await still(page)
  await unfold(page)
  await still(page)
  expect(await inside(page, "B")).toBe(true)
  expect(await inside(page, "C")).toBe(true)
})

test("step-groups: Ungrouped", async ({ page, add, api }) => {
  const { now } = await edit(page, { add, api }, grouped)
  await fitAll(page)
  const before = await now()
  await page.getByRole("button", { name: "Ungroup Both" }).click()
  await expect(group(page)).toBeHidden()
  await expect(card(page, "B")).toBeVisible()
  expect(await now()).toEqual({ ...before, groups: [] })
})

test("step-groups: Ungrouped while folded", async ({ page, add, api }) => {
  const { now } = await edit(page, { add, api }, grouped)
  await fitAll(page)
  await fold(page)
  await still(page)
  await page.getByRole("button", { name: "Ungroup Both" }).click()
  await expect(card(page, "C")).toBeVisible()
  await fitAll(page)
  expect((await now()).groups).toEqual([])
  const boxes = await Promise.all(
    ["Start", "A", "B", "C", "End"].map((n) => card(page, n).boundingBox())
  )
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(i + 1)) expect(cover(a!, b!)).toBe(false)
})

const tight = {
  ...grouped,
  // The end is right under the frame.
  steps: grouped.steps.map((s) =>
    s.id === "end" ? { ...s, position: { x: 52, y: 800 } } : s
  ),
}

test("step-groups: Step grows during a run", async ({ page, claude, run }) => {
  await run(tight)
  await claude.finish("a", "b")
  await fitAll(page)
  const before = (await card(page, "C").boundingBox())!
  await claude.read("src/cart.ts")
  await expect
    .poll(async () => (await card(page, "C").boundingBox())!.height)
    .toBeGreaterThan(before.height)
  await still(page)
  expect(await inside(page, "B")).toBe(true)
  expect(await inside(page, "C")).toBe(true)
})

test("step-groups: Growth during a run", async ({ page, claude, run }) => {
  await run(tight)
  await claude.finish("a", "b")
  await fitAll(page)
  const before = (await card(page, "End").boundingBox())!
  await claude.read("src/cart.ts")
  await expect
    .poll(async () => (await card(page, "End").boundingBox())!.y)
    .toBeGreaterThan(before.y + 5)
  await still(page)
  const frame = (await group(page).boundingBox())!
  for (const name of ["Start", "A", "End"])
    expect(cover(frame, (await card(page, name).boundingBox())!)).toBe(false)
})

const asks = {
  ...grouped,
  steps: grouped.steps.map((s) =>
    s.id === "c" ? { ...s, claude: undefined, approval: {} } : s
  ),
  links: grouped.links.map((l) =>
    l.from === "c" ? { ...l, output: "approved" } : l
  ),
}
const twoWays = {
  ...asks,
  links: [...asks.links, { from: "c", output: "changes", to: "a" }],
}

test("step-groups: Claude inside", async ({ page, claude, run }) => {
  await run(twoWays)
  await fold(page)
  await claude.finish("a")
  await expect(group(page)).toContainText("B")
  await expect(group(page)).toHaveClass(/node-work/)
})

test("step-groups: Developer needed inside", async ({ page, claude, run }) => {
  await run(twoWays)
  await fold(page)
  await claude.finish("a")
  await claude.begins("finish_step", { step: "b", result: "Done" })
  await expect(group(page)).toContainText("Waiting for you")
  await expect(
    page.getByRole("log").getByRole("button", { name: "Approve" })
  ).toBeVisible()
})

test("step-groups: Folded in a run only", async ({ page, add, api }) => {
  const workflow = await add(grouped)
  const run = await start(api, workflow)
  await page.goto(new URL(`/runs/${run}`, page.url()).href)
  await fold(page)
  await expect(card(page, "B")).toBeHidden()
  await page.goto(new URL(`/workflows/${workflow}`, page.url()).href)
  await expect(card(page, "B")).toBeVisible()
})
