## Why

The plugin starts its server in every Claude session, even those that never use it: fourteen open sessions run fourteen servers. And nothing shows which sessions have a page, which one waits for the developer, or how to stop one.

## What Changes

- The server starts when the developer starts the skill, and no longer when a session opens. It still ends with its session.
- While Claude waits for the page, its terminal is free. What the page asks reaches Claude as a message from the plugin.
- A third list in the sidebar, "Sessions", shows every session where the skill was started: its folder, its worktree, and what it is on. Its icon counts the other sessions that wait for the developer.
- A click on a session opens its page in the same tab.
- A session can be stopped from the list, after a confirmation. Its run is paused, and Claude stays open in its terminal.
- When the server of a session stops during a run, Claude can change nothing more until the developer writes in the terminal or starts the skill again. The developer is no longer sent to `/mcp`, which no longer lists the plugin.

**Needs a recent Claude Code**: 2.1.336 or later. With an older one, or where an organization turns mods off, the skill says so and nothing else happens.

Out of scope: one server for every session, opening a session from the page, and closing Claude itself.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `session`: adds when the server runs, the list of the sessions, and how to stop one.

No existing requirement changes.

## Impact

- `plugin`: `.mcp.json` goes away. A hooks module, `hooks/register.js`, declares the tools and starts the same program at the first `open_page`. The tools are now named `mcp__ai-node-factory__…`: permission rules written by hand for the old names no longer apply.
- `server`: each session with a page keeps a small file that says what it is on. Two more requests, that only the sessions of the same developer can send: give your address, and stop.
- `proto`: the sessions in what the page receives, and two calls to open and stop one.
- `web/src/components/sidebar.tsx`: the third list.
- Claude Code becomes a development package, only to run the tests of the module.
