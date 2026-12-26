## ADDED Requirements

### Requirement: Settings of the workflow
A workflow SHALL have its own model, effort, memory, rule for commands, commands always allowed, rule for files, right to ask questions and skills. A Claude step MUST follow each of them unless it has its own choice. Commands always allowed and skills of the workflow MUST be added to those of the step.

#### Scenario: Step that follows the workflow
- **WHEN** the workflow asks for Opus and allows no file to change, and a step has no choice of its own
- **THEN** the step is given to a separate agent with Opus
- **AND** a change to a file is refused

#### Scenario: Step with its own choice
- **WHEN** the workflow runs commands without asking and a step chooses to ask each time
- **THEN** the commands of this step are put to the developer
- **AND** those of the other steps run without asking

#### Scenario: Back to the session
- **WHEN** the workflow asks for Opus and a step chooses the model of the session
- **THEN** the step is done by the session

#### Scenario: Commands and skills added up
- **WHEN** the workflow always allows `npm test` and a step always allows `npm run lint`
- **THEN** both run without asking at this step

#### Scenario: Files listed by the workflow
- **WHEN** the workflow only allows changes in `docs` and a step follows it
- **THEN** the step may change `docs/plan.md` and not `main.go`

#### Scenario: Workflow saved before these settings
- **WHEN** a workflow saved without them is run
- **THEN** each step has the same permissions, model, memory and skills as before

#### Scenario: Changed during a run
- **WHEN** the settings of the workflow change while a run of it is in progress
- **THEN** the run keeps those it started with

#### Scenario: Workflow run by another
- **WHEN** a workflow on Opus runs another workflow that has no setting
- **THEN** the steps of the other workflow are done by the session

#### Scenario: Commands allowed by an imported workflow
- **WHEN** an imported workflow always allows a command in its own settings
- **THEN** it cannot run before the developer accepts this command

#### Scenario: No file listed for the workflow
- **WHEN** the workflow only allows some files to change and lists none
- **THEN** each Claude step that follows it is reported as incomplete
