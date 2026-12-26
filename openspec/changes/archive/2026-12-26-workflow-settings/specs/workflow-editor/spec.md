## ADDED Requirements

### Requirement: Panel of the workflow settings
The editor SHALL open the settings of the workflow from a button next to its name, in the panel used for the settings of a step. They are saved and undone like any other change.

#### Scenario: Set once for every step
- **WHEN** the developer opens "Settings" and chooses Opus
- **THEN** every Claude step without its own model shows Opus in its settings
- **AND** a Claude step added afterwards shows it too

#### Scenario: One panel at a time
- **WHEN** the settings of the workflow are open and the developer selects a step
- **THEN** the settings of the step take their place

#### Scenario: Workflow settings undone
- **WHEN** the developer changes a setting of the workflow, then undoes
- **THEN** the setting has its previous value

### Requirement: What a step follows
The settings of a Claude step SHALL tell apart what follows the workflow from its own choices, and let the developer go back to following the workflow.

#### Scenario: Own choice of a step
- **WHEN** the workflow is on Opus and the developer chooses Sonnet in a step
- **THEN** the step shows Sonnet as its own choice, and the other steps still show Opus

#### Scenario: Follow the workflow again
- **WHEN** the developer clicks "Follow the workflow" on an option of a step
- **THEN** the option shows the value of the workflow

#### Scenario: Commands and skills of the workflow
- **WHEN** the workflow always allows a command
- **THEN** each Claude step lists it as coming from the workflow, without a way to remove it there

#### Scenario: Card of a step
- **WHEN** the workflow runs commands without asking
- **THEN** the cards of the steps that follow it no longer say "Asks before commands"
