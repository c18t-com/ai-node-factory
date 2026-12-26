import type { Page } from "@playwright/test"
import { Claude, expect, line, newFolder, start, test } from "./claude.ts"

const work = line("Work", { name: "Build", claude: {} })

const list = (page: Page) =>
  page.getByRole("navigation", { name: "Runs and workflows" })
const icon = (page: Page) =>
  page
    .getByRole("navigation", { name: "Sections" })
    .getByRole("button", { name: /^Sessions/ })
const row = (page: Page, name: string) =>
  list(page).getByRole("listitem").filter({ hasText: name })

/** Opens a second session, in `billing`, and the list in the page of the first one. */
async function billing(
  page: Page,
  open: (folder: string) => Promise<{ claude: Claude; address: string }>
) {
  const other = await open(newFolder("billing"))
  await icon(page).click()
  await expect(row(page, "billing")).toBeVisible()
  await expect(row(page, "storefront")).toContainText("This page")
  return other
}

// The first session is the one of `claude`, which has the page open.
test.beforeEach(({ claude }) => void claude)

test("session: Another session waits", async ({ page, open, add, context }) => {
  const other = await billing(page, open)
  await expect(icon(page)).toHaveAccessibleName("Sessions")
  const id = await add(work)
  const theirs = await context.newPage()
  await theirs.goto(other.address)
  await start(async (method, data = {}) => {
    const url = new URL(`/factory.v1.${method}`, theirs.url()).href
    return (await (await theirs.request.post(url, { data })).json()) as Record<
      string,
      unknown
    >
  }, id)
  await other.claude.call("listen")
  await expect(
    list(page).getByRole("region", { name: "In progress" })
  ).toContainText("billing")
  await other.claude.begins("ask", { question: "Which currency?" })
  await expect(
    list(page).getByRole("region", { name: "Waiting for you" })
  ).toContainText("billing")
  await expect(icon(page)).toHaveAccessibleName("Sessions, 1 waiting for you")
})

test("session: Another session opened", async ({ page, open }) => {
  const { address } = await billing(page, open)
  await row(page, "billing")
    .getByRole("button", { name: /^billing/ })
    .click()
  await page.waitForURL((url) => url.host === new URL(address).host)
  await expect(page.locator("main")).toContainText("billing")
  await expect(row(page, "billing")).toContainText("This page")
  await expect(row(page, "storefront")).toBeVisible()
})

test("session: Session kept", async ({ page, open }) => {
  await billing(page, open)
  const stop = page.getByRole("button", { name: "Stop billing" })
  const question = page.getByRole("alertdialog", { name: "Stop billing?" })
  const keep = question.getByRole("button", { name: "Keep it" })
  await stop.click()
  await expect(question).toContainText("Claude stays open in its terminal")
  // The keyboard goes on from the question, on the answer that does nothing.
  await expect(keep).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(question).toBeHidden()
  await expect(stop).toBeFocused()
  await page.keyboard.press("Enter")
  await keep.click()
  await expect(question).toBeHidden()
  await expect(row(page, "billing")).toBeVisible()
})

test("a session stopped from the list leaves it", async ({
  page,
  open,
  context,
}) => {
  const { address } = await billing(page, open)
  const theirs = await context.newPage()
  await theirs.goto(address)
  await page.getByRole("button", { name: "Stop billing" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Stop" })
    .click()
  await expect(row(page, "billing")).toBeHidden()
  await expect(theirs.getByText("This session has ended")).toBeVisible()
})

test("this session stopped from its own list", async ({ page }) => {
  await icon(page).click()
  await page.getByRole("button", { name: "Stop storefront" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Stop" })
    .click()
  await expect(page.getByText("This session has ended")).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Stop storefront" })
  ).toBeDisabled()
})
