## 1. Start with the skill

- [x] 1.1 Write the hooks module and its tests in Claude Code, one per scenario, and count them in the check of the scenarios
  - `session`: Run only once the skill is started
  - `session`: Leave the terminal free while waiting
- [x] 1.2 Have the program write the declarations of its tools when it is built; remove `.mcp.json`; use the new names of the tools in the hooks and in the fake sessions of the tests

## 2. The other sessions

- [x] 2.1 Write the failing Go tests of the list, of opening and of stopping, then the server
- [x] 2.2 Build the list as in the chosen proposal A, with its browser tests; what comes, leaves and changes is animated
  - `session`: Show every session
  - `session`: Go to another session
  - `session`: Stop a session from the page

## 3. Guards

- [x] 3.1 The checks refuse a plugin that would start a server with each session, and a package without its module
- [x] 3.2 `mise run trial` checks with a real Claude that a session without the skill starts nothing

## 4. Check the whole

- [x] 4.1 With a real Claude in a terminal: a wait of several minutes, Escape, a message typed meanwhile, `/clear`, a stop during a step, and closing the terminal
- [x] 4.2 Look at the list on screen, light and dark, wide and narrow, and with reduced motion
- [x] 4.3 Say in `README.md` which version of Claude Code is needed, and what the list does
- [x] 4.4 `mise run check` passes
