# workflow-library Specification

## Purpose

Keeps the developer's workflows on their machine, common to every project, and lets them be created, shared as files and deleted without losing work.

## Requirements

### Requirement: List every workflow
The system SHALL show every workflow stored on the machine, whatever the folder of the session, each with a preview of its map, its name, and its description or else its number of steps.

#### Scenario: Workflows from another project
- **WHEN** a workflow was created from a session in one folder and the list is opened from a session in another folder
- **THEN** the workflow is in the list with its preview and its name

#### Scenario: Workflow without a description
- **WHEN** a workflow of 5 steps has no description
- **THEN** its entry shows "5 steps" in place of the description

#### Scenario: No workflow
- **WHEN** there is no workflow
- **THEN** the page says so and offers to create or import one

### Requirement: Open or run from the list
An entry of the list SHALL open the workflow in the editor, and its Run action MUST open the home page with that workflow chosen.

#### Scenario: Open
- **WHEN** the developer clicks an entry
- **THEN** the editor opens on that workflow

#### Scenario: Run
- **WHEN** the developer clicks Run on an entry
- **THEN** the home page opens with that workflow chosen
- **AND** no run is started yet

### Requirement: Examples on the first start
On the first start on a machine, the system SHALL provide three example workflows, "Feature to PR", "Bug fix" and "Release", which are ordinary workflows afterwards.

#### Scenario: First start on the machine
- **WHEN** the page is opened for the first time on a machine
- **THEN** the list contains exactly "Feature to PR", "Bug fix" and "Release"

#### Scenario: Deleted examples stay deleted
- **WHEN** the developer deletes the three examples and starts a new session
- **THEN** the list is empty

### Requirement: Create a workflow
The system SHALL create a workflow made of a start, one step to fill in and an end, linked in that order, and open it in the editor.

#### Scenario: New workflow
- **WHEN** the developer clicks New workflow
- **THEN** the editor opens on a workflow with a start, one step and an end, linked in that order
- **AND** the workflow is in the list

### Requirement: Save automatically
The system SHALL save every change to a workflow without any action from the developer.

#### Scenario: Change kept
- **WHEN** the developer renames a step, the page shows no unsaved change, and a new session is started
- **THEN** the step has its new name

### Requirement: Report a failed save
When a change cannot be saved, the page SHALL say "Not saved", keep the change on screen and retry until it succeeds.

#### Scenario: Save fails
- **WHEN** a change cannot be written to the disk
- **THEN** the page shows "Not saved"
- **AND** the change is still on screen

#### Scenario: Save succeeds again
- **WHEN** writing becomes possible again
- **THEN** the change is saved without any action from the developer
- **AND** "Not saved" disappears

### Requirement: Export a workflow
The system SHALL export a workflow as a JSON file with its name, description, steps, links and groups, and MUST NOT include the conversation held with Claude about it.

#### Scenario: Export then import
- **WHEN** a workflow is exported and the file is imported
- **THEN** the new workflow has the same name, description, steps, settings, positions, links and groups

#### Scenario: Conversation left out
- **WHEN** a workflow that was discussed with Claude is exported
- **THEN** the file contains no message of that conversation

### Requirement: Import a workflow
The system SHALL add an imported file as a new workflow and open it in the editor. It MUST NOT replace an existing workflow.

#### Scenario: Same file twice
- **WHEN** the same file is imported twice
- **THEN** the list contains two separate workflows
- **AND** changing one does not change the other

#### Scenario: Missing workflow
- **WHEN** a step of the imported file runs a workflow that is not on the machine
- **THEN** the workflow is imported
- **AND** that step is reported as to fix

### Requirement: Refuse an unreadable file
When a file cannot be imported, the system SHALL say why and add nothing.

#### Scenario: Not JSON
- **WHEN** the file is not valid JSON
- **THEN** the page says "This file is not valid JSON."
- **AND** the list is unchanged

#### Scenario: Not a workflow
- **WHEN** the file is JSON without a name, steps or links
- **THEN** the page says "This file is not a workflow."
- **AND** the list is unchanged

#### Scenario: Unreadable step
- **WHEN** a step of the file has an unknown kind or an invalid setting
- **THEN** the page says "A step in this file is not readable."
- **AND** the list is unchanged

#### Scenario: Unreadable group
- **WHEN** a group of the file has an invalid setting
- **THEN** the page says "A group in this file is not readable."
- **AND** the list is unchanged

#### Scenario: Wrong number of starts
- **WHEN** the file has no start, or more than one
- **THEN** the page says "A workflow needs exactly one starting point."
- **AND** the list is unchanged

#### Scenario: Link to a missing step
- **WHEN** a link of the file leads to a step that is not in it
- **THEN** the page says "A connection leads to a missing step."
- **AND** the list is unchanged

### Requirement: Delete a workflow
The system SHALL remove a workflow at once when the developer deletes it, and offer to undo for at least 5 seconds.

#### Scenario: Deleted
- **WHEN** the developer deletes a workflow
- **THEN** it leaves the list at once and an Undo action is shown

#### Scenario: Undone
- **WHEN** the developer clicks Undo
- **THEN** the workflow is back in the list, identical to what it was

### Requirement: A run keeps its own copy
A run SHALL follow the workflow as it was when the run started. Changing or deleting the workflow MUST NOT affect it.

#### Scenario: Workflow changed during a run
- **WHEN** a run is in progress and a step it has not reached is removed from the workflow
- **THEN** the run still goes through that step

#### Scenario: Workflow deleted during a run
- **WHEN** a run is in progress and its workflow is deleted
- **THEN** the run continues to its end

### Requirement: Never overwrite the work of another session
When a workflow was changed in another session since it was opened, the system SHALL NOT overwrite it. It MUST warn the developer and offer to load the other version or to keep theirs as a copy.

#### Scenario: Changed elsewhere
- **WHEN** a workflow is open in two sessions, changed in the first, then changed in the second
- **THEN** the second page warns that the workflow was changed elsewhere
- **AND** the version saved by the first session is intact

#### Scenario: Load the other version
- **WHEN** the developer chooses to load the other version
- **THEN** the editor shows the version saved by the first session

#### Scenario: Keep as a copy
- **WHEN** the developer chooses to keep theirs as a copy
- **THEN** their version is saved as a new workflow and opened
- **AND** the original keeps the version saved by the first session
