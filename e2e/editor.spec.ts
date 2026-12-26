import type { Locator, Page } from "@playwright/test"
import {
  canvas,
  card,
  check,
  drag,
  dragCard,
  edit,
  expect,
  flow,
  grip,
  hold,
  inView,
  large,
  middle,
  place,
  select,
  settings,
  still,
  test,
  tile,
} from "./claude.ts"

test.use({ viewport: { width: 1440, height: 900 } })
// Every test needs a session.
test.beforeEach(({ claude }) => expect(claude).toBeDefined())

const abc = flow("Shop", "start > a, a > b, b > c, c > end", {})
const fork = flow("Shop", "start > a, a > tests, tests.pass > b, b > end", {
  tests: check("npm test"),
})

/** An empty place of the canvas. */
const away = async (page: Page) => {
  const box = (await canvas(page).boundingBox())!
  return { x: box.x + 330, y: box.y + 500 }
}
const output = (page: Page, name: string) =>
  middle(page.getByLabel(name, { exact: true }))
const between = async (page: Page, from: string, to: string) => {
  const [a, b] = [
    await output(page, `Next of ${from}`),
    await output(page, `Lead to ${to}`),
  ]
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}
const picker = (page: Page) => page.getByRole("dialog", { name: "Step to add" })
const undo = (page: Page) =>
  page.getByRole("button", { name: "Undo", exact: true })
const redo = (page: Page) =>
  page.getByRole("button", { name: "Redo", exact: true })

async function choose(page: Page, of: Locator, option: string) {
  await of.click()
  await page.getByRole("option", { name: option, exact: true }).click()
}

test("workflow-editor: Dragged", async ({ page, add, api }) => {
  const { now } = await edit(page, { add, api }, abc)
  const at = await away(page)
  const from = await middle(tile(page, "Check"))
  await drag(page, from, at)
  const box = (await card(page, "Check").boundingBox())!
  expect(Math.abs(box.x - at.x)).toBeLessThan(120)
  expect(Math.abs(box.y - at.y)).toBeLessThan(40)
  expect((await now()).steps.at(-1)).toMatchObject({
    name: "Check",
    check: { commands: [{ run: "npm test" }] },
  })
})

test("workflow-editor: Clicked", async ({ page, add, api }) => {
  await edit(page, { add, api }, abc)
  const view = await middle(canvas(page))
  await tile(page, "Check").click()
  const box = (await card(page, "Check").boundingBox())!
  expect(view.x).toBeGreaterThan(box.x)
  expect(view.x).toBeLessThan(box.x + box.width)
  expect(view.y).toBeGreaterThan(box.y)
  expect(view.y).toBeLessThan(box.y + box.height)
})

test("workflow-editor: Two clicks", async ({ page, add, api }) => {
  await edit(page, { add, api }, abc)
  for (const count of [1, 2, 3]) {
    await tile(page, "Check").click()
    await expect(card(page, "Check")).toHaveCount(count)
  }
  const boxes = await Promise.all(
    (await card(page, "Check").all()).map((c) => c.boundingBox())
  )
  const places = new Set(
    boxes.map((b) => `${Math.round(b!.x)} ${Math.round(b!.y)}`)
  )
  expect(places.size).toBe(3)
})

test("workflow-editor: Dropped on a link", async ({ page, add, api }) => {
  const { links, now } = await edit(page, { add, api }, abc)
  await drag(
    page,
    await middle(tile(page, "Check")),
    await between(page, "A", "B")
  )
  await expect(card(page, "Check")).toBeVisible()
  expect(await links()).toEqual([
    "A > Check",
    "B > C",
    "C > End",
    "Check.pass > B",
    "Start > A",
  ])
  const y = Object.fromEntries(
    (await now()).steps.map((s) => [s.name, s.position.y])
  )
  expect(y.Check).toBeGreaterThan(y.A)
  expect(y.B).toBeGreaterThan(y.Check + 130)
})

test("the tools of a link appear on it, not from elsewhere", async ({
  page,
  add,
  api,
}) => {
  await edit(page, { add, api }, abc)
  const at = await between(page, "A", "B")
  // Looks at the first frame of the animation.
  await page.evaluate(() => {
    const look = () => {
      const tools = document.querySelector("[aria-label='Insert a step here']")
      if (!tools) return requestAnimationFrame(look)
      const { x, y, width, height } = tools.getBoundingClientRect()
      document.body.dataset.seen = JSON.stringify([
        x + width / 2,
        y + height / 2,
      ])
    }
    look()
  })
  await page.mouse.move(at.x, at.y)
  const body = page.locator("body")
  await expect(body).toHaveAttribute("data-seen", /./)
  const [x, y] = JSON.parse((await body.getAttribute("data-seen"))!) as number[]
  expect(Math.hypot(x - at.x, y - at.y)).toBeLessThan(4)
})

