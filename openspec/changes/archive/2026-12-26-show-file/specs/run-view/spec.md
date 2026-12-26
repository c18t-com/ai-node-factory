## ADDED Requirements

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
