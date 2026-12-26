package workflow

import (
	"fmt"
	"path/filepath"
	"slices"
	"strings"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
)

// Find gives a workflow of the machine, or nil when it does not exist.
type Find func(id string) *factoryv1.Workflow

// Problems says what is left to fix before the workflow can be started.
func Problems(w *factoryv1.Workflow, find Find) []*factoryv1.Problem {
	w = Followed(w)
	reached := reachable(w)
	linked := map[string]bool{}
	for _, l := range w.GetLinks() {
		linked[l.GetFrom()+" "+l.GetOutput()] = true
	}
	var all []*factoryv1.Problem
	for _, s := range w.GetSteps() {
		add := func(text string) {
			all = append(all, &factoryv1.Problem{StepId: s.GetId(), Text: text})
		}
		if !reached[s.GetId()] {
			add("Nothing leads here")
		}
		for _, out := range Outputs(s) {
			switch {
			case linked[s.GetId()+" "+out.ID]:
			case out.Name == "":
				add("Leads nowhere")
			default:
				add(fmt.Sprintf("%q leads nowhere", out.Name))
			}
		}
		if text := incomplete(s, find); text != "" {
			add(text)
		}
		if c := s.GetClaude(); c.GetFiles() == factoryv1.FileRule_FILE_RULE_SOME &&
			!slices.ContainsFunc(c.GetPaths(), filled) {
			add("No file or folder is listed")
		}
	}
	return all
}

func reachable(w *factoryv1.Workflow) map[string]bool {
	next := map[string][]string{}
	for _, l := range w.GetLinks() {
		next[l.GetFrom()] = append(next[l.GetFrom()], l.GetTo())
	}
	reached := map[string]bool{}
	var visit func(id string)
	visit = func(id string) {
		if reached[id] {
			return
		}
		reached[id] = true
		for _, to := range next[id] {
			visit(to)
		}
	}
	for _, s := range w.GetSteps() {
		if s.GetStart() != nil {
			visit(s.GetId())
		}
	}
	return reached
}

func filled(s string) bool { return strings.TrimSpace(s) != "" }

// incomplete says which setting is missing, or nothing.
func incomplete(s *factoryv1.Step, find Find) string {
	switch kind := s.GetKind().(type) {
	case *factoryv1.Step_Claude:
		if !filled(kind.Claude.GetInstructions()) {
			return "Claude has no instructions"
		}
		if file := kind.Claude.GetDocument(); filled(file) && !filepath.IsLocal(filepath.FromSlash(file)) {
			return "The file to read is outside the project"
		}
	case *factoryv1.Step_Check:
		commands := kind.Check.GetCommands()
		switch {
		case len(commands) == 0:
			return "No command to run"
		case slices.ContainsFunc(commands, func(c *factoryv1.Command) bool { return !filled(c.GetRun()) }):
			return "A command is empty"
		case !slices.ContainsFunc(commands, func(c *factoryv1.Command) bool { return !c.GetMayFail() }):
			return "Every command may fail, so this check always passes"
		}
	case *factoryv1.Step_Intersection:
		empty := func(p *factoryv1.Path) bool { return !filled(p.GetCondition()) }
		if kind.Intersection.GetDoubt() != factoryv1.Doubt_DOUBT_ALWAYS_ASK &&
			slices.ContainsFunc(kind.Intersection.GetPaths(), empty) {
			return "A path has no condition, so Claude cannot choose it"
		}
	case *factoryv1.Step_RunWorkflow:
		id := kind.RunWorkflow.GetWorkflowId()
		switch {
		case id == "":
			return "No workflow is chosen"
		case find(id) == nil:
			return "The chosen workflow no longer exists"
		case endless(id, find, map[string]bool{}):
			return "This would start the same workflows forever"
		}
	}
	return ""
}

// endless tells whether starting a workflow ends up starting one that is already started. started keeps true for the
// workflows being followed, false for those that are known to end.
func endless(id string, find Find, started map[string]bool) bool {
	if following, known := started[id]; known {
		return following
	}
	started[id] = true
	for _, s := range find(id).GetSteps() {
		if next := s.GetRunWorkflow().GetWorkflowId(); next != "" && endless(next, find, started) {
			return true
		}
	}
	started[id] = false
	return false
}
