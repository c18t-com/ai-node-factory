import { rmSync } from "node:fs"
import type { Page } from "@playwright/test"
import { expect, line, moveMap, place, test } from "./claude.ts"

const writes = (document: string) =>
  line(
    "Work",
    { name: "Plan", claude: { document } },
    { name: "Build", claude: {} }
  )
const file = (page: Page) => page.getByRole("article")
const openFile = (page: Page) =>
  page
    .getByRole("log")
    .getByRole("link", { name: /plan.md|mock.html/ })
    .click()

test("run-view: Markdown", async ({ page, claude, run }) => {
  await run(writes("plan.md"))
  await claude.write(
    "plan.md",
    "# The plan\n\n- one\n- two\n\n| a | b |\n|---|---|\n| 1 | 2 |\n"
  )
  await openFile(page)
  await expect(
    file(page).getByRole("heading", { name: "The plan" })
  ).toBeVisible()
  await expect(file(page).getByRole("listitem")).toHaveText(["one", "two"])
  await expect(file(page).getByRole("cell")).toHaveText(["1", "2"])
})

test("run-view: Web page", async ({ page, claude, run }) => {
  await run(writes("mock.html"))
  await claude.write(
    "mock.html",
    `<h1 style="color: rgb(1, 2, 3)">Cart</h1><script>document.title = "x"; document.body.append("scripts run")</script>`
  )
  await openFile(page)
  const shown = file(page).frameLocator("iframe")
  await expect(shown.getByRole("heading", { name: "Cart" })).toHaveCSS(
    "color",
    "rgb(1, 2, 3)"
  )
  await expect(shown.getByText("scripts run")).toBeVisible()
})

test("run-view: File shown during a step", async ({ page, claude, run }) => {
  await run(line("Work", { name: "Plan", claude: {} }))
  await claude.write("report.html", "<h1>Results</h1>")
  const card = page.getByRole("log").getByRole("link", { name: "report.html" })
  await expect(card).toHaveCount(0)
  await claude.call("show_file", { path: "report.html" })
  await expect(
    page
      .getByRole("log")
      .getByRole("listitem")
      .filter({ has: page.getByRole("heading", { name: "Plan" }) })
      .getByRole("link", { name: "report.html" })
  ).toBeVisible()
  await card.click()
  await expect(
    file(page).frameLocator("iframe").getByRole("heading", { name: "Results" })
  ).toBeVisible()
  const map = (await page.getByLabel("Map of the run").boundingBox())!
  const onTop = await page.evaluate(
    ([x, y]) => !!document.elementFromPoint(x, y)?.closest("article"),
    [map.x + map.width / 2, map.y + map.height / 2]
  )
  expect(onTop).toBe(true)
})

test("run-view: Back to the map", async ({ page, claude, run }) => {
  await run(writes("plan.md"))
  await claude.write("plan.md", "# The plan\n")
  await page.waitForTimeout(700)
  await moveMap(page, 200)
  await page.waitForTimeout(300)
  const before = await place(page)
  await openFile(page)
  await expect(file(page)).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(file(page)).toBeHidden()
  await expect(page.getByLabel("Map of the run")).toBeInViewport()
  expect(await place(page)).toBe(before)
})

test("run-view: File deleted since", async ({ page, claude, run }) => {
  await run(writes("plan.md"))
  await claude.write("plan.md", "# The plan\n")
  rmSync(claude.path("plan.md"))
  await claude.finish("s1").catch(() => "")
  await openFile(page)
  await expect(file(page)).toContainText("Deleted from the project")
  await expect(
    file(page).getByRole("heading", { name: "The plan" })
  ).toBeVisible()
})

test("run-view: Hostile web page", async ({ page, claude, api, run }) => {
  const id = await run(writes("mock.html"))
  await claude.write(
    "mock.html",
    `<ul></ul><script>
      const say = (text) => document.querySelector("ul").insertAdjacentHTML("beforeend", "<li>" + text + "</li>")
      try { say("read " + parent.document.body.innerText) } catch { say("page refused") }
      try { say("cookie " + document.cookie) } catch { say("cookie refused") }
      const answer = JSON.stringify({ id: "${id}", answer: { text: "yes" } })
      fetch("${new URL("/factory.v1.RunService/AnswerRun", page.url()).href}", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: answer,
      }).then(() => say("sent"), () => say("request refused"))
      parent.postMessage("approve", "*")
      const form = document.createElement("form")
      form.action = "/factory.v1.RunService/AnswerRun"; form.method = "post"; form.target = "_top"
      document.body.append(form)
      try { form.submit() } catch {}
    </script>`
  )
  await claude.begins("ask", { question: "Shall I go on?" })
  await openFile(page)
  await expect(
    file(page).frameLocator("iframe").getByRole("listitem")
  ).toHaveText(["page refused", "cookie refused", "request refused"])
  await expect(
    page.getByRole("region", { name: "Claude needs you" })
  ).toContainText("Shall I go on?")
  // Opened on its own, it cannot do more.
  const alone = await page.request.get(
    new URL(`/page-of-a-run?run=${id}&path=mock.html&version=1`, page.url())
      .href
  )
  expect(alone.headers()["content-security-policy"]).toContain("sandbox")
  expect(await api("SessionService/Search", { text: "" })).toHaveProperty(
    "runs"
  )
})

test("run-view: Script in Markdown", async ({ page, claude, run }) => {
  await run(writes("plan.md"))
  await claude.write(
    "plan.md",
    `# Plan\n\n<script>window.hacked = true</script>\n\n<img src=x onerror="window.hacked = true">\n\n[link](javascript:window.hacked=true)\n`
  )
  await openFile(page)
  await expect(
    file(page).getByRole("heading", { name: "Plan", exact: true })
  ).toBeVisible()
  await page.waitForTimeout(300)
  expect(await page.evaluate(() => "hacked" in window)).toBe(false)
  expect(
    await file(page).getByText("link", { exact: true }).getAttribute("href")
  ).not.toContain("javascript")
})

test("run-view: New version", async ({ page, claude, run }) => {
  await run(writes("plan.md"))
  await claude.write("plan.md", "# The plan\n\n- one\n")
  await openFile(page)
  await expect(file(page).getByRole("listitem")).toHaveText(["one"])
  await claude.write("plan.md", "# The plan\n\n- one\n- two\n")
  await expect(file(page)).toContainText("Version 2 of 2")
  await expect(file(page).getByRole("listitem")).toHaveText(["one", "two"])
  await expect(file(page).locator("[data-new]")).toHaveText(["two"])
})

test("run-view: Previous version", async ({ page, claude, run }) => {
  await run(writes("plan.md"))
  await claude.write("plan.md", "# The plan\n\n- one\n")
  await claude.write("plan.md", "# Another plan\n\n- two\n")
  await openFile(page)
  await expect(file(page)).toContainText("Another plan")
  await file(page).getByRole("button", { name: "Previous version" }).click()
  await expect(file(page)).toContainText("Version 1 of 2")
  await expect(
    file(page).getByRole("heading", { name: "The plan" })
  ).toBeVisible()
  await expect(file(page).getByRole("listitem")).toHaveText(["one"])
  await expect(file(page).locator("[data-new]")).toHaveCount(0)
})
