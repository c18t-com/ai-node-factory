// Package canvas says where everything is drawn: the size of the cards, the frames of the groups, and what moves when
// they change.
package canvas

import (
	"cmp"
	"maps"
	"math"
	"slices"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/workflow"
)

const (
	// tally is the height of the counters of what a step did.
	tally = 36
	// pad and head are around the steps of a group, and above them.
	pad, head = 24, 44
	// gap is left under what pushed something down.
	gap = 24

	foldedWidth, foldedHeight = 240, 96
)

// Size is the one of the card of a step. Links are drawn from it, even for the steps that are not on screen.
func Size(s *factoryv1.Step) (width, height float64) {
	// Each way out has its own column.
	width = max(272, 128*float64(len(workflow.Outputs(s))))
	switch kind := s.GetKind().(type) {
	case *factoryv1.Step_Start, *factoryv1.Step_End:
		return 168, 48
	case *factoryv1.Step_Claude:
		return width, 124
	case *factoryv1.Step_Approval:
		return width, 100
	case *factoryv1.Step_RunWorkflow:
		return width, 150
	case *factoryv1.Step_Check:
		return width, 106 + 28*float64(min(max(len(kind.Check.GetCommands()), 1), 3))
	default:
		return width, 134
	}
}

// plan is a workflow being arranged. Its steps and groups are modified in place.
type plan struct {
	*factoryv1.Workflow

	steps map[string]*factoryv1.Step
	// busy steps have done something, so their card is higher.
	busy map[string]bool
}

func read(w *factoryv1.Workflow, busy map[string]bool) plan {
	p := plan{w, map[string]*factoryv1.Step{}, busy}
	for _, s := range w.GetSteps() {
		if s.GetPosition() == nil {
			s.Position = &factoryv1.Point{}
		}
		p.steps[s.GetId()] = s
	}
	return p
}

func (p plan) box(s *factoryv1.Step) *factoryv1.Box {
	width, height := Size(s)
	if p.busy[s.GetId()] {
		height += tally
	}
	return &factoryv1.Box{X: s.GetPosition().GetX(), Y: s.GetPosition().GetY(), Width: width, Height: height}
}

// frame is where a group is drawn: around its steps, or as a card once folded.
func frame(g *factoryv1.Group) *factoryv1.Box {
	b := g.GetBox()
	if !g.GetFolded() {
		return b
	}
	return &factoryv1.Box{
		X:      b.GetX() + (b.GetWidth()-foldedWidth)/2,
		Y:      b.GetY(),
		Width:  foldedWidth,
		Height: foldedHeight,
	}
}

// fit puts the frames around their steps. An empty group keeps its own.
func (p plan) fit() {
	for _, g := range p.GetGroups() {
		if len(g.GetSteps()) == 0 {
			continue
		}
		left, top, right, bottom := math.Inf(1), math.Inf(1), math.Inf(-1), math.Inf(-1)
		for _, id := range g.GetSteps() {
			b := p.box(p.steps[id])
			left, top = min(left, b.GetX()), min(top, b.GetY())
			right, bottom = max(right, b.GetX()+b.GetWidth()), max(bottom, b.GetY()+b.GetHeight())
		}
		g.Box = &factoryv1.Box{
			X: left - pad, Y: top - pad - head, Width: right - left + 2*pad, Height: bottom - top + 2*pad + head,
		}
	}
}

// block is what moves as a whole: a group with its steps, or a step on its own.
type block struct {
	id    string
	box   *factoryv1.Box
	group *factoryv1.Group
	step  *factoryv1.Step
}

func (p plan) blocks() []block {
	var all []block
	grouped := map[string]bool{}
	for _, g := range p.GetGroups() {
		all = append(all, block{id: g.GetId(), box: frame(g), group: g})
		for _, id := range g.GetSteps() {
			grouped[id] = true
		}
	}
	for _, s := range p.GetSteps() {
		if !grouped[s.GetId()] {
			all = append(all, block{id: s.GetId(), box: p.box(s), step: s})
		}
	}
	return all
}

func (p plan) move(b block, x, y float64) {
	moved := []*factoryv1.Step{b.step}
	if b.group != nil {
		b.group.Box.X += x
		b.group.Box.Y += y
		moved = nil
		for _, id := range b.group.GetSteps() {
			moved = append(moved, p.steps[id])
		}
	}
	for _, s := range moved {
		s.Position.X += x
		s.Position.Y += y
	}
}

func sideBySide(a, b *factoryv1.Box) bool {
	return a.GetX()+a.GetWidth() <= b.GetX() || b.GetX()+b.GetWidth() <= a.GetX()
}

