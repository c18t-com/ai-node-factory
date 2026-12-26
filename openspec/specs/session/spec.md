# session Specification

## Purpose

Opens the page from a running Claude session and keeps the two linked, so that what the developer does in the page happens in that session and its folder.

## Requirements

### Requirement: Open the page from the session
The system SHALL open the page in the browser when the developer starts the skill, linked to that session and to the folder it works in.

#### Scenario: First start
- **WHEN** the developer starts the skill in a session working in the folder `storefront`
- **THEN** the page opens in the browser and shows `storefront` as its folder

#### Scenario: Started again
- **WHEN** the developer starts the skill again in the same session
- **THEN** the page of that session is opened again
- **AND** no second page address is created for the session

### Requirement: Wait for work from the page
Once the skill is started, the session SHALL wait for the developer, and a run started in the page MUST begin in that session without anything typed in the terminal.

#### Scenario: Run started from the page
- **WHEN** the session is waiting and the developer starts a run in the page
- **THEN** Claude begins the first step in that session

#### Scenario: Long wait
- **WHEN** the session has been waiting for several hours and the developer starts a run
- **THEN** Claude begins the first step as it would after a short wait

### Requirement: One page per session
Each session SHALL have its own page, which shows only the runs of that session as its current runs. Workflows are common to every session.

#### Scenario: Two sessions in the same folder
- **WHEN** two sessions are started in the same folder and a run is started in the page of the first one
- **THEN** the page of the second session does not show that run as one of its own
- **AND** the titles of the two pages are different

#### Scenario: Shared workflows
- **WHEN** a workflow is created in the page of one session
- **THEN** it is available in the page of the other session

### Requirement: Closing the page loses nothing
The system SHALL keep a run going when its page is closed, and MUST show its current state when the page is opened again.

#### Scenario: Page closed during a run
- **WHEN** the developer closes the page during a run and opens it again later
- **THEN** the run has continued
- **AND** the page shows everything that happened meanwhile

### Requirement: Say when Claude no longer listens
The page SHALL say when the session is open but Claude is no longer waiting for the page or working on a run, and how to resume.

#### Scenario: Wait interrupted in the terminal
- **WHEN** the developer interrupts Claude in the terminal while it waits for the page
- **THEN** the page says that Claude is not listening and to start the skill again

#### Scenario: Listening again
- **WHEN** the developer starts the skill again
- **THEN** the message disappears without reloading the page

### Requirement: Say when the session has ended
When the session ends, the page SHALL say so, keep what it shows readable, and MUST NOT let the developer start or change anything.

#### Scenario: Session closed
- **WHEN** the developer closes the Claude session while the page is open
- **THEN** the page says that the session has ended
- **AND** the actions that start or change something are unavailable

### Requirement: Resume a run from another session
A run in progress when its session ends SHALL be kept as paused, and the developer MUST be able to resume it from a new session in the same folder.

#### Scenario: Paused by the end of the session
- **WHEN** a session ends while a run is on its third step
- **THEN** the run is kept as paused on its third step

#### Scenario: Resumed in a new session
- **WHEN** the developer opens the page from a new session in the same folder and resumes the paused run
- **THEN** Claude continues from the third step in the new session
- **AND** the run becomes a run of that session

#### Scenario: Another folder
- **WHEN** the developer opens the page from a session in another folder
- **THEN** the paused run is not offered there

### Requirement: Reachable only by the developer
The page and its server SHALL be reachable only from the developer's machine, and MUST refuse requests that do not come from the page itself.

#### Scenario: Another machine
- **WHEN** another machine on the network tries to reach the page
- **THEN** it gets no answer

#### Scenario: Another website
- **WHEN** a website open in the same browser sends a request to the server
- **THEN** the request is refused and nothing changes

### Requirement: Run only once the skill is started
The system SHALL run its server only in the sessions where the developer started the skill, and MUST end it with its session.

#### Scenario: Session without the skill
- **WHEN** the developer opens a session where the plugin is installed and does not start the skill
- **THEN** no server is started

#### Scenario: Tool called without the skill
- **WHEN** Claude calls a tool of the plugin before the skill was started
- **THEN** no server is started
- **AND** Claude is told that the developer starts it with the skill

#### Scenario: One server per session
- **WHEN** the skill is started twice in the same session
- **THEN** a single server runs for this session

### Requirement: Leave the terminal free while waiting
While Claude waits for the page, the terminal SHALL stay available to the developer, and what the page asks MUST wake Claude up without anything typed.

#### Scenario: Turn given back
- **WHEN** Claude waits for the page and nothing comes at once
- **THEN** Claude is told to end its turn

#### Scenario: Woken up by the page
- **WHEN** the page asks for something after Claude gave its turn back
- **THEN** Claude receives it as a message
- **AND** this message does not pause the run, as a message typed by the developer does

#### Scenario: Waiting twice
- **WHEN** Claude waits for the page again before the first wait was answered
- **THEN** what the page asks reaches Claude once

### Requirement: Show every session
The page SHALL list the sessions where the skill was started, on every folder of the machine, those that wait for the developer first. Each one MUST show its folder, its worktree if it is in one, and what it is on. The list MUST follow what happens in the other sessions without reloading the page.

#### Scenario: Sessions of the machine
- **WHEN** the skill is started in the folders `storefront` and `billing`, and a run is started in `billing`
- **THEN** the page of `storefront` lists both sessions
- **AND** marks `storefront` as the one of this page
- **AND** shows `billing` in progress, with the title of its run

#### Scenario: Another session waits
- **WHEN** Claude asks a question in the session of `billing`
- **THEN** the page of `storefront` shows `billing` as waiting for the developer
- **AND** the icon of the list counts one session

#### Scenario: Another session ends
- **WHEN** the session of `billing` is closed or killed
- **THEN** it leaves the list in the page of `storefront`

#### Scenario: Session in a worktree
- **WHEN** a session works in the worktree `remove-member` of the repository `meshploy`
- **THEN** the list shows `meshploy` and `remove-member`

#### Scenario: Search in the sessions
- **WHEN** the developer searches a part of the name of a folder or of a worktree
- **THEN** only the sessions with that name are listed

### Requirement: Go to another session
The developer SHALL be able to open the page of another session from the list, in the same tab.

#### Scenario: Another session opened
- **WHEN** the developer chooses `billing` in the page of `storefront`
- **THEN** the page of `billing` replaces it in the same tab
- **AND** the list of the sessions is still open

### Requirement: Stop a session from the page
The developer SHALL be able to stop a session from the list, after a confirmation that says what happens to its run. Claude MUST stay open in its terminal.

#### Scenario: Session stopped
- **WHEN** the developer stops the session of `billing` and confirms
- **THEN** its server ends and it leaves the list
- **AND** its page says that the session has ended
- **AND** its run is kept as paused

#### Scenario: Session kept
- **WHEN** the developer asks to stop a session, then keeps it
- **THEN** nothing changes

#### Scenario: Stopped while Claude works
- **WHEN** a session is stopped while Claude works on a step
- **THEN** Claude can change nothing more and is told to end its turn
- **AND** it can again once the developer writes in the terminal

#### Scenario: Started again after a stop
- **WHEN** the developer starts the skill again in a session that was stopped
- **THEN** its page opens and the paused run can be resumed there
