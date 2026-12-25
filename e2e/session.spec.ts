import { expect, line, sidebar, test } from "./claude.ts"

const work = line("Work", { name: "Build", claude: {} })

test("session: Wait interrupted in the terminal", async ({ page, claude }) => {
  await claude.begins("listen")
  const deaf = page.getByText("Claude is not listening")
  await expect(deaf).toBeHidden()
  await claude.interrupt()
  await expect(deaf).toBeVisible()
  await expect(page.getByText("/ai-node-factory:start")).toBeVisible()
})

test("session: Listening again", async ({ page, claude }) => {
  await claude.begins("listen")
  await claude.interrupt()
  const deaf = page.getByText("Claude is not listening")
  await expect(deaf).toBeVisible()
  await page.evaluate(() => Object.assign(window, { same: true }))
  await claude.begins("listen")
  await expect(deaf).toBeHidden()
  expect(await page.evaluate(() => "same" in window)).toBe(true)
})

test("session: Session closed", async ({ page, claude, add, api }) => {
  const workflow = await add(work)
  const { id } = await api("RunService/StartRun", { workflow, request: "Go" })
  await sidebar(page).getByRole("link", { name: /Go/ }).click()
  await expect(page.getByRole("button", { name: "Pause" })).toBeEnabled()
  await claude.close()
  await expect(page.getByText("This session has ended")).toBeVisible()
  // Still readable, and nothing can be started or changed.
  await expect(page.getByRole("log")).toContainText("Build")
  expect(page.url()).toContain(id as string)
  await expect(page.getByRole("button", { name: "Pause" })).toBeDisabled()
  await expect(page.getByLabel("Message to Claude")).toBeDisabled()
  await page.getByRole("link", { name: "Home" }).click()
  await expect(page.locator("#request")).toBeDisabled()
  await page.getByRole("link", { name: "All workflows" }).first().click()
  await expect(
    page.getByRole("button", { name: "New workflow" }).last()
  ).toBeDisabled()
})
