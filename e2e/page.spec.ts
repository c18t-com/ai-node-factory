import { expect } from "@playwright/test"
import { test } from "./claude.ts"

test("the page follows Claude and answers it", async ({ page, claude }) => {
  await page.goto(claude.address)
  await expect(page.getByRole("status")).toHaveText("notes")
  await claude.call("next_step", { finished: "notes" })
  await expect(page.getByRole("status")).toHaveText("agent")

  const waiting = claude.call("next_step", { finished: "agent" })
  await page.getByLabel("Answer").fill("banana")
  await page.getByRole("button", { name: "Send" }).click()
  expect(await waiting).toContain("The developer answered: banana")
  await expect(page.getByRole("status")).toHaveText("result")
  await expect(page.getByLabel("Answer")).toBeHidden()
})
