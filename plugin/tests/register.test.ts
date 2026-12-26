import { expect, mock, test } from "claude-code/testing"

// Runs in Claude Code itself (`mise run test:plugin`), without a session, an account or a network.

type Message = { id?: number; method: string; params?: Json }
type Json = Record<string, unknown>
type Stub = ($: unknown, e: Json) => unknown
type Fire = (input: Json) => Promise<{ result?: string; deny?: string }>
type Engine = {
  tool: { call: Fire }
  session: { start: Fire }
  turn: { complete: Fire }
}

/** Stands for Claude Code and for the program of the server, whose answers the test gives. */
function around(on: (event: string, stub: Stub) => void) {
  const clock = mock.clock(on)
  const heard: Message[] = []
  const pieces: Json[] = []
  let readers: ((piece: Json) => void)[] = []
  let programs = 0
  let refuses = false
  let session = "session-1"
  const prompts: string[] = []
  const names: string[] = []
  const send = (piece: Json) => {
    const next = readers.shift()
    if (next) next(piece)
    else pieces.push(piece)
  }
  const write = (text: string) => send({ stream: "stdout", text })
  const answer = (id: number | undefined, result: Json) =>
    write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n")

  on("session.start", () => ({ cwd: "/work" }))
  on("turn.complete", () => ({ text: "" }))
  on("session.id", () => ({ value: session }))
  on("tool.register", (_, e) => {
    names.push(e.name as string)
    return { value: undefined }
  })
  on("process.hookEnv", () => ({
    value: { CLAUDE_PLUGIN_ROOT: "/plugin", CLAUDE_PROJECT_DIR: "/work" },
  }))
  on("process.open", () => {
    programs++
    return { value: { token: `child-${programs}` } }
  })
  on("process.send", (_, e) => {
    const message = JSON.parse(e.text as string) as Message
    heard.push(message)
    if (["initialize", "ping"].includes(message.method)) answer(message.id, {})
    if (message.params?.name === "open_page")
      answer(message.id, says("The page is open."))
    return { value: undefined }
  })
  on("process.read", async () => ({
    value:
      pieces.shift() ??
      (await new Promise<Json>((done) => {
        readers.push(done)
      })),
  }))
  on("prompt.submit", (_, e) => {
    if (refuses) return { drop: "the prompt was removed from the queue" }
    prompts.push(e.text as string)
    return { text: e.text }
  })
  return {
    clock,
    prompts,
    names,
    write,
    answer,
    programs: () => programs,
    clear: () => (session = "session-2"),
    refuse: (yes: boolean) => (refuses = yes),
    /** The program ends. */
    ends: () => {
      const all = readers
      readers = []
      const [first, ...others] = all
      first?.({ exit: { code: 0, signal: null } })
      for (const reader of others) reader({ exit: { code: 0, signal: null } })
    },
    calls: (name: string) => heard.filter((m) => m.params?.name === name),
    cancelled: () =>
      heard
        .filter((m) => m.method === "notifications/cancelled")
        .map((m) => m.params?.requestId),
  }
}

const says = (text: string) => ({ content: [{ type: "text", text }] })
const call = ($: Engine, name: string, more: Json = {}) =>
  $.tool.call({ tool: `mcp__ai-node-factory__${name}`, ...more })
const opens = ($: Engine, isInteractive = true) =>
  $.session.start({ surface: "terminal", isInteractive, cwd: "/work" })

/** Waits for something that the module does by itself. */
async function until(done: () => unknown) {
  for (let i = 0; i < 200 && !done(); i++)
    await new Promise((next) => setTimeout(next, 5))
  expect(Boolean(done())).toBe(true)
}

/** Starts the skill, then waits for the page until the turn is given back. */
async function waiting($: Engine, world: ReturnType<typeof around>) {
  await opens($)
  await call($, "open_page")
  return falls($, world, "listen", 1500)
}
async function falls(
  $: Engine,
  world: ReturnType<typeof around>,
  tool: string,
  after: number,
  more: Json = {}
) {
  const before = world.calls(tool).length
  const turn = call($, tool, more)
  await until(() => world.calls(tool).length > before)
  await new Promise((next) => setTimeout(next, 20))
  await world.clock.advance(after)
  return { turn: await turn, id: world.calls(tool).at(-1)?.id }
}

test("session: Session without the skill", async ($, on) => {
  const world = around(on)
  await opens($)
  expect(world.names.length).toBe(10)
  await $.turn.complete({
    turnId: "1",
    reason: "answer",
    answer: "Hello",
    durationMs: 0,
    isAborted: false,
  })
  expect(world.programs()).toBe(0)
})

