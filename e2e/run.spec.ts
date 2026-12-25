import { readFileSync } from "node:fs"
import type { Page } from "@playwright/test"
import {
  card,
  check,
  expect,
  flow,
  inView,
  line,
  moveMap,
  paths,
  place,
  sidebar,
  test,
} from "./claude.ts"

const work = flow("Work", "start > plan, plan > build, build > end", {})
const long = flow(
  "Long",
  "start > a, a > b, b > c, c > d, d > e, e > f, f > g, g > h, h > end",
  {}
)
const loop = flow(
  "Loop",
  "start > build, build > tests, tests.pass > end, tests.fail > build",
  { tests: check("false") }
)
const log = (page: Page) => page.getByRole("log")
const visits = (page: Page) => log(page).getByRole("heading")
const doing = (page: Page) =>
  page.getByRole("group", { name: "What Claude is doing" })
const history = (page: Page, name: string) =>
  page.getByRole("complementary", { name: `History of ${name}` })

test("run-view: Step in the thread", async ({ page, claude, run }) => {
  await run(work)
  await claude.finish("plan")
  await claude.call("say", { text: "I start with the button." })
  await expect(visits(page)).toHaveText(["Start", "Plan", "Build"])
  const last = log(page).getByRole("listitem").last()
  await expect(last.locator("time")).toHaveText(/\d+:\d\d/)
  await expect(last).toContainText("I start with the button.")
})

test("run-view: Step done again", async ({ page, claude, run }) => {
  await run(loop)
  await claude.finish("build")
  await expect(visits(page)).toHaveText(["Start", "Build", "Tests", "Build"])
})

test("run-view: Reading older messages", async ({ page, claude, run }) => {
  await run(work)
  for (let i = 0; i < 30; i++) await claude.call("say", { text: `Line ${i}` })
  await expect(log(page).getByText("Line 29")).toBeInViewport()
  await log(page).hover()
  await page.mouse.wheel(0, -300)
  await expect
    .poll(() => log(page).evaluate((l) => l.scrollHeight - l.scrollTop))
    .toBeGreaterThan(300)
  await page.waitForTimeout(300)
  const before = await log(page).evaluate((l) => l.scrollTop)
  await claude.call("say", { text: "The last one" })
  const news = page.getByRole("button", { name: "Something new below" })
  await expect(news).toBeVisible()
  expect(await log(page).evaluate((l) => l.scrollTop)).toBe(before)
  await news.click()
  await expect(log(page).getByText("The last one")).toBeInViewport()
  await expect(news).toBeHidden()
})

test("run-view: Moves on", async ({ page, claude, run }) => {
  await run(work)
  await expect(card(page, "Plan")).toContainText("Claude is working")
  await expect(card(page, "Build")).toContainText("To do")
  const followed = page.locator("[data-followed]")
  await expect(followed).toHaveCount(1)
  await claude.finish("plan")
  await expect(card(page, "Plan")).toContainText("Done")
  await expect(card(page, "Build")).toContainText("Claude is working")
  await expect(followed).toHaveCount(2)
})

test("run-view: Path not taken", async ({ page, claude, run }) => {
  await run(
    flow(
      "Choice",
      "start > which, which.a > a, which.b > b, a > end, b > end",
      {
        which: paths("a", "b"),
      }
    )
  )
  await claude.call("choose_path", {
    step: "which",
    path: "a",
    reason: "It is a.",
    sure: true,
  })
  void claude.finish("a")
  await expect(page.getByText("Choice, finished")).toBeVisible()
  await expect(card(page, "A")).toContainText("Done")
  await expect(card(page, "B")).toContainText("Not taken")
})

test("run-view: Live", async ({ page, claude, run }) => {
  await run(work)
  await page.evaluate(() => Object.assign(window, { same: true }))
  await claude.finish("plan")
  await expect(card(page, "Build")).toContainText("Claude is working", {
    timeout: 1000,
  })
  expect(await page.evaluate(() => "same" in window)).toBe(true)
})

test("run-view: Editing a file", async ({ page, claude, run }) => {
  await run(work)
  await expect(doing(page)).toContainText("Thinking")
  const edit = await claude.edit("src/cart.ts")
  await expect(card(page, "Plan").locator(doing(page))).toContainText(
    "Editing src/cart.ts"
  )
  await edit.end()
  await expect(doing(page)).toContainText("Thinking")
})

test("run-view: Running a command", async ({ page, claude, run }) => {
  await run(
    line("Work", { name: "Tests", claude: { commands: "COMMAND_RULE_RUN" } })
  )
  await claude.start("Bash", { command: "npm test" })
  await expect(card(page, "Tests").locator(doing(page))).toContainText(
    "Running npm test"
  )
})

test("run-view: Following", async ({ page, claude, run }) => {
  await run(long)
  await expect.poll(() => inView(page, "A")).toBe(true)
  await claude.finish("a", "b", "c", "d", "e")
  await expect.poll(() => inView(page, "F")).toBe(true)
  await expect.poll(() => inView(page, "A")).toBe(false)
})