test("workflow-editor: Added from a link", async ({ page, add, api }) => {
  const { links } = await edit(page, { add, api }, abc)
  const at = await between(page, "A", "B")
  await page.mouse.move(at.x, at.y)
  await page.getByRole("button", { name: "Insert a step here" }).click()
  await picker(page).getByRole("option", { name: "Your approval" }).click()
  await expect(card(page, "Your approval")).toBeVisible()
  await expect(picker(page)).toBeHidden()
  expect(await links()).toEqual([
    "A > Your approval",
    "B > C",
    "C > End",
    "Start > A",
    "Your approval.approved > B",
  ])
})

test("workflow-editor: Kind chosen", async ({ page, add, api }) => {
  const { links } = await edit(page, { add, api }, abc)
  const at = await away(page)
  await drag(page, await output(page, "Next of A"), at)
  await picker(page).getByRole("option", { name: "Claude step" }).click()
  await expect(card(page, "New step")).toBeVisible()
  const box = (await card(page, "New step").boundingBox())!
  expect(Math.abs(box.y - at.y)).toBeLessThan(20)
  expect(await links()).toEqual([
    "A > New step",
    "B > C",
    "C > End",
    "Start > A",
  ])
})

test("workflow-editor: Given up", async ({ page, add, api }) => {
  const { now } = await edit(page, { add, api }, abc)
  const before = await now()
  await drag(page, await output(page, "Next of A"), await away(page))
  await expect(picker(page)).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(picker(page)).toBeHidden()
  expect(await now()).toEqual(before)
  await expect(undo(page)).toBeDisabled()
})

test("workflow-editor: Dropped on the card", async ({ page, add, api }) => {
  const { links } = await edit(page, { add, api }, fork)
  await drag(
    page,
    await output(page, "Tests, Fails"),
    await middle(card(page, "B"))
  )
  await expect.poll(links).toContain("Tests.fail > B")
  await expect(picker(page)).toBeHidden()
})

test("workflow-editor: Dropped on itself", async ({ page, add, api }) => {
  const { now } = await edit(page, { add, api }, abc)
  const before = await now()
  await drag(page, await output(page, "Next of A"), await grip(page, "A"))
  await expect(picker(page)).toBeHidden()
  expect(await now()).toEqual(before)
})

test("workflow-editor: End moved", async ({ page, add, api }) => {
  const { links } = await edit(page, { add, api }, abc)
  const from = await output(page, "Lead to B")
  await drag(
    page,
    { x: from.x, y: from.y - 24 },
    await output(page, "Lead to C")
  )
  await expect.poll(links).toEqual(["A > C", "B > C", "C > End", "Start > A"])
  await undo(page).click()
  await expect.poll(links).toContain("A > B")
})

test("workflow-editor: Link removed", async ({ page, add, api }) => {
  const { links, now } = await edit(page, { add, api }, abc)
  const at = await between(page, "A", "B")
  await page.mouse.click(at.x + 1, at.y - 20)
  await page.getByRole("button", { name: "Remove this link" }).click()
  await expect.poll(links).toEqual(["B > C", "C > End", "Start > A"])
  expect((await now()).steps).toHaveLength(5)
  // The keyboard does it too.
  const next = await between(page, "B", "C")
  await page.mouse.click(next.x + 1, next.y - 20)
  await page.keyboard.press("Delete")
  await expect.poll(links).toEqual(["C > End", "Start > A"])
  expect((await now()).steps).toHaveLength(5)
})

const long = flow("Shop", "start > a, a > b, b > c, c > d, d > e, e > end", {})
/** The links from A to D and from B to C cross, and the one of B is above. */
const cross = flow("Shop", "start > a, a > d, b > c", {})
const places: Record<string, { x: number; y: number }> = {
  start: { x: 140, y: 0 },
  a: { x: 0, y: 220 },
  b: { x: 280, y: 220 },
  c: { x: 0, y: 620 },
  d: { x: 280, y: 620 },
}
const crossed = {
  ...cross,
  steps: cross.steps.map((s) => ({ ...s, position: places[s.id] })),
}

/** The links whose highlight is visible and flows. */
const highlighted = (page: Page) =>
  canvas(page)
    .locator(".react-flow__edge")
    .evaluateAll((links) =>
      links
        .filter((l) => {
          const line = l.querySelector(".edge-highlight")!
          return (
            getComputedStyle(line).opacity === "1" &&
            line
              .getAnimations()
              .some(
                (a) => a instanceof CSSAnimation && a.playState === "running"
              )
          )
        })
        .map((l) => l.getAttribute("data-id"))
        .toSorted()
    )

/** The places of the screen that a link goes through. */
const along = (page: Page, link: string) =>
  page
    .locator(`.react-flow__edge[data-id="${link}"] .react-flow__edge-path`)
    .evaluate((el) => {
      const path = el as SVGPathElement
      return Array.from({ length: 101 }, (_, i) => {
        const { x, y } = path
          .getPointAtLength((path.getTotalLength() * i) / 100)
          .matrixTransform(path.getScreenCTM()!)
        return { x, y }
      })
    })

/** Where a link crosses another one, and where it is the furthest from it. */
async function crossing(page: Page, link: string, other: string) {
  const theirs = await along(page, other)
  const gap = (p: { x: number; y: number }) =>
    Math.min(...theirs.map((q) => Math.hypot(p.x - q.x, p.y - q.y)))
  // Away from the cards.
  const places = (await along(page, link))
    .slice(15, 86)
    .toSorted((p, q) => gap(p) - gap(q))
  return { at: places[0], away: places.at(-1)! }
}

