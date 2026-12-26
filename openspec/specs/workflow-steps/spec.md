# workflow-steps Specification

## Purpose

Defines the kinds of steps a workflow is made of, how they are linked, what each setting makes Claude or the system do, and what makes a workflow ready to run.

## Requirements

### Requirement: Seven kinds of steps
A workflow SHALL be made of these kinds of steps: start, Claude step, intersection, check, approval, workflow and end. It MUST have exactly one start, which cannot be deleted, and may have several ends.

#### Scenario: Start cannot be deleted
- **WHEN** the developer selects the start and deletes it
- **THEN** the start is still there

#### Scenario: Several ends
- **WHEN** a workflow has two ends on two paths and a run reaches one of them
- **THEN** the run is finished

### Requirement: Links between steps
Each output of a step SHALL lead to one step at most. A link may lead back to an earlier step. Nothing can lead to the start.

#### Scenario: Output linked again
- **WHEN** an output that leads to step A is linked to step B
- **THEN** the output leads to step B only

#### Scenario: Link to an earlier step
- **WHEN** the Fails output of a check is linked to an earlier step
- **THEN** the link is kept
- **AND** a run whose check fails goes back to that step

#### Scenario: Link to the start
- **WHEN** the developer links an output to the start
- **THEN** no link is created

### Requirement: Start says what a request should mention
The start SHALL hold points to mention, shown under the box where the request is typed. They MUST NOT prevent starting the run.

#### Scenario: Points shown
- **WHEN** the chosen workflow has the point "who it is for"
- **THEN** "who it is for" is shown under the request box

#### Scenario: Point ignored
- **WHEN** the developer starts a run without mentioning the point
- **THEN** the run starts

### Requirement: Instructions of a Claude step
Claude SHALL receive the instructions of the step it is on, with the request of the run and the result of the previous step.

#### Scenario: Instructions received
- **WHEN** a run reaches a Claude step
- **THEN** Claude receives its name, its instructions, the request and the result of the previous step

#### Scenario: Notes stay private
- **WHEN** a step has a note for the people who read the workflow
- **THEN** Claude does not receive the note

### Requirement: Conditions to leave a Claude step
A Claude step SHALL accept conditions to meet before moving on. Claude MUST say how each one is met to finish the step.

#### Scenario: Every condition is met
- **WHEN** Claude finishes the step and says how each condition is met
- **THEN** the run moves on

#### Scenario: A condition is left out
- **WHEN** Claude finishes the step without answering one of the conditions
- **THEN** the run stays on the step
- **AND** Claude is told which condition is missing

### Requirement: File for the developer to read
A Claude step SHALL accept the path of a file to write. The step MUST NOT finish until that file exists, and the file is then offered to the developer.

#### Scenario: File written
- **WHEN** the file exists when Claude finishes the step
- **THEN** the run moves on and the file is offered to read

#### Scenario: File missing
- **WHEN** the file does not exist when Claude finishes the step
- **THEN** the run stays on the step
- **AND** Claude is told which file is missing

### Requirement: Questions during a Claude step
A Claude step SHALL say whether Claude may ask questions.

#### Scenario: Questions allowed
- **WHEN** questions are allowed and Claude asks one
- **THEN** the developer sees it and Claude waits for the answer

#### Scenario: Questions not allowed
- **WHEN** questions are not allowed and Claude asks one
- **THEN** the question is refused and never shown
- **AND** Claude is told to decide alone and to say what it assumed

### Requirement: Commands during a Claude step
A Claude step SHALL say what happens when Claude wants to run a command: ask the developer, run it, or refuse it. Commands listed as always allowed MUST run without asking.

#### Scenario: Ask me each time
- **WHEN** the setting is to ask and Claude wants to run `npm install`
- **THEN** `npm install` runs only once the developer has accepted it

#### Scenario: Always allowed
- **WHEN** `npm test` is listed as always allowed and the setting is to ask
- **THEN** `npm test` runs without asking

#### Scenario: Allowed command with something added
- **WHEN** `npm test` is listed as always allowed and Claude wants to run `npm test && rm -rf dist`
- **THEN** the developer is asked

#### Scenario: Run without asking
- **WHEN** the setting is to run without asking and any file may be changed
- **THEN** the command runs without asking

#### Scenario: Never run any
- **WHEN** the setting is to never run any
- **THEN** the command is refused and Claude is told why

### Requirement: Files a Claude step may change
A Claude step SHALL say whether Claude may change any file, some files and folders, or none.

#### Scenario: Any file
- **WHEN** any file may be changed and Claude edits one
- **THEN** the edit is made

#### Scenario: Listed file
- **WHEN** only `src/checkout/**` may be changed and Claude edits `src/checkout/cart.ts`
- **THEN** the edit is made

#### Scenario: File not listed
- **WHEN** only `src/checkout/**` may be changed and Claude edits `src/home.ts`
- **THEN** the edit is refused and Claude is told which files it may change