test("run-view: Moved by the developer", async ({ page, claude, run }) => {
  await run(long)
  await expect.poll(() => inView(page, "A")).toBe(true)
  await page.waitForTimeout(700)
  await moveMap(page, 400)
  await page.waitForTimeout(300)
  const before = await place(page)
  await claude.finish("a", "b")
  await expect(log(page)).toContainText("C")
  await page.waitForTimeout(1000)
  expect(await place(page)).toBe(before)
})

test("run-view: Follow again", async ({ page, claude, run }) => {
  await run(long)
  await moveMap(page)
  await page.getByRole("button", { name: "Follow Claude" }).click()
  await expect.poll(() => inView(page, "A")).toBe(true)
  await claude.finish("a", "b", "c", "d")
  await expect.poll(() => inView(page, "E")).toBe(true)
})

test("run-view: History opened", async ({ page, claude, run }) => {
  await run(
    line("Work", { name: "Tests", claude: { commands: "COMMAND_RULE_RUN" } })
  )
  const edit = await claude.edit("src/cart.ts")
  await edit.end(false, [
    ...Array<string>(12).fill("+new"),
    ...Array<string>(3).fill("-old"),
  ])
  await (await claude.start("Bash", { command: "npm test" })).end(true)
  await card(page, "Tests").click()
  const file = history(page, "Tests").getByRole("listitem")
  await expect(file).toContainText("cart.ts")
  await expect(file).toContainText("+12 -3")
  await history(page, "Tests").getByRole("tab", { name: "Ran" }).click()
  const command = history(page, "Tests").getByRole("listitem")
  await expect(command).toContainText("npm test")
  await expect(command).toContainText("Failed")
})

test("run-view: Several visits", async ({ page, claude, run }) => {
  await run(loop)
  await claude.read("first.ts")
  await claude.finish("build")
  await claude.read("second.ts")
  await card(page, "Build").click()
  await expect(history(page, "Build")).toContainText("first.ts")
  await expect(history(page, "Build")).toContainText("second.ts")
})

test("run-view: Nothing done", async ({ page, claude, run }) => {
  expect(claude).toBeDefined()
  await run(work)
  await card(page, "Build").click()
  await expect(history(page, "Build")).toContainText(
    "Claude has not read, edited or run anything here."
  )
})

const inner = flow("Inner", "start > dig, dig > end", {})
const outer = (workflowId: string) =>
  flow("Outer", "start > go, go > after, after > end", {
    go: { runWorkflow: { workflowId } },
  })

test("run-view: Open the other run", async ({ page, claude, add, run }) => {
  const first = await run(outer(await add(inner)))
  await claude.call("current_step")
  await log(page).getByRole("link", { name: /Inner/ }).click()
  await expect(page).not.toHaveURL(new RegExp(first))
  await expect(card(page, "Dig")).toContainText("Claude is working")
  await expect(log(page)).toContainText("Dig")
  await page.getByRole("banner").getByRole("link", { name: "Go" }).click()
  await expect(page).toHaveURL(new RegExp(first))
  await expect(card(page, "Go")).toBeVisible()
})

test("run-view: Request in the other run", async ({
  page,
  claude,
  add,
  run,
}) => {
  await run(outer(await add(inner)))
  await expect(card(page, "Go")).not.toContainText("Which one?")
  await claude.begins("ask", { question: "Which one?" })
  await expect(card(page, "Go")).toContainText(/Which one\?|Waiting for you/)
  await expect(page.getByRole("banner")).toContainText("waiting for you")
})

test("run-view: Opened after a restart", async ({
  page,
  claude,
  run,
  open,
}) => {
  const id = await run(
    line("Work", { name: "Plan", claude: { document: "plan.md" } })
  )
  await claude.write("plan.md", "# The plan\n")
  await claude.read("src/cart.ts")
  await claude.call("say", { text: "All good." })
  void claude.call("finish_step", { step: "s1", result: "The report." })
  await expect(page.getByText("Work, finished")).toBeVisible()
  await claude.close()
  await page.goto((await open()).address)
  await page.goto(new URL(`/runs/${id}`, page.url()).href)
  await expect(page.getByText("Work, finished")).toBeVisible()
  await expect(page.getByRole("region", { name: "Report" })).toContainText(
    "The report."
  )
  await expect(log(page)).toContainText("All good.")
  await expect(card(page, "Plan")).toContainText("Done")
  await card(page, "Plan").click()
  await expect(history(page, "Plan")).toContainText("plan.md")
  await log(page)
    .getByRole("link", { name: /plan.md/ })
    .click()
  await expect(page.getByRole("article")).toContainText("The plan")
})

test("run-view: Stopped by the developer", async ({ page, claude, run }) => {
  await run(work)
  await claude.finish("plan")
  await page.getByRole("button", { name: "End this run" }).click()
  await expect(page.getByText("Work, stopped")).toBeVisible()
  await expect(visits(page)).toHaveText(["Start", "Plan", "Build"])
  await page.getByRole("link", { name: "Home" }).click()
  const now = page.getByRole("region", { name: "Runs" }).getByText("Now:")
  await expect(now.locator("..")).toHaveText("Now: Build")
})