test("session: Tool called without the skill", async ($, on) => {
  const world = around(on)
  await opens($)
  for (const name of ["listen", "current_step", "say"]) {
    const { result } = await call($, name, { text: "Hello" })
    expect(result).toContain("/ai-node-factory:start")
  }
  expect(world.programs()).toBe(0)
})

test("session: One server per session", async ($, on) => {
  const world = around(on)
  await opens($)
  expect((await call($, "open_page")).result).toBe("The page is open.")
  expect((await call($, "open_page")).result).toBe("The page is open.")
  expect(world.programs()).toBe(1)
  // The server is told who calls: Claude does not know it.
  expect(world.calls("open_page")[0].params?.arguments).toEqual({
    session: "session-1",
    agent: "",
    folder: "/work",
  })
})

test("session: Turn given back", async ($, on) => {
  const world = around(on)
  const { turn } = await waiting($, world)
  expect(turn.result).toContain("End your turn now")
  expect(world.prompts).toEqual([])
})

test("session: Woken up by the page", async ($, on) => {
  const world = around(on)
  const { id } = await waiting($, world)
  // An answer may come in several pieces.
  const text = JSON.stringify({ id, result: says("Do the plan.") }) + "\n"
  world.write(text.slice(0, 30))
  world.write(text.slice(30))
  await until(() => world.prompts.length)
  // `TestWokenUp` checks that these first words do not pause the run.
  expect(world.prompts).toEqual(["(From AI Node Factory)\n\nDo the plan."])
})

test("session: Waiting twice", async ($, on) => {
  const world = around(on)
  const first = await waiting($, world)
  const second = await falls($, world, "listen", 1500)
  expect(world.cancelled()).toEqual([first.id])
  world.answer(first.id, says("Do the plan."))
  world.answer(second.id, says("Do the plan."))
  await until(() => world.prompts.length)
  await new Promise((next) => setTimeout(next, 30))
  expect(world.prompts.length).toBe(1)
})

test("what comes at once is given in the same turn", async ($, on) => {
  const world = around(on)
  await opens($)
  await call($, "open_page")
  const turn = call($, "listen")
  await until(() => world.calls("listen").length)
  world.answer(world.calls("listen")[0].id, says("Do the plan."))
  expect((await turn).result).toBe("Do the plan.")
  expect(world.prompts).toEqual([])
})

test("saying something does not end the wait", async ($, on) => {
  const world = around(on)
  await waiting($, world)
  const said = call($, "say", { text: "Hello" })
  await until(() => world.calls("say").length)
  world.answer(world.calls("say")[0].id, says("Said."))
  expect((await said).result).toBe("Said.")
  expect(world.cancelled()).toEqual([])
})

test("a refused wake-up comes back once the developer has written", async ($, on) => {
  const world = around(on)
  const { id } = await waiting($, world)
  world.refuse(true)
  world.answer(id, says("Do the plan."))
  await new Promise((next) => setTimeout(next, 30))
  expect(world.prompts).toEqual([])
  world.refuse(false)
  const turn = { turnId: "2", reason: "answer", answer: "", durationMs: 0 }
  await $.turn.complete({ ...turn, isAborted: false })
  await until(() => world.prompts.length)
  expect(world.prompts).toEqual([
    "(From AI Node Factory)\n\nThe page has something for you. Call listen now.",
  ])
})

test("after /clear, Claude first tells the server which session it is", async ($, on) => {
  const world = around(on)
  const { id } = await waiting($, world)
  world.clear()
  world.answer(id, says("Do the plan."))
  await until(() => world.prompts.length)
  expect(world.prompts).toEqual([
    "(From AI Node Factory)\n\nThe page has something for you. Call listen now.",
  ])
})

test("without a prompt to come back to, the call waits", async ($, on) => {
  const world = around(on)
  await opens($, false)
  await call($, "open_page")
  const turn = call($, "listen")
  await until(() => world.calls("listen").length)
  await world.clock.advance(3_600_000)
  world.answer(world.calls("listen")[0].id, says("Do the plan."))
  expect((await turn).result).toBe("Do the plan.")
  expect(world.prompts).toEqual([])
})

test("a server that ends does not wake Claude up, and starts again with the skill", async ($, on) => {
  const world = around(on)
  await waiting($, world)
  world.ends()
  await new Promise((next) => setTimeout(next, 30))
  expect(world.prompts).toEqual([])
  expect((await call($, "listen")).result).toContain("/ai-node-factory:start")
  expect(world.programs()).toBe(1)
  expect((await call($, "open_page")).result).toBe("The page is open.")
  expect(world.programs()).toBe(2)
})
