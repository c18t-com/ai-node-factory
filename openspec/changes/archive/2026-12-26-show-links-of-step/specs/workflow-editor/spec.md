## ADDED Requirements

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
