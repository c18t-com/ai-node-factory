package workflow

import (
	"fmt"
	"path"
	"strings"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
)

// New is a workflow with a start, one step to fill in and an end.
func New() *factoryv1.Workflow {
	return &factoryv1.Workflow{
		Name: "New workflow",
		Steps: []*factoryv1.Step{
			{
				Id: "start", Name: "Request", Position: &factoryv1.Point{X: 52, Y: 0},
				Kind: &factoryv1.Step_Start{Start: &factoryv1.Start{}},
			},
			{
				Id: "first", Name: "First step", Position: &factoryv1.Point{X: 0, Y: 144},
				Kind: &factoryv1.Step_Claude{Claude: &factoryv1.ClaudeStep{}},
			},
			{
				Id: "end", Name: "Done", Position: &factoryv1.Point{X: 52, Y: 364},
				Kind: &factoryv1.Step_End{End: &factoryv1.End{}},
			},
		},
		Links: []*factoryv1.Link{
			{From: "start", Output: "out", To: "first"},
			{From: "first", Output: "out", To: "end"},
		},
	}
}

// Command is something that a workflow lets Claude or the checks run.
type Command struct {
	// Key stays the same when what surrounds the command changes, such as the name of its step.
	Key string
	// Text is what the developer reads before accepting it.
	Text string
	// Free is false for a command that the other settings of its step hold back.
	Free bool
}

// Commands gives those of the checks, those always allowed, and any command at a step that says so.
func Commands(w *factoryv1.Workflow) []Command {
	var all []Command
	add := func(command, text string, free bool) {
		if key := strings.TrimSpace(command); key != "" {
			all = append(all, Command{key, text, free})
		}
	}
	for _, s := range w.GetSteps() {
		for _, c := range s.GetCheck().GetCommands() {
			text := c.GetRun()
			if folder := path.Clean(c.GetFolder()); c.GetFolder() != "" && folder != "." {
				text = fmt.Sprintf("%s (in %s)", text, folder)
			}
			add(c.GetRun(), text, true)
		}
		c := s.GetClaude()
		for _, command := range c.GetAllowedCommands() {
			add(command, command, c.GetCommands() != factoryv1.CommandRule_COMMAND_RULE_REFUSE)
		}
		if c.GetCommands() == factoryv1.CommandRule_COMMAND_RULE_RUN {
			add(anyAt+s.GetId(), fmt.Sprintf("Any command that Claude chooses, at the step %q", s.GetName()),
				c.GetFiles() == factoryv1.FileRule_FILE_RULE_UNSPECIFIED)
		}
	}
	return all
}

const anyAt = "any command at "

// IsAny tells whether a key stands for any command at a step.
func IsAny(key string) bool { return strings.HasPrefix(key, anyAt) }
