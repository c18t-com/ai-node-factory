// Package run is the engine: what happens to a run when Claude, the developer or a command does something. It never
// reads the disk nor the clock, so that every path can be tested.
package run

import (
	"crypto/rand"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"google.golang.org/protobuf/types/known/timestamppb"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/workflow"
)

const (
	maxReached      = 10
	maxStops        = 5
	defaultAttempts = 3
)

// Refusal tells Claude why the run does not move, and what to do instead.
type Refusal string

func (r Refusal) Error() string { return string(r) }

// ErrAnswered is returned for a request that is no longer there: only the first answer counts.
var ErrAnswered = errors.New("this request was already answered")

// Start begins a run, which goes at once to its first step unless it waits for its turn.
func Start(w *factoryv1.Workflow, request, folder string, now time.Time) *factoryv1.Run {
	return &factoryv1.Run{
		Id: rand.Text(), Request: request, Workflow: workflow.Followed(w), Folder: folder,
		StartedAt: timestamppb.New(now), Queued: true,
		Failures: map[string]uint32{}, Reached: map[string]uint32{},
	}
}

// Begin gives its turn to a run.
func Begin(r *factoryv1.Run, now time.Time) {
	r.Queued = false
	if r.GetAlone() {
		Post(r, "", followText(r), "").Id = handing + "run-" + r.GetId()
	}
	for _, s := range r.GetWorkflow().GetSteps() {
		if s.GetStart() != nil {
			enter(r, s, now)
		}
	}
}

// Ended tells whether nothing more will happen.
func Ended(r *factoryv1.Run) bool { return r.GetEndedAt() != nil }

// Current is the last visit, nil before the first step.
func Current(r *factoryv1.Run) *factoryv1.Visit {
	if len(r.GetVisits()) == 0 {
		return nil
	}
	return r.GetVisits()[len(r.GetVisits())-1]
}

// Step gives a step of the workflow, nil when it is not there.
func Step(r *factoryv1.Run, id string) *factoryv1.Step {
	for _, s := range r.GetWorkflow().GetSteps() {
		if s.GetId() == id {
			return s
		}
	}
	return nil
}

func current(r *factoryv1.Run) *factoryv1.Step { return Step(r, Current(r).GetStep()) }

// Need is who has to act for the run to go on.
type Need int

const (
	Nobody Need = iota
	Claude
	Developer
	// Commands of a check, run by the system.
	Commands
	// Child is another run to start, or to wait for.
	Child
)

// Needs tells who has to act now.
func Needs(r *factoryv1.Run) Need {
	switch {
	case Ended(r), r.GetQueued(), r.GetPause() != factoryv1.Pause_PAUSE_UNSPECIFIED, Current(r) == nil:
		return Nobody
	case r.GetRevision() != nil:
		// Even while a request waits: the developer reads the file before answering.
		return Claude
	case len(r.GetAsks()) > 0:
		return Developer
	}
	switch current(r).GetKind().(type) {
	case *factoryv1.Step_Check:
		return Commands
	case *factoryv1.Step_RunWorkflow:
		return Child
	default:
		return Claude
	}
}

func enter(r *factoryv1.Run, s *factoryv1.Step, now time.Time) {
	r.Visits = append(
		r.GetVisits(),
		&factoryv1.Visit{Id: rand.Text(), Step: s.GetId(), StartedAt: timestamppb.New(now)},
	)
	r.Worker, r.Stops = "", 0
	if r.Reached == nil {
		r.Reached = map[string]uint32{}
	}
	r.Reached[s.GetId()]++
	if times := r.GetReached()[s.GetId()]; times >= maxReached {
		ask(r, now, &factoryv1.Ask{Kind: &factoryv1.Ask_Loop{Loop: &factoryv1.Loop{Times: times}}})
		return
	}
	begin(r, s, now)
}

// begin does what a step does by itself, without Claude.
func begin(r *factoryv1.Run, s *factoryv1.Step, now time.Time) {
	switch kind := s.GetKind().(type) {
	case *factoryv1.Step_Start:
		leave(r, "out", "", now)
	case *factoryv1.Step_Claude:
		handOver(r, s)
	case *factoryv1.Step_Approval:
		askApproval(r, kind.Approval, now)
	case *factoryv1.Step_End:
		if strings.TrimSpace(kind.End.GetReport()) == "" {
			r.Report = LastResult(r)
			end(r, now)
		}
	}
}