/** The link or the step that is above everything else at a place. */
const above = (page: Page, at: { x: number; y: number }) =>
  page.evaluate(
    ({ x, y }) =>
      document
        .elementsFromPoint(x, y)
        .map((el) => el.closest(".react-flow__edge, .react-flow__node"))
        .find(Boolean)
        ?.getAttribute("data-id"),
    at
  )
const aboveCrossing = async (page: Page) =>
  above(page, (await crossing(page, "a.out", "b.out")).at)

async function pointAt(page: Page, link: string, other: string) {
  const { away } = await crossing(page, link, other)
  await page.mouse.move(away.x, away.y)
}

test("workflow-editor: Links of the selected step", async ({
  page,
  add,
  api,
}) => {
  await edit(page, { add, api }, long)
  await expect(
    page.locator(`.react-flow__edge[data-id="c.out"]`)
  ).toBeAttached()
  expect(await highlighted(page)).toEqual([])
  await card(page, "B").click()
  await expect.poll(() => highlighted(page)).toEqual(["a.out", "b.out"])
  await expect(
    page.getByRole("button", { name: "Insert a step here" })
  ).toBeHidden()
})

test("workflow-editor: Links of several steps", async ({ page, add, api }) => {
  await page.setViewportSize({ width: 1440, height: 1300 })
  await edit(page, { add, api }, long)
  await expect(
    page.locator(`.react-flow__edge[data-id="d.out"]`)
  ).toBeAttached()
  await select(page, "A", "B")
  await expect
    .poll(() => highlighted(page))
    .toEqual(["a.out", "b.out", "start.out"])
})

test("workflow-editor: Selection left", async ({ page, add, api }) => {
  await edit(page, { add, api }, long)
  await card(page, "B").click()
  await expect.poll(() => highlighted(page)).toEqual(["a.out", "b.out"])
  await canvas(page).click({ position: { x: 150, y: 600 } })
  await expect(settings(page)).toBeHidden()
  await expect.poll(() => highlighted(page)).toEqual([])
})

test("workflow-editor: Step inside a folded group", async ({
  page,
  add,
  api,
}) => {
  await edit(
    page,
    { add, api },
    {
      ...long,
      groups: [
        {
          id: "g",
          name: "Inside",
          steps: ["b"],
          box: { x: -40, y: 380, width: 300, height: 200 },
        },
      ],
    }
  )
  await select(page, "B")
  await expect.poll(() => highlighted(page)).toEqual(["a.out", "b.out"])
  await page.getByRole("button", { name: /^Fold / }).click()
  await expect(card(page, "B")).toBeHidden()
  await still(page)
  expect(await highlighted(page)).toEqual(["a.out", "b.out"])
})

test("a link that was clicked stays in front", async ({ page, add, api }) => {
  await edit(page, { add, api }, crossed)
  const { away } = await crossing(page, "a.out", "b.out")
  await page.mouse.click(away.x, away.y)
  await page.mouse.move(0, 0)
  await expect(
    page.getByRole("button", { name: "Remove this link" })
  ).toBeVisible()
  expect(await aboveCrossing(page)).toBe("a.out")
})

test("workflow-editor: Pointed at under another link", async ({
  page,
  add,
  api,
}) => {
  await edit(page, { add, api }, crossed)
  expect(await aboveCrossing(page)).toBe("b.out")
  await pointAt(page, "a.out", "b.out")
  await expect.poll(() => highlighted(page)).toEqual(["a.out"])
  expect(await aboveCrossing(page)).toBe("a.out")
})

test("workflow-editor: Step selected under another link", async ({
  page,
  add,
  api,
}) => {
  // The settings would cover the crossing.
  await page.setViewportSize({ width: 1800, height: 900 })
  await edit(page, { add, api }, crossed)
  expect(await aboveCrossing(page)).toBe("b.out")
  await select(page, "A")
  await expect.poll(() => aboveCrossing(page)).toBe("a.out")
})

test("workflow-editor: Pointed at over the links of the selected step", async ({
  page,
  add,
  api,
}) => {
  await page.setViewportSize({ width: 1800, height: 900 })
  await edit(page, { add, api }, crossed)
  await select(page, "A")
  await expect(settings(page)).toBeVisible()
  await expect.poll(() => aboveCrossing(page)).toBe("a.out")
  await pointAt(page, "b.out", "a.out")
  await expect.poll(() => aboveCrossing(page)).toBe("b.out")
})

test("workflow-editor: Card kept in front", async ({ page, add, api }) => {
  await page.setViewportSize({ width: 1800, height: 900 })
  // C covers the top of B, where the link from A arrives.
  await edit(
    page,
    { add, api },
    {
      ...abc,
      steps: abc.steps.map((s) =>
        s.id === "c" ? { ...s, position: { x: 0, y: 400 } } : s
      ),
    }
  )
  await select(page, "A")
  await expect.poll(() => highlighted(page)).toContain("a.out")
  const box = (await card(page, "C").boundingBox())!
  const covered = (await along(page, "a.out")).filter(
    ({ x, y }) =>
      x > box.x + 4 &&
      x < box.x + box.width - 4 &&
      y > box.y + 4 &&
      y < box.y + box.height - 4
  )
  expect(covered.length).toBeGreaterThan(0)
  for (const at of covered) expect(await above(page, at)).toBe("c")
})

