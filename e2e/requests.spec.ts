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
  start,
  test,
  type Claude,
} from "./claude.ts"

const work = flow("Work", "start > plan, plan > build, build > end", {})
const long = flow(
  "Long",
  "start > a, a > b, b > c, c > d, d > e, e > f, f > g, g > h, h > end",
  {}
)
const choice = flow(
  "Choice",
  "start > which, which.a > a, which.b > b, a > end, b > end",
  { which: paths("a", "b") }
)
const approval = flow(
  "Approval",
  "start > plan, plan > ok, ok.approved > build, ok.changes > plan, build > end",
  { ok: { approval: { message: "Is the plan good?", checklist: ["Read it"] } } }
)
const failing = {
  ...flow(
    "Failing",
    "start > build, build > tests, tests.pass > end, tests.fail > build",
    { tests: check("echo broken; false") }
  ),
}
const stuck = {
  ...failing,
  steps: failing.steps.map((s) =>
    "check" in s ? { ...s, check: { ...(s.check as object), attempts: 1 } } : s
  ),
}

const log = (page: Page) => page.getByRole("log")
const request = (page: Page) =>
  page.getByRole("region", { name: "Claude needs you" })
const answer = (page: Page, name: string) =>
  request(page).getByRole("button", { name })
const question = {
  question: "Which format do you want?",
  answers: ["CSV", "PDF"],
}
/** The colour of requests, as the browser gives it. */
const colour = (page: Page) =>
  page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement("i"))
    probe.style.color = "var(--you)"
    const { color } = getComputedStyle(probe)
    probe.remove()
    return color
  })
const moving = (page: Page, name: string) =>
  card(page, name).evaluate((c) =>
    c
      .getAnimations({ subtree: true })
      .some((a) => (a as CSSAnimation).animationName === "node-call")
  )

test("developer-requests: Request shown", async ({ page, claude, run }) => {
  await run(work)
  const asked = await claude.begins("ask", question)
  await expect(request(page)).toContainText("Which format do you want?")
  await expect(page.getByText("Work, waiting for you")).toBeVisible()
  const answered = await Promise.race([
    asked.answer,
    new Promise((after) => setTimeout(after, 500, "nothing")),
  ])
  expect(answered).toBe("nothing")
})

test("developer-requests: Step stands out", async ({ page, claude, run }) => {
  await run(work)
  await claude.begins("ask", question)
  const step = card(page, "Plan")
  await expect(step).toContainText("Which format do you want?")
  const you = await colour(page)
  await expect(step.locator(".card-node")).toHaveCSS("border-color", you)
  expect(await moving(page, "Plan")).toBe(true)
  for (const other of ["Start", "Build"]) {
    await expect(card(page, other).locator(".card-node")).not.toHaveCSS(
      "border-color",
      you
    )
    expect(await moving(page, other)).toBe(false)
  }
})

test("developer-requests: Click on the step", async ({ page, claude, run }) => {
  await run(work)
  for (let i = 0; i < 30; i++) await claude.call("say", { text: `Line ${i}` })
  const asked = await claude.begins("ask", question)
  await expect(request(page)).toBeInViewport()
  await log(page).evaluate((l) => l.scrollTo({ top: 0 }))
  await expect(request(page)).not.toBeInViewport()
  await card(page, "Plan").click()
  await expect(request(page)).toBeInViewport()
  await expect(answer(page, "CSV")).toBeFocused()
  await page.keyboard.press("Enter")
  expect(await asked.answer).toContain("CSV")
})

test("developer-requests: Answered", async ({ page, claude, run }) => {
  await run(work)
  await claude.begins("ask", question)
  await expect.poll(() => moving(page, "Plan")).toBe(true)
  await answer(page, "PDF").click()
  await expect(card(page, "Plan")).not.toContainText("Which format", {
    timeout: 500,
  })
  expect(await moving(page, "Plan")).toBe(false)
  await expect(card(page, "Plan")).toContainText("Claude is working")
})