#### Scenario: Read only
- **WHEN** no file may be changed and Claude edits one
- **THEN** the edit is refused

### Requirement: Model, effort and memory of a Claude step
A Claude step SHALL accept its own model, effort and memory. When one of them differs from the session, the step MUST be done by a separate agent with these settings, under the same rules as the session.

#### Scenario: Same as session
- **WHEN** the model, effort and memory are those of the session
- **THEN** the step is done in the session itself

#### Scenario: Another model
- **WHEN** the step asks for another model
- **THEN** Claude is told to give the step to a separate agent with that model

#### Scenario: Last result only
- **WHEN** the memory is set to the last result only
- **THEN** the separate agent receives the request, the last result and the step, and nothing else of the conversation

#### Scenario: Same rules for the separate agent
- **WHEN** the separate agent edits a file that the step does not allow
- **THEN** the edit is refused

### Requirement: Skills of a Claude step
A Claude step SHALL accept the names of skills that Claude has to use for it.

#### Scenario: Skill named
- **WHEN** the step names the skill `tdd`
- **THEN** Claude is told to use the skill `tdd` for the step

### Requirement: Intersection
An intersection SHALL have at least two paths, each with a name and a condition. Claude MUST choose one of them and give its reason.

#### Scenario: Path chosen
- **WHEN** Claude chooses the path "Small change" with a reason
- **THEN** the run follows that path
- **AND** the reason is kept in the run

#### Scenario: Unknown path
- **WHEN** Claude chooses a path that does not exist
- **THEN** the choice is refused and Claude is told which paths exist

#### Scenario: Advice
- **WHEN** the intersection has advice
- **THEN** Claude receives it with the conditions

#### Scenario: What Claude looks at
- **WHEN** the intersection is limited to the request
- **THEN** Claude is told to judge from the request alone

### Requirement: Hesitation at an intersection
An intersection SHALL say what happens when Claude is not sure: ask the developer, pick the closest path, or always ask the developer.

#### Scenario: Ask me to choose
- **WHEN** the setting is to ask and Claude says it is not sure
- **THEN** the developer chooses the path

#### Scenario: Pick the closest
- **WHEN** the setting is to pick the closest and Claude says it is not sure
- **THEN** Claude is told to choose the closest path, and the developer is not asked

#### Scenario: Always ask me
- **WHEN** the setting is to always ask
- **THEN** the developer chooses the path, with the opinion of Claude

#### Scenario: Several clues must agree
- **WHEN** the intersection asks for several clues and Claude gives only one
- **THEN** Claude is treated as not sure

#### Scenario: Nothing fits
- **WHEN** a path is set for when nothing fits and Claude says that nothing fits
- **THEN** the run follows that path

### Requirement: Checks are run by the system
The commands of a check SHALL be run by the system itself, in the folder of the run. The outcome MUST come from their exit code and never from what Claude says.

#### Scenario: Passes
- **WHEN** every command ends with the exit code 0
- **THEN** the run follows Passes

#### Scenario: Fails
- **WHEN** a command ends with another exit code
- **THEN** the run follows Fails

#### Scenario: Claude says otherwise
- **WHEN** Claude says that the tests pass while the command fails
- **THEN** the run follows Fails

#### Scenario: Folder of a command
- **WHEN** a command has the folder `packages/api`
- **THEN** it runs in `packages/api`

### Requirement: Order of the commands of a check
A check SHALL run its commands until the first failure, one after another to the end, or all at once.

#### Scenario: Stop at first failure
- **WHEN** the first of three commands fails
- **THEN** the two others are not run

#### Scenario: One after another
- **WHEN** the first of three commands fails
- **THEN** the two others are run, each after the previous one has ended

#### Scenario: All at once
- **WHEN** three commands are set to run at once
- **THEN** the three are running at the same time

### Requirement: Commands that may fail or take too long
A command of a check SHALL accept that its failure is only reported, and a number of minutes after which it is stopped and counted as failed.

#### Scenario: May fail
- **WHEN** a command that may fail fails and the others pass
- **THEN** the run follows Passes
- **AND** the failure is shown

#### Scenario: Too long
- **WHEN** a command limited to 2 minutes is still running after 2 minutes
- **THEN** it is stopped and counted as failed

### Requirement: Attempts of a check
A check SHALL count its failures during a run and accept a number of attempts, 3 by default. After the last one, the system MUST ask the developer or go on by the path that passes, as set.

#### Scenario: Attempts left
- **WHEN** a check allowed 3 attempts fails for the second time
- **THEN** the run follows Fails

#### Scenario: Ask me what to do
- **WHEN** a check fails for the last time and the setting is to ask
- **THEN** the developer is asked what to do

#### Scenario: Go on anyway
- **WHEN** a check fails for the last time and the setting is to go on
- **THEN** the run follows Passes
- **AND** the failure is shown

