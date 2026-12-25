import { spawn, type ChildProcess } from "node:child_process"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { createInterface } from "node:readline"
import { text } from "node:stream/consumers"
import { expect, test as base, type Locator, type Page } from "@playwright/test"

const program = resolve(import.meta.dirname, "../plugin/server/factory")
const ourTools = "mcp__plugin_ai-node-factory_factory__"

type Json = Record<string, unknown>
type Answer = { id: number; result: { content: { text: string }[] } }

/** A session that does what the developer asks, with the real server and the real hooks of the plugin. */
export class Claude {
  readonly session = randomUUID()
  readonly folder: string
  private readonly env: NodeJS.ProcessEnv
  private readonly opened: string
  private readonly server: ChildProcess
  private readonly waiting = new Map<number, (a: Answer) => void>()
  private received: string[] = []
  private last = 0

  constructor(home: string, folder: string) {
    this.folder = folder
    const browser = join(mkdtempSync(join(tmpdir(), "browser-")), "browser")
    this.opened = `${browser}.opened`
    writeFileSync(browser, `#!/bin/sh\necho "$1" >> '${this.opened}'\n`)
    chmodSync(browser, 0o700)
    this.env = {
      ...process.env,
      AI_NODE_FACTORY_HOME: home,
      BROWSER: browser,
      CLAUDE_PROJECT_DIR: folder,
    }
    this.server = spawn(program, { env: this.env, cwd: folder })
    createInterface(this.server.stdout!).on("line", (line) => {
      const answer = JSON.parse(line) as Answer
      this.waiting.get(answer.id)?.(answer)
    })
  }

  private send(method: string, params: object) {
    return new Promise<Answer>((done) => {
      const id = ++this.last
      this.waiting.set(id, done)
      this.tell({ id, method, params })
    })
  }
  private tell(message: object) {
    this.server.stdin!.write(
      `${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`
    )
  }

  /** Runs the hook, and gives what it answers. */
  async hook(event: string, more: Json = {}) {
    const hook = spawn(program, ["hook"], { env: this.env })
    hook.stdin.end(
      JSON.stringify({
        hook_event_name: event,
        session_id: this.session,
        cwd: this.folder,
        ...more,
      })
    )
    const said = await text(hook.stdout)
    return (said ? JSON.parse(said) : {}) as {
      decision?: string
      reason?: string
      hookSpecificOutput?: {
        permissionDecision?: string
        permissionDecisionReason?: string
        updatedInput?: Json
      }
    }
  }

  /** Uses a tool of the plugin. Some of them answer only once the developer has acted. */
  async call(tool: string, input: Json = {}, agent?: string) {
    return (await this.begins(tool, input, agent)).answer
  }

  /** Is `call`, but goes on once the tool is waiting. */
  async begins(tool: string, input: Json = {}, agent?: string) {
    const received = this.received
    this.received = []
    const said = await this.hook("PreToolUse", {
      tool_name: ourTools + tool,
      tool_input: received.length ? { ...input, received } : input,
      agent_id: agent,
    })
    const sent = this.send("tools/call", {
      name: tool,
      arguments: said.hookSpecificOutput?.updatedInput,
    })
    return { answer: sent.then(({ result }) => this.note(result)) }
  }

