package editor

import (
	"crypto/rand"
	"encoding/json"
	"fmt"
	"slices"
	"strings"

	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/reflect/protoreflect"

	"github.com/c18t-com/ai-node-factory/server/canvas"
	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/workflow"
)

// Answer is what Claude changes in a workflow. Steps are written as in the files of the workflows.
type Answer struct {
	Name string
	Add  []map[string]any
	// Set holds only the settings to change, with the id of each step.
	Set    []map[string]any
	Remove []string
	// Settings holds only what changes in those that every Claude step follows.
	Settings map[string]any
	// Links replace the one of the same output. Without a destination, they remove it.
	Links []*factoryv1.Link
}

// Claude writes these changes: it has to know which one is wrong, and why.
func refuse(format string, about ...any) error {
	return workflow.Refusal(fmt.Sprintf(format, about...))
}

// answering is an answer being applied.
type answering struct {
	w *factoryv1.Workflow
	// seen is the workflow that the developer was talking about, now what it is since.
	seen, now *factoryv1.Workflow
	changes   []*factoryv1.StepChange
}

// Apply makes all the changes of an answer, or tells which one is wrong. What the developer changed since `seen` stays.
func (c Answer) Apply(w, seen *factoryv1.Workflow) ([]*factoryv1.StepChange, error) {
	a := &answering{w: w, seen: seen, now: proto.CloneOf(w)}
	if c.Name != "" && w.GetName() == seen.GetName() {
		w.Name = c.Name
	}
	added, err := a.read(c.Add)
	if err != nil {
		return nil, err
	}
	for _, s := range added {
		a.tell(s, factoryv1.Changed_CHANGED_ADDED)
	}
	for _, patch := range c.Set {
		if err := a.set(patch); err != nil {
			return nil, err
		}
	}
	if err := a.settings(c.Settings); err != nil {
		return nil, err
	}
	links, err := a.links(c, added)
	if err != nil {
		return nil, err
	}
	if err := a.remove(c.Remove); err != nil {
		return nil, err
	}
	a.place(added, links)
	for _, l := range links {
		if err := link(w, l); err != nil {
			return nil, refuse("Link from %s to %s: %s", l.GetFrom(), l.GetTo(), err)
		}
	}
	a.tellMoved(links)
	if a.isNew(added) {
		canvas.Tidy(w)
	}
	return a.changes, nil
}

func (a *answering) tell(s *factoryv1.Step, changed factoryv1.Changed) {
	if !slices.ContainsFunc(a.changes, func(c *factoryv1.StepChange) bool { return c.GetStep() == s.GetId() }) {
		a.changes = append(a.changes, &factoryv1.StepChange{Step: s.GetId(), Name: s.GetName(), Changed: changed})
	}
}

// parse reads a step or a part of it.
func parse(written map[string]any) (*factoryv1.Step, error) {
	id, _ := written["id"].(string)
	if id == "" {
		return nil, refuse("Every step needs an id.")
	}
	content, err := json.Marshal(written)
	if err != nil {
		return nil, err
	}
	s := &factoryv1.Step{}
	if err := protojson.Unmarshal(content, s); err != nil {
		_, why, _ := strings.Cut(err.Error(), "): ")
		return nil, refuse("Step %s: %s.", id, why)
	}
	switch {
	case !workflow.Known(s):
		return nil, refuse("Step %s: one of its settings has an unknown value.", id)
	case s.GetPosition() != nil:
		return nil, refuse("Step %s: leave its position out, it is placed by itself.", id)
	}
	for _, c := range s.GetCheck().GetCommands() {
		if c.GetId() == "" {
			c.Id = rand.Text()
		}
	}
	return s, nil
}

func readable(s *factoryv1.Step) error {
	i := s.GetIntersection()
	if i == nil {
		return nil
	}
	seen := map[string]bool{}
	for _, p := range i.GetPaths() {
		if p.GetId() == "" || seen[p.GetId()] {
			return refuse("Step %s: each path needs its own id.", s.GetId())
		}
		seen[p.GetId()] = true
	}
	if len(seen) < 2 {
		return refuse("Step %s: an intersection needs two paths or more.", s.GetId())
	}
	if i.GetFallback() != "" && !seen[i.GetFallback()] {
		return refuse("Step %s: its fallback %s is not one of its paths.", s.GetId(), i.GetFallback())
	}
	return nil
}

func (a *answering) read(all []map[string]any) (steps []*factoryv1.Step, err error) {
	for _, written := range all {
		s, err := parse(written)
		if err != nil {
			return nil, err
		}
		taken := func(other *factoryv1.Step) bool { return other.GetId() == s.GetId() }
		switch {
		case s.GetKind() == nil:
			return nil, refuse("Step %s: it has no kind.", s.GetId())
		case s.GetStart() != nil:
			return nil, refuse("Step %s: %s", s.GetId(), errStart)
		case slices.ContainsFunc(a.w.GetSteps(), taken), slices.ContainsFunc(a.seen.GetSteps(), taken),
			slices.ContainsFunc(steps, taken):
			return nil, refuse("Step %s: this id is taken. To change a step, use set.", s.GetId())
		}
		if err := readable(s); err != nil {
			return nil, err
		}
		steps = append(steps, s)
	}
	return steps, nil
}

