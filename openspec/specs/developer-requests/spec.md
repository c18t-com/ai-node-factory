# developer-requests Specification

## Purpose

Puts what Claude needs from the developer in the page, makes it impossible to miss, and brings the answer back to Claude exactly as given.

## Requirements

### Requirement: Requests are answered in the page
When Claude needs the developer during a run, the run SHALL stop and a request appears in its conversation. It MUST stay until it is answered.

#### Scenario: Request shown
- **WHEN** Claude asks a question
- **THEN** the run waits and the question is in the conversation

#### Scenario: Page closed meanwhile
- **WHEN** a request is waiting and the page is closed then opened again
- **THEN** the request is still there and can be answered

#### Scenario: One request at a time
- **WHEN** a separate agent and Claude both ask something in the same run
- **THEN** the second request appears once the first one is answered

### Requirement: Show on the map that Claude waits
While a request waits, its step on the map SHALL stand out from every other step with the colour of requests, a moving signal and a short text of what is asked.

#### Scenario: Step stands out
- **WHEN** Claude asks a question on a step
- **THEN** that step has the colour of requests, a moving signal and the start of the question
- **AND** no other step has them

#### Scenario: Click on the step
- **WHEN** the developer clicks the step that waits
- **THEN** the request is brought into view in the conversation and can be answered at once

#### Scenario: Answered
- **WHEN** the developer answers
- **THEN** the signal leaves the step at once

#### Scenario: Less motion
- **WHEN** the system of the developer asks for less motion
- **THEN** the step still stands out by its colour, its icon and its text, without moving

### Requirement: Bring a waiting step into view
A waiting step that is not visible SHALL still be noticed: the map moves to it when it follows the run, and otherwise shows where it is.

#### Scenario: Map follows the run
- **WHEN** the map follows the run and a step out of view starts waiting
- **THEN** the map moves until the step is entirely visible

#### Scenario: Developer looks elsewhere
- **WHEN** the developer has moved the map elsewhere and a step starts waiting
- **THEN** the map does not move
- **AND** a signal at its edge points to the step and leads to it when clicked

#### Scenario: Inside a folded group
- **WHEN** the step is in a folded group
- **THEN** the card of the group stands out in the same way

#### Scenario: File open in place of the map
- **WHEN** a file is shown in place of the map and a step starts waiting
- **THEN** a signal over the file says that Claude waits and leads to the request

### Requirement: Question
A question SHALL show the answers Claude proposes and accept the developer's own words.

#### Scenario: Proposed answer
- **WHEN** the developer picks a proposed answer
- **THEN** Claude receives that answer

#### Scenario: Own words
- **WHEN** the developer writes another answer
- **THEN** Claude receives exactly what was written

### Requirement: Command to accept
A request for a command SHALL show the exact command and why Claude needs it. The command MUST NOT run before it is accepted.

#### Scenario: Allow once
- **WHEN** the developer allows it once
- **THEN** the command runs
- **AND** the same command is asked again the next time

#### Scenario: Always allow
- **WHEN** the developer always allows `npm install`
- **THEN** `npm install` runs, and later runs of it in the same step of the same run are not asked

#### Scenario: Slightly different command
- **WHEN** `npm install` is always allowed and Claude runs `npm install left-pad`
- **THEN** the developer is asked

#### Scenario: Limited to the step and the run
- **WHEN** `npm install` was always allowed in a step
- **THEN** it is asked in another step and in another run
- **AND** the workflow is unchanged

#### Scenario: Refuse
- **WHEN** the developer refuses
- **THEN** the command does not run and Claude is told so

#### Scenario: Something else instead
- **WHEN** the developer writes what to do instead
- **THEN** the command does not run and Claude receives the text

### Requirement: Hesitation between paths
A hesitation SHALL show why Claude hesitates and every path with its condition.

#### Scenario: Path picked
- **WHEN** the developer picks a path
- **THEN** the run follows it

#### Scenario: Explained
- **WHEN** the developer writes an explanation instead
- **THEN** Claude receives it and has to choose again

