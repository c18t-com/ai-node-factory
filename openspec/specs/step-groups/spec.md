# step-groups Specification

## Purpose

Lets the developer gather steps in named groups that fold into one card, to keep a large workflow readable without changing what Claude does.

## Requirements

### Requirement: Groups only change the drawing
A group SHALL have no effect on what Claude receives or on the path of a run.

#### Scenario: Same steps with or without groups
- **WHEN** the same workflow is run with and without groups, with the same answers
- **THEN** Claude receives exactly the same steps in the same order

### Requirement: Create a group
The editor SHALL create a group from the selected steps, or an empty one from the palette, and let the developer name it.

#### Scenario: From selected steps
- **WHEN** three steps are selected and the developer uses Group
- **THEN** the three steps are inside a new group whose name can be typed at once

#### Scenario: Empty group
- **WHEN** the developer adds a group from the palette
- **THEN** an empty group is on the canvas

### Requirement: One group per step
A step SHALL belong to one group at most, and a group MUST NOT contain another group.

#### Scenario: Already in a group
- **WHEN** a step of group A is selected with others and the developer uses Group
- **THEN** the step is in the new group and no longer in A

### Requirement: Put a step in a group or take it out
A step dropped on a group SHALL join it, folded or not. A step dropped outside the frame of its group MUST leave it.

#### Scenario: Dropped in an open group
- **WHEN** a step is dropped on an open group
- **THEN** the group contains the step

#### Scenario: Dropped on a folded group
- **WHEN** a step is dropped on a folded group
- **THEN** the group contains the step and its count goes up by one

#### Scenario: Target shown
- **WHEN** a step is held over a group
- **THEN** the frame of the group is highlighted before the step is dropped

#### Scenario: Taken out
- **WHEN** a step is dragged out of the frame of its group and dropped
- **THEN** the group no longer contains the step

### Requirement: The frame fits its steps
The frame of an open group SHALL surround all its steps at any time, and an empty group keeps a frame.

#### Scenario: Step moved inside
- **WHEN** a step is moved near the edge of its group
- **THEN** the frame grows to surround it

#### Scenario: Step deleted
- **WHEN** the lowest step of a group is deleted
- **THEN** the frame shrinks to the remaining steps

#### Scenario: Step grows during a run
- **WHEN** a step of a group grows during a run
- **THEN** the step is entirely inside the frame

### Requirement: Frames never cover what is below
When a frame grows, what is below it SHALL move down, in the editor and during a run.

#### Scenario: Growth during a run
- **WHEN** a step grows during a run and its frame reaches what is below
- **THEN** what is below moves down
- **AND** no frame covers another frame or a step outside it

### Requirement: Fold a group
A folded group SHALL be one card with its name, its number of steps and their kinds. Links entering and leaving the group stay visible, and what is below moves up.

#### Scenario: Folded
- **WHEN** a group of 7 steps is folded
- **THEN** one card shows its name and "7 steps"
- **AND** the links between the group and the other steps are drawn to the card

#### Scenario: Gap closed
- **WHEN** a group with steps below it is folded
- **THEN** the steps below move up

### Requirement: Unfold a group
Unfolding a group SHALL put everything back where it was, except what the developer moved meanwhile.

#### Scenario: Folded then unfolded
- **WHEN** a group is folded then unfolded
- **THEN** every step has the position it had before

#### Scenario: Step added while folded
- **WHEN** a step was dropped on the folded group
- **THEN** once unfolded, the step is inside the frame and covers no other step

### Requirement: Keep the state of a group
The name, the steps and the folded state of a group SHALL be saved with the workflow.

#### Scenario: Opened again
- **WHEN** a group is folded, and the workflow is opened again in a new session
- **THEN** the group is folded

### Requirement: Move a group
Moving a group SHALL move all its steps with it, folded or not.

#### Scenario: Moved open
- **WHEN** an open group is dragged
- **THEN** its steps move by the same distance

#### Scenario: Moved folded
- **WHEN** a folded group is dragged and then unfolded
- **THEN** its steps are inside its frame at the new place

### Requirement: Ungroup
Ungrouping SHALL remove the frame and keep every step and link.

#### Scenario: Ungrouped
- **WHEN** the developer uses Ungroup
- **THEN** the group is gone and its steps and links remain

#### Scenario: Ungrouped while folded
- **WHEN** the developer ungroups a folded group
- **THEN** its steps are visible again and cover no other step

### Requirement: Groups during a run
During a run, a folded group SHALL show whether Claude is inside, waits for the developer, or is done. Folding there MUST NOT change the workflow.

#### Scenario: Claude inside
- **WHEN** Claude works on a step of a folded group
- **THEN** the card shows that work is in progress and on which step

#### Scenario: Developer needed inside
- **WHEN** a step of a folded group waits for the developer
- **THEN** the card says "Waiting for you"
- **AND** the request is in the conversation

#### Scenario: Folded in a run only
- **WHEN** the developer folds a group in a run
- **THEN** the group is still open in the workflow
