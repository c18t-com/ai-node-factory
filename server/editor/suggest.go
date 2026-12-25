package editor

import (
	"regexp"
	"slices"
	"strings"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
)

const suggested = 3

// first are for a workflow where nothing is written yet.
var first = []string{
	"Build a feature, run the tests, make sure the tests are good, then open a pull request",
	"Reproduce a bug, fix it, run the tests, then review the change",
	"Write a plan, wait for my approval, then build the feature and run lint",
}

// suggestions are for a workflow without a step that already does it, whether the developer writes in English or not.
var suggestions = []struct {
	text string
	is   func(*factoryv1.Step) bool
	said *regexp.Regexp
}{
	{"Ask for my approval before the end", isApproval, regexp.MustCompile(``)},
	{
		"Write the tests first",
		isClaude,
		regexp.MustCompile(`(writ|add|creat|cré|écri|ajout)\w*[^,.;]{0,14}\btests?\b|\btdd\b`),
	},
	{"Run the tests", isCheck, regexp.MustCompile(`tests?\b`)},
	{"Make sure the tests are good", isIntersection, regexp.MustCompile(`\btests?\b`)},
	{"Run lint", isCheck, regexp.MustCompile(`\blint|typecheck|\btypes\b`)},
	{"Check the security", isClaude, regexp.MustCompile(`s[eé]curi`)},
	{"Review the change", isClaude, regexp.MustCompile(`\breview|\breli(s|re)\b|relecture|\brevue\b`)},
	{"Update the docs", isClaude, regexp.MustCompile(`\bdocs?\b|documentation|readme`)},
	{"Open a pull request", isClaudeOrEnd, regexp.MustCompile(`pull request|merge request|\bprs?\b`)},
}

func isApproval(s *factoryv1.Step) bool     { return s.GetApproval() != nil }
func isClaude(s *factoryv1.Step) bool       { return s.GetClaude() != nil }
func isCheck(s *factoryv1.Step) bool        { return s.GetCheck() != nil }
func isIntersection(s *factoryv1.Step) bool { return s.GetIntersection() != nil }
func isClaudeOrEnd(s *factoryv1.Step) bool  { return isClaude(s) || s.GetEnd() != nil }

// Suggestions gives messages about what a workflow does not have yet.
func Suggestions(w *factoryv1.Workflow) []string {
	if !slices.ContainsFunc(w.GetSteps(), func(s *factoryv1.Step) bool {
		empty := isClaude(s) && strings.TrimSpace(s.GetClaude().GetInstructions()) == ""
		return s.GetStart() == nil && s.GetEnd() == nil && !empty
	}) {
		return first
	}
	var all []string
	for _, suggestion := range suggestions {
		there := slices.ContainsFunc(w.GetSteps(), func(s *factoryv1.Step) bool {
			return suggestion.is(s) && suggestion.said.MatchString(strings.ToLower(words(s)))
		})
		if !there && len(all) < suggested {
			all = append(all, suggestion.text)
		}
	}
	return all
}

// words gives what a step says that it does.
func words(s *factoryv1.Step) string {
	all := []string{
		s.GetName(),
		s.GetClaude().GetInstructions(),
		s.GetEnd().GetReport(),
		s.GetIntersection().GetAdvice(),
	}
	for _, c := range s.GetCheck().GetCommands() {
		all = append(all, c.GetName(), c.GetRun())
	}
	return strings.Join(all, "\n")
}
