# run-view Specification

## Purpose

Shows a run as it happens: what is said, where Claude is on the map, what each step did, and the files written for the developer.

## Requirements

### Requirement: Conversation of a run
The page SHALL show the run as one thread by step, with what Claude says, the answers of the developer, the time, and how many files and commands each step used.

#### Scenario: Step in the thread
- **WHEN** Claude begins a step and says something
- **THEN** the step is added to the thread with its time, followed by what Claude says

#### Scenario: Step done again
- **WHEN** a run comes back to a step it has already done
- **THEN** the step appears a second time, after the later ones

#### Scenario: Reading older messages
- **WHEN** the developer has scrolled up and Claude says something
- **THEN** the thread does not move
- **AND** the page shows that there is something new below

### Requirement: State of each step on the map
The map SHALL show each step as to do, in progress, waiting for the developer, done or not taken, and the path followed so far.

#### Scenario: Moves on
- **WHEN** a step ends and the next one begins
- **THEN** the first is shown as done, the link between them as followed, and the second as in progress

#### Scenario: Path not taken
- **WHEN** an intersection leads to one of its two paths and the run ends
- **THEN** the steps of the other path are shown as not taken

#### Scenario: Live
- **WHEN** Claude begins a step
- **THEN** the map shows it within one second without reloading the page

### Requirement: What Claude is doing
Beside the step in progress, the map SHALL show the current action of Claude and its target.

#### Scenario: Editing a file
- **WHEN** Claude edits `src/cart.ts`
- **THEN** the map shows an edit of `src/cart.ts` beside the step

#### Scenario: Running a command
- **WHEN** Claude runs `npm test`
- **THEN** the map shows that `npm test` is running

### Requirement: Follow Claude
The map SHALL keep the step in progress in view until the developer moves it, and follow again on request.

#### Scenario: Following
- **WHEN** the step in progress changes and the developer has not moved the map
- **THEN** the map moves to the new step

#### Scenario: Moved by the developer
- **WHEN** the developer moves the map and the step changes
- **THEN** the map does not move

#### Scenario: Follow again
- **WHEN** the developer uses Follow Claude
- **THEN** the map moves to the step in progress and follows again

### Requirement: History of a step
Each step SHALL give access to what it did: files read and edited with lines added and removed, and commands with their outcome.

#### Scenario: History opened
- **WHEN** a step edited a file, adding 12 lines and removing 3, and ran a command that failed
- **THEN** its history shows the file with +12 and -3, and the command as failed

#### Scenario: Several visits
- **WHEN** a step was done twice
- **THEN** its history contains the actions of both visits

#### Scenario: Nothing done
- **WHEN** a step did nothing yet
- **THEN** its history says so

### Requirement: Files written for the developer
A file written for the developer SHALL be readable in the page: Markdown laid out, web pages rendered, other files as text.

#### Scenario: Markdown
- **WHEN** the developer opens a Markdown file
- **THEN** it is shown with its titles, lists and tables

#### Scenario: Web page
- **WHEN** the developer opens an HTML file
- **THEN** it is shown as a page

#### Scenario: Back to the map
- **WHEN** the developer closes the file
- **THEN** the map is shown where it was

#### Scenario: File deleted since
- **WHEN** the file was deleted from the project
- **THEN** its last version is still readable and the page says that the file is gone

### Requirement: Files cannot act on the app
A file shown in the page SHALL NOT be able to read the app, answer a request, or send anything to the system.

#### Scenario: Hostile web page
- **WHEN** an HTML file contains a script that tries to approve a waiting request and to read the page
- **THEN** the request still waits and the script reads nothing

#### Scenario: Script in Markdown
- **WHEN** a Markdown file contains a script
- **THEN** the script does not run

### Requirement: Versions of a file
Each version of a file written during a run SHALL be kept, and what is new since the previous one highlighted.

#### Scenario: New version
- **WHEN** Claude writes a second version of a file
- **THEN** the second one is shown with what is new highlighted

#### Scenario: Previous version
- **WHEN** the developer goes back to the first version
- **THEN** the first one is shown as it was

### Requirement: Ask for a change to a file
The developer SHALL be able to ask for a change from the file itself. Claude changes that file only, then goes back to where the run was.

#### Scenario: Step in progress
- **WHEN** the developer asks for a change to a file of the step in progress
- **THEN** Claude receives the request with the name of the file
- **AND** the new version appears in the page

#### Scenario: Step already done
- **WHEN** the step that wrote the file is done and the developer asks for a change
- **THEN** Claude may change that file only
- **AND** the run is on the same step as before once it is done

#### Scenario: Run finished
- **WHEN** the run is finished
- **THEN** asking for a change is not offered

### Requirement: Runs started by a run
A step that starts another workflow SHALL lead to its run, and that run MUST lead back.

#### Scenario: Open the other run
- **WHEN** the developer opens the run started by a step
- **THEN** its conversation and map are shown, with a link back to the first run

#### Scenario: Request in the other run
- **WHEN** the other run waits for the developer
- **THEN** the step that started it is shown as waiting too

### Requirement: Finished run
A finished run SHALL keep its report, conversation, map, histories and files.

#### Scenario: Opened after a restart
- **WHEN** a finished run is opened from a new session in the same folder
- **THEN** all of them are shown as when it ended