  private note(result: Answer["result"]) {
    const answer = result.content[0].text
    const ids = /give received: (\[.*\])\.\)/.exec(answer)?.[1]
    if (ids) this.received = JSON.parse(ids) as string[]
    return answer
  }

  /** Starts an action, as far as the hooks let it. `end` says how it went. */
  async start(tool: string, input: Json) {
    const event = {
      tool_name: tool,
      tool_input: input,
      tool_use_id: randomUUID(),
    }
    const said = await this.hook("PreToolUse", event)
    return {
      refused:
        said.hookSpecificOutput?.permissionDecision === "deny"
          ? said.hookSpecificOutput.permissionDecisionReason
          : undefined,
      end: (failed = false, patch: string[] = []) =>
        this.hook(failed ? "PostToolUseFailure" : "PostToolUse", {
          ...event,
          tool_response: { structuredPatch: [{ lines: patch }] },
        }),
    }
  }

  async read(path: string) {
    const action = await this.start("Read", { file_path: this.path(path) })
    await action.end()
  }

  async write(path: string, content: string) {
    const input = { file_path: this.path(path), content }
    const action = await this.start("Write", input)
    if (action.refused) return action.refused
    mkdirSync(dirname(input.file_path), { recursive: true })
    writeFileSync(input.file_path, content)
    await action.end()
  }

  edit = (path: string) =>
    this.start("Edit", {
      file_path: this.path(path),
      old_string: "a",
      new_string: "b",
    })

  /** Ends steps one after the other, and gives what comes next. */
  async finish(...steps: string[]) {
    let next = ""
    for (const step of steps)
      next = await this.call("finish_step", { step, result: `${step} done` })
    return next
  }

  path = (path: string) => join(this.folder, path)

  /** Starts the skill, and gives the address that the browser opened. */
  async begin() {
    if (this.last === 0) {
      await this.send("initialize", {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "fake-claude", version: "0.0.0" },
      })
      this.tell({ method: "notifications/initialized" })
    }
    await this.call("open_page")
    return existsSync(this.opened)
      ? readFileSync(this.opened, "utf8").trim().split("\n").at(-1)!
      : ""
  }

  /** The developer presses Escape while a tool waits. */
  async interrupt() {
    // Nobody does it before the server has heard the call.
    await new Promise((done) => setTimeout(done, 200))
    // Whatever the server still says about it is ignored, as Claude Code does.
    this.waiting.delete(this.last)
    this.tell({
      method: "notifications/cancelled",
      params: { requestId: this.last },
    })
    await this.hook("Interrupt")
  }

  async close() {
    if (this.server.exitCode !== null) return
    this.server.stdin!.end()
    await once(this.server, "exit")
  }
}

type Fixtures = {
  /** Where the plugin keeps its files. */
  home: string
  folder: string
  /** Starts another session. */
  open: (folder?: string) => Promise<{ claude: Claude; address: string }>
  /** A session whose page is open. */
  claude: Claude
  /** Adds a workflow, and gives its identifier. */
  add: (workflow: Json) => Promise<string>
  /** Starts a run of a workflow, gives its first step to Claude and opens it. */
  run: (workflow: Json, request?: string) => Promise<string>
  /** Calls the server as the page does. */
  api: (method: string, data?: Json) => Promise<Json>
}

export const newFolder = (name: string) => {
  const folder = join(
    realpathSync(mkdtempSync(join(tmpdir(), "factory-"))),
    name
  )
  mkdirSync(folder)
  return folder
}

export const test = base.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern -- Playwright reads the pattern
  home: async ({}, run) => run(newFolder("home")),
  // eslint-disable-next-line no-empty-pattern -- Playwright reads the pattern
  folder: async ({}, run) => run(newFolder("storefront")),
  open: async ({ home, folder }, run) => {
    const all: Claude[] = []
    await run(async (where = folder) => {
      const claude = new Claude(home, where)
      all.push(claude)
      return { claude, address: await claude.begin() }
    })
    await Promise.all(all.map((c) => c.close()))
  },
  claude: async ({ open, page }, run) => {
    const { claude, address } = await open()
    await page.goto(address)
    await expect(sidebar(page)).toContainText("storefront")
    await run(claude)
  },
  add: async ({ api }, run) => {
    await run(async (workflow) => {
      const file = Buffer.from(JSON.stringify(workflow)).toString("base64")
      const { id } = await api("WorkflowService/ImportWorkflow", { file })
      return id as string
    })
  },
  run: async ({ page, claude, add, api }, run) => {
    await run(async (workflow, request) => {
      const id = await start(api, await add(workflow), request)
      await claude.call("listen")
      await page.goto(new URL(`/runs/${id}`, page.url()).href)
      await expect(page.getByRole("log")).toBeVisible()
      return id
    })
  },
  api: async ({ page }, run) => {
    await run(async (method, data = {}) => {
      const answer = await page.request.post(
        new URL(`/factory.v1.${method}`, page.url()).href,
        { data }
      )
      expect(answer.ok(), await answer.text()).toBe(true)
      return (await answer.json()) as Json
    })
  },
})
export { expect }