test("workflow-editor: Chosen in the settings", async ({ page, add, api }) => {
  const { links } = await edit(page, { add, api }, fork)
  await tabTo(page, card(page, "Tests"))
  await page.keyboard.press("Enter")
  await tabTo(page, settings(page).getByRole("combobox", { name: "Passes" }))
  await page.keyboard.press("Enter")
  await pick(page, "End")
  await expect.poll(links).toContain("Tests.pass > End")
})

test("workflow-editor: Emptied in the settings", async ({ page, add, api }) => {
  const { links } = await edit(page, { add, api }, fork)
  await card(page, "Tests").click()
  const passes = settings(page).getByRole("combobox", { name: "Passes" })
  await choose(page, passes, "Nowhere")
  await expect.poll(links).toEqual(["A > Tests", "B > End", "Start > A"])
  await expect(passes).toHaveText("Nowhere")
})

test("workflow-editor: One step selected", async ({ page, add, api }) => {
  await edit(page, { add, api }, fork)
  await card(page, "Tests").click()
  await expect(settings(page)).toBeVisible()
  await expect(
    settings(page).getByRole("textbox", { name: "Command 1" })
  ).toHaveValue("npm test")
  await page.getByRole("button", { name: "Close settings" }).click()
  await expect(settings(page)).toBeHidden()
})

test("workflow-editor: Renamed", async ({ page, add, api }) => {
  const { now } = await edit(page, { add, api }, abc)
  await card(page, "A").click()
  const name = settings(page).getByRole("textbox", { name: "Name" })
  await name.press("End")
  for (const typed of ["Ab", "Abc"]) {
    await name.press(typed.at(-1)!)
    await expect(card(page, typed)).toBeVisible()
  }
  // Typed in the middle, the cursor stays there.
  await name.press("Home")
  await name.pressSequentially("The ")
  await expect(card(page, "The Abc")).toBeVisible()
  await expect.poll(async () => (await now()).steps[1].name).toBe("The Abc")
})

test("workflow-editor: Several steps selected", async ({ page, add, api }) => {
  await edit(page, { add, api }, abc)
  await select(page, "A")
  await expect(settings(page)).toBeVisible()
  await select(page, "A", "B")
  await expect(settings(page)).toBeHidden()
  await expect(
    page.getByRole("button", { name: "Group 2 steps" })
  ).toBeVisible()
})

test("workflow-editor: Moved together", async ({ page, add, api }) => {
  const { now } = await edit(page, { add, api }, abc)
  const before = await now()
  await select(page, "A", "B")
  await dragCard(page, "A", -120, 40)
  await expect.poll(async () => (await now()).steps).not.toEqual(before.steps)
  const after = await now()
  const moved = after.steps.map((s, i) => ({
    x: s.position.x - before.steps[i].position.x,
    y: s.position.y - before.steps[i].position.y,
  }))
  expect(moved[1].x).toBeLessThan(-100)
  expect(moved[2]).toEqual(moved[1])
  expect(moved[3]).toEqual({ x: 0, y: 0 })
  // One gesture, one change.
  await undo(page).click()
  await expect.poll(now).toEqual(before)
})

test("workflow-editor: Duplicated", async ({ page, add, api }) => {
  const { now, links } = await edit(page, { add, api }, fork)
  const before = await links()
  // The copy goes beside the step: there has to be room to see it.
  await page.getByRole("button", { name: "Close the conversation" }).click()
  await select(page, "Tests")
  await page.keyboard.press("ControlOrMeta+d")
  await expect(card(page, "Tests")).toHaveCount(2)
  const { steps } = await now()
  const [first, copy] = steps.filter((s) => s.name === "Tests")
  expect(copy.check).toEqual(first.check)
  expect(copy.position.y).toBe(first.position.y)
  expect(copy.position.x).toBeGreaterThan(first.position.x)
  expect(await links()).toEqual(before)
})

test("workflow-editor: Start selected with others", async ({
  page,
  add,
  api,
}) => {
  const { now } = await edit(page, { add, api }, abc)
  await select(page, "Start", "A")
  await page.keyboard.press("Delete")
  await expect(card(page, "A")).toBeHidden()
  await expect(card(page, "Start")).toBeVisible()
  expect((await now()).steps.map((s) => s.name)).toEqual([
    "Start",
    "B",
    "C",
    "End",
  ])
})

test("workflow-steps: Start cannot be deleted", async ({ page, add, api }) => {
  const { now } = await edit(page, { add, api }, abc)
  await select(page, "Start")
  await expect(
    settings(page).getByRole("button", { name: "Step actions" })
  ).toBeHidden()
  await page.keyboard.press("Delete")
  await page.keyboard.press("ControlOrMeta+d")
  await expect(card(page, "Start")).toHaveCount(1)
  expect((await now()).steps).toHaveLength(5)
})

