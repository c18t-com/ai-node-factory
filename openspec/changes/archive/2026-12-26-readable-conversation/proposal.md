## Why

What Claude says is shown as raw text: lists, bold and code appear with their dashes, asterisks and backticks. And once a command is accepted, the whole command stays in the thread as if Claude had said it: a few accepted commands fill the screen and hide what matters.

## What Changes

- What Claude says is laid out from its Markdown: messages, questions, reasons to hesitate, messages and summaries of approvals, the report of a run, and its answers in the editor of a workflow. Line breaks are kept.
- What the developer writes stays exactly as written, and so does the output of a command that failed.
- HTML in these texts is shown as text, never run, and images are not loaded.
- Once a request for a command is answered, it takes a single line in the thread: why Claude needed the command, and the answer. Opening the line shows the exact command. When the developer writes what to do instead, their message stays visible below.
- While it waits for an answer, a request for a command does not change: the exact command is entirely visible.

Out of scope: runs that already exist keep their long texts about commands, now laid out. Files that Claude shows by itself during a run are for another change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `run-view`: adds how the texts of Claude and the answered commands are shown in the thread. No existing requirement changes.
- `workflow-assistant`: adds how the answers of Claude are shown. No existing requirement changes.

## Impact

- `proto/factory/v1/run.proto`: an entry of the thread can carry the command it is about and the answer.
- `server/run/ask.go`: an answered command is kept as such, no longer as a sentence.
- `web/src/components`: the thread, the requests and the conversation of the editor. The component that already lays out Markdown files is shared.
- No new dependency.
