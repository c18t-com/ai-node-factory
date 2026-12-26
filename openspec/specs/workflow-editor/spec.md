# workflow-editor Specification

## Purpose

Lets the developer draw a workflow on a canvas: add, link, set, move and find steps, with the mouse or the keyboard, and undo any change.

## Requirements

### Requirement: Add a step
The editor SHALL offer every kind of step except the start, to drag onto the canvas or to click to add it in the middle of the view.

#### Scenario: Dragged
- **WHEN** the developer drags Check from the palette onto the canvas
- **THEN** a check is added where it was dropped

#### Scenario: Clicked
- **WHEN** the developer clicks Check in the palette
- **THEN** a check is added in the middle of the view

#### Scenario: Two clicks
- **WHEN** the developer clicks Check twice
- **THEN** two checks are added and neither fully covers the other

### Requirement: Insert a step on a link
A step dropped or added on a link SHALL be placed between the two steps of that link.

#### Scenario: Dropped on a link
- **WHEN** a step is dropped on the link from A to B
- **THEN** A leads to the new step, and the first output of the new step leads to B

#### Scenario: Added from a link
- **WHEN** the developer uses the add action of the link from A to B and chooses a kind
- **THEN** a step of that kind is placed between A and B in the same way

### Requirement: Create a step from a link in the void
When a link is dropped on an empty place, the editor SHALL offer the kinds of steps and create the chosen one already linked.

#### Scenario: Kind chosen
- **WHEN** the developer drops a link from A on an empty place and chooses Claude step
- **THEN** a Claude step is created there and A leads to it

#### Scenario: Given up
- **WHEN** the developer closes the choice without choosing
- **THEN** no step and no link are created

### Requirement: Link two steps
The editor SHALL link an output to a step when it is dropped anywhere on that step. A step MUST NOT lead to itself.

#### Scenario: Dropped on the card
- **WHEN** a link from A is dropped in the middle of the card of B
- **THEN** A leads to B

#### Scenario: Dropped on itself
- **WHEN** a link from A is dropped on A
- **THEN** no link is created

### Requirement: Change or remove a link
The end of a link SHALL be movable to another step, and a link can be removed.

#### Scenario: End moved
- **WHEN** the end of the link from A to B is dragged to C
- **THEN** A leads to C and no longer to B

#### Scenario: Link removed
- **WHEN** the developer removes the link from A to B
- **THEN** A no longer leads to B and both steps remain

### Requirement: Link without a mouse
The settings of a step SHALL let the developer choose where each of its outputs leads.

#### Scenario: Chosen in the settings
- **WHEN** the developer chooses B for the output Passes of a check with the keyboard only
- **THEN** Passes leads to B on the canvas

#### Scenario: Emptied in the settings
- **WHEN** the developer chooses that Passes leads nowhere
- **THEN** the link is removed

### Requirement: Settings of a step
Selecting one step SHALL open its settings beside the canvas. A change shows on the canvas at once.

#### Scenario: One step selected
- **WHEN** the developer clicks a step
- **THEN** its settings are shown

#### Scenario: Renamed
- **WHEN** the developer types a new name in the settings
- **THEN** the card shows the new name while typing

#### Scenario: Several steps selected
- **WHEN** two steps are selected
- **THEN** no settings are shown

### Requirement: Act on several steps
The editor SHALL let the developer select several steps and move, duplicate or delete them together. The start MUST NOT be duplicated or deleted.

#### Scenario: Moved together
- **WHEN** two selected steps are dragged
- **THEN** both move by the same distance

#### Scenario: Duplicated
- **WHEN** the developer duplicates a selected step
- **THEN** a copy with the same settings is added next to it, without links

#### Scenario: Start selected with others
- **WHEN** the start and a step are selected and the developer deletes the selection
- **THEN** the step is deleted and the start remains

### Requirement: Delete a step
Deleting a step SHALL remove its links and MUST NOT link its neighbours together.

#### Scenario: In the middle
- **WHEN** A leads to B, B leads to C, and B is deleted
- **THEN** A leads nowhere and is reported as to fix

### Requirement: Tidy the canvas
The editor SHALL arrange every step so that none covers another, without changing links or settings.

#### Scenario: Tidied
- **WHEN** steps cover each other and the developer uses Tidy
- **THEN** no step covers another
- **AND** links and settings are the same as before

### Requirement: Undo and redo
The editor SHALL undo and redo every change to a workflow, whatever its origin. A gesture, or a series of keystrokes in one field, MUST count as one change.

#### Scenario: Each kind of change
- **WHEN** a step is added, moved, set, linked, duplicated or deleted, or a group is changed, and the developer undoes it
- **THEN** the workflow is exactly as before the change

#### Scenario: Redone
- **WHEN** the developer redoes the change
- **THEN** the workflow is exactly as after the change

#### Scenario: Typing
- **WHEN** the developer types ten letters in one field and undoes once
- **THEN** the ten letters are gone

