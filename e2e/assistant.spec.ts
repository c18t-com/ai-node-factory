import type { Page } from "@playwright/test"
import {
  canvas,
  card,
  type Claude,
  edit as open,
  expect,
  flow,
  inView,
  middle,
  select,
  settings,
  start,
  still,
  test,
} from "./claude.ts"

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Build with Claude" })
const suggestions = (page: Page) =>
  panel(page).getByRole("list", { name: "Suggestions" })

const abc = flow("Three", "start > a, a > b, b > c, c > end", {})
const wish = "Test before the end"

const messageIn = (given: string) => /message: (\w+)\./.exec(given)![1]

/** Writes in the page, and gives what Claude receives. */
async function tell(page: Page, claude: Claude, text = wish) {
  const given = claude.call("listen")
  await panel(page).getByLabel("Message to Claude").fill(text)
  await page.keyboard.press("Enter")
  return given
}

/** Asks for a change that Claude makes at once. */
async function changed(
  page: Page,
  claude: Claude,
  change: Record<string, unknown>
) {
  const message = messageIn(await tell(page, claude))
  await claude.begins("change_workflow", {
    message,
    answer: "Done.",
    ...change,
  })
  await expect(panel(page).getByText("Done.")).toBeVisible()
}

const check = {
  id: "tests",
  name: "Tests",
  check: { commands: [{ name: "Tests", run: "npm test" }] },
}
const between = {
  add: [check],
  links: [
    { from: "c", output: "out", to: "tests" },
    { from: "tests", output: "pass", to: "end" },
    { from: "tests", output: "fail", to: "c" },
  ],
}

test("workflow-assistant: List of changes", async ({
  page,
  claude,
  add,
  api,
}) => {
  await open(page, { add, api }, abc)
  await changed(page, claude, {
    ...between,
    set: [{ id: "c", name: "Build it all" }],
    remove: ["b"],
    links: [...between.links, { from: "a", output: "out", to: "c" }],
  })
  const list = panel(page).getByRole("list", { name: "What changed" })
  for (const change of ["Added Tests", "Changed Build it all", "Removed B"])
    await expect(
      list.getByRole("button", { name: change, exact: true })
    ).toBeVisible()
  await expect(list.getByRole("button")).toHaveCount(3)
})

test("workflow-assistant: Go to a changed step", async ({
  page,
  claude,
  add,
  api,
}) => {
  await open(page, { add, api }, abc)
  await changed(page, claude, between)
  await still(page)
  const from = await middle(canvas(page))
  await page.mouse.move(from.x, from.y)
  await page.mouse.wheel(0, 3000)
  await expect.poll(() => inView(page, "Tests")).toBe(false)
  await panel(page).getByRole("button", { name: "Added Tests" }).click()
  await expect(settings(page)).toHaveAccessibleName("Settings of Tests")
  await expect.poll(() => inView(page, "Tests")).toBe(true)
})

test("changed settings of the workflow open from the answer", async ({
  page,
  claude,
  add,
  api,
}) => {
  await open(page, { add, api }, abc)
  await changed(page, claude, { settings: { model: "MODEL_OPUS" } })
  await panel(page).getByRole("button", { name: "Changed Settings" }).click()
  await expect(
    page
      .getByRole("complementary", { name: "Workflow settings" })
      .getByRole("combobox", { name: "Model" })
  ).toHaveText("Opus")
})

test("workflow-assistant: Step gone since", async ({
  page,
  claude,
  add,
  api,
}) => {
  const { id } = await open(page, { add, api }, abc)
  await changed(page, claude, between)
  const added = panel(page).getByRole("button", { name: "Added Tests" })
  await expect(added).toBeEnabled()
  await api("WorkflowService/EditWorkflow", {
    id,
    edit: { remove: { ids: ["tests"] } },
  })
  await expect(added).toBeVisible()
  await expect(added).toBeDisabled()
})

test("workflow-assistant: Commands added", async ({
  page,
  claude,
  add,
  api,
}) => {
  await open(page, { add, api }, abc)
  await changed(page, claude, between)
  await expect(
    panel(page).getByRole("list", { name: "What changed" })
  ).toContainText("npm test")
})

const three = {
  add: ["x", "y", "z"].map((id) => ({
    id,
    name: id.toUpperCase(),
    claude: { instructions: `Do ${id}.` },
  })),
  links: [
    { from: "c", output: "out", to: "x" },
    { from: "x", output: "out", to: "y" },
    { from: "y", output: "out", to: "z" },
    { from: "z", output: "out", to: "end" },
  ],
}
const undo = (page: Page) =>
  panel(page).getByRole("button", { name: "Undo these changes" })

