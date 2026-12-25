package main

import (
	"slices"
	"testing"
)

func TestNewLines(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		before, now string
		want        []uint32
	}{
		"same":     {"a\nb", "a\nb", nil},
		"added":    {"a\nc", "a\nb\nc", []uint32{2}},
		"changed":  {"a\nb\nc", "a\nB\nc", []uint32{2}},
		"removed":  {"a\nb\nc", "a\nc", nil},
		"repeated": {"a\na", "a\na\na", []uint32{3}},
		"mixed":    {"a\nb\nc\nd", "x\na\nc\ny\nd", []uint32{1, 4}},
	} {
		if got := newLines([]byte(c.before), []byte(c.now)); !slices.Equal(got, c.want) {
			t.Errorf("%s: got %v; want %v", name, got, c.want)
		}
	}
}