#### Scenario: New change after an undo
- **WHEN** the developer undoes a change and makes another one
- **THEN** there is nothing left to redo

#### Scenario: Editor left
- **WHEN** the developer opens another workflow and comes back
- **THEN** there is nothing to undo

### Requirement: Move around the canvas
The editor SHALL let the developer zoom, move the view, see everything at once and use a small map.

#### Scenario: See everything
- **WHEN** the developer asks to see everything
- **THEN** every step is within the view

#### Scenario: Small map
- **WHEN** the developer drags the frame of the small map
- **THEN** the view follows

#### Scenario: Seen from far
- **WHEN** the developer zooms out until the text of the cards is unreadable
- **THEN** each card shows only its name, in large letters

### Requirement: Find a step
The editor SHALL find a step by its name and bring it into the part of the canvas that is not covered by a panel.

#### Scenario: Found
- **WHEN** the developer searches for "review" and chooses a step
- **THEN** the step is selected and entirely visible

#### Scenario: Not found
- **WHEN** no step has that name
- **THEN** the search says so

### Requirement: Go to a problem
The editor SHALL show how many problems the workflow has and lead to the step of each one.

#### Scenario: Two problems
- **WHEN** a workflow has two problems
- **THEN** the top of the page shows "2 to fix"

#### Scenario: Problem chosen
- **WHEN** the developer chooses a problem in the list
- **THEN** its step is selected and entirely visible

#### Scenario: Problem solved
- **WHEN** the developer solves the last problem
- **THEN** the count disappears and the workflow can be run

### Requirement: Everything with the keyboard
Adding, selecting, setting, moving, linking, deleting, undoing and finding a step SHALL be possible with the keyboard alone.

#### Scenario: Workflow built with the keyboard
- **WHEN** the developer builds a workflow of three linked steps without the mouse
- **THEN** the workflow has no problem and can be run

#### Scenario: Typing is not a shortcut
- **WHEN** the developer presses the delete key in a text field
- **THEN** text is deleted and the step remains

### Requirement: Small screens
On a screen narrower than 1024 pixels, panels SHALL open over the canvas and be closable.

#### Scenario: Settings on a small screen
- **WHEN** a step is selected on a screen 720 pixels wide
- **THEN** its settings cover part of the canvas and can be closed
- **AND** nothing goes past the width of the screen

### Requirement: Stay smooth on large workflows
On a workflow of 105 steps, the editor SHALL answer every click within 100 ms and spend at most 16 ms of work per frame while a step or the view is moved, on the reference machine.

#### Scenario: Step moved
- **WHEN** a step is moved in a workflow of 105 steps
- **THEN** the median work per frame is within the limit

#### Scenario: Group folded
- **WHEN** a group is folded in a workflow of 105 steps
- **THEN** the first change on screen comes within 100 ms

#### Scenario: Only what is visible
- **WHEN** a workflow of 105 steps is open and 10 steps are in view
- **THEN** steps far outside the view are not drawn

### Requirement: Show the links of a step
Selecting a step SHALL highlight every link that arrives at it or leaves it, and only those. When the step is inside a folded group, the links of the group are highlighted instead. The highlight MUST go away when the step is no longer selected.

#### Scenario: Links of the selected step
- **WHEN** A leads to B, B leads to C, C leads to D, and the developer clicks B
- **THEN** the links from A to B and from B to C are highlighted
- **AND** the link from C to D is not

#### Scenario: Links of several steps
- **WHEN** A leads to B, B leads to C, C leads to D, D leads to E, and the developer selects A and B
- **THEN** the links from A to B and from B to C are highlighted
- **AND** the links from C to D and from D to E are not

#### Scenario: Step inside a folded group
- **WHEN** A leads to B, B leads to C, B is selected, and the developer folds the group of B
- **THEN** the link that arrives at the group and the one that leaves it are highlighted

#### Scenario: Selection left
- **WHEN** a step is selected and the developer clicks an empty place of the canvas
- **THEN** no link is highlighted

### Requirement: Highlighted links in front
A highlighted link SHALL be drawn above the links that are not highlighted, and the link under the pointer above every other link. A highlighted link MUST NOT be drawn above the card of a step.

#### Scenario: Pointed at under another link
- **WHEN** two links cross and the developer points at the one below, away from the crossing
- **THEN** this link is above the other one where they cross

#### Scenario: Step selected under another link
- **WHEN** two links cross and the developer selects the step that the one below leaves
- **THEN** this link is above the other one where they cross

#### Scenario: Pointed at over the links of the selected step
- **WHEN** a link of the selected step crosses another link and the developer points at the other one, away from the crossing
- **THEN** the link pointed at is above the link of the selected step where they cross

#### Scenario: Card kept in front
- **WHEN** a highlighted link passes where the card of a step is
- **THEN** the card is above the link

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