func cover(a, b *factoryv1.Box) bool {
	return !sideBySide(a, b) && a.GetY() < b.GetY()+b.GetHeight() && b.GetY() < a.GetY()+a.GetHeight()
}

// settle fits the frames, and moves down what they reached. Steps on their own may cover each other: the developer put
// them there.
func (p plan) settle() {
	p.fit()
	all := p.blocks()
	slices.SortStableFunc(all, func(a, b block) int { return cmp.Compare(a.box.GetY(), b.box.GetY()) })
	pushes := map[string]bool{}
	for i, b := range all {
		pushes[b.id] = b.group != nil && !b.group.GetFolded()
		for again := true; again; {
			again = false
			for _, above := range all[:i] {
				if (pushes[b.id] || pushes[above.id]) && cover(above.box, b.box) {
					down := above.box.GetY() + above.box.GetHeight() + gap - b.box.GetY()
					p.move(b, 0, down)
					// The box of an open group is the group's own, which has just moved.
					if b.group == nil || b.group.GetFolded() {
						b.box.Y += down
					}
					pushes[b.id], again = true, true
				}
			}
		}
	}
}

// Draw places everything. During a run, busy steps have done something, and taken is a set of links by identifier.
// The workflow is modified: give a copy of one that must stay as it is.
func Draw(w *factoryv1.Workflow, busy, taken map[string]bool) *factoryv1.Drawing {
	p := read(w, busy)
	if len(busy) > 0 {
		p.settle()
	}
	d := &factoryv1.Drawing{Cards: map[string]*factoryv1.Card{}}
	home := map[string]string{}
	for _, g := range w.GetGroups() {
		card := &factoryv1.Card{Box: frame(g)}
		if g.GetFolded() {
			card.Outputs = []*factoryv1.Output{{Id: "out"}}
			for _, id := range g.GetSteps() {
				home[id] = g.GetId()
			}
		}
		d.Cards[g.GetId()] = card
	}
	for _, s := range w.GetSteps() {
		if home[s.GetId()] != "" {
			continue
		}
		card := &factoryv1.Card{Box: p.box(s)}
		for _, o := range workflow.Outputs(s) {
			card.Outputs = append(card.GetOutputs(), &factoryv1.Output{Id: o.ID, Name: o.Name})
		}
		d.Cards[s.GetId()] = card
	}
	type ends struct{ from, output, to string }
	drawn := map[ends]*factoryv1.DrawnLink{}
	for _, l := range w.GetLinks() {
		id := LinkID(l)
		link := &factoryv1.DrawnLink{
			Id:       id,
			From:     l.GetFrom(),
			Output:   l.GetOutput(),
			To:       l.GetTo(),
			Followed: taken[id],
		}
		from, to := home[l.GetFrom()], home[l.GetTo()]
		if from != "" && from == to {
			continue
		}
		if from != "" {
			link.From, link.Output, link.Folded = from, "out", true
		}
		if to != "" {
			link.To, link.Folded = to, true
		}
		key := ends{link.GetFrom(), link.GetOutput(), link.GetTo()}
		if twin := drawn[key]; twin != nil {
			twin.Followed = twin.GetFollowed() || link.GetFollowed()
			continue
		}
		drawn[key] = link
		d.Links = append(d.GetLinks(), link)
	}
	return d
}

// LinkID names a link: an output leads to one step at most.
func LinkID(l *factoryv1.Link) string { return l.GetFrom() + "." + l.GetOutput() }

// Settle makes the frames fit their steps again, once these changed.
func Settle(w *factoryv1.Workflow) { read(w, nil).settle() }

func groupOf(w *factoryv1.Workflow, id string) *factoryv1.Group {
	for _, g := range w.GetGroups() {
		if g.GetId() == id {
			return g
		}
	}
	return nil
}

// Fold makes a group one card and brings up what is below, or opens it again.
func Fold(w *factoryv1.Workflow, id string, folded bool) {
	p := read(w, nil)
	g := groupOf(w, id)
	if g == nil || g.GetFolded() == folded {
		return
	}
	if !folded {
		g.Folded = false
		p.shift(g.GetMoved(), g.GetMovedBy())
		g.Moved, g.MovedBy = nil, 0
		p.settle()
		return
	}
	p.fit()
	bottom := g.GetBox().GetY() + g.GetBox().GetHeight()
	g.Folded = true
	var below, still []block
	for _, b := range p.blocks() {
		if b.group != g && b.box.GetY() >= bottom {
			below = append(below, b)
		} else {
			still = append(still, b)
		}
	}
	// As much as the card leaves free, and no further than what stays in place.
	up := g.GetBox().GetHeight() - foldedHeight
	for _, b := range below {
		for _, s := range still {
			if !sideBySide(s.box, b.box) && s.group != g {
				up = min(up, b.box.GetY()-gap-s.box.GetY()-s.box.GetHeight())
			}
		}
	}
	if up <= 0 || len(below) == 0 {
		return
	}
	for _, b := range below {
		g.Moved = append(g.GetMoved(), b.id)
	}
	g.MovedBy = up
	p.shift(g.GetMoved(), -up)
}

