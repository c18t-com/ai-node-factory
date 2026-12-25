import { mkdirSync, readFileSync, rmdirSync } from "node:fs"
import { join } from "node:path"
import type { Locator, Page } from "@playwright/test"
import { arrived, card, edit, expect, flow, settings, test } from "./claude.ts"

// Every test needs a session.
test.beforeEach(({ claude }) => expect(claude).toBeDefined())

const entries = (page: Page, name: string) =>
  page
    .getByRole("main")
    .getByRole("list", { name: "Workflows" })
    .getByRole("listitem")
    .filter({ hasText: name })
const shop = flow("Shop", "start > a, a > end", {})
const nameOf = (page: Page) => page.getByLabel("Workflow name")

test("workflow-library: Change kept", async ({ page, add, api, open }) => {
  const { id } = await edit(page, { add, api }, shop)
  await card(page, "A").click()
  await settings(page).getByRole("textbox", { name: "Name" }).fill("Plan")
  await expect(card(page, "Plan")).toBeVisible()
  await expect(page.getByText("Not saved")).toBeHidden()
  await page.goto((await open()).address)
  await page.goto(new URL(`/workflows/${id}`, page.url()).href)
  await expect(card(page, "Plan")).toBeVisible()
})

/** The disk refuses to write a workflow until the function returned is called. */
function refuse(home: string, id: string) {
  const obstacle = join(home, "workflows", `${id}.tmp`)
  mkdirSync(obstacle)
  return () => rmdirSync(obstacle)
}

test("workflow-library: Save fails", async ({ page, add, api, home }) => {
  const { id } = await edit(page, { add, api }, shop)
  refuse(home, id)
  await nameOf(page).fill("Kept")
  await expect(page.getByText("Not saved")).toBeVisible()
  await expect(nameOf(page)).toHaveValue("Kept")
})

test("workflow-library: Save succeeds again", async ({
  page,
  add,
  api,
  home,
}) => {
  const { id } = await edit(page, { add, api }, shop)
  const accept = refuse(home, id)
  await nameOf(page).fill("Kept")
  await expect(page.getByText("Not saved")).toBeVisible()
  accept()
  await expect(page.getByText("Not saved")).toBeHidden()
  const file = readFileSync(join(home, "workflows", `${id}.json`), "utf8")
  expect(file).toContain("Kept")
})

/** Two pages, each of its own session, that changed the same workflow. */
async function conflict(
  page: Page,
  { add, api, open }: Parameters<typeof edit>[1] & { open: Open }
) {
  const { id } = await edit(page, { add, api }, shop)
  const second = await page.context().newPage()
  await second.goto((await open()).address)
  await second.goto(new URL(`/workflows/${id}`, second.url()).href)
  await expect(nameOf(second)).toHaveValue("Shop")
  await nameOf(page).fill("First")
  await expect
    .poll(
      async () =>
        (await api("SessionService/Search", { text: "First" })).workflows
    )
    .toHaveLength(1)
  await nameOf(second).fill("Second")
  const warning = second.getByText("changed in another session")
  await expect(warning).toBeVisible()
  return { id, second, warning }
}
type Open = () => Promise<{ address: string }>
const inFile = (home: string, id: string) =>
  (
    JSON.parse(readFileSync(join(home, "workflows", `${id}.json`), "utf8")) as {
      workflow: { name: string }
    }
  ).workflow.name

test("workflow-library: Changed elsewhere", async ({
  page,
  add,
  api,
  open,
  home,
}) => {
  const { id, second } = await conflict(page, { add, api, open })
  await expect(nameOf(second)).toHaveValue("Second")
  expect(inFile(home, id)).toBe("First")
})

test("workflow-library: Load the other version", async ({
  page,
  add,
  api,
  open,
}) => {
  const { second, warning } = await conflict(page, { add, api, open })
  await second.getByRole("button", { name: "Load the other version" }).click()
  await expect(nameOf(second)).toHaveValue("First")
  await expect(warning).toBeHidden()
})

test("workflow-library: Keep as a copy", async ({
  page,
  add,
  api,
  open,
  home,
}) => {
  const { id, second } = await conflict(page, { add, api, open })
  await second.getByRole("button", { name: "Keep mine as a copy" }).click()
  await expect(nameOf(second)).toHaveValue("Second (copy)")
  expect(second.url()).not.toContain(id)
  expect(inFile(home, id)).toBe("First")
})

/** Uses Export, and gives the file. */
async function exportIt(page: Page) {
  const file = page.waitForEvent("download")
  await page.getByRole("button", { name: "More actions" }).click()
  await page.getByRole("menuitem", { name: "Export as JSON" }).click()
  const download = await file
  return { name: download.suggestedFilename(), path: await download.path() }
}
async function importIt(
  page: Page,
  file: Parameters<Locator["setInputFiles"]>[0]
) {
  await expect(page.getByRole("button", { name: "Import" })).toBeEnabled()
  await arrived(page)
  await page.getByLabel("File to import").setInputFiles(file)
}

test("workflow-library: Export then import", async ({ page, add, api }) => {
  const { id, now } = await edit(
    page,
    { add, api },
    {
      ...shop,
      description: "Sells things",
      groups: [
        {
          id: "g",
          name: "Work",
          steps: ["a"],
          box: { x: -24, y: 152, width: 320, height: 192 },
        },
      ],
    }
  )
  const { name, path } = await exportIt(page)
  expect(name).toBe("shop.json")
  await page.goto(new URL("/workflows", page.url()).href)
  await importIt(page, path)
  await expect(nameOf(page)).toHaveValue("Shop")
  expect(page.url()).not.toContain(id)
  const { file } = await api("WorkflowService/ExportWorkflow", {
    id: page.url().split("/").at(-1),
  })
  const imported = JSON.parse(
    Buffer.from(file as string, "base64").toString()
  ) as object
  expect(imported).toEqual(JSON.parse(readFileSync(path, "utf8")))
  expect(imported).toMatchObject({
    name: "Shop",
    description: "Sells things",
    groups: (await now()).groups,
  })
})

const asFile = (workflow: object) => ({
  name: "workflow.json",
  mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify(workflow)),
})

test("workflow-library: Same file twice", async ({ page }) => {
  for (let i = 0; i < 2; i++) {
    await page.goto(new URL("/workflows", page.url()).href)
    await importIt(page, asFile(shop))
    await expect(nameOf(page)).toHaveValue("Shop")
  }
  await nameOf(page).fill("Changed")
  await page.goto(new URL("/workflows", page.url()).href)
  await expect(entries(page, "Changed")).toHaveCount(1)
  await expect(entries(page, "Shop")).toHaveCount(1)
})

test("workflow-library: Missing workflow", async ({ page }) => {
  await page.goto(new URL("/workflows", page.url()).href)
  const missing = flow("Shop", "start > a, a > end", {
    a: { runWorkflow: { workflowId: "GONE" } },
  })
  await importIt(page, asFile(missing))
  await page.getByRole("button", { name: "1 to fix" }).click()
  await expect(page.getByRole("menuitem")).toContainText(
    "The chosen workflow no longer exists"
  )
})