### Requirement: Approval request
An approval SHALL be given only by the Approve action. A message sent while it waits MUST count as asking for changes.

#### Scenario: Approve
- **WHEN** the developer clicks Approve
- **THEN** the run follows Approved

#### Scenario: Message to an approval
- **WHEN** the developer writes "looks good" in the message box and sends it
- **THEN** the run follows Changes requested, with that message as the reason

### Requirement: Step that is stuck
When a check has used all its attempts, the request SHALL show what failed and how many times, and offer to try again with advice, go on anyway, or end the run.

#### Scenario: Try again with advice
- **WHEN** the developer writes advice
- **THEN** the run follows Fails with the advice, and the attempts start again from zero

#### Scenario: Go on although it failed
- **WHEN** the developer chooses to go on
- **THEN** the run follows Passes and the failure stays visible

#### Scenario: End the stuck run
- **WHEN** the developer chooses to end the run
- **THEN** the run ends, marked as stopped by the developer

### Requirement: Change a choice of path
After choosing a path, the developer SHALL be able to come back to the intersection until the run ends. The page MUST say that files already changed stay as they are.

#### Scenario: Another path
- **WHEN** the developer comes back to the intersection and picks another path
- **THEN** the run continues from there on the new path

#### Scenario: Files kept
- **WHEN** files were changed since the choice
- **THEN** the page says that they are kept as they are, before the developer confirms

### Requirement: Speak without being asked
The developer SHALL be able to write to Claude at any time during a run. The message reaches Claude at its next action, without leaving the step, and the page shows whether it has been received.

#### Scenario: Sent during a step
- **WHEN** the developer writes while Claude works
- **THEN** the message is shown as sent, then as received once Claude has it
- **AND** the run stays on the same step

#### Scenario: Request and free message
- **WHEN** the developer writes while a request waits
- **THEN** the message is the answer to that request

### Requirement: Answer counted once
A request SHALL accept one answer, whatever the number of clicks or pages.

#### Scenario: Double click
- **WHEN** the developer clicks Approve twice
- **THEN** one answer is kept and the run moves once

#### Scenario: Two tabs
- **WHEN** the request is answered in one tab and then in another one opened on the same page
- **THEN** the first answer is kept and the second tab shows it

### Requirement: Show how many runs wait
The title of the page and the sidebar SHALL show how many runs wait for the developer.

#### Scenario: Two runs wait
- **WHEN** two runs of the page wait for the developer
- **THEN** the title and the sidebar show 2

#### Scenario: None waits
- **WHEN** the last request is answered
- **THEN** the number disappears

### Requirement: Notify outside the page
The developer SHALL be able to turn on a system notification for requests. It is off at first and MUST be sent only when the page is not in front.

#### Scenario: Off at first
- **WHEN** the developer never turned it on and Claude asks something
- **THEN** no notification is sent

#### Scenario: Page not in front
- **WHEN** it is on, another window is in front and Claude asks something
- **THEN** one notification names the run and what is asked

#### Scenario: Notification clicked
- **WHEN** the developer clicks the notification
- **THEN** the page comes to the front on that request

#### Scenario: Page in front
- **WHEN** it is on and the page is in front
- **THEN** no notification is sent

#### Scenario: Refused by the browser
- **WHEN** the browser refuses notifications
- **THEN** the page says so and how to allow them

### Requirement: Rules of Claude Code still apply
Accepting a command in the page SHALL NOT override what Claude Code forbids. When Claude Code asks for a confirmation in the terminal, the page MUST say so.

#### Scenario: Forbidden by the settings
- **WHEN** the settings of Claude Code forbid a command and the developer accepts it in the page
- **THEN** the command does not run

#### Scenario: Confirmation in the terminal
- **WHEN** Claude Code waits for a confirmation in the terminal
- **THEN** the page says to answer in the terminal, with the same signals as a request

### Requirement: Answer with the keyboard
Every request SHALL be answerable with the keyboard alone.

#### Scenario: Keyboard only
- **WHEN** a request of each kind is answered without the mouse
- **THEN** Claude receives the same answers as with the mouse
