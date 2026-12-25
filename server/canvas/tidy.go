package canvas

import (
	"cmp"
	"math"
	"slices"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/workflow"
)

const (
	between = 56 // two cards of a row
	below   = 96 // two rows
	sweeps  = 12
)

// Tidy lays everything out again from top to bottom, each group kept together.
func Tidy(w *factoryv1.Workflow) {
	p := read(w, nil)
	p.fit()
	for _, g := range w.GetGroups() {
		if g.GetFolded() || len(g.GetSteps()) == 0 {
			continue
		}
		var inside []block
		for _, id := range g.GetSteps() {
			inside = append(inside, block{id: id, box: p.box(p.steps[id]), step: p.steps[id]})
		}
		p.lay(inside)
	}
	// Places kept from before a group was folded no longer mean anything.
	for _, g := range w.GetGroups() {
		g.Moved, g.MovedBy = nil, 0
	}
	p.fit()
	p.lay(p.blocks())
}

// card is a block in its row. Those without a block keep a way for a link that crosses the row.
type card struct {
	block         block
	real          bool
	width, height float64
	rank          int
	// x is its middle.
	x        float64
	from, to []*tie
}

type tie struct {
	a, b *card
	// port is where the link leaves its card, from its middle.
	port float64
}

// lay puts blocks in rows, following their links. Rows are ordered so that links cross as little as possible.
func (p plan) lay(blocks []block) {
	if len(blocks) == 0 {
		return
	}
	home := map[string]*card{}
	var cards []*card
	for _, b := range blocks {
		c := &card{block: b, real: true, width: b.box.GetWidth(), height: b.box.GetHeight()}
		cards = append(cards, c)
		home[b.id] = c
		for _, id := range b.group.GetSteps() {
			home[id] = c
		}
	}
	p.tie(home)
	// Read from the start, so that a loop is a link that goes back up.
	slices.SortStableFunc(cards, func(a, b *card) int {
		return cmp.Compare(btoi(p.starts(b.block)), btoi(p.starts(a.block)))
	})
	cutLoops(cards)
	rows := inRows(cards)
	order(rows)
	place(rows)
	left := math.Inf(1)
	for _, c := range cards {
		left = min(left, c.x-c.width/2)
	}
	y := 0.0
	for _, row := range rows {
		height := 0.0
		for _, c := range row {
			height = max(height, c.height)
		}
		for _, c := range row {
			if c.real {
				p.move(c.block, c.x-c.width/2-left-c.block.box.GetX(), y-c.block.box.GetY())
			}
		}
		y += height + below
	}
}

func btoi(b bool) int {
	if b {
		return 1
	}
	return 0
}

func (p plan) starts(b block) bool {
	if b.step != nil {
		return b.step.GetStart() != nil
	}
	return slices.ContainsFunc(b.group.GetSteps(), func(id string) bool { return p.steps[id].GetStart() != nil })
}

func (p plan) tie(home map[string]*card) {
	for _, s := range p.GetSteps() {
		outputs := workflow.Outputs(s)
		for i, o := range outputs {
			for _, l := range p.GetLinks() {
				if l.GetFrom() != s.GetId() || l.GetOutput() != o.ID {
					continue
				}
				a, b := home[l.GetFrom()], home[l.GetTo()]
				if a == nil || b == nil || a == b {
					continue
				}
				t := &tie{a: a, b: b}
				if a.block.step != nil {
					t.port = a.width * ((float64(i)+0.5)/float64(len(outputs)) - 0.5)
				}
				a.to = append(a.to, t)
				b.from = append(b.from, t)
			}
		}
	}
}

// cutLoops forgets the links that go back to a card already passed, which would push it down for ever.
func cutLoops(cards []*card) {
	const (
		open = 1
		done = 2
	)
	seen := map[*card]int{}
	var walk func(c *card)
	walk = func(c *card) {
		seen[c] = open
		c.to = slices.DeleteFunc(c.to, func(t *tie) bool {
			switch seen[t.b] {
			case open:
				t.b.from = slices.DeleteFunc(t.b.from, func(other *tie) bool { return other == t })
				return true
			case done:
				return false
			}
			walk(t.b)
			return false
		})
		seen[c] = done
	}
	for _, c := range cards {
		if seen[c] == 0 {
			walk(c)
		}
	}
}