test("workflow-editor: In the middle", async ({ page, add, api }) => {
  const { links } = await edit(page, { add, api }, abc)
  await select(page, "B")
  await settings(page).getByRole("button", { name: "Step actions" }).click()
  await page.getByRole("menuitem", { name: "Delete" }).click()
  await expect(card(page, "B")).toBeHidden()
  await expect(settings(page)).toBeHidden()
  expect(await links()).toEqual(["C > End", "Start > A"])
  await expect(card(page, "A").getByLabel(/Leads nowhere/)).toBeVisible()
})

test("workflow-steps: Output linked again", async ({ page, add, api }) => {
  const { links } = await edit(page, { add, api }, abc)
  await drag(
    page,
    await output(page, "Next of A"),
    await middle(card(page, "C"))
  )
  await expect.poll(links).toEqual(["A > C", "B > C", "C > End", "Start > A"])
})

test("workflow-steps: Link to an earlier step", async ({
  page,
  claude,
  add,
  api,
}) => {
  const { links, id } = await edit(
    page,
    { add, api },
    {
      ...fork,
      steps: fork.steps.map((s) =>
        s.id === "tests" ? { ...s, ...check("exit 1") } : s
      ),
    }
  )
  await drag(
    page,
    await output(page, "Tests, Fails"),
    await middle(card(page, "A"))
  )
  await expect.poll(links).toContain("Tests.fail > A")
  await page.getByRole("button", { name: "Run it" }).click()
  await expect(page.getByRole("combobox", { name: "Workflow" })).toHaveText(
    "Shop"
  )
  const { toAccept } = await api("RunService/StartRun", {
    workflow: id,
    request: "Go",
  })
  await api("RunService/StartRun", {
    workflow: id,
    request: "Go",
    accepted: toAccept,
  })
  expect(await claude.call("listen")).toContain("Current step: A")
  expect(await claude.finish("A")).toContain("Current step: A")
})

test("workflow-steps: Link to the start", async ({ page, add, api }) => {
  const { now, links } = await edit(page, { add, api }, fork)
  const before = await links()
  await drag(
    page,
    await output(page, "Tests, Fails"),
    await middle(card(page, "Start"))
  )
  await expect(picker(page)).toBeHidden()
  await select(page, "Tests")
  await settings(page).getByRole("combobox", { name: "Fails" }).click()
  await expect(page.getByRole("option", { name: "Start" })).toBeHidden()
  expect(await links()).toEqual(before)
  expect((await now()).links).toHaveLength(4)
})

test("workflow-editor: Tidied", async ({ page, add, api }) => {
  const { now, links } = await edit(
    page,
    { add, api },
    {
      ...fork,
      steps: fork.steps.map((s) => ({ ...s, position: { x: 0, y: 0 } })),
    }
  )
  const before = { ...(await now()), links: await links() }
  await page.getByRole("button", { name: "Tidy up" }).click()
  await still(page)
  const boxes = await Promise.all(
    ["Start", "A", "Tests", "B", "End"].map((name) =>
      card(page, name).boundingBox()
    )
  )
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(i + 1))
      expect(
        a!.x + a!.width <= b!.x ||
          b!.x + b!.width <= a!.x ||
          a!.y + a!.height <= b!.y ||
          b!.y + b!.height <= a!.y
      ).toBe(true)
  const bare = (s: object) => ({ ...s, position: undefined })
  const after = { ...(await now()), links: await links() }
  expect(after.steps.map(bare)).toEqual(before.steps.map(bare))
  expect(after.links).toEqual(before.links)
})

test("workflow-editor: Typing", async ({ page, add, api }) => {
  const { now } = await edit(page, { add, api }, abc)
  await card(page, "A").click()
  const text = settings(page).getByRole("textbox", { name: "Instructions" })
  await text.press("End")
  await text.pressSequentially("0123456789")
  await expect
    .poll(async () => (await now()).steps[1].claude)
    .toEqual({ instructions: "Do a.0123456789" })
  await undo(page).click()
  await expect(text).toHaveValue("Do a.")
  await expect(undo(page)).toBeDisabled()
  await redo(page).click()
  await expect(text).toHaveValue("Do a.0123456789")
  // Another field is another change, and the shortcuts do the same.
  await settings(page).getByRole("textbox", { name: "Name" }).fill("Plan")
  await canvas(page).click({ position: { x: 300, y: 600 } })
  await page.keyboard.press("ControlOrMeta+z")
  await expect(card(page, "A")).toContainText("0123456789")
  await page.keyboard.press("ControlOrMeta+Shift+z")
  await expect(card(page, "Plan")).toBeVisible()
})

test("workflow-editor: Editor left", async ({ page, add, api }) => {
  const { id } = await edit(page, { add, api }, abc)
  await page.getByLabel("Workflow name").fill("Renamed")
  await expect(undo(page)).toBeEnabled()
  await edit(page, { add, api }, fork)
  await expect(undo(page)).toBeDisabled()
  await page.goto(new URL(`/workflows/${id}`, page.url()).href)
  await expect(page.getByLabel("Workflow name")).toHaveValue("Renamed")
  await expect(undo(page)).toBeDisabled()
})