test("run-view: Finished run deleted", async ({ page, claude, api, run }) => {
  expect(claude).toBeDefined()
  const id = await run(work, "Export")
  await api("RunService/EndRun", { id })
  await page.getByRole("button", { name: "Delete this run" }).click()
  await expect(sidebar(page)).not.toContainText("Export")
  const undo = page.getByRole("button", { name: "Undo" })
  await expect(undo).toBeVisible()
  await page.waitForTimeout(5000)
  await expect(undo).toBeVisible()
})

test("run-view: Deletion undone", async ({ page, claude, api, run }) => {
  const id = await run(work, "Export")
  await claude.call("say", { text: "All good." })
  await claude.finish("plan")
  await api("RunService/EndRun", { id })
  await page.getByRole("button", { name: "Delete this run" }).click()
  await expect(sidebar(page)).not.toContainText("Export")
  await page.getByRole("button", { name: "Undo" }).click()
  await sidebar(page)
    .getByRole("link", { name: /Export/ })
    .click()
  await expect(log(page)).toContainText("All good.")
  await expect(visits(page)).toHaveText(["Start", "Plan", "Build"])
})

test("run-view: Run in progress", async ({ page, claude, run }) => {
  expect(claude).toBeDefined()
  await run(work, "Export")
  const remove = page.getByRole("button", { name: "Delete this run" })
  await remove.click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toContainText("End and delete this run?")
  await expect(page.getByText("Work, in progress")).toBeVisible()
  await dialog.getByRole("button", { name: "Keep it" }).click()
  await expect(sidebar(page)).toContainText("Export")
  await remove.click()
  await dialog.getByRole("button", { name: "End and delete" }).click()
  await expect(sidebar(page)).not.toContainText("Export")
})

test("run-view: Files of the project", async ({ page, claude, api, run }) => {
  const id = await run(work, "Export")
  await claude.write("src/cart.ts", "one\n")
  await api("RunService/EndRun", { id })
  await page.getByRole("button", { name: "Delete this run" }).click()
  await expect(sidebar(page)).not.toContainText("Export")
  expect(readFileSync(claude.path("src/cart.ts"), "utf8")).toBe("one\n")
})

test("run-view: Reloaded during a step", async ({ page, claude, run }) => {
  await run(line("Work", { name: "Plan", claude: { document: "plan.md" } }))
  await claude.write("plan.md", "# The plan\n")
  await claude.call("say", { text: "Nearly there." })
  await claude.edit("src/cart.ts")
  const same = async () => {
    await expect(log(page)).toContainText("Nearly there.")
    await expect(log(page)).toContainText("Editing src/cart.ts")
    await expect(page.getByRole("article")).toContainText("The plan")
  }
  await log(page)
    .getByRole("link", { name: /plan.md/ })
    .click()
  await same()
  await page.reload()
  await same()
  await page.getByRole("button", { name: "Close the file" }).click()
  await expect(doing(page)).toContainText("Editing src/cart.ts")
  await expect(card(page, "Plan")).toContainText("Claude is working")
})

test("run-view: Link with the system cut", async ({ page, claude, run }) => {
  // Going offline would leave the open streams alone: every request fails instead.
  await page.addInitScript(() => {
    const real = window.fetch
    let link = new AbortController()
    window.fetch = (input, init) =>
      real(input, {
        ...init,
        signal: AbortSignal.any([link.signal, init!.signal!]),
      })
    window.addEventListener("cut", () => link.abort())
    window.addEventListener("found", () => (link = new AbortController()))
  })
  await run(work)
  await page.evaluate(() => Object.assign(window, { same: true }))
  await page.evaluate(() => window.dispatchEvent(new Event("cut")))
  const cut = page.getByText("The link with the session is cut")
  await expect(cut).toBeVisible()
  await expect(page.getByRole("button", { name: "Pause" })).toBeDisabled()
  await claude.finish("plan")
  await claude.call("say", { text: "Said meanwhile." })
  await page.evaluate(() => window.dispatchEvent(new Event("found")))
  await expect(cut).toBeHidden()
  await expect(log(page)).toContainText("Said meanwhile.")
  await expect(card(page, "Build")).toContainText("Claude is working")
  expect(await page.evaluate(() => "same" in window)).toBe(true)
})

test("run-view: Narrow screen", async ({ page, claude, run }) => {
  expect(claude).toBeDefined()
  await page.setViewportSize({ width: 720, height: 900 })
  await run(work)
  await expect(sidebar(page)).toBeHidden()
  await expect(log(page)).toBeInViewport()
  await expect(page.getByLabel("Map of the run")).toBeInViewport()
  await expect.poll(() => inView(page, "Plan")).toBe(true)
  expect(await page.evaluate(() => document.body.scrollWidth)).toBe(720)
})
