## Why

Claude can give the developer a file to read only when the workflow says so in advance: one file per step, whose path was chosen while drawing. When the developer asks for "a page with the results" during a run, or when Claude has a plan or an image to show, nothing lets it put this file in the page.

## What Changes

- Claude gets a tool, `show_file`, to show a file of the project at any moment of a run, without any setting in the workflow. Each step tells Claude that it exists.
- The file appears as a card in the thread, at the step where it was shown. One click opens it in place of the map, like the files that a step has to write: Markdown laid out, web pages rendered, images, other files as text.
- When Claude changes the file later in the run, the page gets a new version, with what is new highlighted. The developer can ask for a change from the file.
- Only files of the project, up to 10 MB. A file outside of it, even through a link, is refused.

Showing a file gives no right to write it: at a step that may not change files, Claude can only show those that already exist.

Out of scope: opening the file by itself, without a click, and showing a file outside a run, in the conversation about a workflow.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `run-view`: adds the files that Claude shows by itself. No existing requirement changes.

## Impact

- `server/tools.go` and `server/run`: the new tool, and new versions kept for every file shown in the run, no longer only for the file set in a step.
- `server/run/give.go`: one line in the rules given with each step.
- The page does not change: it already shows the files of a run.
- `README.md`: how to ask for a document.
