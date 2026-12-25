import type { Page } from "@playwright/test"
import {
  card,
  expect,
  line,
  newFolder,
  sidebar,
  start,
  test,
} from "./claude.ts"

const work = line(
  "Work",
  { name: "Plan", claude: {} },
  { name: "Build", claude: {} },
  { name: "Review", claude: {} }
)
const box = (page: Page) =>
  page.getByLabel("What do you want to build in storefront?")
const choice = (page: Page) => page.getByRole("combobox", { name: "Workflow" })
const home = (page: Page) => page.getByRole("link", { name: "Home" }).click()
const lines = (page: Page) =>
  page.getByRole("region", { name: "Runs", exact: true }).getByRole("link")
const inSidebar = (page: Page, group: string) =>
  sidebar(page).getByRole("region", { name: group })

async function choose(page: Page, workflow: string) {
  await choice(page).click()
  await page.getByRole("option", { name: workflow }).click()
}

test("navigation: Request started", async ({ page, claude, add }) => {
  await add(work)
  const listening = claude.call("listen")
  await box(page).fill("Add a button to export invoices")
  await choose(page, "Work")
  await page.getByRole("button", { name: "Start" }).click()
  await expect(page).toHaveURL(/\/runs\/.+/)
  await expect(page.getByRole("log")).toContainText(
    "Add a button to export invoices"
  )
  const step = await listening
  expect(step).toContain("Current step: Plan")
  expect(step).toContain("\nAdd a button to export invoices\n")
})

test("navigation: Empty request", async ({ page, claude }) => {
  expect(claude).toBeDefined()
  await box(page).fill("  \n ")
  await expect(page.getByRole("button", { name: "Start" })).toBeDisabled()
  await box(page).press("Enter")
  await expect(page).toHaveURL(/\/$/)
})

test("navigation: Any language", async ({ page, claude, add }) => {
  await add(work)
  const listening = claude.call("listen")
  const request =
    "Créer un export « à l'euro près »\n\n- où ? ça & <là>\n- déjà"
  await box(page).fill(request)
  await choose(page, "Work")
  await page.getByRole("button", { name: "Start" }).click()
  expect(await listening).toContain(`\n${request}\n`)
})

test("navigation: Last used", async ({ page, claude, api, open }) => {
  await api("SessionService/SetDraft", {
    draft: { request: "", workflow: await idOf(page, "Release") },
  })
  const workflow = await idOf(page, "Bug fix")
  await start(api, workflow)
  await claude.close()
  await page.goto((await open()).address)
  await expect(choice(page)).toHaveText("Bug fix")
})

test("navigation: Used in another folder", async ({
  page,
  claude,
  api,
  open,
}) => {
  await start(api, await idOf(page, "Bug fix"))
  await claude.close()
  const other = await open(newFolder("blog"))
  await page.goto(other.address)
  await start(api, await idOf(page, "Release"))
  await other.claude.close()
  await page.goto((await open()).address)
  await expect(choice(page)).toHaveText("Bug fix")
})

test("navigation: Incomplete workflow", async ({ page, claude, add }) => {
  expect(claude).toBeDefined()
  const id = await add({
    ...work,
    // Two steps that nothing leads to.
    steps: [
      ...work.steps,
      { id: "x", name: "Lost", end: {} },
      { id: "y", name: "Lost too", end: {} },
    ],
  })
  await choose(page, "Work")
  await box(page).fill("Go")
  await expect(page.getByRole("button", { name: "Start" })).toBeDisabled()
  await page.getByRole("link", { name: "2 problems to fix first" }).click()
  await expect(page).toHaveURL(new RegExp(`/workflows/${id}$`))
})

test("navigation: No workflow at all", async ({ page, claude, api }) => {
  expect(claude).toBeDefined()
  const { workflows } = (await api("SessionService/Search", { text: "" })) as {
    workflows: string[]
  }
  for (const id of workflows)
    await api("WorkflowService/DeleteWorkflow", { id })
  const main = page.getByRole("main")
  await expect(main.getByRole("button", { name: "New workflow" })).toBeVisible()
  await expect(main.getByRole("button", { name: "Import" })).toBeVisible()
  await expect(page.locator("#request")).toBeHidden()
})

test("navigation: Run in progress", async ({ page, claude, api, add }) => {
  await start(api, await add(work))
  await claude.call("listen")
  await claude.call("finish_step", { step: "s1", result: "ok" })
  // The start and the plan are done: the third step is the current one.
  await expect(lines(page).getByText("Done:")).toHaveCount(2)
  await expect(lines(page).getByText("Next:")).toHaveCount(2)
  const text = await lines(page).innerText()
  const order = ["Request", "Plan", "Build", "Review", "Finished"]
  const places = order.map((name) => text.indexOf(name))
  expect(places).toEqual(places.toSorted((a, b) => a - b))
  expect(places).not.toContain(-1)
  await expect(lines(page).getByText("Done:")).toHaveCount(2)
  await expect(lines(page).getByText("Now:").locator("..")).toHaveText(
    "Now: Build"
  )
  await expect(lines(page).getByText("Next:")).toHaveCount(2)
})

