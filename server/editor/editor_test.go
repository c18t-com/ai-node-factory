package editor_test

import (
	"testing"

	"google.golang.org/protobuf/proto"

	"github.com/c18t-com/ai-node-factory/server/editor"
	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/library"
	"github.com/c18t-com/ai-node-factory/server/workflow"
)

func claude(id string, y float64) *factoryv1.Step {
	return &factoryv1.Step{
		Id: id, Name: id, Position: &factoryv1.Point{Y: y},
		Kind: &factoryv1.Step_Claude{Claude: &factoryv1.ClaudeStep{Instructions: "Do it."}},
	}
}

// sample leads from start to a, b and c. The group g has b and c.
func sample() *factoryv1.Workflow {
	w := &factoryv1.Workflow{
		Name: "Sample",
		Steps: []*factoryv1.Step{
			{Id: "start", Position: &factoryv1.Point{}, Kind: &factoryv1.Step_Start{Start: &factoryv1.Start{}}},
			claude("a", 200), claude("b", 400), claude("c", 600),
		},
		Links: []*factoryv1.Link{
			{From: "start", Output: "out", To: "a"},
			{From: "a", Output: "out", To: "b"},
			{From: "b", Output: "out", To: "c"},
		},
		Groups: []*factoryv1.Group{{Id: "g", Name: "Both", Steps: []string{"b", "c"}, Box: &factoryv1.Box{}}},
	}
	if _, err := editor.Apply(w, &factoryv1.Edit{Change: &factoryv1.Edit_SetGroup{
		SetGroup: &factoryv1.SetGroup{Id: "g", Folded: new(true)},
	}}); err != nil {
		panic(err)
	}
	return w
}

func renamed(id, name string) *factoryv1.Step {
	s := claude(id, 0)
	s.Name = name
	return s
}

// edits has a change of each kind.
var edits = map[string]*factoryv1.Edit{
	"rename": {Change: &factoryv1.Edit_Rename{Rename: &factoryv1.Rename{Name: new("Other")}}},
	"add": {Change: &factoryv1.Edit_AddStep{AddStep: &factoryv1.AddStep{
		Step: &factoryv1.Step{Kind: &factoryv1.Step_Check{Check: &factoryv1.Check{}}},
		Link: &factoryv1.AddStep_On{On: &factoryv1.AddStep_Output{Step: "a", Output: "out"}},
	}}},
	"set":    {Change: &factoryv1.Edit_SetStep{SetStep: renamed("a", "Plan")}},
	"link":   {Change: &factoryv1.Edit_Link{Link: &factoryv1.Link{From: "c", Output: "out", To: "a"}}},
	"unlink": {Change: &factoryv1.Edit_Link{Link: &factoryv1.Link{From: "a", Output: "out"}}},
	"move": {Change: &factoryv1.Edit_Move{Move: &factoryv1.Move{
		Places: map[string]*factoryv1.Point{"a": {X: 500, Y: 40}},
	}}},
	"duplicate": {Change: &factoryv1.Edit_Duplicate{Duplicate: &factoryv1.Steps{Ids: []string{"a", "b"}}}},
	"remove":    {Change: &factoryv1.Edit_Remove{Remove: &factoryv1.Steps{Ids: []string{"b"}}}},
	"tidy":      {Change: &factoryv1.Edit_Tidy{Tidy: &factoryv1.Tidy{}}},
	"group":     {Change: &factoryv1.Edit_AddGroup{AddGroup: &factoryv1.AddGroup{Steps: []string{"a", "b"}}}},
	"rename group": {Change: &factoryv1.Edit_SetGroup{
		SetGroup: &factoryv1.SetGroup{Id: "g", Name: new("Other")},
	}},
	"unfold":  {Change: &factoryv1.Edit_SetGroup{SetGroup: &factoryv1.SetGroup{Id: "g", Folded: new(false)}}},
	"ungroup": {Change: &factoryv1.Edit_Ungroup{Ungroup: "g"}},
}

// opened is a workflow open in a page.
type opened struct {
	*library.Library
	t  *testing.T
	id string
}

func open(t *testing.T) opened {
	t.Helper()
	l, err := library.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = l.Close() })
	file, err := workflow.Encode(sample())
	if err != nil {
		t.Fatal(err)
	}
	id, err := l.Import(file)
	if err != nil {
		t.Fatal(err)
	}
	stop, err := l.Watch(id)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(stop)
	return opened{l, t, id}
}

func (o opened) now() library.View {
	o.t.Helper()
	view, _, err := o.Get(o.id)
	if err != nil {
		o.t.Fatal(err)
	}
	return view
}

func (o opened) do(err error) {
	o.t.Helper()
	if err != nil {
		o.t.Fatal(err)
	}
}

func (o opened) apply(e *factoryv1.Edit, gesture string) {
	o.t.Helper()
	_, err := o.EditInGesture(o.id, gesture, func(w *factoryv1.Workflow) error {
		_, err := editor.Apply(w, e)
		return err
	})
	o.do(err)
}