func leave(r *factoryv1.Run, output, result string, now time.Time) {
	visit := Current(r)
	visit.EndedAt, visit.Output, visit.Result = timestamppb.New(now), output, result
	for _, l := range r.GetWorkflow().GetLinks() {
		if l.GetFrom() == visit.GetStep() && l.GetOutput() == output {
			enter(r, Step(r, l.GetTo()), now)
			return
		}
	}
	// A run only starts on a workflow whose outputs all lead somewhere.
	panic(fmt.Sprintf("output %s of step %s leads nowhere", output, visit.GetStep()))
}

func end(r *factoryv1.Run, now time.Time) {
	if visit := Current(r); visit != nil {
		visit.EndedAt = timestamppb.New(now)
	}
	r.EndedAt = timestamppb.New(now)
	r.Pause, r.Queued, r.Revision = factoryv1.Pause_PAUSE_UNSPECIFIED, false, nil
	r.Asks, r.Mail = nil, nil
}

// End stops the run before its end, at the request of the developer.
func End(r *factoryv1.Run, now time.Time) {
	if Ended(r) {
		return
	}
	r.Stopped = true
	end(r, now)
}

// LastResult is what the steps already done give to the current one.
func LastResult(r *factoryv1.Run) string {
	for _, v := range slices.Backward(r.GetVisits()) {
		if v.GetResult() != "" {
			return v.GetResult()
		}
	}
	return ""
}

func say(r *factoryv1.Run, from factoryv1.From, text string, now time.Time) *factoryv1.Entry {
	e := &factoryv1.Entry{Id: rand.Text(), From: from, Text: text, At: timestamppb.New(now)}
	visit := Current(r)
	visit.Entries = append(visit.GetEntries(), e)
	return e
}

// Say adds what Claude tells the developer.
func Say(r *factoryv1.Run, text string, now time.Time) {
	if Current(r) != nil && strings.TrimSpace(text) != "" {
		say(r, factoryv1.From_FROM_CLAUDE, text, now)
	}
}

// Met is how a condition of the step is met.
type Met struct {
	Condition string `json:"condition" jsonschema:"The condition, copied word for word"`
	How       string `json:"how"       jsonschema:"How it is met"`
}

// Finish ends the step that Claude was on. missing tells whether the file that the step has to write is not there.
func Finish(r *factoryv1.Run, step, result string, met []Met, missing bool, now time.Time) error {
	if revision := r.GetRevision(); revision != nil && step == revision.GetId() {
		Say(r, result, now)
		r.Revision, r.Stops = nil, 0
		dropMail(r, revision.GetId())
		return nil
	}
	if err := isCurrent(r, step); err != nil {
		return err
	}
	s := current(r)
	switch kind := s.GetKind().(type) {
	case *factoryv1.Step_Claude:
		for _, condition := range kind.Claude.GetConditions() {
			answered := slices.ContainsFunc(met, func(m Met) bool {
				return strings.TrimSpace(m.Condition) == strings.TrimSpace(condition) && strings.TrimSpace(m.How) != ""
			})
			if strings.TrimSpace(condition) != "" && !answered {
				return Refusal(fmt.Sprintf("The step is not finished: say how this condition is met: %q.", condition))
			}
		}
		if missing {
			return Refusal(fmt.Sprintf("The step is not finished: write the file %s first.", kind.Claude.GetDocument()))
		}
		Say(r, result, now)
		leave(r, "out", result, now)
	case *factoryv1.Step_End:
		r.Report = result
		Current(r).Result = result
		end(r, now)
	default:
		return Refusal("This step is not finished with finish_step: do what it says.")
	}
	return nil
}

func isCurrent(r *factoryv1.Run, step string) error {
	if Needs(r) != Claude || r.GetRevision() != nil || Current(r).GetStep() != step {
		return Refusal("This is not the current step, so the run did not move.")
	}
	return nil
}

// Choice is the path that Claude picks at an intersection.
type Choice struct {
	Path        string
	Reason      string
	Clues       []string
	Sure        bool
	NothingFits bool
}

