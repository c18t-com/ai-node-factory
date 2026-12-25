# Design

## Context

See `proposal.md` for the motivation and `PRODUCT.md` for the stack. `prototype/` holds the validated screens, with Claude simulated inside the page's store. A throwaway trial with two real sessions established that:

- a plugin can bundle the skill, a stdio MCP server and hooks, and the server can also serve HTTP;
- a write outside the step is refused by a `PreToolUse` hook, and Claude goes back to the path;
- a tool call that waits longer than 2 minutes moves to the background, and its answer wakes Claude within a second;
- a call without any sign of life is cut (30 minutes by default) and its answer is lost;
- a `Stop` hook is overridden after 8 blocks in a row.

## Goals / Non-Goals

**Goals:**

- One process per session holds the truth about its run; the page and Claude only talk to it.
- Every scenario can be tested without a real Claude.

**Non-Goals:**

- Publishing the package: its name, licence and release process are decided separately.
- Proving that a real Claude always obeys. The system refuses what is off the path, and a trial with a real Claude is run before each release.

## Decisions

### One npm project: `web`, `server`, `shared`, `plugin`

`shared` holds the zod schemas and the pure functions on workflows and runs. `server` holds the MCP tools, the HTTP routes, the storage and the engine. `web` comes from `prototype/`. `plugin` holds the manifest, the skill and the hooks. Vite builds both the page and the server, with dependencies bundled, so that installing the plugin needs no `npm install`. A monorepo was left out: nothing is published separately.

### The MCP server is the server

Claude Code starts one stdio server per session, which gives the session link for free and stops with it. The HTTP side listens only once the skill calls the server, on `127.0.0.1` and a free port. A daemon shared by every session was rejected: it would need its own start, stop and upgrade.

### Claude pulls, and a mailbox keeps what it has not received

Claude calls `listen` when idle and `finish_step`, `choose_path`, `ask` during a run. A call that waits sends a progress notification every 20 seconds, so it is never idle. What must reach Claude is written to a mailbox on disk and removed only when a later call proves that it was received: a cut link delivers it again, and an identifier makes a second delivery harmless. Channels would let the page push, but they are a research preview.

### The engine is a pure function

`(run, event) → run` in `shared`, taken from `prototype/src/lib/run.ts`, with the clock passed in. The server applies it and saves the result. Tests replay events without waiting.

### Hooks go through a small script that knows whether a run is in progress

`PreToolUse` on every tool, `PostToolUse`, `UserPromptSubmit`, `Interrupt` and `Stop` run one script. Without a marker file for the session, it answers at once and nothing is refused. With one, it asks the server, and a failure blocks the action. An `mcp_tool` hook with `onFailure: "block"` was rejected: it would also block ordinary sessions when the server is down.

- Tools that only read are allowed. File tools are checked against the files of the step. Any other tool that acts, including those of other MCP servers, is treated as a command.
- An allowed action is answered with `allow`, so that the terminal does not ask again. The rules of Claude Code that forbid still win.
- `AskUserQuestion` is refused with the advice to use `ask`, so that questions reach the page.
- `agent_id` in the hook input tells which run a separate agent belongs to.

### Separate agents for another model, effort or memory

The settings of the session cannot be changed by a plugin during a run. The step is given to a subagent with these settings, which finishes it with the same tools.

### Files on disk, with a version number

Under `~/.ai-node-factory/`: `workflows/<id>.json`, `runs/<id>/` (state, copies of the files to read) and `settings.json`. Each write goes to a temporary file, then a rename. A workflow carries a number raised at each save; a save based on an older number is refused, which is how two sessions never overwrite each other. The server watches the folder to tell its page about changes. The plugin data folder was rejected because uninstalling deletes it.

### The page receives numbered events

One stream of server-sent events, each with a number. After a cut, the page asks for what follows the last number it has. All data live in zustand; actions are plain POST requests.

### Closed to anything but the page

The server checks the `Host` and `Origin` of each request and a secret given in the address opened by the skill, then kept in a strict same-site cookie. HTML files are shown in a sandboxed frame without scripts access to the app, under a policy that forbids the network.

### Each scenario is a test

A test is titled `<capability>: <scenario>`. `mise run scenarios` compares titles with the specs: a test that names an unknown scenario fails, and so does a scenario without a test once the task that covers it is ticked. Rules are tested on the engine, exchanges with a fake Claude (an MCP client that also runs the real hook script), screens with Playwright on the built server. Speed is measured on one reference machine, with a wider limit in CI.

### New development dependencies

`@modelcontextprotocol/client` for the fake Claude and `@axe-core/playwright` for accessibility, besides `@playwright/test`.

## Risks / Trade-offs

- [An accepted command can write any file] → Commands of a step with limited files are always put to the developer, except those they listed.
- [Claude Code changes its hooks or its limits] → The trial with a real Claude runs before each release, and the oldest supported version of Claude Code is stated.
- [A hook script at each tool call slows Claude] → It reads one file when no run is in progress. Its time is measured in task 1.5.
- [Points not proven yet: resuming a run in a new session, a cut link, a separate agent held to its step, a command that tries to go around the step] → Tried with a real Claude in task 1.5, before the rest is built. A failure there sends the spec back to the developer.
- [One run at a time per session, while the prototype shows several] → Another session runs in parallel.

## Migration Plan

`prototype/` stays in place and usable until every screen is moved, then is deleted by the last task. There is no user data to migrate: the prototype keeps its data in the browser.