test("navigation: Next steps not known yet", async ({
  page,
  claude,
  api,
  add,
}) => {
  const branch = (id: string) => ({ id, name: id, condition: `it is ${id}` })
  const workflow = await add({
    name: "Choice",
    steps: [
      { id: "s", name: "Request", start: {} },
      {
        id: "i",
        name: "Which?",
        intersection: { paths: ["a", "b", "c"].map(branch) },
      },
      { id: "e", name: "Finished", end: {} },
    ],
    links: [
      { from: "s", output: "out", to: "i" },
      ...["a", "b", "c"].map((output) => ({ from: "i", output, to: "e" })),
    ],
  })
  await start(api, workflow)
  await claude.call("listen")
  await expect(lines(page)).toContainText("3 paths possible")
})

test("navigation: Order of the lines", async ({ page, claude, api, add }) => {
  const workflow = await add(work)
  const waits = await start(api, workflow, "Waits for me")
  await claude.call("listen")
  void claude.call("ask", { question: "Which one?" })
  await expect(lines(page)).toContainText("Which one?")
  const newer = await start(api, workflow, "Newer")
  await expect(lines(page)).toHaveCount(2)
  await expect(lines(page).nth(0)).toHaveAttribute("href", `/runs/${waits}`)
  await expect(lines(page).nth(1)).toHaveAttribute("href", `/runs/${newer}`)
})

test("navigation: Line opened", async ({ page, claude, api, add }) => {
  expect(claude).toBeDefined()
  const id = await start(api, await add(work))
  await lines(page).click()
  await expect(page).toHaveURL(new RegExp(`/runs/${id}$`))
  await expect(page.getByRole("log")).toBeVisible()
})

test("navigation: Changes group", async ({ page, claude, api, add }) => {
  await start(api, await add(work), "Export")
  await claude.call("listen")
  await expect(inSidebar(page, "In progress")).toContainText("Export")
  void claude.call("ask", { question: "Which one?" })
  await expect(inSidebar(page, "Waiting for you")).toContainText("Export")
  await expect(inSidebar(page, "In progress")).toBeHidden()
})

test("navigation: Empty group", async ({ page, claude, api, add }) => {
  expect(claude).toBeDefined()
  const id = await start(api, await add(work), "Export")
  await expect(inSidebar(page, "In progress")).toBeVisible()
  await expect(inSidebar(page, "Paused")).toBeHidden()
  await api("RunService/PauseRun", { id })
  await expect(inSidebar(page, "Paused")).toContainText("Export")
  await api("RunService/ResumeRun", { id })
  await expect(inSidebar(page, "Paused")).toBeHidden()
})

test("navigation: Finished in another session", async ({
  page,
  claude,
  api,
  add,
  open,
}) => {
  const id = await start(api, await add(work), "Export")
  await api("RunService/EndRun", { id })
  expect(claude).toBeDefined()
  await page.goto((await open()).address)
  await expect(inSidebar(page, "Finished")).toContainText("Export")
})

test("navigation: In progress in another session", async ({
  page,
  claude,
  api,
  add,
  open,
}) => {
  expect(claude).toBeDefined()
  await start(api, await add(work), "Export")
  await expect(sidebar(page)).toContainText("Export")
  await page.goto((await open()).address)
  await expect(sidebar(page)).toContainText("Nothing here yet")
})

test("navigation: Another folder's runs", async ({
  page,
  claude,
  api,
  add,
  open,
}) => {
  expect(claude).toBeDefined()
  const id = await start(api, await add(work), "Export")
  await api("RunService/EndRun", { id })
  await expect(inSidebar(page, "Finished")).toContainText("Export")
  await page.goto((await open(newFolder("blog"))).address)
  await expect(sidebar(page)).toContainText("Nothing here yet")
})

test("navigation: Found in the sidebar", async ({ page, claude, api, add }) => {
  expect(claude).toBeDefined()
  const workflow = await add(work)
  await start(api, workflow, "Créer un export")
  await start(api, workflow, "Something else")
  await expect(sidebar(page).getByRole("link")).toHaveCount(2)
  await sidebar(page).getByLabel("Search runs").fill("creer")
  await expect(sidebar(page).getByRole("link")).toHaveCount(1)
  await expect(sidebar(page).getByRole("link")).toContainText("Créer un export")
})

test("navigation: Nothing found", async ({ page, claude }) => {
  expect(claude).toBeDefined()
  await page.getByRole("button", { name: "Workflows" }).click()
  await sidebar(page).getByLabel("Search workflows").fill("nothing like this")
  await expect(sidebar(page)).toContainText("Nothing with that name")
  await expect(sidebar(page).getByRole("listitem")).toHaveCount(0)
})

test("navigation: Folded sidebar", async ({ page, claude }) => {
  expect(claude).toBeDefined()
  const before = await page.getByRole("main").boundingBox()
  await page.getByRole("button", { name: "Hide sidebar" }).click()
  await expect(sidebar(page)).toBeHidden()
  await expect(page.getByRole("link", { name: "Home" })).toBeVisible()
  await expect
    .poll(async () => (await page.getByRole("main").boundingBox())!.x)
    .toBeCloseTo(52, 0)
  const after = await page.getByRole("main").boundingBox()
  expect(after!.width).toBeGreaterThan(before!.width + 200)
})