test("workflow-assistant: Undone from the answer", async ({
  page,
  claude,
  add,
  api,
}) => {
  const { now } = await open(page, { add, api }, abc)
  const before = await now()
  await changed(page, claude, three)
  await expect(card(page, "Z")).toBeVisible()
  await undo(page).click()
  await expect(card(page, "Z")).toBeHidden()
  await expect(undo(page)).toBeHidden()
  expect(await now()).toEqual(before)
})

test("workflow-assistant: Edited since", async ({ page, claude, add, api }) => {
  const { now } = await open(page, { add, api }, abc)
  const before = await now()
  await changed(page, claude, three)
  await expect(undo(page)).toBeVisible()
  const answered = await now()
  await page.getByLabel("Workflow name").fill("Mine")
  await expect(undo(page)).toBeHidden()
  const back = page.getByRole("button", { name: "Undo", exact: true })
  await back.click()
  await expect.poll(now).toEqual(answered)
  await back.click()
  await expect.poll(now).toEqual(before)
})

test("workflow-assistant: About a step", async ({ page, claude, add, api }) => {
  const named = flow("Three", "start > a, a > end", {
    a: { name: "Build the feature", claude: { instructions: "Build." } },
  })
  await open(page, { add, api }, named)
  await select(page, "Build the feature")
  await expect(panel(page)).toContainText("About Build the feature")
  const given = await tell(page, claude)
  expect(given).toContain('The step "Build the feature", whose id is a.')
})

test("workflow-assistant: Nothing selected", async ({
  page,
  claude,
  add,
  api,
}) => {
  await open(page, { add, api }, abc)
  expect(await tell(page, claude)).not.toContain("What it is about")
  await expect(panel(page)).not.toContainText("About")
})

test("workflow-assistant: Each workflow its own", async ({
  page,
  claude,
  add,
  api,
}) => {
  await open(page, { add, api }, abc)
  await changed(page, claude, {})
  await open(page, { add, api }, { ...abc, name: "Other" })
  await expect(suggestions(page)).toBeVisible()
  await expect(panel(page)).not.toContainText(wish)
  await page.goBack()
  await expect(panel(page)).toContainText(wish)
})

test("workflow-assistant: Suggestion sent", async ({
  page,
  claude,
  add,
  api,
}) => {
  await open(page, { add, api }, abc)
  const given = claude.call("listen")
  await suggestions(page).getByRole("button", { name: "Run the tests" }).click()
  expect(await given).toContain("Run the tests")
  await expect(panel(page).getByRole("log")).toContainText("Run the tests")
  await expect(panel(page)).toContainText("Working on the steps")
})

test("workflow-assistant: Already there", async ({
  page,
  claude,
  add,
  api,
}) => {
  await open(page, { add, api }, abc)
  const offered = suggestions(page).getByRole("button", {
    name: "Run the tests",
  })
  await expect(offered).toBeVisible()
  await changed(page, claude, between)
  await expect(suggestions(page)).toBeVisible()
  await expect(offered).toBeHidden()
})

test("workflow-assistant: Sent during a run", async ({
  page,
  claude,
  add,
  api,
}) => {
  await start(api, await add(abc))
  await claude.call("listen")
  await open(page, { add, api }, { ...abc, name: "Other" })
  await panel(page).getByLabel("Message to Claude").fill(wish)
  await page.keyboard.press("Enter")
  await expect(panel(page)).toContainText(
    "Claude answers after its current step"
  )
})

test("workflow-assistant: Claude not listening", async ({
  page,
  claude,
  add,
  api,
}) => {
  await open(page, { add, api }, abc)
  await claude.begins("listen")
  await claude.interrupt()
  await expect(
    page.getByText("Claude is not listening", { exact: false }).first()
  ).toBeVisible()
  await panel(page).getByLabel("Message to Claude").fill(wish)
  await page.keyboard.press("Enter")
  await expect(panel(page)).toContainText("/ai-node-factory:start")
  await expect(panel(page).getByRole("log")).toContainText(wish)
  expect(await claude.call("listen")).toContain(wish)
})

test("a message that Claude did not answer is sent again", async ({
  page,
  claude,
  add,
  api,
}) => {
  await open(page, { add, api }, abc)
  await tell(page, claude)
  await claude.interrupt()
  const given = claude.call("listen")
  await panel(page).getByRole("button", { name: "Send again" }).click()
  expect(await given).toContain(wish)
})

test("the conversation is closed and opened again", async ({
  page,
  claude,
  add,
  api,
}) => {
  await open(page, { add, api }, abc)
  await changed(page, claude, {})
  const toggle = page
    .getByRole("banner")
    .getByRole("button", { name: "Build with Claude" })
  await panel(page)
    .getByRole("button", { name: "Close the conversation" })
    .click()
  await expect(panel(page)).not.toBeInViewport()
  await expect(toggle).toHaveAttribute("aria-pressed", "false")
  await toggle.click()
  await expect(panel(page)).toBeInViewport()
})
