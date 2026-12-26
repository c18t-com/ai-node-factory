// Package workflow holds the rules about workflows: what makes one readable, and what is left to fix before a run.
package workflow

import (
	"encoding/json"
	"errors"
	"math"
	"reflect"
	"slices"

	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/reflect/protopath"
	"google.golang.org/protobuf/reflect/protorange"
	"google.golang.org/protobuf/reflect/protoreflect"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
)

// Refusal says why a workflow is refused, in a sentence that the page shows as it is.
type Refusal string

func (r Refusal) Error() string { return string(r) }

const (
	ErrNotJSON     Refusal = "This file is not valid JSON."
	ErrNotWorkflow Refusal = "This file is not a workflow."
	ErrStep        Refusal = "A step in this file is not readable."
	ErrGroup       Refusal = "A group in this file is not readable."
	ErrSettings    Refusal = "The settings in this file are not readable."
	ErrStart       Refusal = "A workflow needs exactly one starting point."
	ErrLink        Refusal = "A connection in this file is not readable."
	ErrMissingStep Refusal = "A connection leads to a missing step."
)

// document is a workflow file. It is read piece by piece, to say which one is wrong.
type document struct {
	ID          string            `json:"id,omitempty"`
	Name        *string           `json:"name"`
	Description string            `json:"description"`
	Steps       []json.RawMessage `json:"steps"`
	Links       []json.RawMessage `json:"links"`
	Groups      []json.RawMessage `json:"groups"`
	Settings    json.RawMessage   `json:"settings,omitempty"`
}

// Encode writes a workflow file.
func Encode(w *factoryv1.Workflow) ([]byte, error) {
	steps, err1 := encodeAll(w.GetSteps())
	links, err2 := encodeAll(w.GetLinks())
	groups, err3 := encodeAll(w.GetGroups())
	if err := errors.Join(err1, err2, err3); err != nil {
		return nil, err
	}
	file := document{w.GetId(), new(w.GetName()), w.GetDescription(), steps, links, groups, nil}
	if w.GetSettings() != nil {
		var err error
		if file.Settings, err = protojson.Marshal(w.GetSettings()); err != nil {
			return nil, err
		}
	}
	return json.MarshalIndent(file, "", "  ")
}

func encodeAll[M proto.Message](messages []M) ([]json.RawMessage, error) {
	all := make([]json.RawMessage, len(messages))
	for i, message := range messages {
		var err error
		if all[i], err = protojson.Marshal(message); err != nil {
			return nil, err
		}
	}
	return all, nil
}

// Parse reads a workflow file, and says what is wrong with it.
func Parse(file []byte) (*factoryv1.Workflow, error) {
	if !json.Valid(file) {
		return nil, ErrNotJSON
	}
	var raw document
	if err := json.Unmarshal(file, &raw); err != nil || raw.Name == nil || raw.Steps == nil || raw.Links == nil {
		return nil, ErrNotWorkflow
	}
	w := &factoryv1.Workflow{Id: raw.ID, Name: *raw.Name, Description: raw.Description}
	var err error
	if w.Steps, err = parseAll(raw.Steps, func() *factoryv1.Step { return &factoryv1.Step{} }, ErrStep); err != nil {
		return nil, err
	}
	if w.Links, err = parseAll(raw.Links, func() *factoryv1.Link { return &factoryv1.Link{} }, ErrLink); err != nil {
		return nil, err
	}
	if w.Groups, err = parseAll(
		raw.Groups,
		func() *factoryv1.Group { return &factoryv1.Group{} },
		ErrGroup,
	); err != nil {
		return nil, err
	}
	if raw.Settings != nil {
		w.Settings = &factoryv1.ClaudeStep{}
		if protojson.Unmarshal(raw.Settings, w.Settings) != nil || !Known(w.Settings) {
			return nil, ErrSettings
		}
	}
	return w, Validate(w)
}

func parseAll[M proto.Message](files []json.RawMessage, empty func() M, refusal error) ([]M, error) {
	var all []M
	for _, file := range files {
		message := empty()
		if protojson.Unmarshal(file, message) != nil || !Known(message) {
			return nil, refusal
		}
		all = append(all, message)
	}
	return all, nil
}

// farthest is the end of the canvas.
const farthest = 1e6

// Known refuses the numbers that stand for no setting, and the positions that are not on the canvas.
func Known(m proto.Message) bool {
	return protorange.Range(m.ProtoReflect(), func(at protopath.Values) error {
		last := at.Index(-1)
		field := last.Step.FieldDescriptor
		if last.Step.Kind() == protopath.ListIndexStep {
			field = at.Index(-2).Step.FieldDescriptor
		} else if last.Step.Kind() != protopath.FieldAccessStep || field().IsList() {
			return nil
		}
		switch value := last.Value.Interface().(type) {
		case protoreflect.EnumNumber:
			if field().Enum().Values().ByNumber(value) == nil {
				return ErrStep
			}
		case float64:
			if math.IsNaN(value) || math.Abs(value) > farthest {
				return ErrStep
			}
		}
		return nil
	}) == nil
}

