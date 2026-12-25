# path-following Specification

## Purpose

Keeps Claude on the path the developer drew: one step at a time, nothing outside the step, and no step left before its conditions are met.

## Requirements

### Requirement: One step at a time
Claude SHALL receive only the step it is on. It MUST NOT receive the steps that follow, nor the map of the workflow.

#### Scenario: Next steps unknown
- **WHEN** Claude receives a step
- **THEN** nothing it receives names or describes a later step

#### Scenario: Asked too early
- **WHEN** Claude asks for the next step while the current one is not finished
- **THEN** it receives the current step again and the run does not move

### Requirement: The system chooses the next step
The next step SHALL be found by the system from the links of the workflow and the outcome of the current step.

#### Scenario: Along the links
- **WHEN** Claude finishes a step whose output leads to B
- **THEN** Claude receives B

#### Scenario: Another step asked for
- **WHEN** Claude asks for a step that is not the next one
- **THEN** the run does not move and Claude receives the current step

### Requirement: Refuse what the step does not allow
While a run is in progress, the system SHALL refuse file changes and commands that the current step does not allow, and tell Claude why and what to do instead.

#### Scenario: Outside the step
- **WHEN** Claude changes a file that the step does not allow
- **THEN** the file is unchanged and Claude is told why

#### Scenario: Before the first step
- **WHEN** a run has started and Claude changes a file before receiving a step
- **THEN** the change is refused

#### Scenario: While waiting for the developer
- **WHEN** the run waits for an answer and Claude changes a file or runs a command
- **THEN** it is refused

#### Scenario: Reading stays free
- **WHEN** Claude reads or searches files during any step
- **THEN** it is not refused

### Requirement: Refuse when the control fails
When the system cannot tell whether an action is allowed, the action SHALL be refused.

#### Scenario: Control not answering
- **WHEN** the control does not answer while Claude changes a file during a run
- **THEN** the file is unchanged

### Requirement: Commands of a step with limited files
When a step limits the files Claude may change, its commands SHALL be put to the developer, even when they may run without asking, except those always allowed or when none may run.

#### Scenario: Limited files
- **WHEN** a step may change some files and run commands without asking, and Claude runs `sed -i` on a file
- **THEN** the developer is asked before it runs

#### Scenario: Always allowed with limited files
- **WHEN** a step may change no file and lists `npm test` as always allowed
- **THEN** `npm test` runs without asking

### Requirement: Send Claude back to its step
When Claude stops by itself before the end, the system SHALL send it back to its step. After 5 times in a row without any progress, the run MUST pause and the page says so.

#### Scenario: Stops too early
- **WHEN** Claude stops in the middle of a step
- **THEN** it is told to go on with that step

#### Scenario: Keeps stopping
- **WHEN** Claude stops 5 times in a row without progress
- **THEN** the run is paused
- **AND** the page says that Claude stopped on that step

#### Scenario: Stops while waiting
- **WHEN** Claude ends its turn while the run waits for the developer
- **THEN** it is not sent back

### Requirement: The developer comes first
When the developer interrupts Claude or writes to it in the terminal during a run, the run SHALL pause, and Claude answers without the limits of the step.

#### Scenario: Interrupted
- **WHEN** the developer interrupts Claude during a step
- **THEN** the run is paused and Claude is not sent back to the step

#### Scenario: Message in the terminal
- **WHEN** the developer writes in the terminal during a run and asks for a change the step does not allow
- **THEN** the run is paused and the change is not refused

### Requirement: Pause and resume
The developer SHALL be able to pause a run from the page and resume a paused run at the same step.

#### Scenario: Paused from the page
- **WHEN** the developer pauses the run
- **THEN** Claude is told to stop, and no later action of the step is made

#### Scenario: Resumed
- **WHEN** the developer resumes a paused run while the session listens
- **THEN** Claude receives the step where the run was paused

### Requirement: Answers are never lost
An answer of the developer SHALL reach Claude exactly once, however long the wait and even when the link between Claude and the system was cut.

#### Scenario: Long wait for an answer
- **WHEN** the developer answers after 12 hours
- **THEN** Claude receives the answer and the run goes on

#### Scenario: Link cut
- **WHEN** the link is cut while Claude waits, the developer answers, and Claude comes back
- **THEN** Claude receives the answer

#### Scenario: Received once
- **WHEN** Claude comes back twice after the answer
- **THEN** the answer moves the run once

### Requirement: One run at a time
A session SHALL follow one run at a time. The other runs started in it MUST wait for their turn, in the order they were started.

#### Scenario: Second run started
- **WHEN** a run is in progress and the developer starts another one
- **THEN** the second one is shown as waiting for its turn

#### Scenario: Next in line
- **WHEN** the run in progress ends
- **THEN** the first waiting run begins

#### Scenario: First one waits for the developer
- **WHEN** the run in progress waits for an answer
- **THEN** the second run does not begin

#### Scenario: Paused run
- **WHEN** the run in progress is paused and another one waits for its turn
- **THEN** the page lets the developer start the waiting one

### Requirement: Workflows started without waiting
A workflow started by a step that does not wait for its result SHALL be followed by a separate agent, under the same rules, while the run goes on.

#### Scenario: Side by side
- **WHEN** a step starts another workflow without waiting
- **THEN** both runs make progress
- **AND** each agent is held to the step of its own run

### Requirement: Stop endless loops
When a run reaches the same step for the 10th time, it SHALL stop before the step and ask the developer whether to go on.

#### Scenario: Tenth time
- **WHEN** a run reaches a step for the 10th time
- **THEN** the step is not started and the developer is asked

#### Scenario: Go on
- **WHEN** the developer chooses to go on
- **THEN** the step starts, and the developer is asked again after 10 more times

#### Scenario: End the run
- **WHEN** the developer chooses to end the run
- **THEN** the run is finished and marked as stopped by the developer

### Requirement: Ordinary sessions are left alone
Without a run in progress, the system SHALL NOT refuse, delay or change anything Claude does.

#### Scenario: No run
- **WHEN** the skill was started and no run is in progress, and Claude changes a file at the request of the developer in the terminal
- **THEN** the change is made as in any session

#### Scenario: Skill never started
- **WHEN** the plugin is installed and the skill was not started
- **THEN** nothing is refused and no page is opened