export const sidebar = (page: Page) =>
  page.getByRole("navigation", { name: "Runs and workflows" })

/** Makes a workflow of steps that follow each other, from what each does. */
export function line(name: string, ...steps: Json[]) {
  const all: Json[] = [
    { name: "Request", start: {} },
    ...steps,
    { name: "Finished", end: {} },
  ].map((s, i) => ({
    id: `s${i}`,
    position: { x: 0, y: i * 220 },
    ...s,
    ...(s.claude ? { claude: { instructions: `Do it.`, ...s.claude } } : {}),
  }))
  return {
    name,
    steps: all,
    links: all.slice(1).map((s, i) => ({
      from: all[i].id,
      output: outputOf(all[i]),
      to: s.id,
    })),
  }
}

function outputOf(step: Json) {
  if (step.check) return "pass"
  if (step.approval) return "approved"
  return "out"
}

/** The workflow of 105 steps that everything must stay fast with. The workflows it runs are not on this machine. */
export const large = JSON.parse(
  readFileSync(
    resolve(import.meta.dirname, "../server/testdata/large.json"),
    "utf8"
  ).replaceAll(
    /"runWorkflow": {[^}]*}/g,
    `"claude": {"instructions": "Do it."}`
  )
) as Json

export const card = (page: Page, name: string) =>
  canvas(page).getByRole("group", { name, exact: true })

type Api = Fixtures["api"]

/** Starts a run, its commands accepted, and gives its identifier. */
export async function start(api: Api, workflow: string, request = "Go") {
  const asked = await api("RunService/StartRun", { workflow, request })
  if (asked.id) return asked.id as string
  const { id } = await api("RunService/StartRun", {
    workflow,
    request,
    accepted: asked.toAccept,
  })
  return id as string
}

/** A workflow from its links, written "from.output > to". Steps not described are Claude steps. */
export function flow(name: string, links: string, steps: Record<string, Json>) {
  const all = links.split(",").map((l) => {
    const [from, to] = l.split(">").map((s) => s.trim())
    const [step, output = "out"] = from.split(".")
    return { from: step, output, to }
  })
  const ids = [...new Set(all.flatMap((l) => [l.from, l.to]))]
  const kinds: Record<string, Json> = { start: { start: {} }, end: { end: {} } }
  return {
    name,
    steps: ids.map((id, i) => ({
      id,
      name: id[0].toUpperCase() + id.slice(1),
      position: { x: 0, y: i * 220 },
      ...(steps[id] ?? kinds[id] ?? { claude: { instructions: `Do ${id}.` } }),
    })),
    links: all,
  }
}

export const paths = (...ids: string[]) => ({
  intersection: {
    paths: ids.map((id) => ({ id, name: id, condition: `it is ${id}` })),
  },
})
export const check = (...commands: string[]) => ({
  check: {
    commands: commands.map((run, i) => ({ id: `c${i}`, name: "", run })),
  },
})

/** The canvas of a run or of the editor. */
export const canvas = (page: Page) =>
  page.getByLabel(/^(Map of the run|Steps of the workflow)$/)

/** Whether the whole of a card is in the map. */
export async function inView(page: Page, name: string) {
  const map = await canvas(page).boundingBox()
  const box = await card(page, name)
    .boundingBox({ timeout: 100 })
    .catch(() => null)
  return (
    map !== null &&
    box !== null &&
    box.x >= map.x &&
    box.y >= map.y &&
    box.x + box.width <= map.x + map.width &&
    box.y + box.height <= map.y + map.height
  )
}

/** How the map is moved and zoomed. */
export const place = (page: Page) =>
  page.locator(".react-flow__viewport").getAttribute("style")

