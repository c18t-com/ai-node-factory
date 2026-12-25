import { AxeBuilder } from "@axe-core/playwright"
import type { Page } from "@playwright/test"
import {
  arrived,
  card,
  expect,
  flow,
  paths,
  sidebar,
  start,
  still,
  test as base,
} from "./claude.ts"

const path = flow(
  "Everything",
  "start > plan, plan > size, size.small > tests, size.large > plan, tests.pass > ok, tests.fail > plan, ok.approved > end, ok.changes > plan",
  {
    plan: {
      name: "Plan",
      claude: { instructions: "Write it.", document: "docs/plan.md" },
    },
    size: { name: "How large?", ...paths("small", "large") },
    tests: {
      name: "Tests",
      check: { commands: [{ id: "t", name: "Tests", run: "true" }] },
    },
    ok: { name: "Your approval", approval: { shows: ["SHOWN_FILES"] } },
  }
)

type Fixtures = {
  /** Opens a screen by its name. */
  show: (screen: Screen) => Promise<void>
}
const screens = [
  "home",
  "workflows",
  "editor",
  "settings",
  "run",
  "file",
  "missing",
] as const
type Screen = (typeof screens)[number]

const test = base.extend<Fixtures>({
  show: async ({ page, claude, add, api }, run) => {
    const id = await add(path)
    await claude.begins("listen")
    const running = await start(api, id, "Export the invoices")
    await expect(sidebar(page)).toContainText("Export the invoices")
    await claude.call("listen")
    await claude.write("docs/plan.md", "# Plan\n\n- One\n- `two`\n")
    await claude.finish("plan")
    const question = claude.call("ask", {
      question: "Which format?",
      answers: ["CSV", "PDF"],
    })
    void question
    const address: Record<Screen, string> = {
      home: "/",
      workflows: "/workflows",
      editor: `/workflows/${id}`,
      settings: `/workflows/${id}`,
      run: `/runs/${running}`,
      file: `/runs/${running}`,
      missing: "/runs/none",
    }
    await run(async (screen) => {
      await page.goto(new URL(address[screen], page.url()).href)
      await expect(page.getByRole("heading", { level: 1 })).toBeAttached()
      if (screen === "editor" || screen === "settings") await still(page)
      if (screen === "settings") {
        await closeConversation(page)
        await card(page, "Plan").click({ position: { x: 60, y: 16 } })
        await expect(
          page.getByRole("complementary", { name: "Settings of Plan" })
        ).toBeVisible()
      }
      if (screen === "file")
        await page
          .getByRole("link", { name: /plan\.md/ })
          .first()
          .click()
      await arrived(page)
    })
  },
})

/** The conversation starts closed on a narrow screen. */
async function closeConversation(page: Page) {
  if (page.viewportSize()!.width >= 1024)
    await page.getByRole("button", { name: "Close the conversation" }).click()
}

for (const colorScheme of ["light", "dark"] as const)
  for (const width of [1440, 720])
    test.describe(`${colorScheme}, ${width} pixels wide`, () => {
      test("navigation: Automatic check of every screen", async ({
        page,
        show,
      }) => {
        test.setTimeout(60_000)
        await page.emulateMedia({ colorScheme, reducedMotion: "reduce" })
        await page.setViewportSize({ width, height: 900 })
        for (const screen of screens) {
          await show(screen)
          const { violations } = await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
            .analyze()
          expect
            .soft(
              violations.flatMap((v) =>
                v.nodes.map((n) => `${v.id}: ${n.html.slice(0, 200)}`)
              ),
              screen
            )
            .toEqual([])
          expect
            .soft(
              await page.evaluate(() => document.documentElement.scrollWidth),
              screen
            )
            .toBeLessThanOrEqual(width)
        }
      })
    })

/** Goes through a screen with Tab, and gives what has the focus without showing it. */
async function lostFocus(page: Page) {
  await page.addStyleTag({ content: "* { transition: none !important }" })
  const lost: string[] = []
  const seen = new Set<string>()
  for (let i = 0; i < 120; i++) {
    await page.keyboard.press("Tab")
    const at = await page.evaluate(async () => {
      const el = document.activeElement as HTMLElement | null
      if (!el || el === document.body) return
      await new Promise(requestAnimationFrame)
      const around = [el, el.parentElement!, el.closest("form") ?? el]
      const look = () =>
        around
          .flatMap((x) =>
            [undefined, "::before", "::after"].map((p) =>
              getComputedStyle(x, p)
            )
          )
          .map((s) =>
            [
              s.outline,
              s.boxShadow,
              s.borderColor,
              s.backgroundColor,
              s.color,
              s.textDecorationLine,
            ].join()
          )
          .join()
      const { x, y, width, height } = el.getBoundingClientRect()
      const focused = look()
      el.blur()
      const isShown =
        focused !== look() &&
        width > 0 &&
        height > 0 &&
        x + width > 0 &&
        y + height > 0 &&
        x < innerWidth &&
        y < innerHeight
      const name =
        el.getAttribute("aria-label") ?? el.textContent?.slice(0, 40) ?? ""
      return {
        isShown,
        name: `${el.tagName} ${name} ${el.className}`,
        key: `${name}${x},${y}`,
      }
    })
    if (!at) continue
    if (seen.has(at.key)) break
    seen.add(at.key)
    if (!at.isShown) lost.push(at.name.slice(0, 160))
  }
  expect(seen.size).toBeGreaterThan(3)
  return lost
}

test("navigation: Focus always visible", async ({ page, show }) => {
  test.setTimeout(60_000)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1440, height: 900 })
  for (const screen of screens) {
    await show(screen)
    expect.soft(await lostFocus(page), screen).toEqual([])
  }
})
