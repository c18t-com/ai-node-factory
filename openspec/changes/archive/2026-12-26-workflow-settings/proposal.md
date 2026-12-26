## Why

The model, the permissions and the other options of Claude are set step by step. To put a workflow of six steps on Opus, or to allow the same command everywhere, the developer opens six steps, and does it again for each step added later.

## What Changes

- A workflow gets its own settings: model, effort, memory, commands, commands always allowed, files, questions and skills. Every Claude step follows them, including those added later.
- A step can choose otherwise, option by option, and go back to following the workflow. Commands always allowed and skills add up: a step uses those of the workflow and its own.
- A "Settings" button next to the name of the workflow opens them in the panel on the right, where the settings of a step already are.
- In a step, a grey value follows the workflow and a white one is its own.
- Claude can change these settings from the conversation about the workflow.
- They are saved, undone, exported and imported with the workflow. Commands that they allow in an imported workflow wait to be accepted, like those of its steps.

Nothing changes for existing workflows: an option left as it was follows the workflow, whose settings start with the values used today. Options already chosen in a step are kept.

Instructions, conditions and the file to write stay in each step. Checks, intersections and approvals have none of these options.

Out of scope: settings shared by every workflow of the machine, and the settings of a run in progress, which keeps those it started with.

To know: a step with a model, an effort or a memory of its own is done by a separate agent. A model chosen for the workflow therefore gives every Claude step that follows it to a separate agent.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `workflow-steps`: adds the settings that every Claude step follows, and their acceptance when imported.
- `workflow-editor`: adds the panel of these settings, and how a step shows what it follows.
- `workflow-assistant`: Claude can change them.

No existing requirement changes.

## Impact

- `proto`: settings in `Workflow`, a change to set them in `Edit`, and an explicit value for each choice that is now "not chosen", so that a step can ask before commands when the workflow does not. Existing files stay readable.
- `server/workflow`: works out what each step uses. A run starts from a copy where this is already done, so that following the path does not change.
- `web/src/components`: the panel, the button, the fields of a step and the summary on its card.
- Version 0.1.0 ignores the settings of a workflow, and loses them when it saves it. It cannot read a workflow where a step goes back to a usual choice, such as the model of the session.