test("developer-requests: Less motion", async ({ page, claude, run }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await run(work)
  await claude.begins("ask", question)
  const step = card(page, "Plan")
  await expect(step).toContainText("Which format do you want?")
  await expect(step.locator(".card-node")).toHaveCSS(
    "border-color",
    await colour(page)
  )
  await expect(step.locator(".lucide-hand")).toBeVisible()
  expect(
    await step.evaluate((c) => c.getAnimations({ subtree: true }).length)
  ).toBe(0)
})

test("developer-requests: Map follows the run", async ({
  page,
  claude,
  run,
}) => {
  await run(long)
  await claude.finish("a", "b", "c", "d", "e")
  await claude.begins("ask", question)
  await expect(card(page, "F")).toContainText("Which format")
  await expect.poll(() => inView(page, "F")).toBe(true)
})

test("developer-requests: Developer looks elsewhere", async ({
  page,
  claude,
  run,
}) => {
  await run(long)
  await page.waitForTimeout(700)
  await moveMap(page)
  await page.waitForTimeout(300)
  const before = await place(page)
  const signal = page.getByRole("button", { name: "Go to the step that waits" })
  await expect(signal).toBeHidden()
  await claude.begins("ask", question)
  await expect(signal).toBeVisible()
  await expect(signal).toContainText("Which format")
  // The step is above.
  const map = (await page.getByLabel("Map of the run").boundingBox())!
  expect((await signal.boundingBox())!.y).toBeLessThan(map.y + 100)
  expect(await place(page)).toBe(before)
  await signal.click()
  await expect.poll(() => inView(page, "A")).toBe(true)
  await expect(signal).toBeHidden()
})

test("developer-requests: Inside a folded group", async ({
  page,
  claude,
  run,
}) => {
  await run({
    ...work,
    groups: [
      {
        id: "g",
        name: "Both",
        steps: ["plan", "build"],
        folded: true,
        box: { x: -20, y: 160, width: 300, height: 500 },
      },
    ],
  })
  await claude.begins("ask", question)
  const group = page.locator(`.react-flow__node[data-id="g"] .card-node`)
  await expect(group).toContainText("Waiting for you")
  await expect(group).toHaveCSS("border-color", await colour(page))
  expect(
    await group.evaluate((c) =>
      c
        .getAnimations()
        .some((a) => (a as CSSAnimation).animationName === "node-call")
    )
  ).toBe(true)
  await group.click()
  await expect(answer(page, "CSV")).toBeFocused()
})

test("developer-requests: File open in place of the map", async ({
  page,
  claude,
  run,
}) => {
  await run(line("Work", { name: "Plan", claude: { document: "plan.md" } }))
  await claude.write("plan.md", "# The plan\n")
  await log(page)
    .getByRole("link", { name: /plan.md/ })
    .click()
  await expect(page.getByRole("article")).toBeVisible()
  const signal = page
    .getByRole("article")
    .getByRole("button", { name: /Claude waits for you/ })
  await expect(signal).toBeHidden()
  await claude.begins("ask", question)
  await expect(signal).toContainText("Which format")
  await signal.click()
  await expect(answer(page, "CSV")).toBeFocused()
})

test("developer-requests: Proposed answer", async ({ page, claude, run }) => {
  await run(work)
  const asked = await claude.begins("ask", question)
  await expect(answer(page, "CSV")).toBeVisible()
  await answer(page, "PDF").click()
  expect(await asked.answer).toContain("The developer answers: PDF")
})

test("developer-requests: Files kept", async ({ page, claude, run }) => {
  await run(choice)
  await claude.call("choose_path", {
    step: "which",
    path: "a",
    reason: "It is a.",
    sure: true,
  })
  await claude.write("a.txt", "a\n")
  const back = log(page).getByRole("button", { name: "Choose another path" })
  await back.click()
  await expect(request(page)).toContainText(
    "Files changed since this choice stay as they are."
  )
  await expect(answer(page, "b")).toBeVisible()
  await expect(card(page, "A")).not.toContainText("Not taken")
})