func (o opened) wants(want *factoryv1.Workflow) {
	o.t.Helper()
	if got := o.now().Workflow; !proto.Equal(got, want) {
		o.t.Errorf("got %v; want %v", got, want)
	}
}

func TestUndo(t *testing.T) {
	t.Run("workflow-editor: Each kind of change", func(t *testing.T) {
		for name, e := range edits {
			t.Run(name, func(t *testing.T) {
				o := open(t)
				before := o.now().Workflow
				o.apply(e, "")
				if proto.Equal(before, o.now().Workflow) {
					t.Fatal("nothing changed")
				}
				o.do(o.Undo(o.id))
				o.wants(before)
			})
		}
	})
	t.Run("workflow-editor: Redone", func(t *testing.T) {
		for name, e := range edits {
			t.Run(name, func(t *testing.T) {
				o := open(t)
				o.apply(e, "")
				after := o.now().Workflow
				o.do(o.Undo(o.id))
				o.do(o.Redo(o.id))
				o.wants(after)
			})
		}
	})
	t.Run("workflow-editor: New change after an undo", func(t *testing.T) {
		o := open(t)
		o.apply(edits["rename"], "")
		o.do(o.Undo(o.id))
		if !o.now().CanRedo {
			t.Fatal("the change cannot be made again")
		}
		o.apply(edits["set"], "")
		changed := o.now()
		if changed.CanRedo {
			t.Error("something is left to redo")
		}
		o.do(o.Redo(o.id))
		o.wants(changed.Workflow)
	})
	t.Run("changes of a gesture are undone together, not those that follow an undo", func(t *testing.T) {
		o := open(t)
		before := o.now().Workflow
		for _, name := range []string{"O", "Ot", "Oth"} {
			o.apply(&factoryv1.Edit{Change: &factoryv1.Edit_Rename{Rename: &factoryv1.Rename{Name: &name}}}, "typing")
		}
		typed := o.now().Workflow
		o.do(o.Undo(o.id))
		o.wants(before)
		o.do(o.Redo(o.id))
		o.apply(edits["rename"], "typing")
		o.do(o.Undo(o.id))
		o.wants(typed)
	})
}

func TestRefusedChanges(t *testing.T) {
	for name, e := range map[string]*factoryv1.Edit{
		"link to itself":      {Change: &factoryv1.Edit_Link{Link: &factoryv1.Link{From: "a", Output: "out", To: "a"}}},
		"link to the start":   {Change: &factoryv1.Edit_Link{Link: &factoryv1.Link{From: "a", Output: "out", To: "start"}}},
		"link of a gone step": {Change: &factoryv1.Edit_Link{Link: &factoryv1.Link{From: "z", Output: "out", To: "a"}}},
		"link of no output":   {Change: &factoryv1.Edit_Link{Link: &factoryv1.Link{From: "a", Output: "pass", To: "b"}}},
		"second start": {Change: &factoryv1.Edit_AddStep{AddStep: &factoryv1.AddStep{
			Step: &factoryv1.Step{Kind: &factoryv1.Step_Start{Start: &factoryv1.Start{}}},
		}}},
		"other kind": {Change: &factoryv1.Edit_SetStep{SetStep: &factoryv1.Step{
			Id: "a", Kind: &factoryv1.Step_End{End: &factoryv1.End{}},
		}}},
		"gone step":  {Change: &factoryv1.Edit_SetStep{SetStep: claude("z", 0)}},
		"gone group": {Change: &factoryv1.Edit_SetGroup{SetGroup: &factoryv1.SetGroup{Id: "z"}}},
		"nothing":    {},
	} {
		t.Run(name, func(t *testing.T) {
			if _, err := editor.Apply(sample(), e); err == nil {
				t.Error("the change was made")
			}
		})
	}
}

func TestRemovedPathLeadsNowhere(t *testing.T) {
	w := sample()
	fork := &factoryv1.Step{
		Id: "fork", Position: &factoryv1.Point{X: 600},
		Kind: &factoryv1.Step_Intersection{Intersection: &factoryv1.Intersection{
			Paths: []*factoryv1.Path{{Id: "1"}, {Id: "2"}, {Id: "3"}},
		}},
	}
	w.Steps = append(w.Steps, proto.CloneOf(fork))
	w.Links = append(w.Links, &factoryv1.Link{From: "fork", Output: "2", To: "a"})
	fork.GetIntersection().Paths = []*factoryv1.Path{{Id: "1"}, {Id: "3"}}
	if _, err := editor.Apply(w, &factoryv1.Edit{Change: &factoryv1.Edit_SetStep{SetStep: fork}}); err != nil {
		t.Fatal(err)
	}
	if err := workflow.Validate(w); err != nil {
		t.Error(err)
	}
}