// Choose follows the path that Claude picks, or asks the developer.
func Choose(r *factoryv1.Run, step string, c Choice, now time.Time) error {
	if err := isCurrent(r, step); err != nil {
		return err
	}
	i := current(r).GetIntersection()
	if i == nil {
		return Refusal("There is no path to choose at this step: do what it says.")
	}
	always := i.GetDoubt() == factoryv1.Doubt_DOUBT_ALWAYS_ASK
	if c.NothingFits && i.GetFallback() != "" && !always {
		take(r, i, i.GetFallback(), c.Reason, now)
		return nil
	}
	known := pathNamed(i, c.Path)
	if known == nil && !c.NothingFits && !always && c.Sure {
		var names []string
		for _, p := range i.GetPaths() {
			names = append(names, fmt.Sprintf("%s (%s)", p.GetId(), p.GetName()))
		}
		return Refusal("This path does not exist. The paths are: " + strings.Join(names, ", ") + ".")
	}
	if strings.TrimSpace(c.Reason) == "" {
		return Refusal("Give the reason of your choice.")
	}
	sure := c.Sure && !c.NothingFits && (!i.GetStrict() || len(c.Clues) > 1)
	if !always && sure {
		take(r, i, known.GetId(), c.Reason, now)
		return nil
	}
	if !always && i.GetDoubt() == factoryv1.Doubt_DOUBT_CLOSEST {
		if known == nil {
			return Refusal("Choose the closest path, even without being sure: the developer does not want to be asked.")
		}
		take(r, i, known.GetId(), c.Reason, now)
		return nil
	}
	ask(r, now, &factoryv1.Ask{Kind: &factoryv1.Ask_Hesitation{Hesitation: &factoryv1.Hesitation{
		Why: c.Reason, Paths: i.GetPaths(),
	}}})
	return nil
}

func pathNamed(i *factoryv1.Intersection, name string) *factoryv1.Path {
	for _, p := range i.GetPaths() {
		if p.GetId() == name {
			return p
		}
	}
	return nil
}

func take(r *factoryv1.Run, i *factoryv1.Intersection, path, reason string, now time.Time) {
	text := fmt.Sprintf("Took %q.", pathNamed(i, path).GetName())
	if reason != "" {
		text += " " + reason
	}
	say(r, factoryv1.From_FROM_CLAUDE, text, now).Choice = true
	leave(r, path, "", now)
}

// Outcome is how a command of a check ended.
type Outcome struct {
	Command *factoryv1.Command
	// NotRun is for those left aside after a failure.
	NotRun  bool
	Failed  bool
	TooLong bool
	Output  string
}

func (o Outcome) name() string {
	if o.Command.GetName() != "" {
		return o.Command.GetName()
	}
	return o.Command.GetRun()
}

// Checked moves the run once the commands of a check have ended.
func Checked(r *factoryv1.Run, outcomes []Outcome, now time.Time) {
	c := current(r).GetCheck()
	var failed bool
	var lines, output []string
	for _, o := range outcomes {
		word := "passed"
		switch {
		case o.NotRun:
			word = "not run"
		case o.TooLong:
			word = fmt.Sprintf("stopped after %d min", o.Command.GetMinutes())
		case o.Failed && o.Command.GetMayFail():
			word = "failed, which is allowed"
		case o.Failed:
			word = "failed"
		}
		failed = failed || o.Failed && !o.Command.GetMayFail()
		lines = append(lines, o.name()+": "+word)
		if !o.NotRun && (o.Failed || c.GetFullOutput()) {
			output = append(output, fmt.Sprintf("`%s` %s:\n%s", o.Command.GetRun(), word, o.Output))
		}
	}
	say(r, factoryv1.From_FROM_SYSTEM, strings.Join(lines, "\n"), now)
	step := Current(r).GetStep()
	if !failed {
		delete(r.GetFailures(), step)
		leave(r, "pass", "", now)
		return
	}
	if r.Failures == nil {
		r.Failures = map[string]uint32{}
	}
	r.Failures[step]++
	result := "The check failed.\n\n" + strings.Join(output, "\n\n")
	attempts := c.GetAttempts()
	if attempts == 0 {
		attempts = defaultAttempts
	}
	switch {
	case r.GetFailures()[step] < attempts:
		say(r, factoryv1.From_FROM_SYSTEM, fmt.Sprintf("Attempt %d of %d failed", r.GetFailures()[step], attempts), now)
		leave(r, "fail", result, now)
	case c.GetGoOnAnyway():
		say(r, factoryv1.From_FROM_SYSTEM, "Out of attempts, going on although it failed", now)
		delete(r.GetFailures(), step)
		leave(r, "pass", "", now)
	default:
		// Kept for the advice of the developer, who may send Claude back with it.
		Current(r).Result = result
		ask(r, now, &factoryv1.Ask{Kind: &factoryv1.Ask_Stuck{Stuck: &factoryv1.Stuck{
			Title: "Still failing", WhatFailed: strings.Join(output, "\n\n"), Attempts: r.GetFailures()[step],
		}}})
	}
}