test("developer-requests: Two tabs", async ({ page, claude, run }) => {
  await run(work)
  const other = await page.context().newPage()
  await other.goto(page.url())
  const asked = await claude.begins("ask", question)
  await expect(answer(other, "PDF")).toBeVisible()
  await answer(page, "CSV").click()
  expect(await asked.answer).toContain("CSV")
  await expect(answer(other, "PDF")).toBeHidden()
  await expect(log(other)).toContainText("CSV")
  await expect(log(other)).not.toContainText("PDF")
})

test("developer-requests: Two runs wait", async ({
  page,
  claude,
  api,
  add,
}) => {
  const go = { runWorkflow: { workflowId: await add(work), doNotWait: true } }
  const outer = flow("Outer", "start > go, go > after, after > end", { go })
  await start(api, await add(outer))
  const handed = await claude.call("listen")
  const [, key] = /with key: ([\w-]+)/.exec(handed)!
  await claude.call("current_step", { key }, "agent")
  await claude.begins("ask", question)
  await expect(page).toHaveTitle(/1/)
  await claude.begins("ask", question, "agent")
  await expect(page).toHaveTitle(/2/)
  await expect(
    page.getByRole("button", { name: "Runs, 2 waiting for you" })
  ).toHaveText("2")
})

test("developer-requests: None waits", async ({ page, claude, run }) => {
  await run(work)
  await claude.begins("ask", question)
  await expect(page).toHaveTitle(/1/)
  await expect(
    page.getByRole("button", { name: "Runs, 1 waiting for you" })
  ).toBeVisible()
  await answer(page, "CSV").click()
  await expect(page).not.toHaveTitle(/1/)
  const runs = page.getByRole("button", { name: "Runs", exact: true })
  await expect(runs).toBeVisible()
  await expect(runs).toHaveText("")
})

type Sent = { title: string; body: string; onclick?: () => void }
type Spied = typeof window & { sent: Sent[]; front: boolean; came: boolean }

/** Keeps the notifications instead of showing them, and says whether the page is in front. */
async function spy(page: Page, claude: Claude) {
  await page.addInitScript(() => {
    const spied = window as Spied
    Object.assign(spied, { sent: [], front: true, came: false })
    class Spy {
      static permission = "granted"
      static requestPermission = () => Promise.resolve("granted")
      constructor(title: string, options: { body: string }) {
        spied.sent.push(Object.assign(this, { title, body: options.body }))
      }
      close() {}
    }
    Object.assign(window, { Notification: Spy })
    window.focus = () => (spied.came = true)
    document.hasFocus = () => spied.front
  })
  await page.reload()
  expect(claude).toBeDefined()
}
const sent = (page: Page) =>
  page.evaluate(() =>
    (window as Spied).sent.map(({ title, body }) => ({ title, body }))
  )
const leave = (page: Page) =>
  page.evaluate(() => {
    ;(window as Spied).front = false
  })
const bell = (page: Page) =>
  page.getByRole("button", { name: "Notify me when a run waits" })

test("developer-requests: Off at first", async ({ page, claude, run }) => {
  await spy(page, claude)
  await run(work)
  await expect(bell(page)).toHaveAttribute("aria-pressed", "false")
  await leave(page)
  await claude.begins("ask", question)
  await expect(request(page)).toBeVisible()
  expect(await sent(page)).toEqual([])
})

test("developer-requests: Page not in front", async ({ page, claude, run }) => {
  await spy(page, claude)
  await run(work, "Export")
  await bell(page).click()
  await leave(page)
  await claude.begins("ask", question)
  await expect(request(page)).toBeVisible()
  await claude.hook("SessionStart")
  await page.waitForTimeout(300)
  expect(await sent(page)).toEqual([
    { title: "Export", body: "Which format do you want?" },
  ])
})

