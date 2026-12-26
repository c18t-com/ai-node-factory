## ADDED Requirements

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
