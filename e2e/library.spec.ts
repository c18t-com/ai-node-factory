import type { Page } from "@playwright/test"
import { expect, line, newFolder, test } from "./claude.ts"

const work = line("Work", { name: "Build", claude: {} })
const list = (page: Page) =>
  page.getByRole("main").getByRole("list", { name: "Workflows" })
const cards = (page: Page) => list(page).getByRole("listitem")
const openList = (page: Page) =>
  page.getByRole("link", { name: "All workflows" }).first().click()

test("workflow-library: Workflows from another project", async ({
  page,
  claude,
  add,
  open,
}) => {
  expect(claude.folder).toContain("storefront")
  await add(work)
  const other = await open(newFolder("blog"))
  await page.goto(other.address)
  await openList(page)
  const entry = cards(page).filter({ hasText: "Work" })
  await expect(entry).toBeVisible()
  await expect(entry.locator("svg rect").first()).toBeVisible()
})

test("workflow-library: Workflow without a description", async ({
  page,
  claude,
  add,
}) => {
  expect(claude).toBeDefined()
  const build = { name: "Build", claude: {} }
  await add(line("Work", build, build, build))
  await openList(page)
  await expect(cards(page).filter({ hasText: "Work" })).toContainText("5 steps")
})

test("workflow-library: Open", async ({ page, claude, add }) => {
  expect(claude).toBeDefined()
  const id = await add(work)
  await openList(page)
  await cards(page).getByRole("link", { name: "Work" }).click()
  await expect(page).toHaveURL(new RegExp(`/workflows/${id}$`))
  await expect(page.getByLabel("Steps of the workflow")).toContainText("Build")
})

test("workflow-library: Run", async ({ page, claude, add, api }) => {
  expect(claude).toBeDefined()
  await add(work)
  await openList(page)
  await cards(page).getByRole("button", { name: "Run Work" }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole("combobox", { name: "Workflow" })).toHaveText(
    "Work"
  )
  await expect(page.getByText("Each run will have its line")).toBeVisible()
  expect(await api("SessionService/Search", { text: "" })).not.toHaveProperty(
    "runs"
  )
})

test("workflow-library: First start on the machine", async ({
  page,
  claude,
}) => {
  expect(claude).toBeDefined()
  await openList(page)
  await expect(cards(page)).toHaveCount(3)
  for (const name of ["Feature to PR", "Bug fix", "Release"])
    await expect(cards(page).filter({ hasText: name })).toHaveCount(1)
})

test("workflow-library: Deleted examples stay deleted", async ({
  page,
  claude,
  open,
}) => {
  await openList(page)
  for (const name of ["Feature to PR", "Bug fix", "Release"])
    await page.getByRole("button", { name: `Delete ${name}` }).click()
  await expect(cards(page)).toHaveCount(0)
  await claude.close()
  await page.goto((await open()).address)
  await openList(page)
  await expect(page.getByText("No workflow yet")).toBeVisible()
  await expect(cards(page)).toHaveCount(0)
})

test("workflow-library: No workflow", async ({ page, claude }) => {
  expect(claude).toBeDefined()
  await openList(page)
  for (const name of ["Feature to PR", "Bug fix", "Release"])
    await page.getByRole("button", { name: `Delete ${name}` }).click()
  const main = page.getByRole("main")
  await expect(main.getByText("No workflow yet")).toBeVisible()
  await expect(main.getByRole("button", { name: "Import" })).toBeVisible()
  await expect(main.getByRole("button", { name: "New workflow" })).toBeVisible()
})

test("workflow-library: New workflow", async ({ page, claude, api }) => {
  expect(claude).toBeDefined()
  await openList(page)
  await page
    .getByRole("banner")
    .getByRole("button", { name: "New workflow" })
    .click()
  await expect(page).toHaveURL(/\/workflows\/.+/)
  const id = page.url().split("/").at(-1)
  const map = page.getByLabel("Steps of the workflow")
  await expect(map.locator(".react-flow__node")).toHaveCount(3)
  const { file } = await api("WorkflowService/ExportWorkflow", { id })
  const made = JSON.parse(
    Buffer.from(file as string, "base64").toString()
  ) as ReturnType<typeof line>
  const [start, step, end] = made.steps
  expect([start, step, end].map((s) => Object.keys(s))).toEqual([
    expect.arrayContaining(["start"]),
    expect.arrayContaining(["claude"]),
    expect.arrayContaining(["end"]),
  ])
  expect(made.links).toMatchObject([
    { from: start.id, to: step.id },
    { from: step.id, to: end.id },
  ])
  await page.goBack()
  await expect(cards(page)).toHaveCount(4)
})

test("workflow-library: Deleted", async ({ page, claude, add }) => {
  expect(claude).toBeDefined()
  await add(work)
  await openList(page)
  await page.getByRole("button", { name: "Delete Work" }).click()
  await expect(cards(page).filter({ hasText: "Work" })).toHaveCount(0)
  const undo = page.getByRole("button", { name: "Undo" })
  await expect(undo).toBeVisible()
  await page.waitForTimeout(5000)
  await expect(undo).toBeVisible()
})

test("workflow-library: Undone", async ({ page, claude, add, api }) => {
  expect(claude).toBeDefined()
  const id = await add(work)
  const before = await api("WorkflowService/ExportWorkflow", { id })
  await openList(page)
  await page.getByRole("button", { name: "Delete Work" }).click()
  await expect(cards(page).filter({ hasText: "Work" })).toHaveCount(0)
  await page.getByRole("button", { name: "Undo" }).click()
  await expect(cards(page).filter({ hasText: "Work" })).toBeVisible()
  expect(await api("WorkflowService/ExportWorkflow", { id })).toEqual(before)
})

const refused: [scenario: string, says: string, content: () => string][] = [
  ["Not JSON", "This file is not valid JSON.", () => "Hello"],
  ["Not a workflow", "This file is not a workflow.", () => `{"a": 1}`],
  [
    "Unreadable step",
    "A step in this file is not readable.",
    () => JSON.stringify(work).replace(/"claude":{.*?}/, `"robot":{}`),
  ],
  [
    "Unreadable group",
    "A group in this file is not readable.",
    () => JSON.stringify({ ...work, groups: [{ id: "g", folded: "maybe" }] }),
  ],
  [
    "Wrong number of starts",
    "A workflow needs exactly one starting point.",
    () => JSON.stringify(work).replace(/"claude":{.*?}/, `"start":{}`),
  ],
  [
    "Link to a missing step",
    "A connection leads to a missing step.",
    () => JSON.stringify(work).replace(`"to":"s2"`, `"to":"s9"`),
  ],
]
for (const [scenario, says, content] of refused)
  test(`workflow-library: ${scenario}`, async ({ page, claude }) => {
    expect(claude).toBeDefined()
    await openList(page)
    await page.getByLabel("File to import").setInputFiles({
      name: "workflow.json",
      mimeType: "application/json",
      buffer: Buffer.from(content()),
    })
    await expect(page.getByText(says)).toBeVisible()
    await expect(cards(page)).toHaveCount(3)
  })
