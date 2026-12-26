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
	// Key tells what is accepted. It stays the same when the name of the step changes.
	Key string
	// Runs is the command itself, wherever it runs. It is empty for any command.
	Runs string
	// Text is what the developer reads before accepting it.
	Text string
	// Free is false for a command that the other settings of its step hold back.
	Free bool
}

// Commands gives those of the checks, those always allowed, and any command at a step that says so.
func Commands(w *factoryv1.Workflow) []Command {
	w = Followed(w)
	var all []Command
	add := func(command, folder string, free bool) {
		runs, text := strings.TrimSpace(command), command
		if runs == "" {
			return
		}
		if folder = path.Clean(folder); folder != "." {
			text = fmt.Sprintf("%s (in %s)", command, folder)
		}
		all = append(all, Command{Key: "in " + folder + "\n" + runs, Runs: runs, Text: text, Free: free})
	}
	for _, s := range w.GetSteps() {
		for _, c := range s.GetCheck().GetCommands() {
			add(c.GetRun(), c.GetFolder(), true)
		}
		c := s.GetClaude()
		for _, command := range c.GetAllowedCommands() {
			add(command, "", c.GetCommands() != factoryv1.CommandRule_COMMAND_RULE_REFUSE)
		}
		if c.GetCommands() == factoryv1.CommandRule_COMMAND_RULE_RUN {
			all = append(all, Command{
				Key:  "any at " + s.GetId(),
				Text: fmt.Sprintf("Any command that Claude chooses, at the step %q", s.GetName()),
				Free: c.GetFiles() == factoryv1.FileRule_FILE_RULE_UNSPECIFIED,
			})
		}
	}
	return all
}
