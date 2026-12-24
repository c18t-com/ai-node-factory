# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

A local web app served by a Node server. The UI framework is undecided.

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
- Edit, reuse and share a workflow.
- A workflow is output as JSON, made of node types the software knows in advance.

Out of scope for now: versioning workflows.

Undecided:

- The list of node types and the kinds of conditions.
- How the server connects to the running session, and how it enforces the path.
- How a workflow is shared.
- Support for agents other than Claude.

## Evidence on Hand

None yet: no users, testimonials, benchmarks or screenshots. Do not fabricate any.

## Product Principles

- The described path is binding: following it matters more than finishing faster.
- The visual view is the primary way to read and edit a workflow; JSON is its output format.
- The developer owns their workflow; sharing is a choice.
- Integrate with the session and tools already in place.