#### Scenario: Stopped by the developer
- **WHEN** the developer ended the run early
- **THEN** it is shown as stopped, with the step where it was

### Requirement: Delete a run
The system SHALL delete a run that is not in progress at once, and offer to undo for at least 5 seconds. It MUST NOT delete or change any file of the project.

#### Scenario: Finished run deleted
- **WHEN** the developer deletes a finished run
- **THEN** it disappears at once and an Undo action is shown

#### Scenario: Deletion undone
- **WHEN** the developer clicks Undo
- **THEN** the run is back with everything it had

#### Scenario: Run in progress
- **WHEN** the developer deletes a run in progress
- **THEN** the page asks to confirm that the run will be ended
- **AND** nothing happens until it is confirmed

#### Scenario: Files of the project
- **WHEN** a run that wrote files in the project is deleted
- **THEN** these files are unchanged

### Requirement: Same screen after reloading
The page SHALL show the same run after a reload, at any moment of the run.

#### Scenario: Reloaded during a step
- **WHEN** the page is reloaded while Claude works
- **THEN** the thread, the map, the current action and the open file are the same

#### Scenario: Link with the system cut
- **WHEN** the page loses its link with the system and finds it again
- **THEN** the page says so meanwhile, then shows what happened without a reload

### Requirement: Run on a small screen
On a screen narrower than 1024 pixels, the conversation and the map SHALL both be reachable without anything going past the width of the screen.

#### Scenario: Narrow screen
- **WHEN** a run is opened on a screen 720 pixels wide
- **THEN** the conversation and the map are both visible

### Requirement: Stay smooth on long runs
On a workflow of 105 steps with 500 actions, the page SHALL answer every click within 100 ms and spend at most 16 ms of work per frame while the map moves, on the reference machine.

#### Scenario: New action on a long run
- **WHEN** Claude does one more action in a run with 500 actions
- **THEN** the work to show it is within the limit

#### Scenario: Map moved on a long run
- **WHEN** the map is moved in that run
- **THEN** the median work per frame is within the limit

### Requirement: Texts of Claude laid out
In a run, the page SHALL lay out the Markdown of what Claude says, asks and reports, and keep its line breaks. What the developer writes MUST be shown exactly as written. HTML in a text of Claude MUST NOT run, and its images MUST NOT be loaded.

#### Scenario: Message in Markdown
- **WHEN** the result that Claude gives for a step contains a list, a word in bold and a word between backticks
- **THEN** the thread shows a list, the word in bold and the other one as code, without dashes, asterisks or backticks

#### Scenario: Question in Markdown
- **WHEN** Claude asks a question that contains a word between backticks
- **THEN** the request shows this word as code, without backticks

#### Scenario: Report in Markdown
- **WHEN** a run ends with a report that contains a list
- **THEN** the report shows a list

#### Scenario: Line breaks kept
- **WHEN** Claude says two sentences on two lines, without an empty line between them
- **THEN** they are shown on two lines

#### Scenario: Words of the developer
- **WHEN** the developer writes `**now**` in the message box
- **THEN** the thread shows `**now**` with its asterisks

#### Scenario: Script and image in a message
- **WHEN** a text of Claude contains a script and an image from another site
- **THEN** the script does not run and the image is not requested

### Requirement: Answered command in one line
Once answered, a request for a command SHALL take one line in the thread, with why Claude needed it and the answer, and give access to the exact command.

#### Scenario: Command accepted
- **WHEN** the developer accepts a command of 600 characters
- **THEN** the thread shows on one line why Claude needed it and that it was accepted
- **AND** the command is not visible

#### Scenario: Accepted command opened
- **WHEN** the developer opens this line
- **THEN** the exact command is shown

#### Scenario: Command refused
- **WHEN** the developer refuses a command
- **THEN** its line says that it was refused

#### Scenario: Said what to do instead
- **WHEN** the developer writes what to do instead of a command
- **THEN** its line says that it was not run
- **AND** the message of the developer is visible below it

### Requirement: File shown by Claude
During a run, Claude SHALL be able to show any file of the project, without any setting in the workflow. The file is then kept, versioned and open to requests for changes like a file that a step has to write. A file outside the project or larger than 10 MB MUST be refused, with the reason given to Claude.

#### Scenario: File shown during a step
- **WHEN** Claude shows `report.html` at a step that has no file to write
- **THEN** a card for `report.html` appears in the thread, at this step
- **AND** clicking it opens the file in place of the map

#### Scenario: Shown file changed
- **WHEN** Claude shows `report.md`, then changes it at a later step
- **THEN** the file has two versions, and what is new is highlighted

#### Scenario: Change asked on a shown file
- **WHEN** the developer asks for a change from a file that Claude showed
- **THEN** Claude receives the request with the name of the file

#### Scenario: Claude knows how to show a file
- **WHEN** Claude receives a step
- **THEN** its instructions say how to show a file to the developer

#### Scenario: File outside the project
- **WHEN** Claude shows a file outside the project, directly or through a link
- **THEN** it is refused and nothing appears in the page

#### Scenario: File missing or too large
- **WHEN** Claude shows a file that does not exist, or one larger than 10 MB
- **THEN** it is refused, with the reason
