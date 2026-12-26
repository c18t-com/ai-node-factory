package workflow

import (
	"cmp"
	"slices"

	"google.golang.org/protobuf/proto"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
)

// Followed gives a workflow whose Claude steps hold the settings that they follow. The usual choices are left unset.
func Followed(w *factoryv1.Workflow) *factoryv1.Workflow {
	w = proto.CloneOf(w)
	for _, s := range w.GetSteps() {
		if c := s.GetClaude(); c != nil {
			follow(c, w.GetSettings())
		}
	}
	w.Settings = nil
	return w
}

// Uses gives the settings of each Claude step, without its work.
func Uses(w *factoryv1.Workflow) map[string]*factoryv1.ClaudeStep {
	all := map[string]*factoryv1.ClaudeStep{}
	for _, s := range Followed(w).GetSteps() {
		if c := s.GetClaude(); c != nil {
			all[s.GetId()] = cmp.Or(OnlySettings(c), &factoryv1.ClaudeStep{})
		}
	}
	return all
}

// OnlySettings gives what every step can share, or nil when all of it is usual.
func OnlySettings(c *factoryv1.ClaudeStep) *factoryv1.ClaudeStep {
	c = proto.CloneOf(c)
	c.Instructions, c.Conditions, c.Document = "", nil, ""
	follow(c, nil)
	if proto.Size(c) == 0 {
		return nil
	}
	return c
}

func follow(c, all *factoryv1.ClaudeStep) {
	if c.GetCommands() == factoryv1.CommandRule_COMMAND_RULE_UNSPECIFIED {
		c.Commands = all.GetCommands()
	}
	if c.GetCommands() == factoryv1.CommandRule_COMMAND_RULE_ASK {
		c.Commands = factoryv1.CommandRule_COMMAND_RULE_UNSPECIFIED
	}
	if c.GetFiles() == factoryv1.FileRule_FILE_RULE_UNSPECIFIED && all != nil {
		c.Files, c.Paths = all.GetFiles(), slices.Clone(all.GetPaths())
	}
	if c.GetFiles() == factoryv1.FileRule_FILE_RULE_ANY {
		c.Files = factoryv1.FileRule_FILE_RULE_UNSPECIFIED
	}
	if c.GetModel() == factoryv1.Model_MODEL_UNSPECIFIED {
		c.Model = all.GetModel()
	}
	if c.GetModel() == factoryv1.Model_MODEL_SESSION {
		c.Model = factoryv1.Model_MODEL_UNSPECIFIED
	}
	if c.GetEffort() == factoryv1.Effort_EFFORT_UNSPECIFIED {
		c.Effort = all.GetEffort()
	}
	if c.GetEffort() == factoryv1.Effort_EFFORT_SESSION {
		c.Effort = factoryv1.Effort_EFFORT_UNSPECIFIED
	}
	if c.NoQuestions == nil && all != nil {
		c.NoQuestions = all.NoQuestions
	}
	if c.FreshMemory == nil && all != nil {
		c.FreshMemory = all.FreshMemory
	}
	c.AllowedCommands = together(all.GetAllowedCommands(), c.GetAllowedCommands())
	c.Skills = together(all.GetSkills(), c.GetSkills())
}

func together(all, own []string) []string {
	return slices.Concat(
		all,
		slices.DeleteFunc(slices.Clone(own), func(s string) bool { return slices.Contains(all, s) }),
	)
}
