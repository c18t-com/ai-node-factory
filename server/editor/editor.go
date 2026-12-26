// Package editor changes workflows, for the developer and for Claude.
package editor

import (
	"crypto/rand"
	"slices"

	"google.golang.org/protobuf/proto"

	"github.com/c18t-com/ai-node-factory/server/canvas"
	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/workflow"
)

const (
	errNoStep  workflow.Refusal = "This step no longer exists."
	errNoGroup workflow.Refusal = "This group no longer exists."
	errStart   workflow.Refusal = "A workflow has one starting point only."
	errToStart workflow.Refusal = "Nothing can lead to the start."
	errItself  workflow.Refusal = "A step cannot lead to itself."
	errOutput  workflow.Refusal = "This way out no longer exists."
	errKind    workflow.Refusal = "A step cannot change its kind."
	errNothing workflow.Refusal = "There is nothing to change."
)

const (
	// aside keeps a step from being hidden by one that has the same place.
	aside = 24
	// room is what a step needs above and below it on a link.
	room = 72
)

// Apply makes one change to a workflow, and gives the steps or the group that it added.
func Apply(w *factoryv1.Workflow, e *factoryv1.Edit) (added []string, err error) {
	if !workflow.Known(e) {
		return nil, errNothing
	}
	switch change := e.GetChange().(type) {
	case *factoryv1.Edit_Rename:
		if change.Rename.Name != nil {
			w.Name = change.Rename.GetName()
		}
		if change.Rename.Description != nil {
			w.Description = change.Rename.GetDescription()
		}
	case *factoryv1.Edit_AddStep:
		return add(w, change.AddStep)
	case *factoryv1.Edit_SetStep:
		return nil, set(w, change.SetStep)
	case *factoryv1.Edit_SetSettings:
		w.Settings = workflow.OnlySettings(change.SetSettings)
	case *factoryv1.Edit_Link:
		return nil, link(w, change.Link)
	case *factoryv1.Edit_Remove:
		remove(w, change.Remove.GetIds())
	case *factoryv1.Edit_Duplicate:
		return duplicate(w, change.Duplicate.GetIds()), nil
	case *factoryv1.Edit_Move:
		canvas.Move(w, change.Move.GetPlaces())
	case *factoryv1.Edit_Tidy:
		canvas.Tidy(w)
	case *factoryv1.Edit_AddGroup:
		id := rand.Text()
		steps := slices.DeleteFunc(slices.Clone(change.AddGroup.GetSteps()), func(id string) bool {
			return workflow.Step(w, id) == nil
		})
		canvas.Group(w, id, steps, change.AddGroup.GetAt())
		return []string{id}, nil
	case *factoryv1.Edit_SetGroup:
		return nil, setGroup(w, change.SetGroup)
	case *factoryv1.Edit_Ungroup:
		canvas.Ungroup(w, change.Ungroup)
	default:
		return nil, errNothing
	}
	return nil, nil
}

// usual gives the settings of a new step.
func usual(s *factoryv1.Step) {
	name := ""
	switch kind := s.GetKind().(type) {
	case *factoryv1.Step_Claude:
		name = "New step"
	case *factoryv1.Step_Intersection:
		name = "Which way?"
		if len(kind.Intersection.GetPaths()) == 0 {
			kind.Intersection.Paths = []*factoryv1.Path{
				{Id: rand.Text(), Name: "First path"}, {Id: rand.Text(), Name: "Second path"},
			}
		}
		if len(kind.Intersection.GetLooksAt()) == 0 {
			kind.Intersection.LooksAt = []factoryv1.Source{factoryv1.Source_SOURCE_REQUEST}
		}
	case *factoryv1.Step_Check:
		name = "Check"
		if kind.Check.GetAttempts() == 0 {
			kind.Check.Attempts = 3
		}
		if len(kind.Check.GetCommands()) == 0 {
			kind.Check.Commands = []*factoryv1.Command{{Id: rand.Text(), Name: "Tests", Run: "npm test"}}
		}
	case *factoryv1.Step_Approval:
		name = "Your approval"
		if proto.Size(kind.Approval) == 0 {
			kind.Approval.Shows = []factoryv1.Shown{factoryv1.Shown_SHOWN_SUMMARY, factoryv1.Shown_SHOWN_FILES}
		}
	case *factoryv1.Step_RunWorkflow:
		name = "Run a workflow"
	case *factoryv1.Step_End:
		name = "Done"
	}
	if s.GetName() == "" {
		s.Name = name
	}
}

func add(w *factoryv1.Workflow, a *factoryv1.AddStep) ([]string, error) {
	s := proto.CloneOf(a.GetStep())
	if s.GetKind() == nil {
		return nil, errNothing
	}
	if s.GetStart() != nil {
		return nil, errStart
	}
	if s.GetId() == "" || workflow.Step(w, s.GetId()) != nil {
		s.Id = rand.Text()
	}
	usual(s)
	from, on := a.GetAfter(), a.GetOn()
	var next string
	if on != nil {
		from = on
		i := slices.IndexFunc(w.GetLinks(), func(l *factoryv1.Link) bool {
			return l.GetFrom() == on.GetStep() && l.GetOutput() == on.GetOutput()
		})
		if i < 0 {
			return nil, errOutput
		}
		next = w.GetLinks()[i].GetTo()
		s.Position = between(w, on.GetStep(), next, s)
	}
	if s.GetPosition() == nil {
		s.Position = beside(w, from.GetStep())
	}
	for slices.ContainsFunc(w.GetSteps(), func(other *factoryv1.Step) bool {
		return other.GetPosition().GetX() == s.GetPosition().GetX() &&
			other.GetPosition().GetY() == s.GetPosition().GetY()
	}) {
		s.Position.X += aside
		s.Position.Y += aside
	}
	w.Steps = append(w.GetSteps(), s)
	// Where it is dropped decides its group.
	canvas.Move(w, map[string]*factoryv1.Point{s.GetId(): s.GetPosition()})
	if from != nil {
		if err := link(w, &factoryv1.Link{From: from.GetStep(), Output: from.GetOutput(), To: s.GetId()}); err != nil {
			return nil, err
		}
	}
	if outputs := workflow.Outputs(s); next != "" && len(outputs) > 0 {
		if err := link(w, &factoryv1.Link{From: s.GetId(), Output: outputs[0].ID, To: next}); err != nil {
			return nil, err
		}
	}
	return []string{s.GetId()}, nil
}

