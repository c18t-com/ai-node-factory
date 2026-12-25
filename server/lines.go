package main

import (
	"slices"
	"strings"
)

// tooLong is the number of pairs of lines over which what moved is no longer told from what is new.
const tooLong = 4_000_000

// newLines gives the lines of a text, from 1, that the text before did not have.
func newLines(before, now []byte) []uint32 {
	old, lines := strings.Split(string(before), "\n"), strings.Split(string(now), "\n")
	first := 0
	for first < min(len(old), len(lines)) && old[first] == lines[first] {
		first++
	}
	last := 0
	for last < min(len(old), len(lines))-first && old[len(old)-1-last] == lines[len(lines)-1-last] {
		last++
	}
	old, lines = old[first:len(old)-last], lines[first:len(lines)-last]
	var all []uint32
	if len(old)*len(lines) > tooLong {
		for i, line := range lines {
			if !slices.Contains(old, line) {
				all = append(all, uint32(first+i+1))
			}
		}
		return all
	}
	// common[i][j] is how many lines the ends of both texts share, from old[i] and lines[j].
	common := make([][]int, len(old)+1)
	for i := range common {
		common[i] = make([]int, len(lines)+1)
	}
	for i, o := range slices.Backward(old) {
		for j := len(lines) - 1; j >= 0; j-- {
			if o == lines[j] {
				common[i][j] = common[i+1][j+1] + 1
			} else {
				common[i][j] = max(common[i+1][j], common[i][j+1])
			}
		}
	}
	i := 0
	for j := 0; j < len(lines); {
		switch {
		case i < len(old) && old[i] == lines[j]:
			i, j = i+1, j+1
		case i < len(old) && common[i+1][j] >= common[i][j+1]:
			i++
		default:
			all = append(all, uint32(first+j+1))
			j++
		}
	}
	return all
}