test("navigation: Resized", async ({ page, claude }) => {
  expect(claude).toBeDefined()
  const edge = page.getByRole("separator", { name: "Width of the sidebar" })
  const { x, width, y } = (await edge.boundingBox())!
  await page.mouse.move(x + width / 2, y + 300)
  await page.mouse.down()
  await page.mouse.move(x + width / 2 + 100, y + 300, { steps: 5 })
  await page.mouse.up()
  await expect(edge).toHaveAttribute("aria-valuenow", "364")
  expect((await sidebar(page).boundingBox())!.width).toBeCloseTo(364, 0)
  await edge.press("ArrowLeft")
  await expect(edge).toHaveAttribute("aria-valuenow", "340")
})

test("navigation: Back", async ({ page, claude, api, add }) => {
  expect(claude).toBeDefined()
  await start(api, await add(work))
  await lines(page).click()
  await expect(page.getByRole("log")).toBeVisible()
  await page.goBack()
  await expect(box(page)).toBeVisible()
  await page.goForward()
  await expect(page.getByRole("log")).toBeVisible()
})

test("navigation: Screen reloaded", async ({ page, claude }) => {
  expect(claude).toBeDefined()
  await page.getByRole("button", { name: "Workflows" }).click()
  await sidebar(page).getByRole("link", { name: "Bug fix" }).click()
  await expect(card(page, "Reproduce")).toBeVisible()
  await page.reload()
  await expect(card(page, "Reproduce")).toBeVisible()
})

test("navigation: Address of something deleted", async ({
  page,
  claude,
  api,
  add,
}) => {
  expect(claude).toBeDefined()
  const id = await start(api, await add(work))
  await api("RunService/EndRun", { id })
  await api("RunService/DeleteRun", { id })
  await page.goto(new URL(`/runs/${id}`, page.url()).href)
  await expect(page.getByText("This run no longer exists.")).toBeVisible()
  await page.getByRole("link", { name: "Go to the home page" }).click()
  await expect(box(page)).toBeVisible()
})

test("navigation: Theme of the system", async ({ page, claude }) => {
  expect(claude).toBeDefined()
  await page.emulateMedia({ colorScheme: "dark" })
  await expect(page.locator("html")).toHaveClass(/dark/)
  await page.emulateMedia({ colorScheme: "light" })
  await expect(page.locator("html")).not.toHaveClass(/dark/)
})

test("navigation: Theme chosen", async ({ page, claude, open }) => {
  await page.emulateMedia({ colorScheme: "dark" })
  // Nobody reloads the page before the choice has left it.
  const kept = page.waitForResponse(/SetArrangement/)
  await page.getByRole("button", { name: "Light theme" }).click()
  await kept
  await expect(page.locator("html")).not.toHaveClass(/dark/)
  await page.reload()
  await claude.close()
  await page.goto((await open()).address)
  await expect(page.getByRole("button", { name: "Dark theme" })).toBeVisible()
  await expect(page.locator("html")).not.toHaveClass(/dark/)
})

test("navigation: Widths kept", async ({ page, claude, open }) => {
  const edge = page.getByRole("separator", { name: "Width of the sidebar" })
  await edge.press("ArrowRight")
  await edge.press("ArrowRight")
  await expect(edge).toHaveAttribute("aria-valuenow", "312")
  await page.reload()
  await claude.close()
  await page.goto((await open()).address)
  await expect(edge).toHaveAttribute("aria-valuenow", "312")
})

test("navigation: Draft kept", async ({ page, claude }) => {
  expect(claude).toBeDefined()
  await box(page).fill("Not started yet")
  await page.getByRole("link", { name: "All workflows" }).first().click()
  await expect(box(page)).toBeHidden()
  await home(page)
  await expect(box(page)).toHaveValue("Not started yet")
  await page.reload()
  await expect(box(page)).toHaveValue("Not started yet")
})

test("navigation: Draft started", async ({ page, claude, add }) => {
  expect(claude).toBeDefined()
  await add(work)
  await box(page).fill("Export")
  await choose(page, "Work")
  await page.getByRole("button", { name: "Start" }).click()
  await expect(page.getByRole("log")).toBeVisible()
  await home(page)
  await expect(box(page)).toHaveValue("")
})

test("workflow-steps: Points shown", async ({ page, claude, add }) => {
  expect(claude).toBeDefined()
  const [start, ...steps] = work.steps
  await add({
    ...work,
    steps: [{ ...start, start: { mentions: ["who it is for"] } }, ...steps],
  })
  await choose(page, "Work")
  await expect(page.getByText("Worth mentioning: who it is for")).toBeVisible()
})

async function idOf(page: Page, name: string) {
  const link = page.locator(`main a[href^="/workflows/"]`, { hasText: name })
  await page.getByRole("link", { name: "All workflows" }).first().click()
  const id = (await link.getAttribute("href"))!.split("/").at(-1)!
  await home(page)
  return id
}