export async function moveMap(page: Page, by = 2000) {
  const map = (await page.getByLabel("Map of the run").boundingBox())!
  await page.mouse.move(map.x + map.width - 40, map.y + map.height / 2)
  await page.mouse.wheel(0, by)
  await expect(
    page.getByRole("button", { name: "Follow Claude" })
  ).toBeVisible()
}

type Saved = {
  name: string
  steps: (Json & {
    id: string
    name: string
    position: { x: number; y: number }
  })[]
  links: { from: string; output: string; to: string }[]
  groups: (Json & {
    id: string
    name?: string
    folded?: boolean
    steps?: string[]
    box: { x: number; y: number; width: number; height: number }
  })[]
}
type Edited = {
  id: string
  /** The workflow as it is saved. */
  now: () => Promise<Saved>
  /** Its links, written as `flow` reads them, with the names of the steps. */
  links: () => Promise<string[]>
}

/** Opens a workflow in the editor. */
export async function edit(
  page: Page,
  { add, api }: Pick<Fixtures, "add" | "api">,
  workflow: Json
): Promise<Edited> {
  const id = await add(workflow)
  await page.goto(new URL(`/workflows/${id}`, page.url()).href)
  await expect(card(page, "Start")).toBeVisible()
  await still(page)
  const now = async () => {
    const { file } = await api("WorkflowService/ExportWorkflow", { id })
    const saved = JSON.parse(
      Buffer.from(file as string, "base64").toString()
    ) as Saved
    for (const s of saved.steps)
      s.position = { x: 0, y: 0, ...(s.position as object) }
    return saved
  }
  return {
    id,
    now,
    async links() {
      const { steps, links } = await now()
      const name = (id: string) => steps.find((s) => s.id === id)?.name
      return links
        .map((l) =>
          l.output === "out"
            ? `${name(l.from)} > ${name(l.to)}`
            : `${name(l.from)}.${l.output} > ${name(l.to)}`
        )
        .toSorted()
    },
  }
}

type At = { x: number; y: number }

export async function middle(of: Locator): Promise<At> {
  const box = (await of.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** Presses the mouse at a place, and moves it to another one. */
export async function hold(page: Page, from: At, to: At) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  // The first moves only tell a drag from a click.
  await page.mouse.move(from.x + 4, from.y + 4)
  await page.mouse.move(to.x, to.y, { steps: 5 })
}
export async function drag(page: Page, from: At, to: At) {
  await hold(page, from, to)
  await page.mouse.up()
}

/** Where a card is held, away from its links. */
export async function grip(page: Page, name: string): Promise<At> {
  const box = (await card(page, name).boundingBox())!
  return { x: box.x + 60, y: box.y + 16 }
}
export async function dragCard(page: Page, name: string, x: number, y: number) {
  const from = await grip(page, name)
  await drag(page, from, { x: from.x + x, y: from.y + y })
}

/** Selects several steps, the last one included. */
export async function select(page: Page, ...names: string[]) {
  for (const [i, name] of names.entries())
    await card(page, name).click({
      position: { x: 60, y: 16 },
      modifiers: i > 0 ? ["ControlOrMeta"] : [],
    })
}

/** Waits until the page has arrived: React hears nothing while it prepares a transition. */
export const arrived = (page: Page) =>
  expect
    .poll(() => page.evaluate(() => document.activeViewTransition === null))
    .toBe(true)

/** Waits until nothing moves on the canvas any more. */
export async function still(page: Page) {
  const places = () =>
    canvas(page)
      .locator(".react-flow__viewport, .react-flow__node")
      .evaluateAll((all) => all.map((n) => n.getAttribute("style")).join())
  let before = ""
  await expect
    .poll(
      async () => {
        const now = await places()
        const isStill = now === before
        before = now
        return isStill
      },
      // The default waits longer and longer, up to a second for nothing.
      { intervals: [100] }
    )
    .toBe(true)
}

export const settings = (page: Page) =>
  page.getByRole("complementary", { name: /^Settings of/ })
export const tile = (page: Page, name: string) =>
  page
    .getByRole("toolbar", { name: "Steps to add" })
    .getByRole("button", { name, exact: true })
