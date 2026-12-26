## ADDED Requirements

### Requirement: Answers of Claude laid out
The page SHALL lay out the Markdown of the answers of Claude about a workflow, with the same rules as in a run.

#### Scenario: Answer in Markdown
- **WHEN** Claude answers about a workflow with a list and a word between backticks
- **THEN** the conversation shows a list and the word as code, without dashes or backticks
