# Design

## Context

See `proposal.md` for the motivation and `PRODUCT.md` for the stack. `prototype/` holds the validated screens, with Claude simulated inside the page's store. A throwaway trial with two real sessions established that:

- a plugin can bundle the skill, a stdio MCP server and hooks, and the server can also serve HTTP;
- a write outside the step is refused by a `PreToolUse` hook, and Claude goes back to the path;
- a tool call that waits longer than 2 minutes moves to the background, and its answer wakes Claude within a second;
- a call without any sign of life is cut (30 minutes by default) and its answer is lost;
- a `Stop` hook is overridden after 8 blocks in a row.

A second trial, on the Go program with Claude Code 2.1.358 and Sonnet, established that:

- a run goes on in a new session after the first one was killed while it waited for the developer;
- when a call is cut, Claude calls again by itself and gets the answer;
- a separate agent asked to write a second file is held to the file of its step;
- a file that the step does not allow is not created by a shell command or a Python one-liner either: both are refused, and Claude goes back to the step.

## Goals / Non-Goals

**Goals:**

- One process per session holds the truth about its run; the page and Claude only talk to it.
- Every scenario can be tested without a real Claude.

**Non-Goals:**

- Publishing the package: its name, licence and release process are decided separately.
- Proving that a real Claude always obeys. The system refuses what is off the path, and a trial with a real Claude is run before each release.

## Decisions

### One Go program, and a page that only reflects it

`server` is a Go program that is at once the MCP server, the web server and the hook of the plugin. It carries the built page, so there is one file to run and nothing to install beside it: Claude Code does not need Node, so the plugin must not either. `web` comes from `prototype/`. `plugin` holds the manifest, the skill, the hooks and the programs. Node was the first choice; a hook took 31 ms with it, against 13 ms with Go.

All the logic is in the server (`.claude/rules/architecture.md`). What the prototype computes in the page moves there: problems of a workflow, tidying, frames of groups, undo and redo, search across runs, drafts and the arrangement of the page. During a drag the page draws the gesture alone, and the server answers with the result when it ends.

### ConnectRPC between the page and the server

`proto/` is the only definition of what they exchange; `buf` generates the Go and TypeScript types, which are committed, and CI checks that they are up to date. OpenRPC was considered: it describes calls but not streams.

### One program for each system, chosen at start

`plugin/server/factory` is a short shell script that starts the program made for the machine, on macOS and Linux, Intel and ARM. Windows ignores it and starts `factory.exe`, found under the same name. The plugin is installed from a zip attached to a GitHub release (`archive` source), which needs neither Git nor npm. Tried with Claude Code 2.1.358 on macOS, Linux and Windows, Intel and ARM: the program stays executable, and the server and the hook start on each.

### The MCP server is the server

Claude Code starts one stdio server per session, which gives the session link for free and stops with it. The HTTP side listens only once the skill calls the server, on `127.0.0.1` and a free port. A daemon shared by every session was rejected: it would need its own start, stop and upgrade.

### Claude pulls, and a mailbox keeps what it has not received

Claude calls `open_page` once, `listen` when idle, and `finish_step`, `choose_path`, `ask`, `ask_to_run`, `say` during a run. A separate agent starts with `current_step` and a key that is good for its step only. A call that waits sends a progress notification every 20 seconds, so it is never idle. What must reach Claude is written to a mailbox on disk and removed only when a later call proves that it was received: a cut link delivers it again, and an identifier makes a second delivery harmless. Channels would let the page push, but they are a research preview.

### The engine is a pure function

`(run, event) → run` in Go, ported from `prototype/src/lib/run.ts`, with the clock passed in. The server applies it and saves the result. Tests replay events without waiting.

### Hooks run the same program, which knows whether a run is in progress

`PreToolUse` on every tool, `PostToolUse`, `UserPromptSubmit`, `Interrupt` and `Stop` run `factory hook`. Without a marker file for the session, it answers at once and nothing is refused. With one, it asks the server, and a failure blocks the action. An `mcp_tool` hook with `onFailure: "block"` was rejected: it would also block ordinary sessions when the server is down.