### Requirement: What Claude gets from a check
After a failed check, Claude SHALL receive the output of the failed commands only, or the full output, as set.

#### Scenario: Only what failed
- **WHEN** one of two commands fails
- **THEN** Claude receives the output of that command only

#### Scenario: Full output
- **WHEN** one of two commands fails and the full output is set
- **THEN** Claude receives the output of both

### Requirement: Approval
An approval SHALL stop the run until the developer approves or asks for changes. It accepts a message, what is shown (summary, changed files, link to a preview) and points to tick.

#### Scenario: Approved
- **WHEN** the developer approves
- **THEN** the run follows Approved

#### Scenario: Points to tick
- **WHEN** a point is not ticked
- **THEN** approving is not possible

#### Scenario: Reason required
- **WHEN** a reason is required and the developer asks for changes without one
- **THEN** the answer is not sent and the page asks for a reason

#### Scenario: Changes requested
- **WHEN** the developer asks for changes with a reason
- **THEN** the run follows Changes requested
- **AND** Claude receives the reason

#### Scenario: What is shown
- **WHEN** the approval shows the summary and not the changed files
- **THEN** the developer sees the summary and no list of files

### Requirement: Run another workflow
A workflow step SHALL start the chosen workflow with its own request, or the current one when it is empty, and wait for its result unless set otherwise.

#### Scenario: Wait for its result
- **WHEN** the step waits for the result
- **THEN** the next step begins once the other workflow has ended, and receives its result

#### Scenario: Do not wait
- **WHEN** the step does not wait
- **THEN** the next step begins at once and the other workflow runs on its own

#### Scenario: Own request
- **WHEN** the step has the request "Fix the bugs found by the review"
- **THEN** the other workflow starts with that request

#### Scenario: Empty request
- **WHEN** the step has no request
- **THEN** the other workflow starts with the request of the current run

### Requirement: End
An end SHALL finish the run, with a report that contains what the end asks for.

#### Scenario: Final report
- **WHEN** an end asks for "how to try it"
- **THEN** Claude is asked for a report that contains it
- **AND** the report is shown in the finished run

### Requirement: Report what is incomplete
The system SHALL keep an incomplete workflow but MUST NOT start it. Each problem is shown on its step with its reason.

#### Scenario: Run refused
- **WHEN** a workflow has at least one problem
- **THEN** it is saved
- **AND** it cannot be started

#### Scenario: Unreachable step
- **WHEN** no path from the start leads to a step
- **THEN** the step shows "Nothing leads here"

#### Scenario: Output without a link
- **WHEN** the output "Fails" has no link
- **THEN** the step shows ""Fails" leads nowhere"

#### Scenario: No instructions
- **WHEN** a Claude step has no instructions
- **THEN** the step shows "Claude has no instructions"

#### Scenario: No command
- **WHEN** a check has no command
- **THEN** the step shows "No command to run"

#### Scenario: Empty command
- **WHEN** one of the commands of a check is empty
- **THEN** the step shows "A command is empty"

#### Scenario: Check that cannot fail
- **WHEN** every command of a check may fail
- **THEN** the step shows "Every command may fail, so this check always passes"

#### Scenario: No workflow chosen
- **WHEN** a workflow step has no workflow
- **THEN** the step shows "No workflow is chosen"

#### Scenario: Workflow gone
- **WHEN** the workflow chosen in a step was deleted
- **THEN** the step shows "The chosen workflow no longer exists"

#### Scenario: Endless workflows
- **WHEN** workflow A runs workflow B, which runs workflow A
- **THEN** the step shows "This would start the same workflows forever"

#### Scenario: No file listed
- **WHEN** a step may change some files and lists none
- **THEN** the step shows "No file or folder is listed"

#### Scenario: Path without a condition
- **WHEN** a path of an intersection has no condition and Claude may choose
- **THEN** the step shows "A path has no condition, so Claude cannot choose it"

### Requirement: Accept the commands the developer did not write
Before a run, the system SHALL show every command that can run without asking and that came from an imported file or from Claude, until the developer has accepted it once. None of them MUST run before that.

#### Scenario: First run
- **WHEN** the developer starts an imported workflow for the first time
- **THEN** its commands are shown, those of the workflows it runs included
- **AND** none has run

#### Scenario: Refused
- **WHEN** the developer refuses
- **THEN** no run is started

#### Scenario: Accepted
- **WHEN** the developer accepts and later starts the workflow again
- **THEN** the commands are not shown again

#### Scenario: Command added by Claude
- **WHEN** Claude added a check that runs `npm test` and the developer starts the workflow
- **THEN** `npm test` is shown and has not run

#### Scenario: Written by the developer
- **WHEN** the developer typed the command themselves
- **THEN** it is not shown for acceptance

#### Scenario: No command to accept
- **WHEN** an imported workflow can run no command without asking
- **THEN** the run starts at once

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