// shift moves blocks down or up. Those that no longer exist, or are part of another one since, are left alone.
func (p plan) shift(ids []string, by float64) {
	for _, b := range p.blocks() {
		if slices.Contains(ids, b.id) {
			p.move(b, 0, by)
		}
	}
}

// Move puts steps and groups at new places. A step dropped on a group joins it, one taken out of its frame leaves it.
func Move(w *factoryv1.Workflow, places map[string]*factoryv1.Point) {
	p := read(w, nil)
	for _, g := range w.GetGroups() {
		// What the developer moved stays there when a group is opened again.
		g.Moved = slices.DeleteFunc(g.GetMoved(), func(id string) bool { return places[id] != nil })
		if to := places[g.GetId()]; to != nil {
			from := frame(g)
			p.move(block{group: g}, to.GetX()-from.GetX(), to.GetY()-from.GetY())
		}
	}
	for _, s := range w.GetSteps() {
		to := places[s.GetId()]
		if to == nil {
			continue
		}
		s.Position = &factoryv1.Point{X: to.GetX(), Y: to.GetY()}
	}
	for _, id := range slices.Sorted(maps.Keys(places)) {
		if s := p.steps[id]; s != nil {
			p.join(s)
		}
	}
	p.settle()
}

// join puts a step in the group that is under its middle, if any, and takes it out of the others.
func (p plan) join(s *factoryv1.Step) {
	b := p.box(s)
	x, y := b.GetX()+b.GetWidth()/2, b.GetY()+b.GetHeight()/2
	var target *factoryv1.Group
	for _, g := range p.GetGroups() {
		f := frame(g)
		if x > f.GetX() && x < f.GetX()+f.GetWidth() && y > f.GetY() && y < f.GetY()+f.GetHeight() {
			target = g
		}
	}
	if target != nil && slices.Contains(target.GetSteps(), s.GetId()) {
		return
	}
	leave(p.Workflow, s.GetId())
	if target == nil {
		return
	}
	if target.GetFolded() {
		// Under the steps that are not visible, so that it covers none of them.
		s.Position.X = target.GetBox().GetX() + pad
		s.Position.Y = target.GetBox().GetY() + head + pad
		if len(target.GetSteps()) > 0 {
			s.Position.Y = target.GetBox().GetY() + target.GetBox().GetHeight() + pad
		}
	}
	target.Steps = append(target.GetSteps(), s.GetId())
}

func leave(w *factoryv1.Workflow, id string) {
	for _, g := range w.GetGroups() {
		g.Steps = slices.DeleteFunc(g.GetSteps(), func(s string) bool { return s == id })
	}
}

// Group gathers steps. Without any, the group is empty at the place given.
func Group(w *factoryv1.Workflow, id string, steps []string, at *factoryv1.Point) {
	for _, s := range steps {
		leave(w, s)
	}
	w.Groups = append(w.GetGroups(), &factoryv1.Group{
		Id: id, Steps: steps, Box: &factoryv1.Box{X: at.GetX(), Y: at.GetY(), Width: 320, Height: 220},
	})
	Settle(w)
}

// Ungroup removes the frame, never the steps.
func Ungroup(w *factoryv1.Workflow, id string) {
	Fold(w, id, false)
	w.Groups = slices.DeleteFunc(w.GetGroups(), func(g *factoryv1.Group) bool { return g.GetId() == id })
}

// MakeRoom moves down what is at a height or below it, when a step comes in between.
func MakeRoom(w *factoryv1.Workflow, y, by float64) {
	p := read(w, nil)
	for _, b := range p.blocks() {
		switch {
		case b.box.GetY() >= y:
			p.move(b, 0, by)
		case b.group != nil && !b.group.GetFolded():
			for _, id := range b.group.GetSteps() {
				if p.steps[id].GetPosition().GetY() >= y {
					p.steps[id].Position.Y += by
				}
			}
		}
	}
	p.settle()
}
