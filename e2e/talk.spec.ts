import type { Page } from "@playwright/test"
import { edit, expect, flow, line, test } from "./claude.ts"

const work = flow("Work", "start > plan, plan > build, build > end", {})
const log = (page: Page) => page.getByRole("log")
const request = (page: Page) =>
  page.getByRole("region", { name: "Claude needs you" })
const why = "Check that **everything** still works"
const long = `npm test -- ${"cart ".repeat(120)}`.trim()

/** The line of a command that was answered. */
const answered = (page: Page, answer: string) =>
  log(page).getByRole("button", { name: answer })

test("run-view: Message in Markdown", async ({ page, claude, run }) => {
  await run(work)
  await claude.begins("finish_step", {
    step: "plan",
    result: "**Done.** What changed:\n- the `cart`\n- the total",
  })
  await expect(
    log(page).getByRole("listitem").getByRole("listitem")
  ).toHaveText(["the cart", "the total"])
  await expect(log(page).getByRole("strong")).toHaveText("Done.")
  await expect(log(page).getByRole("code")).toHaveText("cart")
  await expect(log(page)).not.toContainText(/[*`]|- the/)
})

test("run-view: Question in Markdown", async ({ page, claude, run }) => {
  await run(work)
  await claude.begins("ask", {
    question: "Shall I change `cart.ts`?",
    answers: ["Yes, `cart.ts` only"],
  })
  await expect(request(page).getByRole("code")).toHaveText([
    "cart.ts",
    "cart.ts",
  ])
  await expect(request(page)).not.toContainText("`")
})

test("run-view: Report in Markdown", async ({ page, claude, run }) => {
  await run(line("Work", { name: "Plan", claude: {} }))
  await claude.begins("finish_step", { step: "s1", result: "- one\n- two" })
  await expect(
    page.getByRole("region", { name: "Report" }).getByRole("listitem")
  ).toHaveText(["one", "two"])
})

test("run-view: Line breaks kept", async ({ page, claude, run }) => {
  await run(work)
  await claude.call("say", { text: "First line.\nSecond line." })
  const said = log(page).getByText("First line.")
  await expect(said).toBeVisible()
  expect(await said.innerText()).toBe("First line.\nSecond line.")
})

test("run-view: Words of the developer", async ({ page, run }) => {
  await run(work)
  await page.getByLabel("Message to Claude").fill("Do it **now**")
  await page.keyboard.press("Enter")
  await expect(log(page).getByText("Do it **now**")).toBeVisible()
})

test("run-view: Script and image in a message", async ({
  page,
  claude,
  run,
}) => {
  const requested: string[] = []
  page.on("request", (r) => requested.push(r.url()))
  await run(work)
  await claude.call("say", {
    text: `Look\n\n<script>window.hacked = true</script>\n\n<img src=x onerror="window.hacked = true">\n\n![a cart](https://example.com/cart.png)`,
  })
  await expect(log(page)).toContainText("a cart")
  await expect(log(page).getByRole("img", { name: "a cart" })).toHaveCount(0)
  await page.waitForTimeout(300)
  expect(await page.evaluate(() => "hacked" in window)).toBe(false)
  expect(
    requested.filter((url) => new URL(url).hostname === "example.com")
  ).toEqual([])
})

test("run-view: Command accepted", async ({ page, claude, run }) => {
  await run(work)
  await claude.begins("ask_to_run", { command: long, why })
  await expect(request(page)).toContainText(long)
  await request(page).getByRole("button", { name: "Always allow" }).click()
  const command = answered(page, "Always allowed")
  await expect(command).toContainText("Check that everything still works")
  expect((await command.boundingBox())!.height).toBeLessThan(32)
  await expect(log(page).getByText(long)).toBeHidden()
})

test("run-view: Accepted command opened", async ({ page, claude, run }) => {
  await run(work)
  await claude.begins("ask_to_run", { command: long, why })
  await request(page).getByRole("button", { name: "Allow once" }).click()
  const command = answered(page, "Allowed once")
  await command.focus()
  await page.keyboard.press("Enter")
  await expect(log(page).getByText(long, { exact: true })).toBeVisible()
  await page.keyboard.press("Enter")
  await expect(log(page).getByText(long)).toBeHidden()
})

test("run-view: Command refused", async ({ page, claude, run }) => {
  await run(work)
  await claude.begins("ask_to_run", { command: "npm install", why })
  await request(page).getByRole("button", { name: "Refuse" }).click()
  await expect(answered(page, "Refused")).toBeVisible()
})

test("run-view: Said what to do instead", async ({ page, claude, run }) => {
  await run(work)
  await claude.begins("ask_to_run", { command: "npm install", why })
  await page.getByLabel("Message to Claude").fill("Use pnpm")
  await page.keyboard.press("Enter")
  const command = answered(page, "Not run")
  await expect(command).toBeVisible()
  const said = log(page).getByText("Use pnpm")
  await expect(said).toBeVisible()
  expect((await said.boundingBox())!.y).toBeGreaterThan(
    (await command.boundingBox())!.y
  )
})

test("workflow-assistant: Answer in Markdown", async ({
  page,
  claude,
  add,
  api,
}) => {
  await edit(page, { add, api }, work)
  const panel = page.getByRole("complementary", { name: "Build with Claude" })
  const given = claude.call("listen")
  await panel.getByLabel("Message to Claude").fill("What is in it?")
  await page.keyboard.press("Enter")
  await claude.begins("change_workflow", {
    message: /message: (\w+)\./.exec(await given)![1],
    answer: "Two steps:\n- `Plan`\n- `Build`",
  })
  await expect(panel.getByRole("code")).toHaveText(["Plan", "Build"])
  await expect(panel.getByRole("log")).not.toContainText(/`|- Plan/)
})
