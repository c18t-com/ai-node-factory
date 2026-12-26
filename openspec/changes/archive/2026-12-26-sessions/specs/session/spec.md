## ADDED Requirements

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
