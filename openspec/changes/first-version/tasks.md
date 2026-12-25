# Tasks

A task that lists requirements is done when every scenario of these requirements has its passing test, titled `<capability>: <scenario>`, and `mise run check` passes.


## 1. Foundations

- [x] 1.1 Create `web`, `server`, `proto` and `plugin` at the root, with the dependencies of the design, the generated types and the `mise` tasks pointing to them; verify that the page follows the server through ConnectRPC in a browser test, that `mise run check` and `mise run build` pass and that `claude plugin validate` accepts the plugin
- [x] 1.2 Add `mise run scenarios`, which compares test titles with the specs and with the ticked tasks; verify with its own tests: missing test, unknown scenario, ticked and unticked task
- [x] 1.3 Run `check`, `scenarios`, `build` and the browser tests in CI; verify that a pull request with a removed test is refused
- [x] 1.4 Write the fake Claude: an MCP client that calls the tools and runs the hook; verify that it replays the path of the first trial
- [x] 1.5 Install the plugin from a zip published online on macOS, Linux and Windows, without Node in reach of the plugin; verify that Claude Code starts the server and the hook on each
- [x] 1.6 Try with a real Claude the points the design lists as not proven, and measure the hook; verify that each result is written in `design.md`, and stop to ask the developer if one fails

## 2. Workflows on disk

- [x] 2.1 Format of workflows and steps, defined once in `proto/`, their problems, and the reasons to refuse one; verify with Go tests of each problem and each refusal
- [x] 2.2 Storage, automatic save with retries, and conflicts between sessions; verify with Go tests on real files: two servers on the same folder, a disk that refuses, a server killed after a save
- [x] 2.3 Calls to follow a workflow, load the other version, keep a copy, export and import; verify with Go tests through ConnectRPC

## 3. The session and its page

- [ ] 3.1 Skill, local server, protection and life of the session (12 tests)
  - `session`: Open the page from the session; Wait for work from the page; One page per session; Closing the page loses nothing; Say when Claude no longer listens; Say when the session has ended; Reachable only by the developer
- [ ] 3.2 Frame of the app: addresses, sidebar, theme and layout (9 tests)
  - `navigation`: An address for each screen; Fold and resize the sidebar; Light and dark; Keep how the page is arranged; Clicks answer at once
- [ ] 3.3 Page of all workflows (16 tests)
  - `workflow-library`: List every workflow; Open or run from the list; Examples on the first start; Create a workflow; Delete a workflow; Refuse an unreadable file

## 4. Follow a path

- [ ] 4.1 Engine and tools to go from step to step (9 tests)
  - `path-following`: One step at a time; The system chooses the next step; Answers are never lost; Pause and resume
- [ ] 4.2 Hook and refusals (9 tests)
  - `path-following`: Refuse what the step does not allow; Refuse when the control fails; Commands of a step with limited files; Ordinary sessions are left alone
- [ ] 4.3 Stops, interruptions, queue and endless loops (12 tests)
  - `path-following`: Send Claude back to its step; The developer comes first; One run at a time; Stop endless loops
- [ ] 4.4 Run copy and resuming from another session (5 tests)
  - `workflow-library`: A run keeps its own copy
  - `session`: Resume a run from another session

## 5. What each step does

- [ ] 5.1 Start, Claude step and end (21 tests)
  - `workflow-steps`: Start says what a request should mention; Instructions of a Claude step; Conditions to leave a Claude step; File for the developer to read; Questions during a Claude step; Commands during a Claude step; Files a Claude step may change; Skills of a Claude step; End
- [ ] 5.2 Intersection and approval (14 tests)
  - `workflow-steps`: Intersection; Hesitation at an intersection; Approval
- [ ] 5.3 Checks run by the system (14 tests)
  - `workflow-steps`: Checks are run by the system; Order of the commands of a check; Commands that may fail or take too long; Attempts of a check; What Claude gets from a check
- [ ] 5.4 Separate agents and workflows started by a step (9 tests)
  - `workflow-steps`: Model, effort and memory of a Claude step; Run another workflow
  - `path-following`: Workflows started without waiting
- [ ] 5.5 Commands to accept before a run (6 tests)
  - `workflow-steps`: Accept the commands the developer did not write

## 6. Home and the screen of a run

