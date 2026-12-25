package run

import (
	"fmt"
	"slices"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/workflow"
)

// StepStates says where each step stands. state is the one of the whole run.
func StepStates(r *factoryv1.Run, state factoryv1.RunState) map[string]factoryv1.StepState {
	all := map[string]factoryv1.StepState{}
	ahead := map[string]bool{}
	var follow func(id string)
	follow = func(id string) {
		if ahead[id] {
			return
		}
		ahead[id] = true
		for _, l := range r.GetWorkflow().GetLinks() {
			if l.GetFrom() == id {
				follow(l.GetTo())
			}
		}
	}
	at := Current(r)
	if at != nil && !Ended(r) {
		follow(at.GetStep())
	}
	for _, s := range r.GetWorkflow().GetSteps() {
		all[s.GetId()] = factoryv1.StepState_STEP_STATE_NOT_TAKEN
		if ahead[s.GetId()] || at == nil && !Ended(r) {
			all[s.GetId()] = factoryv1.StepState_STEP_STATE_TO_DO
		}
	}
	for _, v := range r.GetVisits() {
		all[v.GetStep()] = factoryv1.StepState_STEP_STATE_DONE
	}
	if at == nil || Ended(r) && !r.GetStopped() {
		return all
	}
	switch state {
	case factoryv1.RunState_RUN_STATE_WAITING:
		all[at.GetStep()] = factoryv1.StepState_STEP_STATE_WAITING
	case factoryv1.RunState_RUN_STATE_WORKING:
		all[at.GetStep()] = factoryv1.StepState_STEP_STATE_WORKING
	default:
		all[at.GetStep()] = factoryv1.StepState_STEP_STATE_PAUSED
	}
	return all
}

// Followed gives the links that the run went through.
func Followed(r *factoryv1.Run) []*factoryv1.Link {
	var all []*factoryv1.Link
	for _, l := range r.GetWorkflow().GetLinks() {
		if slices.ContainsFunc(r.GetVisits(), func(v *factoryv1.Visit) bool {
			return v.GetStep() == l.GetFrom() && v.GetOutput() == l.GetOutput()
		}) {
			all = append(all, l)
		}
	}
	return all
}

// DoingNow is the last action of the step.
func DoingNow(r *factoryv1.Run) *factoryv1.Action {
	actions := Current(r).GetActions()
	if len(actions) == 0 {
		return nil
	}
	return actions[len(actions)-1]
}

const nextShown = 3

// Line fills the steps of a line: those done, the current one, and those that are sure to follow.
func Line(r *factoryv1.Run, line *factoryv1.RunLine) {
	at := Current(r)
	for i, v := range r.GetVisits() {
		name := Step(r, v.GetStep()).GetName()
		if (i < len(r.GetVisits())-1 || Ended(r) && !r.GetStopped()) && !slices.Contains(line.GetDone(), name) {
			line.Done = append(line.GetDone(), name)
		}
	}
	if Ended(r) {
		return
	}
	s := r.GetWorkflow().GetSteps()[0]
	if at != nil {
		s = Step(r, at.GetStep())
		line.Current = s.GetName()
	}
	for range nextShown {
		outputs := workflow.Outputs(s)
		if len(outputs) != 1 {
			line.Paths = uint32(len(outputs))
			return
		}
		for _, l := range r.GetWorkflow().GetLinks() {
			if l.GetFrom() == s.GetId() {
				s = Step(r, l.GetTo())
			}
		}
		line.Next = append(line.GetNext(), s.GetName())
	}
}

// Asked says in a few words what waits for the developer.
func Asked(a *factoryv1.Ask) string {
	switch kind := a.GetKind().(type) {
	case *factoryv1.Ask_Question:
		return kind.Question.GetText()
	case *factoryv1.Ask_Command:
		return "Wants to run " + kind.Command.GetCommand()
	case *factoryv1.Ask_Hesitation:
		return "Hesitates between paths"
	case *factoryv1.Ask_Approval:
		return "Needs your approval"
	case *factoryv1.Ask_Stuck:
		return kind.Stuck.GetTitle()
	case *factoryv1.Ask_Loop:
		return fmt.Sprintf("Came here %d times", kind.Loop.GetTimes())
	default:
		return ""
	}
}