test("workflow-editor: See everything", async ({ page, add, api }) => {
  await edit(
    page,
    { add, api },
    {
      ...abc,
      steps: abc.steps.map((s) =>
        s.id === "end" ? { ...s, position: { x: 900, y: 2000 } } : s
      ),
    }
  )
  await still(page)
  expect(await inView(page, "End")).toBe(false)
  await page.getByRole("button", { name: "See everything" }).click()
  await still(page)
  for (const name of ["Start", "A", "B", "C", "End"])
    expect(await inView(page, name), name).toBe(true)
})

test("workflow-editor: Small map", async ({ page, add, api }) => {
  await edit(page, { add, api }, abc)
  const before = await place(page)
  const { x, y } = await middle(page.locator(".react-flow__minimap"))
  await drag(page, { x, y }, { x, y: y + 40 })
  await expect.poll(() => place(page)).not.toBe(before)
})

test("workflow-editor: Seen from far", async ({ page, add, api }) => {
  await edit(page, { add, api }, abc)
  const a = card(page, "A")
  await expect(a.getByText("Do a.")).toBeVisible()
  for (let i = 0; i < 6; i++)
    await page.getByRole("button", { name: "Zoom out" }).click()
  await expect(a.getByText("Do a.")).toBeHidden()
  const name = a.locator(".far-name")
  await expect(name).toBeVisible()
  const size = await name.evaluate((n) =>
    parseFloat(getComputedStyle(n).fontSize)
  )
  expect(size).toBeGreaterThan(20)
})

test("workflow-editor: Found", async ({ page, add, api }) => {
  await edit(
    page,
    { add, api },
    {
      ...abc,
      steps: abc.steps.map((s) =>
        s.id === "c"
          ? { ...s, name: "Review", position: { x: 4000, y: 3000 } }
          : s
      ),
    }
  )
  await page.keyboard.press("ControlOrMeta+k")
  await page.keyboard.type("review")
  await page.keyboard.press("Enter")
  await expect(
    page.getByRole("complementary", { name: "Settings of Review" })
  ).toBeVisible()
  await expect.poll(() => inView(page, "Review")).toBe(true)
})

test("workflow-editor: Not found", async ({ page, add, api }) => {
  await edit(page, { add, api }, abc)
  await page.getByRole("button", { name: "Find a step" }).click()
  await page.keyboard.type("zzz")
  await expect(page.getByText("No step with that name")).toBeVisible()
})

const broken = {
  ...abc,
  steps: abc.steps.map((s) =>
    s.id === "c"
      ? { ...s, claude: { instructions: "" }, position: { x: -3000, y: 2500 } }
      : s
  ),
  links: abc.links.filter((l) => l.from !== "c"),
}

test("workflow-editor: Two problems", async ({ page, add, api }) => {
  await edit(page, { add, api }, broken)
  // C, whose way out is not linked and that has nothing to do, and the end that nothing leads to.
  await expect(page.getByRole("button", { name: "3 to fix" })).toBeVisible()
  await edit(page, { add, api }, { ...abc, links: broken.links })
  await expect(page.getByRole("button", { name: "2 to fix" })).toBeVisible()
})

test("workflow-editor: Problem chosen", async ({ page, add, api }) => {
  await edit(page, { add, api }, broken)
  await page.getByRole("button", { name: "3 to fix" }).click()
  await page
    .getByRole("menuitem", { name: "Claude has no instructions" })
    .click()
  await expect(settings(page)).toHaveAccessibleName("Settings of C")
  await expect(settings(page)).toContainText("Claude has no instructions")
  await expect.poll(() => inView(page, "C")).toBe(true)
})

test("workflow-editor: Problem solved", async ({ page, add, api }) => {
  await edit(
    page,
    { add, api },
    {
      ...abc,
      steps: broken.steps,
    }
  )
  await expect(page.getByRole("button", { name: "Run it" })).toBeDisabled()
  await page.getByRole("button", { name: "1 to fix" }).click()
  await page.getByRole("menuitem").click()
  await settings(page)
    .getByRole("textbox", { name: "Instructions" })
    .fill("Do it.")
  await expect(page.getByRole("button", { name: /to fix/ })).toBeHidden()
  await expect(page.getByRole("button", { name: "Run it" })).toBeEnabled()
})

/** Chooses in an open list with the keyboard. */
async function pick(page: Page, name: string) {
  const option = page.getByRole("option", { name, exact: true })
  await expect(option).toBeVisible()
  await page.keyboard.type(name)
  await expect(option).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(option).toBeHidden()
}

/** Goes through the page with Tab until something has the focus. */
async function tabTo(page: Page, to: Locator) {
  await expect(to).toBeVisible()
  for (let i = 0; i < 80; i++) {
    const isThere = await to.evaluate(
      // The card is inside what takes the focus.
      (el) =>
        el === document.activeElement ||
        el.closest(".react-flow__node") === document.activeElement
    )
    if (isThere) return
    await page.keyboard.press("Tab")
  }
  throw new Error("Tab does not lead there.")
}

