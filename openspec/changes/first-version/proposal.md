# Proposal

## Why

Steps written as text in a `CLAUDE.md` or a skill are instructions the agent drifts from, and they are hard to read as a whole. The clickable prototype settled the screens, and a trial with real sessions showed that a session can be held to a path and wait for the developer, so the product can now be specified.

## What Changes

- A Claude Code plugin opens a local page linked to the running session.
- The developer draws, stores, imports and exports workflows, by hand or by describing them to Claude.
- Claude follows a workflow step by step, and the developer sees where it is and answers it in the page.
- The prototype becomes the web app, screen by screen, and is removed once everything is moved.

## Capabilities

### New Capabilities

- `session`: opening the page from a Claude session, and the link between the two
- `workflow-library`: listing, creating, importing, exporting and deleting workflows
- `workflow-steps`: the kinds of steps, their settings and their conditions
- `workflow-editor`: drawing a workflow on the canvas
- `step-groups`: gathering steps in groups that fold
- `path-following`: keeping Claude on the path of the workflow
- `developer-requests`: questions, approvals, commands and hesitations put to the developer
- `run-view`: following a run live, with its conversation, map and files
- `navigation`: the home page and moving between screens
- `workflow-assistant`: building a workflow by talking with Claude

### Modified Capabilities

None.

## Impact

- New code: the plugin (skill, server, hooks) and the web app, taken from `prototype/`.
- New dependencies: those listed under Stack in `PRODUCT.md`.
- Workflows and runs are stored in a personal folder on the developer's machine.
- Out of scope: versioning workflows, agents other than Claude, warning that two sessions work in the same folder.
