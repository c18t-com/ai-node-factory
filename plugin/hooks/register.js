// Declares the tools of the plugin to Claude Code, and starts the server, which answers them, with the skill.
// It only carries messages: every rule is in the server.
import tools from "./tools.js"

const STOPPED =
  "AI Node Factory is not running. Do nothing more for it and end your turn: the developer starts it with /ai-node-factory:start."
const LATER =
  "Nothing yet. End your turn now, with a few words to say that you wait for the page: the answer will come as a message that wakes you up. Then do exactly what it says."
/** Things have moved since the answer was given: the server gives again what was not received. */
const AGAIN = "The page has something for you. Call listen now."
/** What the hooks of the server know a wake-up by. */
const WAKE = "(From AI Node Factory)"

/** The tools that never wait for the developer. */
const atOnce = ["open_page", "say", "show_file"]
/** How long the turn is held, in milliseconds. During a run, what follows often comes soon. */
const patience = (tool) => (tool === "listen" ? 1500 : 10_000)

/** The server, once the skill is started. */
let running
/** Whether Claude has a prompt, where it can be woken up. */
let interactive = false
let last = 0
/** The call that will wake Claude up. */
let asleep
/** Whether Claude Code refused a wake-up, until the developer is back. */
let held = false

const tell = ($, server, message) =>
  $.process.send({
    token: server.token,
    text: JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n",
  })

function hear(server, piece) {
  if (piece.exit) {
    server.gone = true
    for (const answer of server.waiting.values()) answer({ gone: true })
    return
  }
  if (piece.stream !== "stdout") return
  const lines = (server.rest + piece.text).split("\n")
  server.rest = lines.pop()
  for (const line of lines.filter(Boolean)) {
    const message = JSON.parse(line)
    server.waiting.get(message.id)?.(message)
  }
}

/** Sends a request and gives its answer, however long it takes. */
async function ask($, server, id, method, params) {
  let answer
  const answered = new Promise((done) =>
    server.waiting.set(id, (message) => done((answer = message)))
  )
  try {
    await tell($, server, { id, method, params })
    // Each request reads for all of them: whoever reads an answer gives it to the one that waits for it.
    while (!answer)
      await Promise.race([
        answered,
        $.process
          .read({ token: server.token })
          .then((piece) => hear(server, piece)),
      ])
  } catch {
    // Its pipes are closed, or the turn was interrupted.
    answer ??= { gone: true }
  }
  server.waiting.delete(id)
  return answer
}

async function cancel($, server, id) {
  server.waiting.get(id)?.({ gone: true })
  await tell($, server, {
    method: "notifications/cancelled",
    params: { requestId: id },
  }).catch(() => {})
}

async function start($) {
  const env = await $.process.hookEnv()
  const { token } = await $.process.open({
    argv: [`${env.CLAUDE_PLUGIN_ROOT}/server/factory`],
    env,
  })
  const server = { token, waiting: new Map(), rest: "" }
  const hello = await ask($, server, ++last, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "claude-code", version: "0.0.0" },
  })
  if (!hello.result) throw new Error("its program ended at once")
  await tell($, server, { method: "notifications/initialized" })
  return server
}

/** Gives the server of the session, started if it is not there or no longer. */
async function started($, before) {
  const server = await before?.catch(() => undefined)
  return server && !server.gone && (await ask($, server, ++last, "ping")).result
    ? server
    : start($)
}

function said({ result, error, gone }) {
  if (gone) return { result: STOPPED }
  if (error) return { deny: error.message }
  const text = result.content.map((c) => c.text).join("\n")
  return result.isError ? { deny: text } : { result: text }
}

async function submit($, text) {
  // Refused or dropped once the developer has pressed Escape, until they write again.
  const sent = await $.prompt
    .submit({ text: `${WAKE}\n\n${text}` })
    .catch(() => ({ drop: true }))
  held = Boolean(sent?.drop)
}

async function wake($, call, sent) {
  const answer = await sent
  if (asleep !== call) return
  asleep = undefined
  if (answer.gone) return
  // After /clear, the server has to learn which session it follows before anything is done there.
  if ((await $.session.id()) !== call.session) return submit($, AGAIN)
  const { result, deny } = said(answer)
  await submit($, result ?? deny)
}

async function use($, e, next, tool) {
  if (tool.name === "open_page") running = started($, running)
  let server
  try {
    server = await running
  } catch (why) {
    return { deny: `AI Node Factory could not start: ${why.message}` }
  }
  if (!server || server.gone) return { result: STOPPED }

  const known = Object.keys(tool.inputSchema.properties ?? {})
  const given = Object.entries(e).filter(([name]) => known.includes(name))
  const env = await $.process.hookEnv()
  const waits = !atOnce.includes(tool.name)
  const sleeps = waits && interactive && !e.agentId
  if (sleeps && asleep) {
    // One wait is enough: this one replaces it.
    const { server, id } = asleep
    asleep = undefined
    await cancel($, server, id)
  }
  const id = ++last
  const session = await $.session.id()
  const call = { server, id, session }
  const sent = ask($, server, id, "tools/call", {
    name: tool.name,
    arguments: {
      ...Object.fromEntries(given),
      session,
      agent: e.agentId ?? "",
      folder: env.CLAUDE_PROJECT_DIR,
    },
  })
  next.signal.addEventListener("abort", () => {
    if (asleep !== call) void cancel($, server, id)
  })
  if (!sleeps) return said(await sent)
  const soon = await Promise.race([sent, $.clock.sleep(patience(tool.name))])
  if (soon) return said(soon)
  asleep = call
  void wake($, call, sent)
  return { result: LATER }
}

export function register(on) {
  on("session.start", async ($, e, next) => {
    interactive = e.isInteractive
    for (const tool of tools)
      await $.tool.register({ ...tool, isConcurrencySafe: true })
    return next(e)
  })
  for (const tool of tools)
    on(
      "tool.call",
      { tool: `mcp__ai-node-factory__${tool.name}` },
      ($, e, next) => use($, e, next, tool)
    )
  on("turn.complete", async ($, e, next) => {
    if (held && !e.agentId && !e.isAborted) {
      held = false
      void submit($, AGAIN)
    }
    return next(e)
  })
}