test("workflow-editor: Workflow built with the keyboard", async ({
  page,
  add,
  api,
}) => {
  const { links } = await edit(
    page,
    { add, api },
    {
      name: "Empty",
      steps: [
        { id: "start", name: "Start", start: {}, position: { x: 0, y: 0 } },
      ],
      links: [],
    }
  )
  const press = async (to: Locator) => {
    await tabTo(page, to)
    await page.keyboard.press("Enter")
  }
  const leadTo = async (step: string) => {
    await press(settings(page).getByRole("combobox", { name: "Next step" }))
    await pick(page, step)
  }
  await press(tile(page, "End"))
  await expect(card(page, "Done")).toBeVisible()
  await press(tile(page, "Claude step"))
  await expect(card(page, "New step")).toBeVisible()
  await tabTo(
    page,
    settings(page).getByRole("textbox", { name: "Instructions" })
  )
  await page.keyboard.type("Build it.")
  await leadTo("Done")
  await press(card(page, "Start"))
  await expect(settings(page)).toHaveAccessibleName("Settings of Start")
  await leadTo("New step")
  expect(await links()).toEqual(["New step > Done", "Start > New step"])
  await expect(page.getByRole("button", { name: /to fix/ })).toBeHidden()
  await press(page.getByRole("button", { name: "Run it" }))
  await expect(page.getByRole("combobox", { name: "Workflow" })).toHaveText(
    "Empty"
  )
})

test("workflow-editor: Typing is not a shortcut", async ({
  page,
  add,
  api,
}) => {
  const { now } = await edit(page, { add, api }, abc)
  await card(page, "A").click()
  const text = settings(page).getByRole("textbox", { name: "Instructions" })
  await text.press("End")
  await text.press("Backspace")
  await expect(text).toHaveValue("Do a")
  await text.press("Home")
  await text.press("Delete")
  await expect(text).toHaveValue("o a")
  await expect(card(page, "A")).toBeVisible()
  expect((await now()).steps).toHaveLength(5)
})

test("arrows move a step, and are undone together", async ({
  page,
  add,
  api,
}) => {
  const { now } = await edit(page, { add, api }, abc)
  const before = await now()
  await select(page, "A")
  for (const x of [8, 16, 24]) {
    await page.keyboard.press("ArrowRight")
    await expect
      .poll(async () => (await now()).steps[1].position.x)
      .toBe(before.steps[1].position.x + x)
  }
  await undo(page).click()
  await expect.poll(now).toEqual(before)
})

test("a step follows the hand and is saved once dropped", async ({
  page,
  add,
  api,
}) => {
  const { now } = await edit(page, { add, api }, abc)
  const before = (await card(page, "A").boundingBox())!
  const from = await grip(page, "A")
  await hold(page, from, { x: from.x - 160, y: from.y + 80 })
  const held = (await card(page, "A").boundingBox())!
  expect(Math.abs(held.x - before.x + 160)).toBeLessThan(10)
  expect((await now()).steps[1].position).toEqual({ x: 0, y: 220 })
  await page.mouse.up()
  await still(page)
  const after = (await card(page, "A").boundingBox())!
  expect(Math.abs(after.x - held.x)).toBeLessThan(10)
})

test("workflow-editor: Settings on a small screen", async ({
  page,
  add,
  api,
}) => {
  await page.setViewportSize({ width: 720, height: 900 })
  await edit(page, { add, api }, abc)
  const canvasBefore = (await canvas(page).boundingBox())!
  await page.getByRole("button", { name: "Find a step" }).click()
  await page.keyboard.type("B")
  await page.keyboard.press("Enter")
  await expect(settings(page)).toBeVisible()
  expect(await canvas(page).boundingBox()).toEqual(canvasBefore)
  await still(page)
  const [panel, step] = [
    (await settings(page).boundingBox())!,
    (await card(page, "B").boundingBox())!,
  ]
  expect(step.x + step.width).toBeLessThanOrEqual(panel.x)
  const past = await page.evaluate(
    () =>
      [...document.querySelectorAll("button, input, aside, header")]
        .filter((el) => !el.closest(".react-flow__viewport, nav, .sr-only"))
        .map((el) => el.getBoundingClientRect())
        .filter((box) => box.width > 0 && box.right > innerWidth + 1).length
  )
  expect(past).toBe(0)
  await page.getByRole("button", { name: "Close settings" }).click()
  await expect(settings(page)).toBeHidden()
})

test("workflow-editor: Only what is visible", async ({ page, add, api }) => {
  const { now } = await edit(
    page,
    { add, api },
    {
      ...large,
      steps: (large.steps as { start?: object }[]).map((s) =>
        s.start ? { ...s, name: "Start" } : s
      ),
    }
  )
  expect((await now()).steps).toHaveLength(105)
  await still(page)
  const drawn = await canvas(page).locator(".react-flow__node").count()
  expect(drawn).toBeGreaterThan(1)
  expect(drawn).toBeLessThan(30)
})

const all = (page: Page) =>
  page.getByRole("complementary", { name: "Workflow settings" })
const openAll = (page: Page) =>
  page.getByRole("button", { name: "Settings", exact: true }).click()
