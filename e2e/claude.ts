import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { createInterface } from "node:readline"
import { test as base } from "@playwright/test"

type Answer = { id?: number; result: { content: { text: string }[] } }

/** A session with the server of the plugin: `call` uses one of its tools, `address` is its page. */
export type Claude = {
  address: string
  call: (tool: string, input?: object) => Promise<string>
}

export const test = base.extend<{ claude: Claude }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright reads the pattern
  claude: async ({}, run) => {
    const home = mkdtempSync(join(tmpdir(), "factory-"))
    const server = spawn(
      resolve(import.meta.dirname, "../plugin/server/factory"),
      { env: { ...process.env, AI_NODE_FACTORY_HOME: home } }
    )
    const waiting = new Map<number, (a: Answer) => void>()
    createInterface(server.stdout).on("line", (line) => {
      const answer = JSON.parse(line) as Answer
      waiting.get(answer.id!)?.(answer)
    })
    let id = 0
    const send = (method: string, params: object) =>
      new Promise<Answer>((done) => {
        waiting.set(++id, done)
        const message = { jsonrpc: "2.0", id, method, params }
        server.stdin.write(`${JSON.stringify(message)}\n`)
      })
    await send("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "fake-claude", version: "0.0.0" },
    })
    server.stdin.write(
      `{"jsonrpc":"2.0","method":"notifications/initialized"}\n`
    )
    await run({
      address: `http://${readFileSync(join(home, "address"), "utf8")}`,
      call: async (name, input = {}) => {
        const session = { session: "browser-test" }
        const { result } = await send("tools/call", {
          name,
          arguments: { ...input, ...session },
        })
        return result.content[0].text
      },
    })
    server.stdin.end()
    await once(server, "exit")
  },
})
