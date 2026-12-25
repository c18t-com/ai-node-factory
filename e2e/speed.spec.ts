import type { Page } from "@playwright/test"
import { expect, large, sidebar, test, type Claude } from "./claude.ts"

test.describe.configure({ mode: "serial" })

// The limits are those of the reference machine. The machines of the CI are about four times slower.
const slower = process.env.CI ? 4 : 1
const CLICK = 100 * slower
const FRAME = 16 * slower

test("navigation: Large workflow opened", async ({ page, claude, add }) => {
  expect(claude).toBeDefined()
  const id = await add(large)
  await page.getByRole("button", { name: "Workflows" }).click()
  const entry = sidebar(page).locator(`a[href="/workflows/${id}"]`)
  await expect(entry).toBeVisible()
  const took = await entry.evaluate(
    (link: HTMLElement) =>
      new Promise<number>((done) => {
        const clicked = performance.now()
        link.click()
        const look = () =>
          requestAnimationFrame(() => {
            if (link.getAttribute("aria-current") !== "page") return look()
            // Once that frame is drawn.
            setTimeout(() => done(performance.now() - clicked))
          })
        look()
      })
  )
  expect(took).toBeLessThan(CLICK)
  await expect(page.getByLabel("Steps of the workflow")).toBeVisible()
})

/** Gives the work of each frame, in milliseconds, while the map is moved or the page left alone. */
const measure = (page: Page, change: "move" | "wait") =>
  page.evaluate(
    (change) =>
      new Promise<number[]>((done) => {
        const map = document.querySelector(".react-flow__pane")!
        const box = map.getBoundingClientRect()
        const { port1, port2 } = new MessageChannel()
        const frames: number[] = []
        let began = 0
        const frame = () => {
          began = performance.now()
          if (change === "move")
            map.dispatchEvent(
              new WheelEvent("wheel", {
                deltaY: frames.length < 30 ? 60 : -60,
                clientX: box.x + 300,
                clientY: box.y + 300,
                bubbles: true,
                cancelable: true,
              })
            )
          // Comes once the frame is drawn.
          port2.postMessage(0)
        }
        port1.onmessage = () => {
          frames.push(performance.now() - began)
          if (frames.length === 60) done(frames)
          else requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      }),
    change
  )

/** 500 actions in the first step of the workflow of 105 steps. */
async function longRun(
  claude: Claude,
  run: (w: Record<string, unknown>) => Promise<string>
) {
  await run(large)
  for (let i = 0; i < 25; i++)
    await Promise.all(
      Array.from({ length: 20 }, (_, j) => claude.read(`src/${i}/${j}.ts`))
    )
}

test("run-view: New action on a long run", async ({ page, claude, run }) => {
  test.setTimeout(60_000)
  await longRun(claude, run)
  const doing = page.getByRole("group", { name: "What Claude is doing" })
  await expect(doing).toContainText("Thinking")
  await expect(page.getByRole("log")).toContainText("500")
  const measured = measure(page, "wait")
  await claude.edit("src/cart.ts")
  const frames = await measured
  await expect(doing).toContainText("Editing src/cart.ts")
  console.log(`New action: ${Math.max(...frames).toFixed(1)} ms at most`)
  expect(Math.max(...frames)).toBeLessThan(CLICK)
})

test("run-view: Map moved on a long run", async ({ page, claude, run }) => {
  test.setTimeout(60_000)
  await longRun(claude, run)
  await expect(page.getByRole("log")).toContainText("500")
  const frames = (await measure(page, "move")).toSorted((a, b) => a - b)
  console.log(
    `Map moved: ${frames[30].toFixed(1)} ms per frame, ${frames[59].toFixed(1)} at most`
  )
  expect(frames[30]).toBeLessThan(FRAME)
  // The map did move.
  await expect(
    page.getByRole("button", { name: "Follow Claude" })
  ).toBeVisible()
})
