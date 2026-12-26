## ADDED Requirements

### Requirement: Workflow settings changed by Claude
Claude SHALL be able to read and change the settings of the workflow, so that a wish about every step is one change.

#### Scenario: Wish about every step
- **WHEN** the developer asks for Opus everywhere and Claude sets it for the workflow
- **THEN** the settings of the workflow show Opus
- **AND** one undo restores the previous model