test("developer-requests: Notification clicked", async ({
  page,
  claude,
  run,
}) => {
  await spy(page, claude)
  await run(work, "Export")
  await bell(page).click()
  await page.getByRole("link", { name: "Home" }).click()
  await leave(page)
  await claude.begins("ask", question)
  await expect.poll(() => sent(page)).toHaveLength(1)
  await page.evaluate(() => (window as Spied).sent[0].onclick?.())
  expect(await page.evaluate(() => (window as Spied).came)).toBe(true)
  await expect(answer(page, "CSV")).toBeFocused()
})

test("developer-requests: Page in front", async ({ page, claude, run }) => {
  await spy(page, claude)
  await run(work)
  await bell(page).click()
  await claude.begins("ask", question)
  await expect(request(page)).toBeVisible()
  expect(await sent(page)).toEqual([])
})

test("developer-requests: Refused by the browser", async ({ page, claude }) => {
  expect(claude).toBeDefined()
  await page.evaluate(() => {
    Notification.requestPermission = () => Promise.resolve("denied")
  })
  await bell(page).click()
  await expect(
    page.getByText("Your browser refuses notifications from this page. Allow")
  ).toBeVisible()
  await expect(bell(page)).toHaveAttribute("aria-pressed", "false")
})

test("developer-requests: Confirmation in the terminal", async ({
  page,
  claude,
  run,
}) => {
  await run(work)
  await claude.hook("PermissionRequest", {
    tool_name: "Bash",
    tool_input: { command: "npm publish" },
  })
  await expect(request(page)).toContainText("Answer in the terminal")
  await expect(request(page)).toContainText("npm publish")
  await expect(card(page, "Plan").locator(".card-node")).toHaveCSS(
    "border-color",
    await colour(page)
  )
  expect(await moving(page, "Plan")).toBe(true)
  await expect(page).toHaveTitle(/1/)
})

/** Goes to a button with the Tab key alone, and presses it. */
async function press(page: Page, name: string) {
  const button = answer(page, name)
  await expect(button).toBeVisible()
  for (let i = 0; i < 60; i++) {
    if (await button.evaluate((b) => b === document.activeElement)) {
      await page.keyboard.press("Enter")
      return
    }
    await page.keyboard.press("Tab")
  }
  throw new Error(`${name} cannot be reached with the keyboard`)
}

test("developer-requests: Keyboard only", async ({ page, claude, run }) => {
  await test.step("question", async () => {
    await run(work)
    const asked = await claude.begins("ask", question)
    await press(page, "PDF")
    expect(await asked.answer).toContain("The developer answers: PDF")
  })
  await test.step("command", async () => {
    const asked = await claude.begins("ask_to_run", {
      command: "npm install",
      why: "To test",
    })
    await press(page, "Allow once")
    expect(await asked.answer).toContain("npm install")
  })
  await page.getByRole("button", { name: "End this run" }).click()
  await test.step("hesitation", async () => {
    await run(choice)
    const asked = await claude.begins("choose_path", {
      step: "which",
      path: "a",
      reason: "Not clear.",
      sure: false,
    })
    await press(page, "b")
    expect(await asked.answer).toContain("Do b.")
  })
  await page.getByRole("button", { name: "End this run" }).click()
  await test.step("approval", async () => {
    await run(approval)
    const asked = await claude.begins("finish_step", {
      step: "plan",
      result: "ok",
    })
    await expect(answer(page, "Approve")).toBeDisabled()
    const point = request(page).getByRole("checkbox")
    for (let i = 0; i < 60; i++) {
      if (await point.evaluate((b) => b === document.activeElement)) break
      await page.keyboard.press("Tab")
    }
    await page.keyboard.press("Space")
    await press(page, "Approve")
    expect(await asked.answer).toContain("Do build.")
  })
  await page.getByRole("button", { name: "End this run" }).click()
  await test.step("stuck", async () => {
    await run(stuck)
    await claude.begins("finish_step", { step: "build", result: "ok" })
    await expect(request(page)).toContainText("broken")
    await press(page, "Go on anyway")
    await expect(page.getByText("Failing, finished")).toBeVisible()
  })
})
