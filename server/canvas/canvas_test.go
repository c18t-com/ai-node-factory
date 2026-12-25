package canvas

import (
	"fmt"
	"maps"
	"os"
	"slices"
	"testing"

	"google.golang.org/protobuf/proto"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/workflow"
)

func at(id string, x, y float64) *factoryv1.Step {
	return &factoryv1.Step{
		Id:       id,
		Name:     id,
		Position: &factoryv1.Point{X: x, Y: y},
		Kind:     &factoryv1.Step_Claude{Claude: &factoryv1.ClaudeStep{}},
	}
}

// column is a workflow whose steps are under each other, a and b in the group g.
func column() *factoryv1.Workflow {
	w := &factoryv1.Workflow{
		Steps: []*factoryv1.Step{at("top", 0, 0), at("a", 0, 300), at("b", 0, 500), at("c", 0, 800), at("d", 0, 1000)},
	}
	Group(w, "g", []string{"a", "b"}, nil)
	return w
}

func places(w *factoryv1.Workflow) map[string]string {
	all := map[string]string{}
	for _, s := range w.GetSteps() {
		all[s.GetId()] = fmt.Sprint(s.GetPosition().GetX(), " ", s.GetPosition().GetY())
	}
	return all
}

func (p plan) covered() string {
	all := p.blocks()
	for _, g := range p.GetGroups() {
		if g.GetFolded() {
			continue
		}
		for _, id := range g.GetSteps() {
			b := p.box(p.steps[id])
			f := g.GetBox()
			if b.GetX() < f.GetX() || b.GetY() < f.GetY() || b.GetX()+b.GetWidth() > f.GetX()+f.GetWidth() ||
				b.GetY()+b.GetHeight() > f.GetY()+f.GetHeight() {
				return id + " is not in its frame"
			}
			for _, other := range g.GetSteps() {
				if other != id && cover(b, p.box(p.steps[other])) {
					return id + " covers " + other
				}
			}
		}
	}
	for i, x := range all {
		for _, y := range all[i+1:] {
			if cover(x.box, y.box) {
				return x.id + " covers " + y.id
			}
		}
	}
	return ""
}

func wantClear(t *testing.T, w *factoryv1.Workflow, busy map[string]bool) {
	t.Helper()
	if covered := read(w, busy).covered(); covered != "" {
		t.Errorf("%s: %v", covered, places(w))
	}
}

func y(w *factoryv1.Workflow, id string) float64 { return read(w, nil).steps[id].GetPosition().GetY() }

func TestGroups(t *testing.T) {
	t.Run("fold then unfold puts everything back", func(t *testing.T) {
		w := column()
		before := places(w)
		Fold(w, "g", true)
		if y(w, "c") >= 800 || y(w, "d") >= 1000 || y(w, "top") != 0 {
			t.Errorf("got %v; want what is below to come up", places(w))
		}
		wantClear(t, w, nil)
		Fold(w, "g", false)
		if after := places(w); !maps.Equal(after, before) {
			t.Errorf("got %v; want %v", after, before)
		}
	})
	t.Run("what stays beside keeps the rest from coming up", func(t *testing.T) {
		w := column()
		w.Steps = append(w.Steps, at("beside", 200, 650))
		w.GetSteps()[5].Position.X = 330
		w.Steps = append(w.Steps, at("under", 330, 850))
		before := places(w)
		Fold(w, "g", true)
		wantClear(t, w, nil)
		Fold(w, "g", false)
		if after := places(w); !maps.Equal(after, before) {
			t.Errorf("got %v; want %v", after, before)
		}
	})
	t.Run("what the developer moved meanwhile stays there", func(t *testing.T) {
		w := column()
		Fold(w, "g", true)
		Move(w, map[string]*factoryv1.Point{"d": {X: 900, Y: 50}})
		Fold(w, "g", false)
		if got := places(w)["d"]; got != "900 50" {
			t.Errorf("d is at %s; want 900 50", got)
		}
		if y(w, "c") != 800 {
			t.Errorf("c is at %v; want 800", y(w, "c"))
		}
	})
	t.Run("a step that grows pushes down what its frame reaches", func(t *testing.T) {
		w := column()
		read(w, nil).steps["c"].Position.Y = 500 + 124 + pad + 10
		busy := map[string]bool{"b": true}
		Draw(w, busy, nil)
		wantClear(t, w, busy)
		if y(w, "c") <= 658 || y(w, "top") != 0 {
			t.Errorf("got %v; want c lower", places(w))
		}
	})
	t.Run("a step dropped on a folded group is under the others once unfolded", func(t *testing.T) {
		w := column()
		Fold(w, "g", true)
		card := frame(w.GetGroups()[0])
		Move(w, map[string]*factoryv1.Point{"d": {X: card.GetX(), Y: card.GetY()}})
		if got := w.GetGroups()[0].GetSteps(); !slices.Equal(got, []string{"a", "b", "d"}) {
			t.Fatalf("the group has %v", got)
		}
		Fold(w, "g", false)
		wantClear(t, w, nil)
	})
	t.Run("moving a folded group moves its steps", func(t *testing.T) {
		w := column()
		Fold(w, "g", true)
		card := frame(w.GetGroups()[0])
		Move(w, map[string]*factoryv1.Point{"g": {X: card.GetX() + 1000, Y: card.GetY() + 10}})
		Fold(w, "g", false)
		if got := places(w)["a"]; got != "1000 310" {
			t.Errorf("a is at %s; want 1000 310", got)
		}
		wantClear(t, w, nil)
	})
}

func TestTidy(t *testing.T) {
	large, err := os.ReadFile("../testdata/large.json")
	if err != nil {
		t.Fatal(err)
	}
	files := map[string][]byte{"large": large}
	for _, name := range []string{"1-feature-to-pr", "2-bug-fix", "3-release"} {
		if files[name], err = os.ReadFile("../library/examples/" + name + ".json"); err != nil {
			t.Fatal(err)
		}
	}
	for name, file := range files {
		for _, folded := range []bool{false, true} {
			t.Run(fmt.Sprint(name, " folded ", folded), func(t *testing.T) {
				w, err := workflow.Parse(file)
				if err != nil {
					t.Fatal(err)
				}
				for i, g := range w.GetGroups() {
					Fold(w, g.GetId(), folded && i%2 == 0)
				}
				for _, s := range w.GetSteps() {
					s.Position = &factoryv1.Point{}
				}
				links := proto.CloneOf(w).GetLinks()
				Tidy(w)
				wantClear(t, w, nil)
				if len(links) != len(w.GetLinks()) {
					t.Error("links changed")
				}
				once := places(w)
				Tidy(w)
				if again := places(w); !maps.Equal(once, again) {
					t.Error("tidying twice moves steps again")
				}
			})
		}
	}
	t.Run("paths follow the order of the ways out", func(t *testing.T) {
		w := &factoryv1.Workflow{
			Steps: []*factoryv1.Step{
				{
					Id:   "ok",
					Kind: &factoryv1.Step_Approval{Approval: &factoryv1.Approval{}},
				},
				at("no", 0, 0),
				at("yes", 0, 0),
			},
			Links: []*factoryv1.Link{
				{From: "ok", Output: "changes", To: "no"},
				{From: "ok", Output: "approved", To: "yes"},
			},
		}
		Tidy(w)
		p := read(w, nil)
		if p.steps["yes"].GetPosition().GetX() >= p.steps["no"].GetPosition().GetX() {
			t.Errorf("got %v; want yes on the left", places(w))
		}
	})
}