// inRows puts each card under all those that lead to it, in the order in which a run would meet them.
func inRows(cards []*card) [][]*card {
	var rank func(c *card) int
	known := map[*card]bool{}
	rank = func(c *card) int {
		if !known[c] {
			known[c] = true
			for _, t := range c.from {
				c.rank = max(c.rank, rank(t.a)+1)
			}
		}
		return c.rank
	}
	last := 0
	for _, c := range cards {
		last = max(last, rank(c))
	}
	rows := make([][]*card, last+1)
	put := map[*card]bool{}
	var walk func(c *card)
	walk = func(c *card) {
		if put[c] {
			return
		}
		put[c] = true
		rows[c.rank] = append(rows[c.rank], c)
		for _, t := range slices.Clone(c.to) {
			// A link that crosses rows keeps its way free in each of them.
			for row := c.rank + 1; row < t.b.rank; row++ {
				way := &card{rank: row, from: []*tie{t}}
				rows[row] = append(rows[row], way)
				put[way] = true
				next := &tie{a: way, b: t.b}
				way.to = []*tie{next}
				end := t.b
				end.from[slices.Index(end.from, t)] = next
				t.b, t = way, next
			}
			walk(t.b)
		}
	}
	for _, c := range cards {
		walk(c)
	}
	return rows
}

// order sorts each row by the middle of what it is linked to, down then up.
func order(rows [][]*card) {
	for sweep := range sweeps {
		for i := range rows {
			if sweep%2 == 1 {
				i = len(rows) - 1 - i
			}
			for _, row := range rows {
				for at, c := range row {
					c.x = float64(at)
				}
			}
			slices.SortStableFunc(rows[i], func(a, b *card) int {
				return cmp.Compare(a.middle(sweep%2 == 0, 1), b.middle(sweep%2 == 0, 1))
			})
		}
	}
	// The ways out of a step stay in their order.
	for _, row := range rows {
		for _, c := range row {
			sortTies(c, row, rows)
		}
	}
}

func sortTies(c *card, _ []*card, rows [][]*card) {
	if len(c.to) < 2 || c.rank+1 >= len(rows) {
		return
	}
	next := rows[c.rank+1]
	var places []int
	var wanted []*card
	for _, t := range c.to {
		if len(t.b.from) == 1 && !slices.Contains(wanted, t.b) {
			wanted = append(wanted, t.b)
			places = append(places, slices.Index(next, t.b))
		}
	}
	slices.Sort(places)
	for i, at := range places {
		next[at] = wanted[i]
	}
}

// middle is the mean place of the cards above or below. unit is the width of a card in the row, for its ports.
func (c *card) middle(above bool, unit float64) float64 {
	ties := c.to
	if above {
		ties = c.from
	}
	if len(ties) == 0 {
		return c.x
	}
	sum := 0.0
	for _, t := range ties {
		port := t.port
		if unit > 0 {
			port = port / max(t.a.width, 1) * unit
		}
		if above {
			sum += t.a.x + port
		} else {
			sum += t.b.x - port
		}
	}
	return sum / float64(len(ties))
}

// place gives each card the x closest to what it is linked to, without covering its neighbours.
func place(rows [][]*card) {
	for _, row := range rows {
		x := 0.0
		for _, c := range row {
			c.x = x + c.width/2
			x += c.width + between
		}
	}
	for sweep := range sweeps {
		for i := range rows {
			above := sweep%2 == 0
			if !above {
				i = len(rows) - 1 - i
			}
			spread(rows[i], func(c *card) float64 { return c.middle(above, 0) })
		}
	}
	for _, row := range rows {
		spread(row, func(c *card) float64 { return c.middle(true, 0) })
	}
}

// spread puts a row at the places wished, or as close as the width of the cards allows: cards that would cover each
// other share the mean of their wishes.
func spread(row []*card, wish func(*card) float64) {
	type pile struct {
		sum    float64
		count  int
		offset []float64
	}
	var piles []pile
	mean := func(p pile) float64 { return p.sum / float64(p.count) }
	offset := 0.0
	for i, c := range row {
		if i > 0 {
			offset += row[i-1].width/2 + between + c.width/2
		}
		piles = append(piles, pile{sum: wish(c) - offset, count: 1, offset: []float64{offset}})
		for len(piles) > 1 && mean(piles[len(piles)-2]) > mean(piles[len(piles)-1]) {
			last := piles[len(piles)-1]
			piles = piles[:len(piles)-1]
			before := &piles[len(piles)-1]
			before.sum += last.sum
			before.count += last.count
			before.offset = append(before.offset, last.offset...)
		}
	}
	i := 0
	for _, p := range piles {
		at := mean(p)
		for _, offset := range p.offset {
			row[i].x = at + offset
			i++
		}
	}
}