// untouched tells whether a step is as the developer was talking about it. Where it stands does not matter.
func (a *answering) untouched(id string) bool {
	before, now := proto.CloneOf(workflow.Step(a.seen, id)), proto.CloneOf(workflow.Step(a.now, id))
	if before != nil {
		before.Position = nil
	}
	if now != nil {
		now.Position = nil
	}
	return proto.Equal(before, now)
}

// find gives a step to change, or nothing when it is the developer's now.
func (a *answering) find(id string) (*factoryv1.Step, error) {
	before := workflow.Step(a.seen, id)
	s := workflow.Step(a.w, id)
	if before == nil && s == nil {
		return nil, refuse("No step has the id %s.", id)
	}
	if !a.untouched(id) {
		if s == nil {
			s = before
		}
		a.tell(s, factoryv1.Changed_CHANGED_UNSPECIFIED)
		return nil, nil
	}
	return s, nil
}

func (a *answering) set(patch map[string]any) error {
	wanted, err := parse(patch)
	if err != nil {
		return err
	}
	s, err := a.find(wanted.GetId())
	if err != nil || s == nil {
		return err
	}
	next := proto.CloneOf(s)
	if err := merge(next, wanted, patch); err != nil {
		return err
	}
	if err := readable(next); err != nil {
		return err
	}
	if proto.Equal(next, s) {
		return nil
	}
	a.tell(next, factoryv1.Changed_CHANGED_SET)
	return set(a.w, next)
}

// settings changes those of the workflow, as if they were a step.
func (a *answering) settings(written map[string]any) error {
	if len(written) == 0 {
		return nil
	}
	const id = "settings"
	patch := map[string]any{"id": id, "claude": written}
	wanted, err := parse(patch)
	if err != nil {
		return err
	}
	if c := wanted.GetClaude(); c.GetInstructions() != "" || len(c.GetConditions()) > 0 || c.GetDocument() != "" {
		return refuse(
			"The settings of the workflow hold no instructions, conditions nor document: they belong to a step.",
		)
	}
	next := &factoryv1.Step{Id: id, Name: "Settings", Kind: &factoryv1.Step_Claude{Claude: &factoryv1.ClaudeStep{}}}
	if now := a.now.GetSettings(); now != nil {
		next.Kind = &factoryv1.Step_Claude{Claude: proto.CloneOf(now)}
	}
	if !proto.Equal(a.seen.GetSettings(), a.now.GetSettings()) {
		a.tell(&factoryv1.Step{Name: next.GetName()}, factoryv1.Changed_CHANGED_UNSPECIFIED)
		return nil
	}
	if err := merge(next, wanted, patch); err != nil {
		return err
	}
	a.w.Settings = workflow.OnlySettings(next.GetClaude())
	if !proto.Equal(a.w.GetSettings(), a.now.GetSettings()) {
		a.tell(&factoryv1.Step{Name: next.GetName()}, factoryv1.Changed_CHANGED_SET)
	}
	return nil
}

// merge changes only what is written, even to empty it.
func merge(s, wanted *factoryv1.Step, written map[string]any) error {
	if wanted.GetKind() != nil && !workflow.SameKind(s, wanted) {
		return refuse("Step %s: %s Remove it and add another one.", s.GetId(), errKind)
	}
	copySettings(s.ProtoReflect(), wanted.ProtoReflect(), written)
	return nil
}

func copySettings(to, from protoreflect.Message, written map[string]any) {
	fields := to.Descriptor().Fields()
	for name, value := range written {
		field := fields.ByJSONName(name)
		if field == nil {
			field = fields.ByTextName(name)
		}
		if inside, ok := value.(map[string]any); ok && field.ContainingOneof() != nil {
			copySettings(to.Mutable(field).Message(), from.Get(field).Message(), inside)
		} else if from.Has(field) {
			to.Set(field, from.Get(field))
		} else {
			to.Clear(field)
		}
	}
}

func target(w *factoryv1.Workflow, from, output string) string {
	for _, l := range w.GetLinks() {
		if l.GetFrom() == from && l.GetOutput() == output {
			return l.GetTo()
		}
	}
	return ""
}

