package workflow

import (
	"fmt"
	"path"
	"slices"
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

// FreeCommands gives what can run without asking: the commands of the checks, those always allowed, and any command at
// a step that says so.
func FreeCommands(w *factoryv1.Workflow) []string {
	var all []string
	add := func(command string) {
		if strings.TrimSpace(command) != "" && !slices.Contains(all, command) {
			all = append(all, command)
		}
	}
	for _, s := range w.GetSteps() {
		for _, c := range s.GetCheck().GetCommands() {
			command := c.GetRun()
			if folder := path.Clean(c.GetFolder()); c.GetFolder() != "" && folder != "." {
				command = fmt.Sprintf("%s (in %s)", command, folder)
			}
			add(command)
		}
		c := s.GetClaude()
		if c.GetCommands() == factoryv1.CommandRule_COMMAND_RULE_REFUSE {
			continue
		}
		for _, command := range c.GetAllowedCommands() {
			add(command)
		}
		if c.GetCommands() == factoryv1.CommandRule_COMMAND_RULE_RUN &&
			c.GetFiles() == factoryv1.FileRule_FILE_RULE_UNSPECIFIED {
			add(fmt.Sprintf("Any command that Claude chooses, at the step %q", s.GetName()))
		}
	}
	return all
}