// between gives the place of a step on a link, and makes room for it.
func between(w *factoryv1.Workflow, from, to string, s *factoryv1.Step) *factoryv1.Point {
	above, below := workflow.Step(w, from), workflow.Step(w, to)
	aboveWidth, aboveHeight := canvas.Size(above)
	width, height := canvas.Size(s)
	middle := above.GetPosition().GetX() + aboveWidth/2
	place := &factoryv1.Point{X: middle - width/2, Y: above.GetPosition().GetY() + aboveHeight + room}
	top := below.GetPosition().GetY()
	// A link that goes back up has nothing below to move.
	if short := place.GetY() + height + room - top; short > 0 && top > above.GetPosition().GetY() {
		canvas.MakeRoom(w, top, short)
	}
	return place
}

// beside gives a free place: under a step, or at the bottom of the canvas without one.
func beside(w *factoryv1.Workflow, id string) *factoryv1.Point {
	last := workflow.Step(w, id)
	for _, s := range w.GetSteps() {
		if id == "" && (last == nil || s.GetPosition().GetY() > last.GetPosition().GetY()) {
			last = s
		}
	}
	if last == nil {
		return &factoryv1.Point{}
	}
	_, height := canvas.Size(last)
	return &factoryv1.Point{X: last.GetPosition().GetX(), Y: last.GetPosition().GetY() + height + room}
}

func set(w *factoryv1.Workflow, to *factoryv1.Step) error {
	s := workflow.Step(w, to.GetId())
	if s == nil {
		return errNoStep
	}
	if to.GetKind() == nil || !workflow.SameKind(s, to) {
		return errKind
	}
	s.Name, s.Note, s.Kind = to.GetName(), to.GetNote(), proto.CloneOf(to).GetKind()
	// A path that was removed leads nowhere any more.
	outputs := workflow.Outputs(s)
	w.Links = slices.DeleteFunc(w.GetLinks(), func(l *factoryv1.Link) bool {
		return l.GetFrom() == s.GetId() &&
			!slices.ContainsFunc(outputs, func(o workflow.Output) bool { return o.ID == l.GetOutput() })
	})
	// More commands or paths make a larger card.
	canvas.Settle(w)
	return nil
}

func link(w *factoryv1.Workflow, l *factoryv1.Link) error {
	from, to := workflow.Step(w, l.GetFrom()), workflow.Step(w, l.GetTo())
	switch {
	case from == nil || to == nil && l.GetTo() != "":
		return errNoStep
	case from == to:
		return errItself
	case to.GetStart() != nil:
		return errToStart
	case !slices.ContainsFunc(workflow.Outputs(from), func(o workflow.Output) bool { return o.ID == l.GetOutput() }):
		return errOutput
	}
	w.Links = slices.DeleteFunc(w.GetLinks(), func(old *factoryv1.Link) bool {
		return old.GetFrom() == l.GetFrom() && old.GetOutput() == l.GetOutput()
	})
	if to != nil {
		w.Links = append(w.GetLinks(), proto.CloneOf(l))
	}
	return nil
}

func remove(w *factoryv1.Workflow, ids []string) {
	gone := func(id string) bool {
		return slices.Contains(ids, id) && workflow.Step(w, id).GetStart() == nil
	}
	w.Links = slices.DeleteFunc(
		w.GetLinks(),
		func(l *factoryv1.Link) bool { return gone(l.GetFrom()) || gone(l.GetTo()) },
	)
	for _, g := range w.GetGroups() {
		g.Steps = slices.DeleteFunc(g.GetSteps(), gone)
	}
	w.Steps = slices.DeleteFunc(slices.Clone(w.GetSteps()), func(s *factoryv1.Step) bool { return gone(s.GetId()) })
	canvas.Settle(w)
}

func duplicate(w *factoryv1.Workflow, ids []string) (added []string) {
	places := map[string]*factoryv1.Point{}
	for _, id := range ids {
		s := workflow.Step(w, id)
		if s == nil || s.GetStart() != nil {
			continue
		}
		twin := proto.CloneOf(s)
		twin.Id = rand.Text()
		width, _ := canvas.Size(s)
		twin.Position.X += width + aside
		w.Steps = append(w.GetSteps(), twin)
		places[twin.GetId()] = twin.GetPosition()
		added = append(added, twin.GetId())
	}
	canvas.Move(w, places)
	return added
}

func setGroup(w *factoryv1.Workflow, to *factoryv1.SetGroup) error {
	i := slices.IndexFunc(w.GetGroups(), func(g *factoryv1.Group) bool { return g.GetId() == to.GetId() })
	if i < 0 {
		return errNoGroup
	}
	if to.Name != nil {
		w.Groups[i].Name = to.GetName()
	}
	if to.Folded != nil {
		canvas.Fold(w, to.GetId(), to.GetFolded())
	}
	return nil
}