// Validate refuses what no workflow can be, finished or not.
func Validate(w *factoryv1.Workflow) error {
	if !Known(w) {
		return ErrStep
	}
	steps := map[string]*factoryv1.Step{}
	starts := 0
	for _, s := range w.GetSteps() {
		if s.GetId() == "" || steps[s.GetId()] != nil || s.GetKind() == nil || !pathsReadable(s.GetIntersection()) {
			return ErrStep
		}
		steps[s.GetId()] = s
		if s.GetStart() != nil {
			starts++
		}
	}
	if starts != 1 {
		return ErrStart
	}
	type output struct{ step, name string }
	linked := map[output]bool{}
	for _, l := range w.GetLinks() {
		from, to := steps[l.GetFrom()], steps[l.GetTo()]
		if from == nil || to == nil {
			return ErrMissingStep
		}
		out := output{l.GetFrom(), l.GetOutput()}
		known := slices.ContainsFunc(Outputs(from), func(o Output) bool { return o.ID == l.GetOutput() })
		if !known || linked[out] || to.GetStart() != nil {
			return ErrLink
		}
		linked[out] = true
	}
	groups, grouped := map[string]bool{}, map[string]bool{}
	for _, g := range w.GetGroups() {
		if g.GetId() == "" || groups[g.GetId()] || g.GetBox() == nil {
			return ErrGroup
		}
		groups[g.GetId()] = true
		for _, id := range g.GetSteps() {
			if steps[id] == nil || grouped[id] {
				return ErrGroup
			}
			grouped[id] = true
		}
	}
	return nil
}

func pathsReadable(i *factoryv1.Intersection) bool {
	if i == nil {
		return true
	}
	seen := map[string]bool{}
	for _, p := range i.GetPaths() {
		if p.GetId() == "" || seen[p.GetId()] {
			return false
		}
		seen[p.GetId()] = true
	}
	return len(seen) >= 2 && (i.GetFallback() == "" || seen[i.GetFallback()])
}

// Step gives a step by its identifier, or nil.
func Step(w *factoryv1.Workflow, id string) *factoryv1.Step {
	for _, s := range w.GetSteps() {
		if s.GetId() == id {
			return s
		}
	}
	return nil
}

// SameKind tells whether two steps do the same kind of thing, whatever their settings.
func SameKind(a, b *factoryv1.Step) bool {
	return reflect.TypeOf(a.GetKind()) == reflect.TypeOf(b.GetKind())
}

// Output is a way out of a step. Its name is empty when there is only one.
type Output struct{ ID, Name string }

// Outputs gives the ways out of a step, in the order in which they are drawn.
func Outputs(s *factoryv1.Step) []Output {
	switch kind := s.GetKind().(type) {
	case *factoryv1.Step_End:
		return nil
	case *factoryv1.Step_Check:
		return []Output{{"pass", "Passes"}, {"fail", "Fails"}}
	case *factoryv1.Step_Approval:
		return []Output{{"approved", "Approved"}, {"changes", "Changes requested"}}
	case *factoryv1.Step_Intersection:
		var all []Output
		for _, p := range kind.Intersection.GetPaths() {
			all = append(all, Output{p.GetId(), p.GetName()})
		}
		return all
	default:
		return []Output{{"out", ""}}
	}
}

// Bare gives a step without its settings, except what its ways out depend on.
func Bare(s *factoryv1.Step) *factoryv1.Step {
	bare := &factoryv1.Step{Id: s.GetId(), Name: s.GetName(), Position: s.GetPosition()}
	switch s.GetKind().(type) {
	case *factoryv1.Step_Start:
		bare.Kind = &factoryv1.Step_Start{Start: &factoryv1.Start{}}
	case *factoryv1.Step_Claude:
		bare.Kind = &factoryv1.Step_Claude{Claude: &factoryv1.ClaudeStep{}}
	case *factoryv1.Step_Intersection:
		bare.Kind = &factoryv1.Step_Intersection{Intersection: s.GetIntersection()}
	case *factoryv1.Step_Check:
		bare.Kind = &factoryv1.Step_Check{Check: &factoryv1.Check{}}
	case *factoryv1.Step_Approval:
		bare.Kind = &factoryv1.Step_Approval{Approval: &factoryv1.Approval{}}
	case *factoryv1.Step_RunWorkflow:
		bare.Kind = &factoryv1.Step_RunWorkflow{RunWorkflow: &factoryv1.RunWorkflow{}}
	case *factoryv1.Step_End:
		bare.Kind = &factoryv1.Step_End{End: &factoryv1.End{}}
	}
	return bare
}