// ChildStarted keeps the run that a step started.
func ChildStarted(r, child *factoryv1.Run, now time.Time) {
	visit := Current(r)
	visit.Child = child.GetId()
	visit.Actions = append(visit.GetActions(), &factoryv1.Action{
		Id: child.GetId(), Kind: factoryv1.Action_KIND_WORKFLOW, Target: child.GetWorkflow().GetName(),
		At: timestamppb.New(now),
	})
	child.Parent, child.ParentStep = r.GetId(), visit.GetStep()
	child.Alone = current(r).GetRunWorkflow().GetDoNotWait()
	if child.GetAlone() {
		say(
			r,
			factoryv1.From_FROM_SYSTEM,
			fmt.Sprintf("Started %q, which runs on its own", child.GetWorkflow().GetName()),
			now,
		)
		leave(r, "out", "", now)
	}
}

// ChildFailed asks the developer what to do about a workflow that cannot be started or whose run is gone.
func ChildFailed(r *factoryv1.Run, why string, now time.Time) {
	ask(r, now, &factoryv1.Ask{Kind: &factoryv1.Ask_Stuck{Stuck: &factoryv1.Stuck{
		Title: "This workflow cannot run", WhatFailed: why,
	}}})
}

// ChildEnded goes on with the result of the run that the step waited for.
func ChildEnded(r, child *factoryv1.Run, now time.Time) {
	for _, a := range Current(r).GetActions() {
		if a.GetId() == child.GetId() {
			a.Outcome = factoryv1.Action_OUTCOME_DONE
		}
	}
	result := child.GetReport()
	if child.GetStopped() {
		result = fmt.Sprintf("The developer ended the workflow %q early. %s", child.GetWorkflow().GetName(), result)
	}
	say(r, factoryv1.From_FROM_SYSTEM, fmt.Sprintf("%q is finished", child.GetWorkflow().GetName()), now)
	leave(r, "out", result, now)
}

// PauseRun stops the run where it is.
func PauseRun(r *factoryv1.Run, why factoryv1.Pause) {
	// Once the developer speaks in the terminal, Claude is free whatever the first reason was.
	free := r.GetPause() == factoryv1.Pause_PAUSE_UNSPECIFIED || why == factoryv1.Pause_PAUSE_TERMINAL
	if !Ended(r) && !r.GetQueued() && free {
		r.Pause = why
	}
}

// Resume goes on with a paused run, at the same step.
func Resume(r *factoryv1.Run) {
	if r.GetPause() == factoryv1.Pause_PAUSE_UNSPECIFIED {
		return
	}
	stillThere := r.GetPause() == factoryv1.Pause_PAUSE_PAGE
	r.Pause, r.Stops = factoryv1.Pause_PAUSE_UNSPECIFIED, 0
	if stillThere {
		return
	}
	// Separate agents do not outlive the turn or the session that started them: others take over.
	r.Worker, r.Follower = "", ""
	for _, m := range r.GetMail() {
		m.Agent = ""
	}
	if r.GetAlone() {
		dropMail(r, handing+"run-"+r.GetId())
		Post(r, "", followText(r), "").Id = handing + "run-" + r.GetId()
	}
	if visit := Current(r); visit != nil && len(r.GetAsks()) == 0 {
		visit.Given = false
		handOver(r, current(r))
	}
}

// Stopped tells what to say to Claude when it stops by itself, or nothing when it may.
func Stopped(r *factoryv1.Run, now time.Time) string {
	if Needs(r) != Claude {
		return ""
	}
	r.Stops++
	if r.GetStops() >= maxStops {
		say(r, factoryv1.From_FROM_SYSTEM, "Claude stopped on this step", now)
		r.Pause = factoryv1.Pause_PAUSE_CLAUDE_STOPPED
		return ""
	}
	return "The workflow is not finished. Call current_step and go on with this step."
}
