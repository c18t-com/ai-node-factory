# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

A Claude Code plugin that bundles a skill, an MCP server and hooks. The MCP server also serves the local web app.

- **Tools:** versions and tasks live in `mise.toml`. Go for the server, Node and TypeScript to build the page.
- **Server:** one Go program that is the MCP server, the web server and the hooks. It carries the page, and holds all the logic. The official MCP SDK for Go talks to Claude.
- **Page and server:** ConnectRPC. The `.proto` files define what they exchange, and `buf` generates the types on both sides.
- **Web app:** React with its compiler, Vite, Tailwind, shadcn/ui, React Flow (`@xyflow/react`) for the canvas, zustand for what the page receives, `react-markdown`. It only reflects the server.
- **Storage:** JSON files in a personal folder on the machine. No database.
- **Quality:** Go tests, Vitest, Playwright, golangci-lint, ESLint, Prettier.

Folders: `web`, `server`, `proto` and `plugin`. The plugin is published with the program already built for each system: nothing else to install. The prototype becomes the web app, screen by screen, and is deleted once everything is moved.

Left out until a need appears: React Query, a database, WebSocket, a monorepo, channels (still a research preview).

## Users

Developers who already work with a coding agent, solo or within a team. Each developer defines their own workflow and may share it with another developer. There is no central role that imposes a workflow on others.

## Product Purpose

AI Node Factory lets a developer draw a workflow as connected nodes, then has a Claude session follow it step by step. Example: a feature idea enters as a prompt, goes through refinement, then implementation, then further steps until a final one delivers the result.

Success means the agent follows the path the developer described, instead of skipping or reordering steps.

## Positioning

Steps written as text in a `CLAUDE.md` or a skill are instructions the agent may drift from, and are hard to read as a whole. Here the workflow is a visual, editable object that the session has to follow.

## Operating Context

- First version: a skill is the entry point. It starts the local server, which is connected to the agent session already in progress, and the developer works in the browser.
- It has to fit into the tools developers already use rather than replace them.

## Capabilities and Constraints

Confirmed:

- Define nodes and connect them with conditions.
- Edit and reuse a workflow. It is shared by exporting and importing its file.
- Claude asks the MCP server for each step and waits for the developer's answers.
- A workflow is output as JSON, made of node types the software knows in advance.

Out of scope for now: versioning workflows.

Undecided:

- The list of node types and the kinds of conditions.
- How strictly the hooks can enforce the path.
- Support for agents other than Claude.

## Evidence on Hand

None yet: no users, testimonials, benchmarks or screenshots. Do not fabricate any.

## Product Principles

- The described path is binding: following it matters more than finishing faster.
- The visual view is the primary way to read and edit a workflow; JSON is its output format.
- The developer owns their workflow; sharing is a choice.
- Integrate with the session and tools already in place.
