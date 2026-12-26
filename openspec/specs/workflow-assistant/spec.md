# workflow-assistant Specification

## Purpose

Lets the developer build and improve a workflow by describing it to Claude, while keeping every step editable by hand and every change reversible.

## Requirements

### Requirement: Build a workflow from a description
In the editor, the developer SHALL be able to describe how they want to work, in any language. Claude adds the steps to the open workflow, linked and set.

#### Scenario: Empty workflow
- **WHEN** the workflow is new and Claude sends a build step, a check and an end for the description
- **THEN** these steps are on the canvas, linked as sent
- **AND** the workflow has no problem

#### Scenario: Message received
- **WHEN** the developer sends a description
- **THEN** Claude receives it unchanged, with the current workflow

### Requirement: Change only what is asked
A change by Claude SHALL leave every step, link, setting and position it does not name as it is.

#### Scenario: Step added to a workflow
- **WHEN** Claude adds an approval before the end of a workflow edited by hand
- **THEN** the approval is between the last step and the end
- **AND** every other step has the same settings and links

### Requirement: Ask instead of guessing
Claude SHALL be able to answer with a question, without changing the workflow.

#### Scenario: Question about the workflow
- **WHEN** Claude answers with a question
- **THEN** the question is in the conversation and the workflow is unchanged

### Requirement: Never apply an invalid change
The system SHALL check a change before applying it. An invalid one MUST NOT touch the workflow, and Claude is told what is wrong.

#### Scenario: Link to nowhere
- **WHEN** Claude sends a link to a step that does not exist
- **THEN** nothing is applied and Claude is told which link is wrong

#### Scenario: Unknown setting
- **WHEN** Claude sends a step with an unknown kind or setting
- **THEN** nothing is applied and Claude is told which one

#### Scenario: Partly valid
- **WHEN** one of the three steps sent is invalid
- **THEN** none of the three is applied

### Requirement: Show what changed
The answer of Claude SHALL list the steps added, changed and removed, and lead to each of them. New steps appear one after another.

#### Scenario: List of changes
- **WHEN** Claude adds one step, changes one and removes one
- **THEN** the answer lists the three with what happened to each

#### Scenario: Go to a changed step
- **WHEN** the developer clicks an added step in the answer
- **THEN** the step is selected and entirely visible

#### Scenario: Step gone since
- **WHEN** an added step was deleted since
- **THEN** it is still listed and cannot be clicked

#### Scenario: Commands added
- **WHEN** Claude adds a check that runs `npm test`
- **THEN** the answer shows `npm test`

### Requirement: Undo a change by Claude
All the changes of one answer SHALL be undone at once, from the answer or with the undo of the editor.

#### Scenario: Undone from the answer
- **WHEN** Claude adds three steps and the developer uses Undo these changes
- **THEN** the workflow is exactly as before the answer

#### Scenario: Edited since
- **WHEN** the developer edited the workflow after the answer
- **THEN** Undo these changes is no longer offered
- **AND** the undo of the editor still goes back one change at a time

### Requirement: Conversation kept with the workflow
The conversation SHALL be saved with the workflow and given to Claude with each new message.

#### Scenario: Conversation continued
- **WHEN** the workflow is opened in a new session and the developer writes "make it shorter"
- **THEN** the earlier messages are shown and Claude receives them

#### Scenario: Each workflow its own
- **WHEN** another workflow is opened
- **THEN** the conversation of that one is shown

### Requirement: Talk about the selected step
When one step is selected, the message SHALL be about it, and the page says so.

#### Scenario: About a step
- **WHEN** the step "Build the feature" is selected and the developer writes
- **THEN** the page shows "About Build the feature" and Claude is told which step it is

#### Scenario: Nothing selected
- **WHEN** no step is selected
- **THEN** the message is about the whole workflow

### Requirement: Suggestions
The page SHALL offer messages ready to send, for what the workflow does not have yet.

#### Scenario: Suggestion sent
- **WHEN** the developer clicks a suggestion
- **THEN** it is sent as a message

#### Scenario: Already there
- **WHEN** the workflow has a step for a suggestion
- **THEN** that suggestion is not offered

### Requirement: The developer keeps the hand
The developer SHALL be able to edit while Claude prepares a change. A step edited or deleted since the message was sent MUST keep the developer's version.

#### Scenario: Edited meanwhile
- **WHEN** the developer renames a step while Claude prepares a change to the same step
- **THEN** the name given by the developer is kept
- **AND** the answer says that the step was left as it is

#### Scenario: Other steps
- **WHEN** the same change also adds a step
- **THEN** that step is added

#### Scenario: Another workflow open
- **WHEN** the developer opens another workflow before the change arrives
- **THEN** the change goes to the workflow it was asked for

### Requirement: Nothing but the workflow
While Claude answers in the editor, it SHALL be able to change the open workflow only.

#### Scenario: Project file
- **WHEN** Claude changes a file of the project while answering
- **THEN** the change is refused

#### Scenario: Another workflow or a run
- **WHEN** Claude changes another workflow or starts a run while answering
- **THEN** it is refused

### Requirement: Wait for the current step of a run
When a run is in progress, a message SHALL wait for the end of the current step or for its next pause, and then be handled by a separate agent. The page says that Claude will answer after the step.

#### Scenario: Sent during a run
- **WHEN** a run is on a step and the developer writes in the editor
- **THEN** the page says that Claude answers after this step

#### Scenario: Handled after the step
- **WHEN** the step ends
- **THEN** the message is answered
- **AND** the conversation of the run does not contain it, and the run goes on

#### Scenario: Run waiting for the developer
- **WHEN** the run waits for an answer and the developer writes in the editor
- **THEN** the message is answered without waiting for the run

### Requirement: No answer from Claude
When Claude does not listen or stops before answering, the page SHALL say so and keep the message to send again.

#### Scenario: Claude not listening
- **WHEN** the developer writes and Claude is not listening
- **THEN** the page says how to resume and the message is kept

#### Scenario: Interrupted before the answer
- **WHEN** Claude is interrupted before answering
- **THEN** the message can be sent again and the workflow is unchanged

### Requirement: Answers of Claude laid out
The page SHALL lay out the Markdown of the answers of Claude about a workflow, with the same rules as in a run.

#### Scenario: Answer in Markdown
- **WHEN** Claude answers about a workflow with a list and a word between backticks
- **THEN** the conversation shows a list and the word as code, without dashes or backticks

### Requirement: Workflow settings changed by Claude
Claude SHALL be able to read and change the settings of the workflow, so that a wish about every step is one change.

#### Scenario: Wish about every step
- **WHEN** the developer asks for Opus everywhere and Claude sets it for the workflow
- **THEN** the settings of the workflow show Opus
- **AND** one undo restores the previous model