- Tools that only read are allowed. File tools are checked against the files of the step. Any other tool that acts, including those of other MCP servers, is treated as a command.
- An allowed action is answered with `allow`, so that the terminal does not ask again. The rules of Claude Code that forbid still win.
- `AskUserQuestion` is refused with the advice to use `ask`, so that questions reach the page.
- `agent_id` in the hook input tells which run a separate agent belongs to.

### Separate agents for another model, effort or memory

The settings of the session cannot be changed by a plugin during a run. The step is given to a subagent with these settings, which finishes it with the same tools.

### Files on disk, with a version number

Under `~/.ai-node-factory/`: `workflows/<id>.json`, `workflows/.conversations/<id>.json`, `runs/<id>/` (state, copies of the files to read) and `settings.json`. Each write goes to a temporary file, then a rename. A workflow carries a number raised at each save; a save based on an older number is refused, which is how two sessions never overwrite each other. A run belongs to the session that holds its lock. The server watches the folder to tell its page about changes. The plugin data folder was rejected because uninstalling deletes it.

### The page follows streams

The page opens one ConnectRPC stream for each thing it shows. A stream starts with the whole current state, then sends each change; after a cut, the page opens it again and gets the state anew, so nothing can be missed. zustand keeps the last state received and what concerns the drawing.

### Edits are made in the server

The page sends an edit with the name of its gesture, and draws what comes back. The server applies it, saves it, and keeps the undo history: edits of one gesture are undone together. Tidying and the shape of links are computed in Go too, so that the page and the tests see the same drawing.

### Claude changes a workflow through one tool

A message about a workflow reaches Claude through `listen`, or through a separate agent during a run. Claude answers with `change_workflow`, which adds, sets and removes steps and links in one call: all of it applies, or none. What the developer changed since the message was sent stays. While Claude answers, nothing but this tool may act.

### Commands wait to be accepted

A command that comes from an imported file, or from Claude, runs only once the developer has accepted it. What is accepted is the command in its folder, or the freedom of one step to run any: renaming, copying or moving a step accepts nothing by itself.

### Closed to anything but the page

The server checks the `Host` and `Origin` of each request. The address opened by the skill holds a ticket that works once, exchanged for a secret kept in a strict same-site cookie. HTML files are shown in a sandboxed frame without scripts access to the app, under a policy that forbids the network.

### Each scenario is a test

A test is titled `<capability>: <scenario>`; in Go, it is the name of a subtest. `mise run scenarios` compares titles with the specs: a test that names an unknown scenario fails, and so does a scenario without a test once the task that covers it is ticked. Rules are tested on the engine, exchanges with a fake Claude (an MCP client in Go that also runs the real hook), screens with Playwright on the real program. Speed is measured on one reference machine, with a wider limit in CI.

### New development dependencies

`buf`, `golangci-lint`, and `@axe-core/playwright` for accessibility, besides `@playwright/test`. In the server: `connectrpc.com/connect`, the official MCP SDK for Go, and `gofrs/flock`, which keeps two sessions from replacing the same file at once.

## Risks / Trade-offs

- [An accepted command can write any file] → Commands of a step with limited files are always put to the developer, except those they listed.
- [Claude Code changes its hooks or its limits] → The trial with a real Claude runs before each release, and the oldest supported version of Claude Code is stated.
- [A hook at each tool call slows Claude] → It reads one file when no run is in progress: 16 ms, start included.
- [Claude Code gives a separate agent back at once, and works on it in the background] → The session may stop while a separate agent works, and `listen` says that the step is being done instead of giving it again. A separate agent never waits for the developer: it finishes its step, and the session waits.
- [A call that was cut still looks open to the server, which then gives the answer to nobody] → An answer counts as received only once a later call proves it.
- [One run at a time per session, while the prototype shows several] → Another session runs in parallel.

## Migration Plan

`prototype/` was deleted by the last task, once every screen was moved. There is no user data to migrate: the prototype kept its data in the browser.