// links gives those of the answer that are still the ones to make.
func (a *answering) links(c Answer, added []*factoryv1.Step) (all []*factoryv1.Link, err error) {
	find := func(id string) *factoryv1.Step {
		if s := workflow.Step(a.w, id); s != nil {
			return s
		}
		return workflow.Step(&factoryv1.Workflow{Steps: added}, id)
	}
	for _, l := range c.Links {
		about := fmt.Sprintf("Link from %s to %s", l.GetFrom(), l.GetTo())
		deleted := false
		for _, id := range []string{l.GetFrom(), l.GetTo()} {
			if id == "" && id == l.GetTo() || find(id) != nil {
				continue
			}
			gone := workflow.Step(a.seen, id)
			if gone == nil {
				return nil, refuse("%s: no step has the id %q.", about, id)
			}
			deleted = true
			a.tell(gone, factoryv1.Changed_CHANGED_UNSPECIFIED)
		}
		if deleted {
			continue
		}
		from := find(l.GetFrom())
		var names []string
		for _, o := range workflow.Outputs(from) {
			names = append(names, o.ID)
		}
		switch {
		case !slices.Contains(names, l.GetOutput()):
			return nil, refuse(
				"%s: this step has no output %q. It has: %s.", about, l.GetOutput(), strings.Join(names, ", "),
			)
		case slices.Contains(c.Remove, l.GetFrom()) || slices.Contains(c.Remove, l.GetTo()):
			return nil, refuse("%s: one of these steps is removed.", about)
		case target(a.now, l.GetFrom(), l.GetOutput()) != target(a.seen, l.GetFrom(), l.GetOutput()):
			a.tell(from, factoryv1.Changed_CHANGED_UNSPECIFIED)
			continue
		}
		all = append(all, l)
	}
	return all, nil
}

func (a *answering) remove(ids []string) error {
	var gone []string
	for _, id := range ids {
		s, err := a.find(id)
		if err != nil {
			return err
		}
		if s == nil {
			continue
		}
		if s.GetStart() != nil {
			return refuse("Step %s: the start cannot be removed.", id)
		}
		a.tell(s, factoryv1.Changed_CHANGED_REMOVED)
		gone = append(gone, id)
	}
	if len(gone) > 0 {
		remove(a.w, gone)
	}
	return nil
}

// place puts each new step under the one that leads to it, and makes room when it comes before another one.
func (a *answering) place(added []*factoryv1.Step, links []*factoryv1.Link) {
	waiting := slices.Clone(added)
	before := func(s *factoryv1.Step) string {
		for _, l := range links {
			if l.GetTo() == s.GetId() && workflow.Step(a.w, l.GetFrom()) != nil {
				return l.GetFrom()
			}
		}
		return ""
	}
	for len(waiting) > 0 {
		next := max(0, slices.IndexFunc(waiting, func(s *factoryv1.Step) bool { return before(s) != "" }))
		s := waiting[next]
		waiting = slices.Delete(waiting, next, next+1)
		from := before(s)
		if to := a.after(s.GetId(), links); from != "" && to != "" {
			s.Position = between(a.w, from, to, s)
		} else {
			s.Position = beside(a.w, from)
		}
		width, height := canvas.Size(s)
		for slices.ContainsFunc(a.w.GetSteps(), func(other *factoryv1.Step) bool {
			otherWidth, otherHeight := canvas.Size(other)
			x, y := other.GetPosition().GetX(), other.GetPosition().GetY()
			return s.GetPosition().GetX() < x+otherWidth && x < s.GetPosition().GetX()+width &&
				s.GetPosition().GetY() < y+otherHeight && y < s.GetPosition().GetY()+height
		}) {
			s.Position.X += width + aside
		}
		a.w.Steps = append(a.w.GetSteps(), s)
		canvas.Move(a.w, map[string]*factoryv1.Point{s.GetId(): s.GetPosition()})
	}
}

// after gives the first step already placed that a new one leads to.
func (a *answering) after(id string, links []*factoryv1.Link) string {
	seen := map[string]bool{}
	for next := []string{id}; len(next) > 0; next = next[1:] {
		for _, l := range links {
			if l.GetFrom() != next[0] || seen[l.GetTo()] {
				continue
			}
			if workflow.Step(a.w, l.GetTo()) != nil {
				return l.GetTo()
			}
			seen[l.GetTo()] = true
			next = append(next, l.GetTo())
		}
	}
	return ""
}

// tellMoved lists the steps that only lead elsewhere. Those around a step that comes or goes are not worth telling.
func (a *answering) tellMoved(links []*factoryv1.Link) {
	for _, l := range links {
		old := target(a.now, l.GetFrom(), l.GetOutput())
		both := func(id string) bool {
			return id == "" || workflow.Step(a.now, id) != nil && workflow.Step(a.w, id) != nil
		}
		if from := workflow.Step(a.now, l.GetFrom()); from != nil && old != l.GetTo() && both(old) && both(l.GetTo()) {
			a.tell(from, factoryv1.Changed_CHANGED_SET)
		}
	}
}

// isNew tells whether nothing is left of what the developer had arranged.
func (a *answering) isNew(added []*factoryv1.Step) bool {
	return len(added) > 0 && !slices.ContainsFunc(a.w.GetSteps(), func(s *factoryv1.Step) bool {
		return s.GetStart() == nil && s.GetEnd() == nil && workflow.Step(a.now, s.GetId()) != nil
	})
}
