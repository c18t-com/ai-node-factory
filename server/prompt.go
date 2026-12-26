package main

import (
	"fmt"
	"slices"
	"strings"

	"google.golang.org/protobuf/proto"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/workflow"
)

// format tells Claude how the steps are written. A test checks that no setting is missing.
const format = `Each step has an id, a name, maybe a note for the people who read the workflow, and exactly one kind with its settings. Leave out the settings that are not needed.

- "start": {"mentions": [what a request should mention]}. There is exactly one, already there.
- "claude": Claude does something. Output: out.
  - "instructions": what to do, written to Claude.
  - "conditions": [conditions to meet before moving on]
  - "document": the path of a file that this step writes for the developer to read
  - "noQuestions": true to never ask the developer, false to allow it
  - "commands": "COMMAND_RULE_RUN" to run any command without asking, "COMMAND_RULE_REFUSE" for none, "COMMAND_RULE_ASK" to ask for each one
  - "allowedCommands": [commands that never need asking]
  - "files": "FILE_RULE_SOME" for those in "paths" only, "FILE_RULE_NONE" for none, "FILE_RULE_ANY" for any
  - "paths": [files and folders that may change]
  - "model": "MODEL_OPUS", "MODEL_SONNET", "MODEL_HAIKU", or "MODEL_SESSION" for the one of the session
  - "effort": "EFFORT_LOW", "EFFORT_MEDIUM", "EFFORT_HIGH", or "EFFORT_SESSION" for the one of the session
  - "freshMemory": true to start with the last result only, for example to review with a fresh eye, false to keep the whole conversation
  - "skills": [names of skills to use]
- "check": commands decide, without Claude. Outputs: pass, fail. The failure usually leads back to the step that fixes it.
  - "commands": [{"name", "run": the command, "folder", "mayFail": true when its failure does not count, "minutes": time limit}]
  - "order": "ORDER_ALL" to run them all, "ORDER_TOGETHER" for all at the same time. They stop at the first failure otherwise.
  - "attempts": how many failures before asking the developer, 3 by default
  - "goOnAnyway": true to go on after the last attempt instead of asking
  - "fullOutput": true to give the whole output to Claude
- "intersection": Claude chooses a path. Its outputs are the ids of its paths.
  - "paths": [{"id", "name", "condition": when to take it}], two or more
  - "doubt": "DOUBT_CLOSEST" to take the closest path when Claude hesitates, "DOUBT_ALWAYS_ASK" to always ask. The developer is asked only in doubt otherwise.
  - "strict": true when several clues must agree
  - "fallback": the id of the path taken when no condition fits
  - "advice": what applies to every path
  - "looksAt": ["SOURCE_REQUEST", "SOURCE_PREVIOUS_RESULT", "SOURCE_FILES"]
- "approval": the run stops until the developer approves. Outputs: approved, changes. Changes usually lead back to the step to do again.
  - "message": what the developer has to look at
  - "shows": ["SHOWN_SUMMARY", "SHOWN_FILES", "SHOWN_PREVIEW"]
  - "checklist": [points to tick before approving]
  - "needsReason": true to ask why
- "runWorkflow": {"workflowId", "request": empty for the current one, "doNotWait": true to go on at once}. Output: out.
- "end": {"report": what the final report contains}. No output. There can be several.

The "settings" of the workflow are written like those of a Claude step, without instructions, conditions nor document. Every Claude step follows them, except for what it sets itself. Commands and skills add up. Without any, Claude asks before each command, may change any file, may ask questions, and works with the model, the effort and the memory of the session. When a wish is about every step, change them with settings, not each step.

Every output leads to one step, and every step can be reached from the start.`

// questionText is what Claude receives with a message about a workflow.
func (a *app) questionText(q *question) (string, error) {
	view, _, err := a.library.Get(q.workflow)
	if err != nil {
		return "", err
	}
	said, err := a.library.Conversation(q.workflow)
	if err != nil {
		return "", err
	}
	shown := proto.CloneOf(view.Workflow)
	shown.Id, shown.Groups = "", nil
	for _, s := range shown.GetSteps() {
		s.Position = nil
	}
	now, err := workflow.Encode(shown)
	if err != nil {
		return "", err
	}
	var text strings.Builder
	part := func(title, content string) { fmt.Fprintf(&text, "## %s\n\n%s\n\n", title, content) }
	text.WriteString("# The developer writes about a workflow\n\nThey see it in the page, not in the terminal. " +
		"Answer by calling change_workflow with message: " + q.message.GetId() + ".\n\n")
	part("Message", q.message.GetText())
	if step := q.message.GetStep(); step != "" {
		part("What it is about", fmt.Sprintf("The step %q, whose id is %s.", q.message.GetStepName(), step))
	}
	if earlier := said[:max(0, len(said)-1)]; len(earlier) > 0 {
		var lines []string
		for _, m := range earlier {
			who := "Developer"
			if m.GetAnswer() {
				who = "You"
			}
			lines = append(lines, who+": "+m.GetText())
		}
		part("Said before", strings.Join(lines, "\n\n"))
	}
	part("The workflow now", "```json\n"+string(now)+"\n```")
	if others := a.others(q.workflow); others != "" {
		part("Other workflows that a step can run", others)
	}
	part("How steps are written", format)
	part(
		"Rules",
		`- Change only what the message asks for. Everything that you do not name stays as it is, the developer may have written it.
- When you are not sure what they want, change nothing: call change_workflow with your question as the answer.
- Tests, lint and builds are checks: read the project to find their commands. Without any, let a Claude step do it and say so.
- When you add a step between two others, link both sides. When you remove one, link what is around it.
- Do not change any file nor run any command: only this workflow may change.
- Keep the answer to one or two sentences, in the language of the message. The page lists the steps that changed.`,
	)
	return strings.TrimSpace(text.String()), nil
}

func (a *app) others(id string) string {
	all, _, err := a.library.List()
	if err != nil {
		return ""
	}
	var lines []string
	for _, v := range all {
		if v.Workflow.GetId() != id && len(v.Problems) == 0 {
			lines = append(lines, fmt.Sprintf("- %s: %q", v.Workflow.GetId(), v.Workflow.GetName()))
		}
	}
	return strings.Join(lines, "\n")
}

// newCommands gives what a change lets run without asking.
func newCommands(before, now *factoryv1.Workflow) (all []string) {
	old := workflow.Commands(before)
	for _, c := range workflow.Commands(now) {
		if c.Free && !slices.Contains(old, c) && !slices.Contains(all, c.Text) {
			all = append(all, c.Text)
		}
	}
	return all
}
