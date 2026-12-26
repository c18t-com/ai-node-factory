## Context

Claude Code starts the MCP servers of a plugin with each session, and has no setting to start one later. Tried with a real Claude: a hooks module (a "mod") can declare the same tools, start the same program at the first call, and speak MCP to it.

## Decisions

- **Keep one server per session**, unchanged, rather than one for the machine. A crash touches one session, and nothing has to stay running or be updated apart. Rejected: a central server, which needs a life of its own, a link for each session and a way to replace it when the plugin is updated.
- **The module only carries messages.** It has no rule of the product: it fills in who calls, passes the call on, and brings the answer back. Rules stay in Go.
- **Only `open_page` starts the server**, so that a stray call from Claude never brings it back after the developer stopped it.
- **Long waits end the turn.** Claude Code moves the calls of an MCP server to the background, not those of a module. After a short while the module therefore answers "end your turn", and submits the real answer as a message later. In a run without a terminal and for separate agents, the call simply waits.
- **When things moved meanwhile, Claude asks again.** After Escape, Claude Code refuses messages until the developer writes; after `/clear`, the session has another name. In both cases the module only tells Claude to call `listen`, and the server decides what comes next.
- **The declarations of the tools are written by the program itself when it is built**, so that they can never differ from what the server accepts. What the module fills in is left out of what Claude sees.
- **The sessions know each other through files**, like the runs already do: each one writes its line, and reads those of the others once per second. A lock that the system frees tells a killed session. Only the two actions, open and stop, go through the network, with the secret that the hooks already use.
- **A stop during a step leaves the mark of the run** that the hooks read. The hooks find no server and refuse every change, as they already do after a crash. The next words of the developer in the terminal remove the mark.

## Risks

- Mods are recent and may change. The tests of the module run in Claude Code itself, at the version in `package.json`. Dependabot proposes each new version, and the checks tell when one breaks the module.
- A session that has the version 0.1.0 of the plugin does not appear in the list until it is restarted.