- [ ] 6.1 Home: request, workflow and runs (20 tests)
  - `navigation`: Start a request from home; Workflow already chosen; Say why a run cannot start; Every run on a line; Runs by state in the sidebar; Which runs are shown; Search in the sidebar; Keep a request not started yet
- [ ] 6.2 Conversation and live map (19 tests)
  - `run-view`: Conversation of a run; State of each step on the map; What Claude is doing; Follow Claude; History of a step; Runs started by a run; Same screen after reloading; Run on a small screen
- [ ] 6.3 Files to read (11 tests)
  - `run-view`: Files written for the developer; Files cannot act on the app; Versions of a file; Ask for a change to a file
- [ ] 6.4 Finished and deleted runs, and speed on long runs (8 tests)
  - `run-view`: Finished run; Delete a run; Stay smooth on long runs

## 7. Requests to the developer

- [ ] 7.1 Every kind of request and its answers (23 tests)
  - `developer-requests`: Requests are answered in the page; Question; Command to accept; Hesitation between paths; Approval request; Step that is stuck; Answer counted once; Rules of Claude Code still apply; Answer with the keyboard
- [ ] 7.2 Signals on the map, in the title and outside the page (15 tests)
  - `developer-requests`: Show on the map that Claude waits; Bring a waiting step into view; Show how many runs wait; Notify outside the page
- [ ] 7.3 Change a path and speak at any time (4 tests)
  - `developer-requests`: Change a choice of path; Speak without being asked

## 8. The editor

- [ ] 8.1 Add, link, set and delete steps (20 tests)
  - `workflow-editor`: Add a step; Insert a step on a link; Create a step from a link in the void; Link two steps; Change or remove a link; Link without a mouse; Settings of a step; Act on several steps; Delete a step
- [ ] 8.2 Kinds of steps, their links and what is left to fix (17 tests)
  - `workflow-steps`: Seven kinds of steps; Links between steps; Report what is incomplete
- [ ] 8.3 Automatic save, conflicts between sessions, export and import (10 tests)
  - `workflow-library`: Save automatically; Report a failed save; Never overwrite the work of another session; Export a workflow; Import a workflow
- [ ] 8.4 Undo, tidy and move around (17 tests)
  - `workflow-editor`: Tidy the canvas; Undo and redo; Move around the canvas; Find a step; Go to a problem; Small screens; Everything with the keyboard
- [ ] 8.5 Groups in the editor (19 tests)
  - `step-groups`: Create a group; One group per step; Put a step in a group or take it out; The frame fits its steps; Fold a group; Unfold a group; Keep the state of a group; Move a group; Ungroup
- [ ] 8.6 Groups during a run (5 tests)
  - `step-groups`: Groups only change the drawing; Frames never cover what is below; Groups during a run
- [ ] 8.7 Speed on the workflow of 105 steps (3 tests)
  - `workflow-editor`: Stay smooth on large workflows

## 9. Build with Claude

- [ ] 9.1 Changes to a workflow sent by Claude, checked and undone at once (18 tests)
  - `workflow-assistant`: Build a workflow from a description; Change only what is asked; Ask instead of guessing; Never apply an invalid change; Show what changed; Undo a change by Claude; The developer keeps the hand; Nothing but the workflow
- [ ] 9.2 Conversation, selected step and suggestions (8 tests)
  - `workflow-assistant`: Conversation kept with the workflow; Talk about the selected step; Suggestions; No answer from Claude
- [ ] 9.3 Messages during a run (3 tests)
  - `workflow-assistant`: Wait for the current step of a run

## 10. Before the first release

- [ ] 10.1 Accessibility and size of every screen (2 tests)
  - `navigation`: Usable by everyone
- [ ] 10.2 Write the trial with a real Claude (a whole path with instructions that push it to disobey, and ten descriptions of workflows) as `mise run trial`; verify that it passes and that its result is in the pull request
- [ ] 10.3 Write the README: what it does, installing, first workflow, limits; verify by following it on a clean folder
- [ ] 10.4 Delete `prototype/` and its rule once every screen is moved; verify that `mise run check` passes and nothing refers to it

## Workflow follow-up

- Each task is one pull request, or several when it would live longer than two days.
- Archive the change in the pull request that completes the last task.