const tab = (page: Page, name: string) =>
  settings(page).getByRole("tab", { name, exact: true }).click()
const field = (panel: Locator, name: string) =>
  panel.getByRole("combobox", { name, exact: true })

test("workflow-editor: Set once for every step", async ({ page, add, api }) => {
  await edit(page, { add, api }, abc)
  await openAll(page)
  await choose(page, field(all(page), "Model"), "Opus")
  await expect(field(all(page), "Model")).toHaveText("Opus")
  for (const name of ["A", "B"]) {
    await select(page, name)
    await tab(page, "Claude")
    await expect(field(settings(page), "Model")).toHaveText("Workflow: Opus")
  }
  await tile(page, "Claude step").click()
  await expect(settings(page)).toHaveAccessibleName("Settings of New step")
  await tab(page, "Claude")
  await expect(field(settings(page), "Model")).toHaveText("Workflow: Opus")
})

test("workflow-editor: One panel at a time", async ({ page, add, api }) => {
  await edit(page, { add, api }, abc)
  await openAll(page)
  await expect(all(page)).toBeVisible()
  await select(page, "A")
  await expect(settings(page)).toHaveAccessibleName("Settings of A")
  await expect(all(page)).toHaveCount(0)
  await openAll(page)
  await expect(all(page)).toBeVisible()
  await expect(settings(page)).toHaveCount(0)
})

test("workflow-editor: Workflow settings undone", async ({
  page,
  add,
  api,
}) => {
  await edit(page, { add, api }, abc)
  await openAll(page)
  await choose(page, field(all(page), "Files"), "Read only")
  await choose(page, field(all(page), "Model"), "Opus")
  await undo(page).click()
  await expect(field(all(page), "Model")).toHaveText("Same as session")
  await expect(field(all(page), "Files")).toHaveText("Read only")
})

test("workflow-editor: Own choice of a step", async ({ page, add, api }) => {
  await edit(page, { add, api }, { ...abc, settings: { model: "MODEL_OPUS" } })
  await select(page, "A")
  await tab(page, "Claude")
  await choose(page, field(settings(page), "Model"), "Sonnet")
  await expect(field(settings(page), "Model")).toHaveText("Sonnet")
  await expect(
    settings(page).getByRole("button", { name: "Follow the workflow: Model" })
  ).toBeVisible()
  await select(page, "B")
  await tab(page, "Claude")
  await expect(field(settings(page), "Model")).toHaveText("Workflow: Opus")
})

test("workflow-editor: Follow the workflow again", async ({
  page,
  add,
  api,
}) => {
  await edit(
    page,
    { add, api },
    {
      ...flow("Shop", "start > a, a > end", {
        a: { claude: { commands: "COMMAND_RULE_REFUSE", noQuestions: false } },
      }),
      settings: { commands: "COMMAND_RULE_RUN", noQuestions: true },
    }
  )
  await select(page, "A")
  await tab(page, "Permissions")
  const again = (name: string) =>
    settings(page).getByRole("button", { name: `Follow the workflow: ${name}` })
  await expect(field(settings(page), "Questions")).toHaveText("May ask me")
  await again("Questions").click()
  await expect(field(settings(page), "Questions")).toHaveText(
    "Workflow: Never asks"
  )
  await again("Commands").click()
  await expect(field(settings(page), "Commands")).toHaveText(
    "Workflow: Run without asking"
  )
  await expect(again("Commands")).toBeHidden()
})

test("workflow-editor: Commands and skills of the workflow", async ({
  page,
  add,
  api,
}) => {
  await edit(
    page,
    { add, api },
    {
      ...flow("Shop", "start > a, a > end", {
        a: { claude: { allowedCommands: ["npm run own"] } },
      }),
      settings: { skills: ["tdd"] },
    }
  )
  await openAll(page)
  await all(page).getByRole("button", { name: "Add a command" }).click()
  await all(page)
    .getByRole("textbox", { name: "Commands always allowed, 1" })
    .fill("npm test")
  await select(page, "A")
  await tab(page, "Permissions")
  await expect(settings(page).getByText("npm test")).toBeVisible()
  await expect(
    settings(page).getByRole("button", { name: "Remove npm run own" })
  ).toBeVisible()
  await expect(
    settings(page).getByRole("button", { name: "Remove npm test" })
  ).toHaveCount(0)
  await tab(page, "Claude")
  await expect(settings(page).getByText("tdd")).toBeVisible()
  await expect(
    settings(page).getByRole("button", { name: "Remove tdd" })
  ).toHaveCount(0)
})

test("workflow-editor: Card of a step", async ({ page, add, api }) => {
  await edit(
    page,
    { add, api },
    flow("Shop", "start > a, a > b, b > end", {
      b: { claude: { commands: "COMMAND_RULE_ASK" } },
    })
  )
  const asks = (name: string) =>
    card(page, name).getByText("Asks before commands")
  await expect(asks("A")).toBeVisible()
  await openAll(page)
  await choose(page, field(all(page), "Commands"), "Run without asking")
  await expect(asks("A")).toHaveCount(0)
  await expect(asks("B")).toBeVisible()
})
